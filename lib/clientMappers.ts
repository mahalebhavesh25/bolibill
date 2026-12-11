import { calculateBillTotals, fromPaise, toPaise } from "./paise";
import type { LedgerBillRow } from "./ledgerService";
import { normalizeTargetLanguage } from "./translateBridge";
import type { Bill, LedgerBillStatus, TargetLanguage } from "./types";

/**
 * Converts a SQLite `LedgerBillRow` into a client-side `Bill` object
 * preserving deterministic integer-paise totals and cryptographic seal metadata.
 */
export function ledgerRowToClientBill(row: LedgerBillRow): Bill {
  return {
    id: row.id,
    billNumber: row.billNumber || row.id.slice(-6).toUpperCase(),
    customerId: row.customerId,
    customerName: row.customerName,
    docType: row.docType,
    language:
      row.sourceLang === "en-IN" || row.customerLang === "en"
        ? "en-IN"
        : "hi-IN",
    sourceLang: row.sourceLang || "hi-IN",
    customerLang: normalizeTargetLanguage(row.customerLang || "hi"),
    detectedLang: (row.detectedLang || undefined) as
      | TargetLanguage
      | undefined,
    langSource:
      row.langSource === "saved" ||
      row.langSource === "detected" ||
      row.langSource === "manual" ||
      row.langSource === "default"
        ? row.langSource
        : row.customerLangExplicit
          ? "saved"
          : "detected",
    langOverridden: Boolean(row.customerLangExplicit),
    items: row.items.map((item) => {
      const ratePaise = item.ratePaise ?? toPaise(item.rate);
      const subtotalPaise =
        item.subtotalPaise ?? Math.round(item.qty * ratePaise);
      return {
        ...item,
        ratePaise,
        subtotalPaise,
      };
    }),
    gstEnabled: row.gstEnabled ?? row.gstPaise > 0,
    subtotal: fromPaise(row.subtotalPaise),
    gstAmount: fromPaise(row.gstPaise),
    grandTotal: fromPaise(row.grandTotalPaise),
    advancePct:
      row.advancePct ??
      (row.grandTotalPaise > 0
        ? Math.round((row.advancePaise * 100) / row.grandTotalPaise)
        : 0),
    advanceAmount: fromPaise(row.advancePaise),
    subtotalPaise: row.subtotalPaise,
    gstPaise: row.gstPaise,
    grandTotalPaise: row.grandTotalPaise,
    advancePaise: row.advancePaise,
    highValueWarning: fromPaise(row.grandTotalPaise) >= 50000,
    status:
      row.status === "PAID"
        ? "Paid"
        : row.status === "PARTIAL"
          ? "Partial"
          : "Pending",
    version: row.version,
    parentBillId: row.parentBillId,
    supersededByBillId: row.supersededByBillId,
    revisionLabel: row.version > 1 ? `Revised v${row.version}` : undefined,
    rawTranscript: "",
    createdAt: row.createdAt,
    updatedAt: row.createdAt,
    paidPaise: row.paidPaise,
    balanceDuePaise: row.balanceDuePaise,
    sha256Hash: row.sha256Hash,
    shortSeal: row.shortSeal,
    hashVersion: row.hashVersion,
    approvedAt: row.approvedAt,
    approvedBy: row.approvedBy,
    disputedAt: row.disputedAt,
    disputeReason: row.disputeReason,
  };
}

/**
 * Converts a client-side `Bill` into a `LedgerBillRow` using deterministic
 * integer-paise calculation for `/verify/[billId]` and portable snapshot hydration.
 */
export function clientBillToLedgerRow(b: Bill): LedgerBillRow {
  const calc = calculateBillTotals(b.items, {
    gstEnabled: b.gstEnabled,
    advancePercent: b.advancePct,
    paidPaise: b.paidPaise || 0,
  });
  const subtotalPaise = calc.subtotalPaise;
  const gstPaise = calc.gstPaise;
  const grandTotalPaise = calc.grandTotalPaise;
  const advancePaise = calc.advancePaise;
  const paidPaise = calc.paidPaise;
  const balanceDuePaise = calc.balanceDuePaise;

  const ledgerStatus: LedgerBillStatus = b.disputedAt
    ? "DISPUTED"
    : paidPaise >= grandTotalPaise && grandTotalPaise > 0
      ? "PAID"
      : paidPaise > 0
        ? "PARTIAL"
        : b.approvedAt
          ? "SCOPE_APPROVED"
          : "PENDING";

  return {
    id: b.id,
    billNumber: b.billNumber || b.id,
    businessId: "default_business",
    customerId: b.customerId || `cust_local_${b.id}`,
    customerName: b.customerName,
    customerPhone: null,
    customerLang: b.customerLang || b.detectedLang || "hi",
    customerLangExplicit: Boolean(b.langOverridden),
    sourceLang: b.sourceLang || b.language || "hi-IN",
    detectedLang: b.detectedLang || null,
    langSource: b.langSource || "default",
    version: b.version || 1,
    parentBillId: b.parentBillId || null,
    supersededByBillId: b.supersededByBillId || null,
    docType: b.docType,
    items: calc.items,
    subtotalPaise,
    gstPaise,
    grandTotalPaise,
    advancePaise,
    paidPaise,
    balanceDuePaise,
    gstEnabled: b.gstEnabled,
    advancePct: b.advancePct,
    status: ledgerStatus,
    sha256Hash: b.sha256Hash || "",
    shortSeal:
      b.shortSeal ||
      (b.sha256Hash ? b.sha256Hash.slice(0, 12).toUpperCase() : "LOCAL-DRAFT"),
    hashVersion: b.hashVersion || 1,
    approvedAt: b.approvedAt || null,
    approvedBy: b.approvedBy || null,
    disputedAt: b.disputedAt || null,
    disputeReason: b.disputeReason || null,
    expiresAt: null,
    createdAt: b.createdAt,
  };
}
