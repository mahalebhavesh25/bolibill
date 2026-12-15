import { createHash, createHmac, timingSafeEqual } from "crypto";
import type { BillItem } from "./types";

export {
  HIGH_VALUE_THRESHOLD,
  HIGH_VALUE_THRESHOLD_PAISE,
  toPaise,
  fromPaise,
  formatINR,
  formatINRFromPaise,
  calculateBillTotals,
  type CalculateTotalsOptions,
  type ComputedBillTotals,
} from "./paise";

export const CURRENT_HASH_VERSION = 1;

const SHA256_HEX_REGEX = /^[0-9a-f]{64}$/i;

export interface BillHashPayload {
  billId: string;
  version: number;
  customerName: string;
  items:
    | Array<{
        name: string;
        qty: number;
        unit: string;
        ratePaise?: number;
        rate?: number;
        subtotalPaise?: number;
        subtotal?: number;
        rateSource?: string;
      }>
    | BillItem[];
  grandTotalPaise: number;
  createdAt: string;
}

function sortObjectKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortObjectKeysDeep);
  }
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      if (record[key] !== undefined) {
        sorted[key] = sortObjectKeysDeep(record[key]);
      }
    }
    return sorted;
  }
  return value;
}

/**
 * Computes a canonical SHA-256 cryptographic seal over a bill's core payload.
 * Used for tamper-evident Scope-Lock receipts and PDF verification seals.
 */
export function computeBillHash(payload: BillHashPayload): {
  fullHash: string;
  shortSeal: string;
  hashVersion: number;
} {
  const canonicalInput = {
    billId: payload.billId,
    version: payload.version,
    customerName: payload.customerName,
    items: (payload.items || []).map((it) => ({
      name: it.name,
      qty: it.qty,
      unit: it.unit,
      rate: "rate" in it && typeof it.rate === "number" ? it.rate : undefined,
      ratePaise:
        "ratePaise" in it && typeof it.ratePaise === "number"
          ? it.ratePaise
          : undefined,
      subtotalPaise:
        "subtotalPaise" in it && typeof it.subtotalPaise === "number"
          ? it.subtotalPaise
          : undefined,
      rateSource: "rateSource" in it ? it.rateSource : undefined,
    })),
    grandTotalPaise: Math.round(payload.grandTotalPaise),
    createdAt: payload.createdAt,
  };

  const serialized = JSON.stringify(sortObjectKeysDeep(canonicalInput));
  const fullHash = createHash("sha256").update(serialized, "utf8").digest("hex");
  const shortSeal = fullHash.slice(0, 12).toUpperCase();

  return { fullHash, shortSeal, hashVersion: CURRENT_HASH_VERSION };
}

/**
 * Recomputes a persisted bill's canonical SHA-256 hash and verifies integrity.
 */
export function verifyBillIntegrity(
  bill: BillHashPayload & { sha256Hash: string; hashVersion?: number }
): {
  valid: boolean;
  expectedHash: string;
  actualHash: string;
  shortSeal: string;
} {
  const computed = computeBillHash({
    billId: bill.billId,
    version: bill.version,
    customerName: bill.customerName,
    items: bill.items,
    grandTotalPaise: bill.grandTotalPaise,
    createdAt: bill.createdAt,
  });

  const expected = computed.fullHash;
  const actual = String(bill.sha256Hash || "").trim().toLowerCase();
  const valid =
    SHA256_HEX_REGEX.test(actual) &&
    actual.length === expected.length &&
    timingSafeEqual(Buffer.from(expected, "utf8"), Buffer.from(actual, "utf8"));

  return {
    valid,
    expectedHash: expected,
    actualHash: actual,
    shortSeal: computed.shortSeal,
  };
}

/**
 * Constant-time HMAC-SHA256 verification helper for Meta WhatsApp and UPI payment webhooks.
 * Supports headers formatted either as raw 64-char hex or prefixed with "sha256=".
 */
export function verifyHmacSha256(
  rawBody: string,
  signatureHeader: string | null,
  secret: string
): boolean {
  if (!signatureHeader || !secret) return false;
  const cleanSig = signatureHeader.replace(/^sha256=/i, "").trim().toLowerCase();
  if (!SHA256_HEX_REGEX.test(cleanSig)) return false;

  const expectedHex = createHmac("sha256", secret)
    .update(rawBody, "utf8")
    .digest("hex")
    .toLowerCase();

  const a = Buffer.from(expectedHex, "utf8");
  const b = Buffer.from(cleanSig, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Constant-time equality helper for webhook verify tokens and shared secrets.
 * Hashes both inputs to fixed-length SHA-256 digests before timingSafeEqual so
 * mismatched lengths never leak secret length via early return.
 */
export function verifyConstantTimeSecret(
  provided: string | null | undefined,
  expected: string | null | undefined
): boolean {
  if (!provided || !expected) return false;
  const providedDigest = createHash("sha256").update(provided, "utf8").digest();
  const expectedDigest = createHash("sha256").update(expected, "utf8").digest();
  return timingSafeEqual(providedDigest, expectedDigest);
}
