import type { BillItem } from "./types";

/**
 * Threshold above which a bill triggers a high-value verification warning (₹5,00,000).
 */
export const HIGH_VALUE_THRESHOLD = 500000;
export const HIGH_VALUE_THRESHOLD_PAISE = HIGH_VALUE_THRESHOLD * 100;

export interface CalculateTotalsOptions {
  gstEnabled?: boolean;
  advancePercent?: number;
  paidPaise?: number;
}

export interface ComputedBillTotals {
  items: BillItem[];
  subtotalPaise: number;
  gstPaise: number;
  grandTotalPaise: number;
  advancePaise: number;
  paidPaise: number;
  balanceDuePaise: number;
  subtotal: number;
  gstAmount: number;
  grandTotal: number;
  advanceAmount: number;
  paidAmount: number;
  balanceDue: number;
  tbdCount: number;
}

/**
 * Converts a rupee value into exact integer paise (rounded to nearest paisa).
 */
export function toPaise(rupees: number): number {
  if (typeof rupees !== "number" || !Number.isFinite(rupees)) return 0;
  return Math.max(0, Math.round(rupees * 100));
}

/**
 * Converts integer paise back to rupees with clean 2-decimal precision.
 */
export function fromPaise(paise: number): number {
  if (typeof paise !== "number" || !Number.isFinite(paise)) return 0;
  return Math.round(paise) / 100;
}

/**
 * Formats a rupee amount in Indian numbering format (ASCII-safe for PDFs).
 */
export function formatINR(rupees: number): string {
  const safe = typeof rupees === "number" && Number.isFinite(rupees) ? rupees : 0;
  const hasDecimals = Math.abs(safe - Math.round(safe)) >= 0.005;
  return `Rs. ${safe.toLocaleString("en-IN", {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  })}`;
}

/**
 * Formats integer paise in Indian numbering format.
 */
export function formatINRFromPaise(paise: number): string {
  return formatINR(fromPaise(paise));
}

/**
 * Deterministic integer-paise bill calculator.
 * Ignores items with rateSource === "tbd" in financial sums without producing NaN.
 */
export function calculateBillTotals(
  rawItems: BillItem[],
  options: CalculateTotalsOptions = {}
): ComputedBillTotals {
  let subtotalPaise = 0;
  let tbdCount = 0;

  const items: BillItem[] = (Array.isArray(rawItems) ? rawItems : []).map((item) => {
    const qty =
      typeof item.qty === "number" && Number.isFinite(item.qty) && item.qty >= 0
        ? item.qty
        : 0;

    if (item.rateSource === "tbd") {
      tbdCount += 1;
      return {
        ...item,
        qty,
        rate: 0,
        ratePaise: 0,
        subtotal: 0,
        subtotalPaise: 0,
        needsReview: true,
        warning: item.warning || "Rate TBD",
      };
    }

    const ratePaise =
      typeof item.rate === "number" && Number.isFinite(item.rate) && item.rate >= 0
        ? toPaise(item.rate)
        : typeof item.ratePaise === "number" &&
            Number.isFinite(item.ratePaise) &&
            item.ratePaise >= 0
          ? Math.round(item.ratePaise)
          : 0;

    const lineSubtotalPaise = Math.max(0, Math.round(qty * ratePaise));
    subtotalPaise += lineSubtotalPaise;

    const rate = fromPaise(ratePaise);
    const subtotal = fromPaise(lineSubtotalPaise);

    let needsReview = Boolean(item.needsReview);
    let warning = item.warning;

    if (qty <= 0) {
      needsReview = true;
      warning = "Qty missing — confirm count";
    } else if (ratePaise <= 0) {
      needsReview = true;
      warning = warning || "Rate missing — tap to enter ₹";
    } else if (item.rateSource === "memory") {
      needsReview = true;
      warning = warning || "Last rate · confirm";
    } else {
      needsReview = false;
      warning = undefined;
    }

    return {
      ...item,
      qty,
      rate,
      ratePaise,
      subtotal,
      subtotalPaise: lineSubtotalPaise,
      needsReview,
      warning,
    };
  });

  const gstEnabled = Boolean(options.gstEnabled);
  const gstPaise = gstEnabled ? Math.round((subtotalPaise * 18) / 100) : 0;
  const grandTotalPaise = subtotalPaise + gstPaise;

  const advancePercent = Math.max(
    0,
    Math.min(100, Math.round(Number(options.advancePercent) || 0))
  );
  const advancePaise = Math.round((grandTotalPaise * advancePercent) / 100);

  const rawPaidPaise =
    typeof options.paidPaise === "number" && Number.isFinite(options.paidPaise)
      ? Math.round(options.paidPaise)
      : 0;
  const paidPaise = Math.max(0, rawPaidPaise);
  const balanceDuePaise = Math.max(0, grandTotalPaise - paidPaise);

  return {
    items,
    subtotalPaise,
    gstPaise,
    grandTotalPaise,
    advancePaise,
    paidPaise,
    balanceDuePaise,
    subtotal: fromPaise(subtotalPaise),
    gstAmount: fromPaise(gstPaise),
    grandTotal: fromPaise(grandTotalPaise),
    advanceAmount: fromPaise(advancePaise),
    paidAmount: fromPaise(paidPaise),
    balanceDue: fromPaise(balanceDuePaise),
    tbdCount,
  };
}
