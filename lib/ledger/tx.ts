import crypto from "crypto";
import type { DatabaseSync } from "node:sqlite";
import { CURRENT_HASH_VERSION } from "../integrity";
import type {
  BillItem,
  CustomerRecord,
  DeliveryStatus,
  LedgerBillRow,
  LedgerBillStatus,
  TargetLanguage,
} from "../types";

const activeTxDbs = new WeakSet<DatabaseSync>();

const VALID_TARGET_LANGS = new Set<TargetLanguage>(["en", "hi", "mr", "kn", "ta"]);
const VALID_DELIVERY_STATUSES = new Set<DeliveryStatus>([
  "pending",
  "sending",
  "sent",
  "failed",
]);
const VALID_LEDGER_STATUSES = new Set<LedgerBillStatus>([
  "PENDING",
  "SCOPE_APPROVED",
  "PARTIAL",
  "PAID",
  "SUPERSEDED",
  "DISPUTED",
  "VOIDED",
  "INTEGRITY_FAILED",
]);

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

export function normalizePhoneDigits(rawPhone?: string | null): string | null {
  if (!rawPhone) return null;
  const digits = String(rawPhone).replace(/\D/g, "");
  if (digits.length === 10) return digits;
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1);
  return digits.length >= 7 ? digits : null;
}

export function makeEntityId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`;
}

export function normalizeLedgerLang(
  raw?: unknown,
  fallback: TargetLanguage = "hi"
): TargetLanguage {
  const candidate = String(raw || "")
    .trim()
    .toLowerCase()
    .split("-")[0] as TargetLanguage;
  return VALID_TARGET_LANGS.has(candidate) ? candidate : fallback;
}

export function normalizeDeliveryStatus(raw?: unknown): DeliveryStatus {
  const candidate = String(raw || "sent").trim().toLowerCase() as DeliveryStatus;
  return VALID_DELIVERY_STATUSES.has(candidate) ? candidate : "sent";
}

export function normalizeLedgerStatus(raw?: unknown): LedgerBillStatus {
  const candidate = String(raw || "PENDING").trim().toUpperCase() as LedgerBillStatus;
  return VALID_LEDGER_STATUSES.has(candidate) ? candidate : "PENDING";
}

export function isUniqueConstraintError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const msg = err.message.toUpperCase();
  return msg.includes("UNIQUE") || msg.includes("SQLITE_CONSTRAINT");
}

export function deriveLedgerStatus(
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

export function rowToCustomer(row: Record<string, unknown>): CustomerRecord {
  return {
    id: String(row.id),
    name: String(row.name),
    phone: row.phone ? String(row.phone) : null,
    phoneNormalized: row.phone_normalized ? String(row.phone_normalized) : null,
    preferredLang: normalizeLedgerLang(row.preferred_lang, "hi"),
    preferredLangExplicit: Number(row.lang_overridden || 0) === 1,
    createdAt: String(row.created_at),
  };
}

export function rowToBill(row: Record<string, unknown>): LedgerBillRow {
  let parsedItems: BillItem[] = [];
  try {
    const rawParsed: unknown = JSON.parse(String(row.items_json || "[]"));
    parsedItems = Array.isArray(rawParsed) ? (rawParsed as BillItem[]) : [];
  } catch {
    parsedItems = [];
  }

  const id = String(row.id);
  const sha = String(row.sha256_hash || "");
  const grandTotalPaise = Number(row.grand_total_paise || 0);
  const gstPaise = Number(row.gst_paise || 0);
  const advancePaise = Number(row.advance_paise || 0);
  const storedAdvancePct =
    row.advance_pct !== undefined && row.advance_pct !== null
      ? Number(row.advance_pct)
      : NaN;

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
      Number.isFinite(storedAdvancePct) && storedAdvancePct > 0
        ? storedAdvancePct
        : grandTotalPaise > 0
          ? Math.round((advancePaise * 100) / grandTotalPaise)
          : 0,
    status: normalizeLedgerStatus(row.status),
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

export function queryBillRowById(
  billId: string,
  db: DatabaseSync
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

export function safeJsonObject(raw: unknown): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(String(raw || "{}"));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return {};
  } catch {
    return {};
  }
}
