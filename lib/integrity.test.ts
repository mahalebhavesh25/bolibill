import crypto from "crypto";
import { describe, it, expect } from "vitest";
import {
  calculateBillTotals,
  computeBillHash,
  formatINR,
  formatINRFromPaise,
  fromPaise,
  HIGH_VALUE_THRESHOLD,
  HIGH_VALUE_THRESHOLD_PAISE,
  toPaise,
  verifyBillIntegrity,
  verifyConstantTimeSecret,
  verifyHmacSha256,
} from "./integrity";
import { HIGH_VALUE_THRESHOLD as PAISE_HIGH_VALUE_THRESHOLD } from "./paise";
import type { BillItem } from "./types";

describe("AB0 Integrity Core — Integer Paise & SHA-256 Seal", () => {
  it("converts rupees to exact integer paise without floating-point drift", () => {
    expect(toPaise(19.99)).toBe(1999);
    expect(toPaise(3200)).toBe(320000);
    expect(toPaise(NaN)).toBe(0);
    expect(toPaise(-50)).toBe(0);
    expect(fromPaise(1999)).toBe(19.99);
    expect(fromPaise(NaN)).toBe(0);
  });

  it("formats Indian rupee amounts consistently from rupees and paise", () => {
    expect(formatINR(34500)).toBe("Rs. 34,500");
    expect(formatINRFromPaise(164700)).toBe("Rs. 1,647");
    expect(formatINRFromPaise(41050)).toBe("Rs. 410.50");
  });

  it("calculates deterministic totals with 18% GST and advance in integer paise", () => {
    const items: BillItem[] = [
      {
        id: "1",
        name: "Finolex Wire",
        qty: 3,
        unit: "coil",
        rate: 1850,
        subtotal: 0,
        needsReview: false,
      },
      {
        id: "2",
        name: "Anchor Switches",
        qty: 2,
        unit: "peti",
        rate: 1800,
        subtotal: 0,
        needsReview: false,
      },
    ];
    const totals = calculateBillTotals(items, {
      gstEnabled: true,
      advancePercent: 25,
      paidPaise: 200000,
    });
    // 5550 + 3600 = 9150 -> GST 18% = 1647 -> Grand Total = 10797
    expect(totals.subtotalPaise).toBe(915000);
    expect(totals.gstPaise).toBe(164700);
    expect(totals.grandTotalPaise).toBe(1079700);
    expect(totals.advancePaise).toBe(269925);
    expect(totals.paidPaise).toBe(200000);
    expect(totals.balanceDuePaise).toBe(879700);
    expect(totals.grandTotal).toBe(10797);
  });

  it("ignores rateSource === 'tbd' items in sums without producing NaN or corrupting total", () => {
    const items: BillItem[] = [
      {
        id: "1",
        name: "Royale",
        qty: 2,
        unit: "bucket",
        rate: 3200,
        subtotal: 6400,
        needsReview: false,
        rateSource: "spoken",
      },
      {
        id: "2",
        name: "Custom Marble Polish",
        qty: 4,
        unit: "sqft",
        rate: Number.NaN,
        subtotal: Number.NaN,
        needsReview: true,
        rateSource: "tbd",
      },
    ];
    const totals = calculateBillTotals(items, { gstEnabled: true });
    expect(totals.tbdCount).toBe(1);
    expect(totals.subtotalPaise).toBe(640000);
    expect(totals.gstPaise).toBe(115200);
    expect(totals.grandTotalPaise).toBe(755200);
    expect(Number.isNaN(totals.grandTotalPaise)).toBe(false);
    expect(totals.items[1].warning).toBe("Rate TBD");
  });

  it("clamps balanceDuePaise at 0 when overpaid", () => {
    const totals = calculateBillTotals(
      [
        {
          id: "1",
          name: "Putty",
          qty: 1,
          unit: "bag",
          rate: 950,
          subtotal: 950,
          needsReview: false,
        },
      ],
      { paidPaise: 150000 }
    );
    expect(totals.balanceDuePaise).toBe(0);
    expect(totals.paidPaise).toBe(150000);
  });

  it("produces canonical deterministic SHA-256 hashes independent of key order", () => {
    const h1 = computeBillHash({
      billId: "bill_123",
      version: 1,
      customerName: "Ramesh ji",
      items: [{ name: "Royale", qty: 5, unit: "bucket", ratePaise: 320000 }],
      grandTotalPaise: 1600000,
      createdAt: "2026-12-03T10:00:00.000Z",
    });
    const h2 = computeBillHash({
      createdAt: "2026-12-03T10:00:00.000Z",
      grandTotalPaise: 1600000,
      customerName: "Ramesh ji",
      items: [{ unit: "bucket", ratePaise: 320000, qty: 5, name: "Royale" }],
      version: 1,
      billId: "bill_123",
    });

    expect(h1.fullHash).toHaveLength(64);
    expect(h1.shortSeal).toHaveLength(12);
    expect(h1.shortSeal).toBe(h1.fullHash.slice(0, 12).toUpperCase());
    expect(h1.fullHash).toBe(h2.fullHash);
    expect(h1.shortSeal).toBe(h2.shortSeal);
  });

  it("changes SHA-256 seal immediately if bill total or version is tampered", () => {
    const base = {
      billId: "bill_99",
      version: 1,
      customerName: "Bhavesh ji",
      items: [{ name: "Royale", qty: 5, unit: "bucket", ratePaise: 320000 }],
      grandTotalPaise: 1600000,
      createdAt: "2026-12-03T10:00:00.000Z",
    };
    const original = computeBillHash(base);
    const tamperedTotal = computeBillHash({ ...base, grandTotalPaise: 1600100 });
    const bumpedVersion = computeBillHash({ ...base, version: 2 });

    expect(tamperedTotal.fullHash).not.toBe(original.fullHash);
    expect(bumpedVersion.fullHash).not.toBe(original.fullHash);
  });

  it("exports unified HIGH_VALUE_THRESHOLD = 500000 across lib/paise and lib/integrity", () => {
    expect(HIGH_VALUE_THRESHOLD).toBe(500000);
    expect(PAISE_HIGH_VALUE_THRESHOLD).toBe(500000);
    expect(HIGH_VALUE_THRESHOLD_PAISE).toBe(50000000);
  });

  it("enforces strict 64-char hex format in verifyBillIntegrity", () => {
    const base = {
      billId: "bill_hex_1",
      version: 1,
      customerName: "Anil ji",
      items: [{ name: "Royale", qty: 2, unit: "bucket", ratePaise: 320000 }],
      grandTotalPaise: 640000,
      createdAt: "2026-12-03T10:00:00.000Z",
    };
    const { fullHash } = computeBillHash(base);

    expect(verifyBillIntegrity({ ...base, sha256Hash: fullHash }).valid).toBe(true);
    expect(
      verifyBillIntegrity({ ...base, sha256Hash: fullHash.toUpperCase() }).valid
    ).toBe(true);
    expect(verifyBillIntegrity({ ...base, sha256Hash: "z".repeat(64) }).valid).toBe(
      false
    );
    expect(
      verifyBillIntegrity({ ...base, sha256Hash: fullHash.slice(0, 63) }).valid
    ).toBe(false);
    expect(verifyBillIntegrity({ ...base, sha256Hash: "" }).valid).toBe(false);
  });

  it("enforces strict 64-char hex validation in verifyHmacSha256", () => {
    const body = JSON.stringify({ event: "payment.captured", amount: 50000 });
    const secret = "webhook_secret_key";
    const validHex = crypto
      .createHmac("sha256", secret)
      .update(body, "utf8")
      .digest("hex");

    expect(verifyHmacSha256(body, validHex, secret)).toBe(true);
    expect(verifyHmacSha256(body, `sha256=${validHex}`, secret)).toBe(true);
    expect(verifyHmacSha256(body, `SHA256=${validHex.toUpperCase()}`, secret)).toBe(
      true
    );

    // Reject non-hex 64-char string, wrong lengths, empty/null inputs, and wrong body
    expect(verifyHmacSha256(body, "g".repeat(64), secret)).toBe(false);
    expect(verifyHmacSha256(body, `sha256=${"z".repeat(64)}`, secret)).toBe(false);
    expect(verifyHmacSha256(body, validHex.slice(0, 62), secret)).toBe(false);
    expect(verifyHmacSha256(body, `${validHex}aa`, secret)).toBe(false);
    expect(verifyHmacSha256(body, null, secret)).toBe(false);
    expect(verifyHmacSha256(body, "", secret)).toBe(false);
    expect(verifyHmacSha256(body, validHex, "")).toBe(false);
    expect(verifyHmacSha256(`${body} `, validHex, secret)).toBe(false);
  });

  it("verifies secrets in constant time across matching, mismatched, different-length, and empty inputs", () => {
    expect(verifyConstantTimeSecret("bolibill-verify", "bolibill-verify")).toBe(
      true
    );
    expect(verifyConstantTimeSecret("bolibill-verify", "bolibill-verifx")).toBe(
      false
    );
    expect(verifyConstantTimeSecret("short", "much-longer-secret-token")).toBe(
      false
    );
    expect(verifyConstantTimeSecret("", "secret")).toBe(false);
    expect(verifyConstantTimeSecret("secret", "")).toBe(false);
    expect(verifyConstantTimeSecret(null, "secret")).toBe(false);
    expect(verifyConstantTimeSecret("secret", undefined)).toBe(false);
  });

  it("handles negative/NaN/fractional quantities and advance clamping in calculateBillTotals", () => {
    const totals = calculateBillTotals(
      [
        {
          id: "1",
          name: "Fractional Paint",
          qty: 1.5,
          unit: "bucket",
          rate: 333.33,
          subtotal: 0,
          needsReview: false,
          rateSource: "spoken",
        },
        {
          id: "2",
          name: "Zero Qty Item",
          qty: -3,
          unit: "bag",
          rate: 500,
          subtotal: 0,
          needsReview: false,
        },
        {
          id: "3",
          name: "Memory Priced Item",
          qty: 2,
          unit: "coil",
          rate: Number.NaN,
          ratePaise: 100000,
          subtotal: 0,
          needsReview: false,
          rateSource: "memory",
        },
      ],
      { gstEnabled: false, advancePercent: 150, paidPaise: -500 }
    );

    // 1.5 * 33333 = 49999.5 -> 50000 paise; 0 * 50000 = 0; 2 * 100000 = 200000 -> total 250000 paise
    expect(totals.subtotalPaise).toBe(250000);
    expect(totals.advancePaise).toBe(250000); // clamped to 100%
    expect(totals.paidPaise).toBe(0); // negative paid clamped to 0
    expect(totals.items[1]?.needsReview).toBe(true);
    expect(totals.items[1]?.warning).toContain("Qty missing");
    expect(totals.items[2]?.needsReview).toBe(true);
    expect(totals.items[2]?.warning).toBe("Last rate · confirm");
  });
});
