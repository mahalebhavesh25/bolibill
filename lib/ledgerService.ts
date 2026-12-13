import crypto from "crypto";
import type { DatabaseSync } from "node:sqlite";
import { getDb } from "./db";
import {
  CURRENT_HASH_VERSION,
  calculateBillTotals,
  computeBillHash,
  formatINRFromPaise,
  fromPaise,
  toPaise,
  verifyBillIntegrity,
} from "./integrity";
import { reconcileItemRates } from "./rateMemory";
import type {
  Bill,
  BillItem,
  BusinessProfileRecord,
  CustomerRecord,
  DeliveryStatus,
  DocType,
  LedgerBillStatus,
  NudgeRecord,
  PaymentRecord,
  PilotEventRecord,
  TargetLanguage,
  WhatsAppMessageRecord,
} from "./types";

export type LedgerConflictCode =
  | "OVERPAYMENT_REJECTED"
  | "BILL_STATE_CONFLICT"
  | "RATE_TBD_UNRESOLVED"
  | "INTEGRITY_FAILED"
  | "INVALID_PARENT_STATE"
  | "PAYMENT_REFERENCE_CONFLICT";

export class LedgerConflictError extends Error {
  readonly statusCode = 409;
  readonly code: LedgerConflictCode;
  readonly meta?: Record<string, unknown>;

  constructor(
    code: LedgerConflictCode,
    message: string,
    meta?: Record<string, unknown>
  ) {
    super(message);
    this.name = "LedgerConflictError";
    this.code = code;
    this.meta = meta;
  }
}

const activeTxDbs = new WeakSet<DatabaseSync>();

export function withImmediateTransaction<T>(
  db: DatabaseSync,
  fn: () => T
): T {
  if (activeTxDbs.has(db)) {
    return fn();
  }
  activeTxDbs.add(db);
  db.exec("BEGIN IMMEDIATE;");
  try {
    const result = fn();
    db.exec("COMMIT;");
    return result;
  } catch (err) {
    try {
      db.exec("ROLLBACK;");
    } catch {
      // ignore rollback errors
    }
    throw err;
  } finally {
    activeTxDbs.delete(db);
  }
}

export interface LedgerBillRow {
  id: string;
  billNumber: string;
  businessId: string;
  customerId: string;
  customerName: string;
  customerPhone: string | null;
  customerLang: string;
  customerLangExplicit?: boolean;
  sourceLang: string;
  detectedLang: string | null;
  langSource: string;
  version: number;
  parentBillId: string | null;
  supersededByBillId: string | null;
  docType: DocType;
  items: BillItem[];
  subtotalPaise: number;
  gstPaise: number;
  grandTotalPaise: number;
  advancePaise: number;
  paidPaise: number;
  balanceDuePaise: number;
  gstEnabled: boolean;
  advancePct: number;
  status: LedgerBillStatus;
  sha256Hash: string;
  shortSeal: string;
  hashVersion: number;
  approvedAt: string | null;
  approvedBy: string | null;
  disputedAt: string | null;
  disputeReason: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface RevisionItemChange {
  name: string;
  changeType: "added" | "removed" | "modified";
  previousSubtotalPaise?: number;
  currentSubtotalPaise?: number;
  previousQty?: number;
  currentQty?: number;
  previousRatePaise?: number;
  currentRatePaise?: number;
}

export interface RevisionDiff {
  previousBillId: string;
  previousVersion: number;
  currentVersion: number;
  previousTotalPaise: number;
  currentTotalPaise: number;
  deltaPaise: number;
  changes: RevisionItemChange[];
}

function normalizePhoneDigits(rawPhone?: string | null): string | null {
  if (!rawPhone) return null;
  const digits = String(rawPhone).replace(/\D/g, "");
  if (digits.length === 10) return digits;
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1);
  return digits.length >= 7 ? digits : null;
}

