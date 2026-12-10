import { describe, it, expect } from "vitest";
import {
  calculateBillTotals,
  computeBillHash,
  formatINR,
  formatINRFromPaise,
  fromPaise,
  toPaise,
} from "./integrity";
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
});
