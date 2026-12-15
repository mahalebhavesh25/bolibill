import type { DatabaseSync } from "node:sqlite";
import { DEFAULT_BUSINESS_ID, getDb } from "../db";
import {
  calculateBillTotals,
  computeBillHash,
  toPaise,
  verifyBillIntegrity,
} from "../integrity";
import { reconcileItemRates } from "../rateMemory";
import type {
  Bill,
  BillItem,
  CustomerLedgerSummary,
  DocType,
  LedgerBillRow,
  PaymentRecord,
  RevisionDiff,
  RevisionItemChange,
} from "../types";
import { logPilotEvent } from "./analytics";
import { findOrCreateCustomer } from "./customers";
import { LedgerConflictError } from "./errors";
import { listPaymentsForBill } from "./payments";
import {
  deriveLedgerStatus,
  makeEntityId,
  queryBillRowById,
  rowToBill,
  withImmediateTransaction,
} from "./tx";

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
    const existingRow = db
      .prepare("SELECT * FROM bills WHERE id = ? LIMIT 1")
      .get(billId);

    if (existingRow) {
      const existingStatus = String(existingRow.status || "PENDING");
      if (
        existingStatus === "SUPERSEDED" ||
        existingStatus === "VOIDED" ||
        existingStatus === "INTEGRITY_FAILED"
      ) {
        throw new LedgerConflictError(
          "BILL_STATE_CONFLICT",
          `Cannot overwrite a ${existingStatus} bill.`,
          {
            status: existingStatus,
            supersededByBillId: existingRow.superseded_by_bill_id
              ? String(existingRow.superseded_by_bill_id)
              : null,
          }
        );
      }
    }

    const billNumber =
      input.billNumber?.trim() ||
      (existingRow?.bill_number
        ? String(existingRow.bill_number)
        : `BB-${billId.slice(-4).toUpperCase()}`);
    const businessId =
      input.businessId?.trim() ||
      (existingRow?.business_id
        ? String(existingRow.business_id)
        : DEFAULT_BUSINESS_ID);
    const createdAt =
      (existingRow?.created_at ? String(existingRow.created_at) : null) ||
      input.createdAt ||
      new Date().toISOString();
    const docType: DocType = input.docType === "Invoice" ? "Invoice" : "Estimate";
    const expiresAt =
      docType === "Estimate"
        ? new Date(Date.parse(createdAt) + 7 * 86_400_000).toISOString()
        : null;

    let version = Number(input.version || (existingRow?.version ?? 1));
    const parentBillId =
      input.parentBillId !== undefined
        ? input.parentBillId || null
        : existingRow?.parent_bill_id
          ? String(existingRow.parent_bill_id)
          : null;
    let carriedPaidPaise = Math.max(
      0,
      Math.round(Number(input.paidPaise || 0)),
      existingRow ? Number(existingRow.paid_paise || 0) : 0
    );

    if (parentBillId) {
      const parentRow = db
        .prepare("SELECT * FROM bills WHERE id = ? LIMIT 1")
        .get(parentBillId);

      if (parentRow) {
        const parentStatus = String(parentRow.status || "PENDING");
        const isExistingChildOfParent =
          Boolean(existingRow) &&
          String(parentRow.superseded_by_bill_id || "") === billId;
        if (
          !isExistingChildOfParent &&
          (parentStatus === "SUPERSEDED" ||
            parentStatus === "VOIDED" ||
            parentStatus === "INTEGRITY_FAILED")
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
    const advancePct = Math.max(
      0,
      Math.min(100, Math.round(Number(input.advancePct || 0)))
    );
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

    const approvedAt =
      input.approvedAt !== undefined
        ? input.approvedAt || null
        : existingRow?.approved_at
          ? String(existingRow.approved_at)
          : null;
    const approvedBy =
      input.approvedBy !== undefined
        ? input.approvedBy || null
        : existingRow?.approved_by
          ? String(existingRow.approved_by)
          : null;
    const disputedAt = existingRow?.disputed_at
      ? String(existingRow.disputed_at)
      : null;

    const status = deriveLedgerStatus(
      totals.grandTotalPaise,
      totals.paidPaise,
      totals.balanceDuePaise,
      { approvedAt, disputedAt }
    );

    const customerLang = input.preferredLang || customer.preferredLang || "hi";
    const sourceLang =
      input.sourceLang || (customerLang === "en" ? "en-IN" : "hi-IN");
    const detectedLang = input.detectedLang || customerLang;
    const langSource =
      input.langSource ||
      (input.langOverridden || customer.preferredLangExplicit
        ? "saved"
        : "detected");

    if (existingRow) {
      // Safe targeted update preserving superseded_by_bill_id, disputed_at, dispute_reason, and created_at
      db.prepare(
        `UPDATE bills
         SET bill_number = ?, business_id = ?, customer_id = ?, version = ?, parent_bill_id = ?,
             doc_type = ?, source_lang = ?, detected_lang = ?, customer_lang = ?, lang_source = ?,
             items_json = ?, subtotal_paise = ?, gst_paise = ?, grand_total_paise = ?, advance_paise = ?,
             paid_paise = ?, balance_due_paise = ?, gst_enabled = ?, advance_pct = ?,
             status = ?, sha256_hash = ?, short_seal = ?, hash_version = ?,
             approved_at = ?, approved_by = ?, expires_at = ?
         WHERE id = ?`
      ).run(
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
        approvedAt,
        approvedBy,
        expiresAt,
        billId
      );
    } else {
      db.prepare(
        `INSERT INTO bills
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
        approvedAt,
        approvedBy,
        expiresAt,
        createdAt
      );
    }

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

    return queryBillRowById(billId, db)!;
  });
}

export function getBillRowById(
  billId: string,
  db: DatabaseSync = getDb()
): LedgerBillRow | null {
  return queryBillRowById(billId, db);
}

export function listBillsFromLedger(
  filters: { customerQuery?: string; customerId?: string; status?: string } = {},
  db: DatabaseSync = getDb()
): {
  bills: LedgerBillRow[];
  customers: CustomerLedgerSummary[];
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
  const customerMap = new Map<string, CustomerLedgerSummary>();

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
      typeof item.subtotalPaise === "number"
        ? item.subtotalPaise
        : toPaise(item.subtotal);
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
        typeof prev.subtotalPaise === "number"
          ? prev.subtotalPaise
          : toPaise(prev.subtotal);
      const prevRatePaise =
        typeof prev.ratePaise === "number" ? prev.ratePaise : toPaise(prev.rate);
      if (
        prev.qty !== item.qty ||
        prevRatePaise !== currRatePaise ||
        prevSubPaise !== currSubPaise
      ) {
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
        typeof prev.subtotalPaise === "number"
          ? prev.subtotalPaise
          : toPaise(prev.subtotal);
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

export function getBillDetailFromLedger(
  billId: string,
  db: DatabaseSync = getDb()
): {
  bill: LedgerBillRow;
  payments: PaymentRecord[];
  revisionDiff: RevisionDiff | null;
  integrityValid: boolean;
} | null {
  const bill = queryBillRowById(billId, db);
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
    const parent = queryBillRowById(bill.parentBillId, db);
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
  return withImmediateTransaction(db, () => {
    const existing = queryBillRowById(billId, db);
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
        : existing.gstEnabled;
    const advancePct =
      typeof updates.advancePct === "number" && Number.isFinite(updates.advancePct)
        ? Math.max(0, Math.min(100, Math.round(updates.advancePct)))
        : existing.advancePct;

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

    return queryBillRowById(billId, db);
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
  return withImmediateTransaction(db, () => {
    const existing = queryBillRowById(billId, db);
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
  });
}

export function disputeBillInLedger(
  billId: string,
  reason: string,
  db: DatabaseSync = getDb()
): LedgerBillRow | null {
  return withImmediateTransaction(db, () => {
    const existing = queryBillRowById(billId, db);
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

    return queryBillRowById(billId, db);
  });
}

export function syncLegacyBillsToLedger(
  legacyBills: Bill[],
  db: DatabaseSync = getDb()
): { syncedCount: number; skippedCount: number; billIds: string[] } {
  return withImmediateTransaction(db, () => {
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
  });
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

  return withImmediateTransaction(db, () => {
    const existing = queryBillRowById(snapshot.id, db);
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
    return queryBillRowById(snapshot.id, db);
  });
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