function makeEntityId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`;
}

function deriveLedgerStatus(
  grandTotalPaise: number,
  paidPaise: number,
  balanceDuePaise: number,
  options?: { approvedAt?: string | null; disputedAt?: string | null }
): LedgerBillStatus {
  if (grandTotalPaise > 0 && balanceDuePaise <= 0) return "PAID";
  if (paidPaise > 0 && balanceDuePaise > 0) return "PARTIAL";
  if (options?.disputedAt) return "DISPUTED";
  if (options?.approvedAt) return "SCOPE_APPROVED";
  return "PENDING";
}

function rowToCustomer(row: Record<string, unknown>): CustomerRecord {
  return {
    id: String(row.id),
    name: String(row.name),
    phone: row.phone ? String(row.phone) : null,
    phoneNormalized: row.phone_normalized ? String(row.phone_normalized) : null,
    preferredLang: (String(row.preferred_lang || "hi") as CustomerRecord["preferredLang"]),
    preferredLangExplicit: Number(row.lang_overridden || 0) === 1,
    createdAt: String(row.created_at),
  };
}

function rowToBill(row: Record<string, unknown>): LedgerBillRow {
  let parsedItems: BillItem[] = [];
  try {
    parsedItems = JSON.parse(String(row.items_json || "[]")) as BillItem[];
  } catch {
    parsedItems = [];
  }
  const id = String(row.id);
  const sha = String(row.sha256_hash || "");
  const grandTotalPaise = Number(row.grand_total_paise || 0);
  const gstPaise = Number(row.gst_paise || 0);
  const advancePaise = Number(row.advance_paise || 0);
  return {
    id,
    billNumber: row.bill_number
      ? String(row.bill_number)
      : `BB-${id.slice(-4).toUpperCase()}`,
    businessId: row.business_id ? String(row.business_id) : "default",
    customerId: String(row.customer_id),
    customerName: String(row.customer_name || "Walk-in Customer"),
    customerPhone: row.customer_phone ? String(row.customer_phone) : null,
    customerLang: String(row.customer_lang || "hi"),
    customerLangExplicit: Number(row.customer_lang_explicit || 0) === 1,
    sourceLang: row.source_lang ? String(row.source_lang) : "hi-IN",
    detectedLang: row.detected_lang ? String(row.detected_lang) : null,
    langSource: row.lang_source ? String(row.lang_source) : "default",
    version: Number(row.version || 1),
    parentBillId: row.parent_bill_id ? String(row.parent_bill_id) : null,
    supersededByBillId: row.superseded_by_bill_id
      ? String(row.superseded_by_bill_id)
      : null,
    docType: String(row.doc_type) === "Invoice" ? "Invoice" : "Estimate",
    items: parsedItems,
    subtotalPaise: Number(row.subtotal_paise || 0),
    gstPaise,
    grandTotalPaise,
    advancePaise,
    paidPaise: Number(row.paid_paise || 0),
    balanceDuePaise: Number(row.balance_due_paise || 0),
    gstEnabled: Number(row.gst_enabled || 0) === 1 || gstPaise > 0,
    advancePct:
      row.advance_pct !== undefined && row.advance_pct !== null && Number(row.advance_pct) > 0
        ? Number(row.advance_pct)
        : grandTotalPaise > 0
          ? Math.round((advancePaise * 100) / grandTotalPaise)
          : 0,
    status: (String(row.status || "PENDING") as LedgerBillStatus),
    sha256Hash: sha,
    shortSeal: row.short_seal
      ? String(row.short_seal)
      : sha.slice(0, 12).toUpperCase(),
    hashVersion: Number(row.hash_version || CURRENT_HASH_VERSION),
    approvedAt: row.approved_at ? String(row.approved_at) : null,
    approvedBy: row.approved_by ? String(row.approved_by) : null,
    disputedAt: row.disputed_at ? String(row.disputed_at) : null,
    disputeReason: row.dispute_reason ? String(row.dispute_reason) : null,
    expiresAt: row.expires_at ? String(row.expires_at) : null,
    createdAt: String(row.created_at || ""),
  };
}

export function findCustomerByName(
  name: string,
  db: DatabaseSync = getDb()
): CustomerRecord | null {
  const cleanName = (name || "").trim();
  if (!cleanName) return null;
  const row = db
    .prepare("SELECT * FROM customers WHERE LOWER(name) = LOWER(?) LIMIT 1")
    .get(cleanName);
  return row ? rowToCustomer(row) : null;
}

export function updateCustomerPreferredLang(
  customerIdOrName: string,
  lang: string,
  db: DatabaseSync = getDb()
): CustomerRecord | null {
  const key = (customerIdOrName || "").trim();
  if (!key) return null;
  const row = db
    .prepare(
      "SELECT * FROM customers WHERE id = ? OR LOWER(name) = LOWER(?) LIMIT 1"
    )
    .get(key, key);
  if (!row) return null;
  db.prepare(
    "UPDATE customers SET preferred_lang = ?, lang_overridden = 1 WHERE id = ?"
  ).run(lang, row.id);
  const updated = db
    .prepare("SELECT * FROM customers WHERE id = ? LIMIT 1")
    .get(row.id);
  return updated ? rowToCustomer(updated) : null;
}

export function findOrCreateCustomer(
  name: string,
  phone?: string | null,
  preferredLang = "hi",
  db: DatabaseSync = getDb(),
  langOverridden = false
): CustomerRecord {
  const cleanName = (name || "Walk-in Customer").trim() || "Walk-in Customer";
  const cleanPhone = normalizePhoneDigits(phone);

  // Match explicit customer names before phone lookup so forwarded orders from one
  // contractor's WhatsApp number never collapse distinct customers into one account.
  if (cleanName.toLowerCase() !== "walk-in customer") {
    const byName = db
      .prepare("SELECT * FROM customers WHERE LOWER(name) = LOWER(?) LIMIT 1")
      .get(cleanName);
    if (byName) {
      if (cleanPhone && !byName.phone) {
        db.prepare("UPDATE customers SET phone = ?, phone_normalized = ? WHERE id = ?").run(
          cleanPhone,
          cleanPhone,
          byName.id
        );
        byName.phone = cleanPhone;
        byName.phone_normalized = cleanPhone;
      }
      if (langOverridden) {
        db.prepare(
          "UPDATE customers SET preferred_lang = ?, lang_overridden = 1 WHERE id = ?"
        ).run(preferredLang, byName.id);
        byName.preferred_lang = preferredLang;
        byName.lang_overridden = 1;
      }
      return rowToCustomer(byName);
    }
  }

  if (cleanPhone && cleanName.toLowerCase() === "walk-in customer") {
    const byPhone = db
      .prepare("SELECT * FROM customers WHERE phone_normalized = ? OR phone = ? LIMIT 1")
      .get(cleanPhone, cleanPhone);
    if (byPhone) {
      if (langOverridden) {
        db.prepare(
          "UPDATE customers SET preferred_lang = ?, lang_overridden = 1 WHERE id = ?"
        ).run(preferredLang, byPhone.id);
        byPhone.preferred_lang = preferredLang;
        byPhone.lang_overridden = 1;
      }
      return rowToCustomer(byPhone);
    }
  }

  const id = makeEntityId("cust");
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO customers (id, name, phone, phone_normalized, preferred_lang, lang_overridden, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    cleanName,
    cleanPhone,
    cleanPhone,
    preferredLang || "hi",
    langOverridden ? 1 : 0,
    now
  );

  return {
    id,
    name: cleanName,
    phone: cleanPhone,
    phoneNormalized: cleanPhone,
    preferredLang: (preferredLang || "hi") as CustomerRecord["preferredLang"],
    preferredLangExplicit: langOverridden,
    createdAt: now,
  };
}

export function listCustomers(db: DatabaseSync = getDb()): CustomerRecord[] {
  const rows = db
    .prepare("SELECT * FROM customers ORDER BY created_at DESC")
    .all();
  return rows.map(rowToCustomer);
}

export interface CreateBillInput {
  id?: string;
  billNumber?: string;
  businessId?: string;
  customerName: string;
  phone?: string | null;
  preferredLang?: string;
  langOverridden?: boolean;
  sourceLang?: string;
  detectedLang?: string | null;
  langSource?: string;
  docType?: DocType;
  items: BillItem[];
  gstEnabled?: boolean;
  advancePct?: number;
  paidPaise?: number;
  version?: number;
  parentBillId?: string | null;
  reconcileRates?: boolean;
  allowTbdDraft?: boolean;
  createdAt?: string;
  approvedAt?: string | null;
  approvedBy?: string | null;
}

export function createBillInLedger(
  input: CreateBillInput,
  db: DatabaseSync = getDb()
): LedgerBillRow {
  return withImmediateTransaction(db, () => {
    const customer = findOrCreateCustomer(
      input.customerName,
      input.phone,
      input.preferredLang || "hi",
      db,
      Boolean(input.langOverridden)
    );

    const billId = input.id?.trim() || makeEntityId("bill");
    const billNumber =
      input.billNumber?.trim() || `BB-${billId.slice(-4).toUpperCase()}`;
    const businessId = input.businessId?.trim() || "default";
    const createdAt = input.createdAt || new Date().toISOString();
    const docType: DocType = input.docType === "Invoice" ? "Invoice" : "Estimate";
    const expiresAt =
      docType === "Estimate"
        ? new Date(Date.parse(createdAt) + 7 * 86_400_000).toISOString()
        : null;

    let version = Number(input.version || 1);
    const parentBillId = input.parentBillId || null;
    let carriedPaidPaise = Math.max(0, Math.round(Number(input.paidPaise || 0)));

    if (parentBillId) {
      const parentRow = db
        .prepare("SELECT * FROM bills WHERE id = ? LIMIT 1")
        .get(parentBillId) as Record<string, unknown> | undefined;

      if (parentRow) {
        const parentStatus = String(parentRow.status || "PENDING");
        if (
          parentStatus === "SUPERSEDED" ||
          parentStatus === "VOIDED" ||
          parentStatus === "INTEGRITY_FAILED"
        ) {
          throw new LedgerConflictError(
            "INVALID_PARENT_STATE",
            `Cannot issue Scope v2 revision from ${parentStatus} bill.`
          );
        }
        if (!input.version && parentRow.version) {
          version = Number(parentRow.version) + 1;
        }
        carriedPaidPaise = Math.max(
          carriedPaidPaise,
          Number(parentRow.paid_paise || 0)
        );
      }
    }

    const preparedItems =
      input.reconcileRates !== false
        ? reconcileItemRates(input.items, db)
        : input.items;

    if (!input.allowTbdDraft) {
      const unresolved = preparedItems.filter((it) => {
        const ratePaise =
          typeof it.ratePaise === "number"
            ? it.ratePaise
            : Math.round((it.rate || 0) * 100);
        return it.rateSource === "tbd" || ratePaise <= 0;
      });
      if (unresolved.length > 0) {
        throw new LedgerConflictError(
          "RATE_TBD_UNRESOLVED",
          `Resolve missing rates before sealing (${unresolved.map((u) => u.name).join(", ")}).`,
          { unresolvedItems: unresolved.map((u) => u.name) }
        );
      }
    }

    const gstEnabled = Boolean(input.gstEnabled);
    const advancePct = Number(input.advancePct || 0);
    const totals = calculateBillTotals(preparedItems, {
      gstEnabled,
      advancePercent: advancePct,
      paidPaise: carriedPaidPaise,
    });

    const { fullHash, shortSeal, hashVersion } = computeBillHash({
      billId,
      version,
      customerName: customer.name,
      items: totals.items,
      grandTotalPaise: totals.grandTotalPaise,
      createdAt,
    });

    const status = deriveLedgerStatus(
      totals.grandTotalPaise,
      totals.paidPaise,
      totals.balanceDuePaise,
      { approvedAt: input.approvedAt || null }
    );

    const customerLang = input.preferredLang || customer.preferredLang || "hi";
    const sourceLang = input.sourceLang || (customerLang === "en" ? "en-IN" : "hi-IN");
    const detectedLang = input.detectedLang || customerLang;
    const langSource =
      input.langSource ||
      (input.langOverridden || customer.preferredLangExplicit ? "saved" : "detected");

    db.prepare(
      `INSERT OR REPLACE INTO bills
        (id, bill_number, business_id, customer_id, version, parent_bill_id, superseded_by_bill_id,
         doc_type, source_lang, detected_lang, customer_lang, lang_source, items_json,
         subtotal_paise, gst_paise, grand_total_paise, advance_paise,
         paid_paise, balance_due_paise, gst_enabled, advance_pct,
         status, sha256_hash, short_seal, hash_version,
         approved_at, approved_by, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      billId,
      billNumber,
      businessId,
      customer.id,
      version,
      parentBillId,
      docType,
      sourceLang,
      detectedLang,
      customerLang,
      langSource,
      JSON.stringify(totals.items),
      totals.subtotalPaise,
      totals.gstPaise,
      totals.grandTotalPaise,
      totals.advancePaise,
      totals.paidPaise,
      totals.balanceDuePaise,
      gstEnabled ? 1 : 0,
      advancePct,
      status,
      fullHash,
      shortSeal,
      hashVersion,
      input.approvedAt || null,
      input.approvedBy || null,
      expiresAt,
      createdAt
    );

    if (parentBillId) {
      db.prepare(
        `UPDATE bills
         SET status = 'SUPERSEDED', superseded_by_bill_id = ?
         WHERE id = ? AND status NOT IN ('SUPERSEDED', 'VOIDED', 'INTEGRITY_FAILED')`
      ).run(billId, parentBillId);

      if (carriedPaidPaise > 0) {
        db.prepare(
          `INSERT OR IGNORE INTO payments (id, bill_id, amount_paise, mode, reference, simulated, paid_at)
           VALUES (?, ?, ?, 'Carried Forward (v1)', ?, 0, ?)`
        ).run(
          makeEntityId("pay"),
          billId,
          carriedPaidPaise,
          `CARRY_${parentBillId}_${billId}`,
          createdAt
        );
      }
    }

    return getBillRowById(billId, db)!;
  });
}

export function getBillRowById(
  billId: string,
  db: DatabaseSync = getDb()
): LedgerBillRow | null {
  const row = db
    .prepare(
      `SELECT b.*, c.name AS customer_name, c.phone AS customer_phone, c.preferred_lang AS customer_lang, c.lang_overridden AS customer_lang_explicit
       FROM bills b
       LEFT JOIN customers c ON c.id = b.customer_id
       WHERE b.id = ? LIMIT 1`
    )
    .get(billId);
  return row ? rowToBill(row) : null;
}

export function listBillsFromLedger(
  filters: { customerQuery?: string; customerId?: string; status?: string } = {},
  db: DatabaseSync = getDb()
): {
  bills: LedgerBillRow[];
  customers: Array<{
    customerId: string;
    customerName: string;
    phone: string | null;
    preferredLang: string;
    preferredLangExplicit: boolean;
    billCount: number;
    totalBilledPaise: number;
    totalPaidPaise: number;
    runningBalancePaise: number;
  }>;
} {
  const clauses: string[] = [];
  const params: unknown[] = [];

  if (filters.customerId) {
    clauses.push("b.customer_id = ?");
    params.push(filters.customerId);
  }
  if (filters.customerQuery) {
    clauses.push("LOWER(c.name) LIKE LOWER(?)");
    params.push(`%${filters.customerQuery.trim()}%`);
  }
  if (filters.status) {
    clauses.push("UPPER(b.status) = UPPER(?)");
    params.push(filters.status.trim());
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  const rows = db
    .prepare(
      `SELECT b.*, c.name AS customer_name, c.phone AS customer_phone, c.preferred_lang AS customer_lang, c.lang_overridden AS customer_lang_explicit
       FROM bills b
       LEFT JOIN customers c ON c.id = b.customer_id
       ${where}
       ORDER BY b.created_at DESC`
    )
    .all(...params);

  const bills = rows.map(rowToBill);
  const customerMap = new Map<
    string,
    {
      customerId: string;
      customerName: string;
      phone: string | null;
      preferredLang: string;
      preferredLangExplicit: boolean;
      billCount: number;
      totalBilledPaise: number;
      totalPaidPaise: number;
      runningBalancePaise: number;
    }
  >();

  for (const bill of bills) {
    const existing = customerMap.get(bill.customerId) || {
      customerId: bill.customerId,
      customerName: bill.customerName,
      phone: bill.customerPhone,
      preferredLang: bill.customerLang || "hi",
      preferredLangExplicit: Boolean(bill.customerLangExplicit),
      billCount: 0,
      totalBilledPaise: 0,
      totalPaidPaise: 0,
      runningBalancePaise: 0,
    };
    existing.billCount += 1;
    if (bill.status !== "SUPERSEDED" && bill.status !== "VOIDED") {
      existing.totalBilledPaise += bill.grandTotalPaise;
      existing.totalPaidPaise += bill.paidPaise;
      existing.runningBalancePaise += bill.balanceDuePaise;
    }
    customerMap.set(bill.customerId, existing);
  }

  return {
    bills,
    customers: Array.from(customerMap.values()),
  };
}

export function computeRevisionDiff(
  previous: LedgerBillRow,
  current: LedgerBillRow
): RevisionDiff {
  const prevByName = new Map<string, BillItem>();
  for (const item of previous.items) {
    prevByName.set(item.name.toLowerCase(), item);
  }
  const currByName = new Map<string, BillItem>();
  for (const item of current.items) {
    currByName.set(item.name.toLowerCase(), item);
  }

  const changes: RevisionItemChange[] = [];

  for (const item of current.items) {
    const key = item.name.toLowerCase();
    const prev = prevByName.get(key);
    const currSubPaise =
      typeof item.subtotalPaise === "number" ? item.subtotalPaise : toPaise(item.subtotal);
    const currRatePaise =
      typeof item.ratePaise === "number" ? item.ratePaise : toPaise(item.rate);

    if (!prev) {
      changes.push({
        name: item.name,
        changeType: "added",
        currentQty: item.qty,
        currentRatePaise: currRatePaise,
        currentSubtotalPaise: currSubPaise,
      });
    } else {
      const prevSubPaise =
        typeof prev.subtotalPaise === "number" ? prev.subtotalPaise : toPaise(prev.subtotal);
      const prevRatePaise =
        typeof prev.ratePaise === "number" ? prev.ratePaise : toPaise(prev.rate);
      if (prev.qty !== item.qty || prevRatePaise !== currRatePaise || prevSubPaise !== currSubPaise) {
        changes.push({
          name: item.name,
          changeType: "modified",
          previousQty: prev.qty,
          currentQty: item.qty,
          previousRatePaise: prevRatePaise,
          currentRatePaise: currRatePaise,
          previousSubtotalPaise: prevSubPaise,
          currentSubtotalPaise: currSubPaise,
        });
      }
    }
  }

  for (const prev of previous.items) {
    if (!currByName.has(prev.name.toLowerCase())) {
      const prevSubPaise =
        typeof prev.subtotalPaise === "number" ? prev.subtotalPaise : toPaise(prev.subtotal);
      changes.push({
        name: prev.name,
        changeType: "removed",
        previousQty: prev.qty,
        previousSubtotalPaise: prevSubPaise,
      });
    }
  }

  return {
    previousBillId: previous.id,
    previousVersion: previous.version,
    currentVersion: current.version,
    previousTotalPaise: previous.grandTotalPaise,
    currentTotalPaise: current.grandTotalPaise,
    deltaPaise: current.grandTotalPaise - previous.grandTotalPaise,
    changes,
  };
}

export function listPaymentsForBill(
  billId: string,
  db: DatabaseSync = getDb()
): PaymentRecord[] {
  const rows = db
    .prepare("SELECT * FROM payments WHERE bill_id = ? ORDER BY paid_at DESC")
    .all(billId);
  return rows.map((r) => ({
    id: String(r.id),
    billId: String(r.bill_id),
    amountPaise: Number(r.amount_paise || 0),
    mode: String(r.mode || "UPI"),
    reference: r.reference ? String(r.reference) : null,
    simulated: Number(r.simulated || 0) === 1,
    paidAt: String(r.paid_at),
  }));
}

export function getBillDetailFromLedger(
  billId: string,
  db: DatabaseSync = getDb()
): {
  bill: LedgerBillRow;
  payments: PaymentRecord[];
  revisionDiff: RevisionDiff | null;
  integrityValid: boolean;
} | null {
  const bill = getBillRowById(billId, db);
  if (!bill) return null;

  const integrity = verifyBillIntegrity({
    billId: bill.id,
    version: bill.version,
    customerName: bill.customerName,
    items: bill.items,
    grandTotalPaise: bill.grandTotalPaise,
    createdAt: bill.createdAt,
    sha256Hash: bill.sha256Hash,
    hashVersion: bill.hashVersion,
  });

  const checkedBill: LedgerBillRow = integrity.valid
    ? bill
    : { ...bill, status: "INTEGRITY_FAILED" };

  const payments = listPaymentsForBill(billId, db);
  let revisionDiff: RevisionDiff | null = null;
  if (bill.parentBillId) {
    const parent = getBillRowById(bill.parentBillId, db);
    if (parent) {
      revisionDiff = computeRevisionDiff(parent, checkedBill);
    }
  }

  return {
    bill: checkedBill,
    payments,
    revisionDiff,
    integrityValid: integrity.valid,
  };
}

export function updateBillItemsInLedger(
  billId: string,
  updates: {
    items: BillItem[];
    gstEnabled?: boolean;
    advancePct?: number;
    docType?: DocType;
  },
  db: DatabaseSync = getDb()
): LedgerBillRow | null {
  const existing = getBillRowById(billId, db);
  if (!existing) return null;

  if (
    existing.status === "SUPERSEDED" ||
    existing.status === "VOIDED" ||
    existing.status === "INTEGRITY_FAILED"
  ) {
    throw new LedgerConflictError(
      "BILL_STATE_CONFLICT",
      `Cannot modify items on a ${existing.status} bill.`
    );
  }

  const gstEnabled =
    typeof updates.gstEnabled === "boolean"
      ? updates.gstEnabled
      : existing.gstPaise > 0;
  const advancePct =
    typeof updates.advancePct === "number"
      ? updates.advancePct
      : existing.grandTotalPaise > 0
        ? Math.round((existing.advancePaise * 100) / existing.grandTotalPaise)
        : 0;

  const reconciled = reconcileItemRates(updates.items, db);
  const totals = calculateBillTotals(reconciled, {
    gstEnabled,
    advancePercent: advancePct,
    paidPaise: existing.paidPaise,
  });

  const { fullHash, shortSeal } = computeBillHash({
    billId: existing.id,
    version: existing.version,
    customerName: existing.customerName,
    items: totals.items,
    grandTotalPaise: totals.grandTotalPaise,
    createdAt: existing.createdAt,
  });

  const status = deriveLedgerStatus(
    totals.grandTotalPaise,
    totals.paidPaise,
    totals.balanceDuePaise,
    { approvedAt: existing.approvedAt, disputedAt: existing.disputedAt }
  );

  db.prepare(
    `UPDATE bills
     SET doc_type = ?, items_json = ?, subtotal_paise = ?, gst_paise = ?,
         grand_total_paise = ?, advance_paise = ?, gst_enabled = ?, advance_pct = ?,
         paid_paise = ?, balance_due_paise = ?, status = ?, sha256_hash = ?, short_seal = ?
     WHERE id = ?`
  ).run(
    updates.docType || existing.docType,
    JSON.stringify(totals.items),
    totals.subtotalPaise,
    totals.gstPaise,
    totals.grandTotalPaise,
    totals.advancePaise,
    gstEnabled ? 1 : 0,
    advancePct,
    totals.paidPaise,
    totals.balanceDuePaise,
    status,
    fullHash,
    shortSeal,
    billId
  );

  return getBillRowById(billId, db);
}

export function recordPaymentForBill(
  billId: string,
  input: {
    amountPaise: number;
    mode?: string;
    reference?: string | null;
    simulated?: boolean;
  },
  db: DatabaseSync = getDb()
): {
  bill: LedgerBillRow;
  payment: PaymentRecord;
  duplicate: boolean;
  idempotent: boolean;
} | null {
  return withImmediateTransaction(db, () => {
    const existing = getBillRowById(billId, db);
    if (!existing) return null;

    if (
      existing.status === "SUPERSEDED" ||
      existing.status === "VOIDED" ||
      existing.status === "INTEGRITY_FAILED"
    ) {
      throw new LedgerConflictError(
        "BILL_STATE_CONFLICT",
        `Payments are blocked on ${existing.status} bills.`,
        { status: existing.status, supersededByBillId: existing.supersededByBillId }
      );
    }

    const integrity = verifyBillIntegrity({
      billId: existing.id,
      version: existing.version,
      customerName: existing.customerName,
      items: existing.items,
      grandTotalPaise: existing.grandTotalPaise,
      createdAt: existing.createdAt,
      sha256Hash: existing.sha256Hash,
      hashVersion: existing.hashVersion,
    });
    if (!integrity.valid) {
      throw new LedgerConflictError(
        "INTEGRITY_FAILED",
        "Bill SHA-256 integrity verification failed; payment rejected."
      );
    }

    const amountPaise = Math.max(0, Math.round(input.amountPaise));
    if (amountPaise <= 0) {
      throw new Error("Payment amount must be positive.");
    }

    const cleanRef = input.reference?.trim() || null;
    if (cleanRef) {
      const existingByRef = db
        .prepare("SELECT * FROM payments WHERE reference = ? LIMIT 1")
        .get(cleanRef);
      if (existingByRef) {
        if (String(existingByRef.bill_id) !== billId) {
          throw new LedgerConflictError(
            "PAYMENT_REFERENCE_CONFLICT",
            `Payment reference ${cleanRef} is already claimed by another bill.`
          );
        }
        return {
          bill: existing,
          payment: {
            id: String(existingByRef.id),
            billId,
            amountPaise: Number(existingByRef.amount_paise),
            mode: String(existingByRef.mode),
            reference: existingByRef.reference
              ? String(existingByRef.reference)
              : null,
            simulated: Number(existingByRef.simulated || 0) === 1,
            paidAt: String(existingByRef.paid_at),
          },
          duplicate: true,
          idempotent: true,
        };
      }
    }

    // Overpayment guard inside BEGIN IMMEDIATE lock
    if (existing.paidPaise + amountPaise > existing.grandTotalPaise) {
      throw new LedgerConflictError(
        "OVERPAYMENT_REJECTED",
        `Payment of ${formatINRFromPaise(amountPaise)} exceeds remaining balance ${formatINRFromPaise(existing.balanceDuePaise)}.`,
        { balanceDuePaise: existing.balanceDuePaise }
      );
    }

    const payId = makeEntityId("pay");
    const paidAt = new Date().toISOString();
    const payMode = (input.mode || "UPI").trim() || "UPI";

    db.prepare(
      `INSERT INTO payments (id, bill_id, amount_paise, mode, reference, simulated, paid_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      payId,
      billId,
      amountPaise,
      payMode,
      cleanRef,
      input.simulated ? 1 : 0,
      paidAt
    );

    const sumRow = db
      .prepare(
        "SELECT COALESCE(SUM(amount_paise), 0) AS total_paid FROM payments WHERE bill_id = ?"
      )
      .get(billId) as { total_paid?: number };
    const totalPaidPaise = Math.max(
      existing.paidPaise + amountPaise,
      Number(sumRow?.total_paid || 0)
    );

    const totals = calculateBillTotals(existing.items, {
      gstEnabled: existing.gstEnabled,
      advancePercent: existing.advancePct,
      paidPaise: totalPaidPaise,
    });

    const status = deriveLedgerStatus(
      totals.grandTotalPaise,
      totals.paidPaise,
      totals.balanceDuePaise,
      { approvedAt: existing.approvedAt, disputedAt: existing.disputedAt }
    );

    db.prepare(
      `UPDATE bills
       SET paid_paise = ?, balance_due_paise = ?, status = ?
       WHERE id = ?`
    ).run(totals.paidPaise, totals.balanceDuePaise, status, billId);

    logPilotEvent(
      {
        eventType: "payment_received",
        language: existing.customerLang,
        billId,
        customerId: existing.customerId,
        simulated: Boolean(input.simulated),
      },
      db
    );

    const updatedBill = getBillRowById(billId, db)!;
    return {
      bill: updatedBill,
      payment: {
        id: payId,
        billId,
        amountPaise,
        mode: payMode,
        reference: cleanRef,
        simulated: Boolean(input.simulated),
        paidAt,
      },
      duplicate: false,
      idempotent: false,
    };
  });
}

export function approveBillWithSeal(
  billId: string,
  approvedBy: string,
  db: DatabaseSync = getDb()
): {
  bill: LedgerBillRow;
  integrityValid: boolean;
  revisionDiff: RevisionDiff | null;
} | null {
  const existing = getBillRowById(billId, db);
  if (!existing) return null;

  if (
    existing.status === "SUPERSEDED" ||
    existing.status === "VOIDED" ||
    existing.status === "DISPUTED"
  ) {
    throw new LedgerConflictError(
      "BILL_STATE_CONFLICT",
      `Cannot approve a ${existing.status} bill.`,
      { status: existing.status, supersededByBillId: existing.supersededByBillId }
    );
  }

  const integrity = verifyBillIntegrity({
    billId: existing.id,
    version: existing.version,
    customerName: existing.customerName,
    items: existing.items,
    grandTotalPaise: existing.grandTotalPaise,
    createdAt: existing.createdAt,
    sha256Hash: existing.sha256Hash,
    hashVersion: existing.hashVersion,
  });

  if (!integrity.valid) {
    return {
      bill: { ...existing, status: "INTEGRITY_FAILED" },
      integrityValid: false,
      revisionDiff: null,
    };
  }

  const approvedAt = new Date().toISOString();
  const cleanApprover = approvedBy.trim() || existing.customerName;
  const nextStatus =
    existing.status === "PENDING" ? "SCOPE_APPROVED" : existing.status;

  db.prepare(
    `UPDATE bills
     SET approved_at = ?, approved_by = ?, status = ?
     WHERE id = ?`
  ).run(approvedAt, cleanApprover, nextStatus, billId);

  logPilotEvent(
    {
      eventType: "scope_approved",
      language: existing.customerLang,
      billId,
      customerId: existing.customerId,
      simulated: false,
    },
    db
  );

  const detail = getBillDetailFromLedger(billId, db)!;
  return {
    bill: detail.bill,
    integrityValid: true,
    revisionDiff: detail.revisionDiff,
  };
}

export function disputeBillInLedger(
  billId: string,
  reason: string,
  db: DatabaseSync = getDb()
): LedgerBillRow | null {
  const existing = getBillRowById(billId, db);
  if (!existing) return null;

  if (
    existing.status === "SUPERSEDED" ||
    existing.status === "VOIDED" ||
    existing.status === "INTEGRITY_FAILED" ||
    existing.status === "PAID"
  ) {
    throw new LedgerConflictError(
      "BILL_STATE_CONFLICT",
      `Cannot flag scope dispute on a ${existing.status} bill.`
    );
  }

  const cleanReason =
    String(reason || "").trim() || "Customer flagged scope/rate question";
  const disputedAt = new Date().toISOString();

  db.prepare(
    `UPDATE bills
     SET status = 'DISPUTED', disputed_at = ?, dispute_reason = ?
     WHERE id = ?`
  ).run(disputedAt, cleanReason, billId);

  logPilotEvent(
    {
      eventType: "bill_disputed",
      language: existing.customerLang,
      billId,
      customerId: existing.customerId,
      simulated: false,
    },
    db
  );

  return getBillRowById(billId, db);
}

export function syncLegacyBillsToLedger(
  legacyBills: Bill[],
  db: DatabaseSync = getDb()
): { syncedCount: number; skippedCount: number; billIds: string[] } {
  let syncedCount = 0;
  let skippedCount = 0;
  const billIds: string[] = [];

  for (const legacy of legacyBills) {
    if (!legacy || !legacy.id) continue;
    const exists = db
      .prepare("SELECT id FROM bills WHERE id = ? LIMIT 1")
      .get(legacy.id);
    if (exists) {
      skippedCount += 1;
      continue;
    }

    const paidPaise =
      legacy.status === "Paid"
        ? toPaise(legacy.grandTotal)
        : Number(legacy.paidPaise || 0);

    const created = createBillInLedger(
      {
        id: legacy.id,
        billNumber: legacy.billNumber,
        customerName: legacy.customerName || "Walk-in Customer",
        preferredLang:
          legacy.customerLang || (legacy.language === "hi-IN" ? "hi" : "en"),
        langOverridden: Boolean(legacy.langOverridden),
        docType: legacy.docType,
        items: legacy.items || [],
        gstEnabled: legacy.gstEnabled,
        advancePct: legacy.advancePct,
        paidPaise,
        version: legacy.version || 1,
        parentBillId: legacy.parentBillId || null,
        reconcileRates: false,
        allowTbdDraft: true,
        createdAt: legacy.createdAt,
        approvedAt: legacy.approvedAt || null,
        approvedBy: legacy.approvedBy || null,
      },
      db
    );
    syncedCount += 1;
    billIds.push(created.id);
  }

  return { syncedCount, skippedCount, billIds };
}

/**
 * Hydrates a bill snapshot into this server instance's SQLite ledger ONLY if
 * the bill ID is not yet present (enabling stateless/multi-instance hosts such as Vercel /tmp).
 * Rejects tampered payloads whose canonical SHA-256 hash does not match `snapshot.sha256Hash`.
 */
export function ensureBillSnapshotInLedger(
  snapshot?: Bill | null,
  db: DatabaseSync = getDb()
): LedgerBillRow | null {
  if (!snapshot || !snapshot.id) return null;
  const existing = getBillRowById(snapshot.id, db);
  if (existing) return existing;

  if (snapshot.sha256Hash && snapshot.sha256Hash.trim()) {
    const totals = calculateBillTotals(snapshot.items || [], {
      gstEnabled: Boolean(snapshot.gstEnabled),
      advancePercent: Number(snapshot.advancePct || 0),
      paidPaise: Number(snapshot.paidPaise || 0),
    });
    const check = verifyBillIntegrity({
      billId: snapshot.id,
      version: snapshot.version || 1,
      customerName: snapshot.customerName || "Walk-in Customer",
      items: totals.items,
      grandTotalPaise: totals.grandTotalPaise,
      createdAt: snapshot.createdAt,
      sha256Hash: snapshot.sha256Hash,
    });
    if (!check.valid) {
      throw new LedgerConflictError(
        "INTEGRITY_FAILED",
        "Bill integrity check failed: SHA-256 scope seal does not match snapshot payload.",
        {
          billId: snapshot.id,
          expectedHash: check.expectedHash,
          actualHash: snapshot.sha256Hash,
        }
      );
    }
  }

  syncLegacyBillsToLedger([snapshot], db);
  return getBillRowById(snapshot.id, db);
}

export function buildMorningBriefing(
  lang = "hi-en",
  db: DatabaseSync = getDb()
): {
  totalPendingPaise: number;
  totalPendingRupees: number;
  pendingBillCount: number;
  topOverdueCustomers: Array<{
    customerId: string;
    customerName: string;
    pendingBalancePaise: number;
    pendingBalanceRupees: number;
    billCount: number;
    oldestCreatedAt: string;
  }>;
  script: string;
  language: string;
} {
  const rows = db
    .prepare(
      `SELECT b.*, c.name AS customer_name, c.phone AS customer_phone, c.preferred_lang AS customer_lang
       FROM bills b
       LEFT JOIN customers c ON c.id = b.customer_id
       WHERE b.balance_due_paise > 0 AND b.status IN ('PENDING', 'SCOPE_APPROVED', 'PARTIAL', 'DISPUTED')
       ORDER BY b.created_at ASC`
    )
    .all();

  const bills = rows.map(rowToBill);
  let totalPendingPaise = 0;

  const byCustomer = new Map<
    string,
    {
      customerId: string;
      customerName: string;
      pendingBalancePaise: number;
      billCount: number;
      oldestCreatedAt: string;
    }
  >();

  for (const b of bills) {
    totalPendingPaise += b.balanceDuePaise;
    const entry = byCustomer.get(b.customerId) || {
      customerId: b.customerId,
      customerName: b.customerName,
      pendingBalancePaise: 0,
      billCount: 0,
      oldestCreatedAt: b.createdAt,
    };
    entry.pendingBalancePaise += b.balanceDuePaise;
    entry.billCount += 1;
    if (b.createdAt < entry.oldestCreatedAt) {
      entry.oldestCreatedAt = b.createdAt;
    }
    byCustomer.set(b.customerId, entry);
  }

  const topOverdueCustomers = Array.from(byCustomer.values())
    .sort((a, b) => b.pendingBalancePaise - a.pendingBalancePaise)
    .slice(0, 2)
    .map((c) => ({
      ...c,
      pendingBalanceRupees: fromPaise(c.pendingBalancePaise),
    }));

  const totalText = formatINRFromPaise(totalPendingPaise).replace("Rs. ", "");
  const c1 = topOverdueCustomers[0];
  const c2 = topOverdueCustomers[1];

  let script = "";
  const cleanLang = String(lang || "hi").trim().toLowerCase();
  const isMr = cleanLang.startsWith("mr");
  const isKn = cleanLang.startsWith("kn");
  const isTa = cleanLang.startsWith("ta");
  const isEn = cleanLang.startsWith("en");

  if (bills.length === 0) {
    script = isMr
      ? "Namaskar! Aaj kontahi udhaar baaki nahi aahe. Sarv hisaab clear aahe."
      : isKn
        ? "ನಮಸ್ಕಾರ! ಇಂದು ಯಾವುದೇ ಬಾಕಿ ಹಣ ಇಲ್ಲ. ಎಲ್ಲಾ ಲೆಕ್ಕಾಚಾರ ಪೂರ್ಣವಾಗಿದೆ."
        : isTa
          ? "வணக்கம்! இன்று எந்த பாக்கியும் இல்லை. அனைத்து கணக்குகளும் முடிந்துவிட்டன."
          : isEn
            ? "Good morning! You have zero pending udhaar today. All accounts are settled."
            : "Namaste! Aaj koi udhaar baaki nahi hai. Saara hisaab clear hai.";
  } else if (isMr) {
    const topPart = c1
      ? ` Sarvat jaasta baaki ${c1.customerName} (${formatINRFromPaise(c1.pendingBalancePaise)})${c2 ? ` aani ${c2.customerName} (${formatINRFromPaise(c2.pendingBalancePaise)})` : ""} kade aahe.`
      : "";
    script = `Namaskar! Aajcha hisaab: ${bills.length} billanmadhe ekun Rs. ${totalText} udhaar baaki aahe.${topPart} Reminder pathavnyasathi 'Remind' var tap kara.`;
  } else if (isKn) {
    const topPart = c1
      ? ` ಅತಿ ಹೆಚ್ಚು ಬಾಕಿ ${c1.customerName} (${formatINRFromPaise(c1.pendingBalancePaise)})${c2 ? ` ಮತ್ತು ${c2.customerName} (${formatINRFromPaise(c2.pendingBalancePaise)})` : ""} ಅವರಲ್ಲಿದೆ.`
      : "";
    script = `ನಮಸ್ಕಾರ! ಇಂದಿನ ಲೆಕ್ಕ: ${bills.length} ಬಿಲ್‌ಗಳಲ್ಲಿ ಒಟ್ಟು Rs. ${totalText} ಬಾಕಿ ಇದೆ.${topPart} ಜ್ಞಾಪನೆ ಕಳುಹಿಸಲು 'Remind' ಒತ್ತಿ.`;
  } else if (isTa) {
    const topPart = c1
      ? ` அதிக பாக்கி ${c1.customerName} (${formatINRFromPaise(c1.pendingBalancePaise)})${c2 ? ` மற்றும் ${c2.customerName} (${formatINRFromPaise(c2.pendingBalancePaise)})` : ""} இடமிருந்து வரவேண்டும்.`
      : "";
    script = `வணக்கம்! இன்றைய கணக்கு: ${bills.length} பில்களில் மொத்தம் Rs. ${totalText} பாக்கி உள்ளது.${topPart} நினைவூட்டல் அனுப்ப 'Remind' அழுத்தவும்.`;
  } else if (isEn) {
    const topPart = c1
      ? ` Highest pending: ${c1.customerName} (${formatINRFromPaise(c1.pendingBalancePaise)})${c2 ? ` and ${c2.customerName} (${formatINRFromPaise(c2.pendingBalancePaise)})` : ""}.`
      : "";
    script = `Morning briefing: Rs. ${totalText} pending across ${bills.length} bills.${topPart}`;
  } else {
    const topPart = c1
      ? ` Sabse zyada baaki ${c1.customerName} (${formatINRFromPaise(c1.pendingBalancePaise)})${c2 ? ` aur ${c2.customerName} (${formatINRFromPaise(c2.pendingBalancePaise)})` : ""} par hai.`
      : "";
    script = `Namaste! Aaj ka hisaab: ${bills.length} bills mein kul Rs. ${totalText} udhaar baaki hai.${topPart} Reminder bhejne ke liye bolo 'Remind bhejo'.`;
  }

  return {
    totalPendingPaise,
    totalPendingRupees: fromPaise(totalPendingPaise),
    pendingBillCount: bills.length,
    topOverdueCustomers,
    script,
    language: lang,
  };
}

export function logPilotEvent(
  input: {
    eventType: string;
    timeToBillMs?: number | null;
    language?: string | null;
    speakFixCount?: number;
    billId?: string | null;
    customerId?: string | null;
    simulated?: boolean;
  },
  db: DatabaseSync = getDb()
): PilotEventRecord {
  const id = makeEntityId("evt");
  const createdAt = new Date().toISOString();
  const timeToBillMs =
    typeof input.timeToBillMs === "number" && Number.isFinite(input.timeToBillMs)
      ? Math.round(input.timeToBillMs)
      : null;
  const speakFixCount = Math.max(0, Math.round(input.speakFixCount || 0));

  db.prepare(
    `INSERT INTO pilot_events (id, event_type, time_to_bill_ms, language, speak_fix_count, bill_id, customer_id, simulated, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.eventType,
    timeToBillMs,
    input.language || null,
    speakFixCount,
    input.billId || null,
    input.customerId || null,
    input.simulated ? 1 : 0,
    createdAt
  );

  return {
    id,
    eventType: input.eventType,
    timeToBillMs,
    language: input.language || null,
    speakFixCount,
    billId: input.billId || null,
    customerId: input.customerId || null,
    simulated: Boolean(input.simulated),
    createdAt,
  };
}

export function getPilotMetrics(db: DatabaseSync = getDb()): {
  totalBills: number;
  totalEvents: number;
  medianTimeToBillMs: number;
  speakFixRatePct: number;
  languageBreakdown: Record<string, number>;
  events: PilotEventRecord[];
} {
  const billRow = db.prepare("SELECT COUNT(*) AS cnt FROM bills").get() as {
    cnt?: number;
  };
  const eventRows = db
    .prepare("SELECT * FROM pilot_events ORDER BY created_at DESC LIMIT 200")
    .all();

  const events: PilotEventRecord[] = eventRows.map((r) => ({
    id: String(r.id),
    eventType: String(r.event_type),
    timeToBillMs:
      r.time_to_bill_ms === null || r.time_to_bill_ms === undefined
        ? null
        : Number(r.time_to_bill_ms),
    language: r.language ? String(r.language) : null,
    speakFixCount: Number(r.speak_fix_count || 0),
    simulated: Number(r.simulated || 0) === 1,
    createdAt: String(r.created_at),
  }));

  const timings = events
    .map((e) => e.timeToBillMs)
    .filter((v): v is number => typeof v === "number" && v > 0)
    .sort((a, b) => a - b);

  let medianTimeToBillMs = 0;
  if (timings.length > 0) {
    const mid = Math.floor(timings.length / 2);
    medianTimeToBillMs =
      timings.length % 2 === 0
        ? Math.round((timings[mid - 1] + timings[mid]) / 2)
        : timings[mid];
  }

  const eventsWithFix = events.filter(
    (e) => e.speakFixCount > 0 || e.eventType === "speak_fix"
  ).length;
  const speakFixRatePct =
    events.length > 0 ? Math.round((eventsWithFix * 100) / events.length) : 0;

  const languageBreakdown: Record<string, number> = {};
  for (const e of events) {
    const lang = e.language || "unknown";
    languageBreakdown[lang] = (languageBreakdown[lang] || 0) + 1;
  }

  return {
    totalBills: Number(billRow?.cnt || 0),
    totalEvents: events.length,
    medianTimeToBillMs,
    speakFixRatePct,
    languageBreakdown,
    events,
  };
}

export const MAX_OUTBOX_RETRIES = 5;

export function computeNextRetryIso(retryCount: number): string | null {
  if (retryCount >= MAX_OUTBOX_RETRIES) return null;
  const backoffSeconds = 30 * Math.pow(2, Math.max(0, retryCount));
  return new Date(Date.now() + backoffSeconds * 1000).toISOString();
}

export function logWhatsAppMessage(
  input: {
    wamid?: string | null;
    direction: "inbound" | "outbound";
    phone?: string | null;
    billId?: string | null;
    payload: Record<string, unknown>;
    deliveryStatus?: DeliveryStatus;
    retryCount?: number;
    nextRetryAt?: string | null;
  },
  db: DatabaseSync = getDb()
): { record: WhatsAppMessageRecord; duplicate: boolean } {
  if (input.wamid) {
    const existing = db
      .prepare("SELECT * FROM whatsapp_messages WHERE wamid = ? LIMIT 1")
      .get(input.wamid);
    if (existing) {
      let payload: Record<string, unknown> = {};
      try {
        payload = JSON.parse(String(existing.payload_json || "{}")) as Record<
          string,
          unknown
        >;
      } catch {
        payload = {};
      }
      return {
        record: {
          id: String(existing.id),
          wamid: existing.wamid ? String(existing.wamid) : null,
          direction: existing.direction === "outbound" ? "outbound" : "inbound",
          phone: existing.phone ? String(existing.phone) : null,
          billId: existing.bill_id ? String(existing.bill_id) : null,
          payload,
          deliveryStatus: (String(existing.delivery_status || "sent") as DeliveryStatus),
          retryCount: Number(existing.retry_count || 0),
          nextRetryAt: existing.next_retry_at ? String(existing.next_retry_at) : null,
          createdAt: String(existing.created_at),
        },
        duplicate: true,
      };
    }
  }

  const id = makeEntityId("wa");
  const createdAt = new Date().toISOString();
  const deliveryStatus: DeliveryStatus = input.deliveryStatus || "sent";
  const retryCount = Math.max(0, Math.round(input.retryCount || 0));
  const nextRetryAt = input.nextRetryAt || null;

  db.prepare(
    `INSERT INTO whatsapp_messages
      (id, wamid, direction, phone, bill_id, payload_json, delivery_status, retry_count, next_retry_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.wamid || null,
    input.direction,
    input.phone || null,
    input.billId || null,
    JSON.stringify(input.payload),
    deliveryStatus,
    retryCount,
    nextRetryAt,
    createdAt
  );

  return {
    record: {
      id,
      wamid: input.wamid || null,
      direction: input.direction,
      phone: input.phone || null,
      billId: input.billId || null,
      payload: input.payload,
      deliveryStatus,
      retryCount,
      nextRetryAt,
      createdAt,
    },
    duplicate: false,
  };
}

export function updateWhatsAppDeliveryStatus(
  messageId: string,
  deliveryStatus: DeliveryStatus,
  retryCount: number,
  nextRetryAt: string | null = null,
  db: DatabaseSync = getDb()
): void {
  db.prepare(
    `UPDATE whatsapp_messages
     SET delivery_status = ?, retry_count = ?, next_retry_at = ?
     WHERE id = ?`
  ).run(deliveryStatus, retryCount, nextRetryAt, messageId);
}

export function listWhatsAppMessages(
  limit = 50,
  db: DatabaseSync = getDb()
): WhatsAppMessageRecord[] {
  const safeLimit = Math.max(1, Math.min(200, Math.round(limit)));
  const rows = db
    .prepare(
      "SELECT * FROM whatsapp_messages ORDER BY created_at DESC LIMIT ?"
    )
    .all(safeLimit);

  return rows.map((r) => {
    let payload: Record<string, unknown> = {};
    try {
      payload = JSON.parse(String(r.payload_json || "{}")) as Record<
        string,
        unknown
      >;
    } catch {
      payload = {};
    }
    return {
      id: String(r.id),
      wamid: r.wamid ? String(r.wamid) : null,
      direction: r.direction === "outbound" ? "outbound" : "inbound",
      phone: r.phone ? String(r.phone) : null,
      billId: r.bill_id ? String(r.bill_id) : null,
      payload,
      deliveryStatus: (String(r.delivery_status || "sent") as DeliveryStatus),
      retryCount: Number(r.retry_count || 0),
      nextRetryAt: r.next_retry_at ? String(r.next_retry_at) : null,
      createdAt: String(r.created_at),
    };
  });
}

const DEFAULT_NUDGE_COOLDOWN_MS = 5 * 60 * 1000;

export function checkNudgeCooldown(
  billId: string,
  tone: string,
  cooldownMs = DEFAULT_NUDGE_COOLDOWN_MS,
  db: DatabaseSync = getDb()
): { cooldownActive: boolean; retryAfterSeconds: number } {
  const row = db
    .prepare(
      `SELECT created_at FROM nudges
       WHERE bill_id = ? AND LOWER(tone) = LOWER(?) AND delivery_status = 'sent'
       ORDER BY created_at DESC LIMIT 1`
    )
    .get(billId, tone) as { created_at?: string } | undefined;

  if (!row?.created_at) {
    return { cooldownActive: false, retryAfterSeconds: 0 };
  }

  const elapsed = Date.now() - Date.parse(row.created_at);
  if (Number.isFinite(elapsed) && elapsed < cooldownMs) {
    return {
      cooldownActive: true,
      retryAfterSeconds: Math.max(1, Math.ceil((cooldownMs - elapsed) / 1000)),
    };
  }
  return { cooldownActive: false, retryAfterSeconds: 0 };
}

export function recordNudgeInLedger(
  input: {
    billId: string;
    customerId: string;
    tone: string;
    targetLang: TargetLanguage;
    channel?: string;
    deliveryStatus?: DeliveryStatus;
    retryCount?: number;
    nextRetryAt?: string | null;
    sentAt?: string | null;
  },
  db: DatabaseSync = getDb()
): NudgeRecord {
  const id = makeEntityId("ndg");
  const createdAt = new Date().toISOString();
  const deliveryStatus: DeliveryStatus = input.deliveryStatus || "sent";
  const sentAt =
    input.sentAt !== undefined
      ? input.sentAt
      : deliveryStatus === "sent"
        ? createdAt
        : null;

  db.prepare(
    `INSERT INTO nudges
      (id, bill_id, customer_id, tone, target_lang, channel, delivery_status, retry_count, next_retry_at, sent_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.billId,
    input.customerId,
    input.tone,
    input.targetLang,
    input.channel || "whatsapp",
    deliveryStatus,
    Math.max(0, Math.round(input.retryCount || 0)),
    input.nextRetryAt || null,
    sentAt,
    createdAt
  );

  return {
    id,
    billId: input.billId,
    customerId: input.customerId,
    tone: input.tone,
    targetLang: input.targetLang,
    channel: input.channel || "whatsapp",
    deliveryStatus,
    retryCount: Math.max(0, Math.round(input.retryCount || 0)),
    nextRetryAt: input.nextRetryAt || null,
    sentAt,
    createdAt,
  };
}

export function getBusinessProfileFromLedger(
  db: DatabaseSync = getDb()
): BusinessProfileRecord {
  const row = db
    .prepare("SELECT * FROM business_profile WHERE id = 'default' LIMIT 1")
    .get() as Record<string, unknown> | undefined;

  if (!row) {
    return {
      id: "default",
      shopName: "Mahale Merchants",
      upiVpa: "mahalemerchants@upi",
      phone: null,
      defaultLang: "en",
      gstin: null,
      updatedAt: new Date().toISOString(),
    };
  }

  return {
    id: String(row.id),
    shopName: String(row.shop_name || "Mahale Merchants"),
    upiVpa: String(row.upi_vpa || "mahalemerchants@upi"),
    phone: row.phone ? String(row.phone) : null,
    defaultLang: (String(row.default_lang || "en") as TargetLanguage),
    gstin: row.gstin ? String(row.gstin) : null,
    updatedAt: String(row.updated_at || ""),
  };
}

export function upsertBusinessProfileInLedger(
  input: {
    shopName?: string;
    upiVpa?: string;
    phone?: string | null;
    defaultLang?: TargetLanguage;
    gstin?: string | null;
  },
  db: DatabaseSync = getDb()
): BusinessProfileRecord {
  const curr = getBusinessProfileFromLedger(db);
  const now = new Date().toISOString();
  const next: BusinessProfileRecord = {
    id: "default",
    shopName: input.shopName?.trim() || curr.shopName,
    upiVpa: input.upiVpa?.trim() || curr.upiVpa,
    phone: input.phone !== undefined ? input.phone : curr.phone,
    defaultLang: input.defaultLang || curr.defaultLang,
    gstin: input.gstin !== undefined ? input.gstin : curr.gstin,
    updatedAt: now,
  };

  db.prepare(
    `INSERT OR REPLACE INTO business_profile
      (id, shop_name, upi_vpa, phone, default_lang, gstin, updated_at)
     VALUES ('default', ?, ?, ?, ?, ?, ?)`
  ).run(
    next.shopName,
    next.upiVpa,
    next.phone,
    next.defaultLang,
    next.gstin,
    next.updatedAt
  );

  return next;
}

/**
 * Clears all bills, customers, payments, nudges, WhatsApp logs, and pilot events
 * while preserving the merchant's Business Profile and Rate Memory.
 */
export function clearBillsInLedger(db: DatabaseSync = getDb()): {
  cleared: true;
} {
  return withImmediateTransaction(db, () => {
    db.exec(`
      DELETE FROM payments;
      DELETE FROM nudges;
      DELETE FROM whatsapp_messages;
      DELETE FROM pilot_events;
      DELETE FROM bills;
      DELETE FROM customers;
    `);
    return { cleared: true };
  });
}
