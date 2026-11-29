import { describe, it, expect } from "vitest";
import {
  parseVoiceBill,
  applyVoiceFix,
  normalizeDevanagariInput,
  normalizeIndianNumbers,
  recalculateBill,
} from "./voiceParser";

describe("normalizeIndianNumbers", () => {
  it("normalizes Indian spoken numbers, fractions, and percentages", () => {
    expect(normalizeIndianNumbers("saade chaar hazaar")).toBe("4500");
    expect(normalizeIndianNumbers("dedh hazaar")).toBe("1500");
    expect(normalizeIndianNumbers("dhai hazaar")).toBe("2500");
    expect(normalizeIndianNumbers("sawa do hazaar")).toBe("2250");
    expect(normalizeIndianNumbers("ek lakh")).toBe("100000");
    expect(normalizeIndianNumbers("pachas percent")).toBe("50%");
    expect(normalizeIndianNumbers("chaar bucket 3,200")).toBe("4 bucket 3200");
  });

  it("preserves 'no' in 'no GST' while translating standalone number words", () => {
    expect(normalizeIndianNumbers("teen coil aur no gst")).toBe("3 coil aur no gst");
  });
});

describe("parseVoiceBill - Demo Scenarios", () => {
  it("Demo 1: Painter Estimate with mid-sentence self-correction ('4 nahi 5 bucket kar do')", () => {
    const transcript =
      "Ramesh ji ke 2BHK painting ka estimate banao: Asian Paints Royale 4 bucket 3,200 each, putty aur primer 4,500, labour 14,000, 50% advance—nahi, 4 nahi 5 bucket kar do.";

    const result = parseVoiceBill(transcript);
    const { bill } = result;

    expect(bill.customerName).toBe("Ramesh ji");
    expect(bill.docType).toBe("Estimate");
    expect(bill.language).toBe("hi-IN");
    expect(bill.items).toHaveLength(3);

    expect(bill.items[0].name).toBe("Asian Paints Royale");
    expect(bill.items[0].qty).toBe(5);
    expect(bill.items[0].unit).toBe("bucket");
    expect(bill.items[0].rate).toBe(3200);
    expect(bill.items[0].subtotal).toBe(16000);

    expect(bill.items[1].name).toBe("Putty aur Primer");
    expect(bill.items[1].subtotal).toBe(4500);

    expect(bill.items[2].name).toBe("Labour");
    expect(bill.items[2].subtotal).toBe(14000);

    expect(bill.gstEnabled).toBe(false);
    expect(bill.gstAmount).toBe(0);
    expect(bill.subtotal).toBe(34500);
    expect(bill.grandTotal).toBe(34500);
    expect(bill.advancePct).toBe(50);
    expect(bill.advanceAmount).toBe(17250);
    expect(result.appliedCorrections.length).toBeGreaterThanOrEqual(1);
    expect(result.readbackText).toContain("34,500");
  });

  it("Demo 2: Hardware Bill with 18% GST and Indian trade units", () => {
    const transcript =
      "Suresh electrician ka bill banao: Finolex wire 3 coil 1,850 each, Anchor switches 2 dabba 900 each, PVC pipe 12 piece 150 each, GST lagao.";

    const result = parseVoiceBill(transcript);
    const { bill } = result;

    expect(bill.customerName).toBe("Suresh Electrician");
    expect(bill.docType).toBe("Invoice");
    expect(bill.items).toHaveLength(3);

    expect(bill.items[0].qty).toBe(3);
    expect(bill.items[0].unit).toBe("coil");
    expect(bill.items[0].rate).toBe(1850);
    expect(bill.items[0].subtotal).toBe(5550);

    expect(bill.items[1].qty).toBe(2);
    expect(bill.items[1].unit).toBe("dabba");
    expect(bill.items[1].subtotal).toBe(1800);

    expect(bill.items[2].qty).toBe(12);
    expect(bill.items[2].unit).toBe("piece");
    expect(bill.items[2].subtotal).toBe(1800);

    expect(bill.subtotal).toBe(9150);
    expect(bill.gstEnabled).toBe(true);
    expect(bill.gstAmount).toBe(1647);
    expect(bill.grandTotal).toBe(10797);
  });

  it("Demo 3: Scope Revision appends to existing bill as Revised v2", () => {
    const initial = parseVoiceBill(
      "Ramesh ji ke 2BHK painting ka estimate banao: Asian Paints Royale 4 bucket 3,200 each, putty aur primer 4,500, labour 14,000, 50% advance—nahi, 4 nahi 5 bucket kar do."
    ).bill;

    const revised = parseVoiceBill(
      "bathroom waterproofing 3,800 aur extra primer bucket 1,200",
      initial
    );

    expect(revised.bill.version).toBe(2);
    expect(revised.bill.revisionLabel).toBe("Revised v2");
    expect(revised.bill.items).toHaveLength(5);
    expect(revised.bill.items[3].name).toBe("Bathroom Waterproofing");
    expect(revised.bill.items[3].subtotal).toBe(3800);
    expect(revised.bill.items[4].name).toBe("Extra Primer");
    expect(revised.bill.items[4].unit).toBe("bucket");
    expect(revised.bill.items[4].subtotal).toBe(1200);
    expect(revised.bill.grandTotal).toBe(39500);
    expect(revised.bill.advanceAmount).toBe(19750);
  });
});

describe("applyVoiceFix & validation flags", () => {
  it("updates existing item rate and removes GST without duplicating rows", () => {
    const base = parseVoiceBill(
      "Ramesh ji ke 2BHK painting ka estimate banao: Asian Paints Royale 5 bucket 3,200 each, putty aur primer 4,500, labour 14,000, GST lagao."
    ).bill;

    expect(base.gstEnabled).toBe(true);
    expect(base.items).toHaveLength(3);

    const fixed = applyVoiceFix(base, "Labour 14,000 nahi 15,000 kar do aur GST hata do");

    expect(fixed.bill.items).toHaveLength(3);
    expect(fixed.bill.items[2].rate).toBe(15000);
    expect(fixed.bill.items[2].subtotal).toBe(15000);
    expect(fixed.bill.gstEnabled).toBe(false);
    expect(fixed.bill.gstAmount).toBe(0);
    expect(fixed.bill.grandTotal).toBe(35500);
  });

  it("flags missing rate with needsReview and high-value bills > 5,00,000", () => {
    const missing = parseVoiceBill("Ramesh ji ka bill banao: Cement 10 bag, Sand 4000");
    expect(missing.bill.items[0].needsReview).toBe(true);
    expect(missing.bill.items[0].warning).toContain("Rate missing");

    const highVal = parseVoiceBill("Builder ka bill banao: Steel rods 6 lakh");
    expect(highVal.bill.grandTotal).toBe(600000);
    expect(highVal.bill.highValueWarning).toBe(true);
  });

  it("recalculates deterministically on manual edits", () => {
    const base = parseVoiceBill("Test ka bill banao: Paint 2 bucket 1000 each").bill;
    const edited = recalculateBill({
      ...base,
      gstEnabled: true,
      advancePct: 25,
      items: [{ ...base.items[0], qty: 4 }],
    });
    expect(edited.subtotal).toBe(4000);
    expect(edited.gstAmount).toBe(720);
    expect(edited.grandTotal).toBe(4720);
    expect(edited.advanceAmount).toBe(1180);
  });

  it("parses Devanagari Hindi speech offline via normalizeDevanagariInput", () => {
    const devanagari =
      "भावेश जीके पेंटिंग का एस्टीमेट बनाओ: रॉयल पांच बकेट 3200, पुट्टी और प्राइमर 4500, लेबर 14000";
    const result = parseVoiceBill(devanagari);
    expect(result.bill.customerName).toBe("Bhavesh ji");
    expect(result.bill.docType).toBe("Estimate");
    expect(result.bill.items).toHaveLength(3);
    expect(result.bill.items[0].qty).toBe(5);
    expect(result.bill.items[0].unit).toBe("bucket");
    expect(result.bill.items[0].rate).toBe(3200);
    expect(result.bill.items[0].subtotal).toBe(16000);
    expect(result.bill.grandTotal).toBe(34500);
  });

  it("parses mixed Hinglish/Devanagari phonetic speech without punctuation ('Royale फाइव Bucket 3200 इच Labour 14000 ।')", () => {
    const mixed =
      "Bhavesh ji ka bill banao Royale फाइव Bucket 3200 इच Labour 14000 ।";
    const result = parseVoiceBill(mixed);
    expect(result.bill.customerName).toBe("Bhavesh ji");
    expect(result.bill.docType).toBe("Invoice");
    expect(result.bill.items).toHaveLength(2);
    expect(result.bill.items[0].name).toBe("Royale");
    expect(result.bill.items[0].qty).toBe(5);
    expect(result.bill.items[0].unit).toBe("bucket");
    expect(result.bill.items[0].rate).toBe(3200);
    expect(result.bill.items[0].subtotal).toBe(16000);
    expect(result.bill.items[1].name).toBe("Labour");
    expect(result.bill.items[1].rate).toBe(14000);
    expect(result.bill.items[1].subtotal).toBe(14000);
    expect(result.bill.grandTotal).toBe(30000);
  });

  it("handles Hindi STT 'इंच' phonetic drift for 'each' in unpunctuated Devanagari/Hinglish transcripts", () => {
    const transcript =
      "भावेश जीके पेंटिंग का एस्टीमेट बनाओ। रॉयल फाइव बकेट 3200 इंच लेबर 14,000। 50% एडवांस।";
    const result = parseVoiceBill(transcript);
    expect(result.bill.customerName).toBe("Bhavesh ji");
    expect(result.bill.docType).toBe("Estimate");
    expect(result.bill.items).toHaveLength(2);
    expect(result.bill.items[0].name).toBe("Royale");
    expect(result.bill.items[0].qty).toBe(5);
    expect(result.bill.items[0].unit).toBe("bucket");
    expect(result.bill.items[0].rate).toBe(3200);
    expect(result.bill.items[0].subtotal).toBe(16000);
    expect(result.bill.items[1].name).toBe("Labour");
    expect(result.bill.items[1].rate).toBe(14000);
    expect(result.bill.items[1].subtotal).toBe(14000);
    expect(result.bill.grandTotal).toBe(30000);
    expect(result.bill.advancePct).toBe(50);
    expect(result.bill.advanceAmount).toBe(15000);
  });

  it("merges comma-split item fragments from auto-punctuated dictation ('Royal, 5 buckets, 3,200 each, labor 14,000, 50% advance.')", () => {
    const transcript =
      "Bhavesh ji ki painting ka estimate banao: Royal, 5 buckets, 3,200 each, labor 14,000, 50% advance.";
    const result = parseVoiceBill(transcript);
    expect(result.bill.customerName).toBe("Bhavesh ji");
    expect(result.bill.docType).toBe("Estimate");
    expect(result.bill.items).toHaveLength(2);
    expect(result.bill.items[0].name).toBe("Royal");
    expect(result.bill.items[0].qty).toBe(5);
    expect(result.bill.items[0].unit).toBe("bucket");
    expect(result.bill.items[0].rate).toBe(3200);
    expect(result.bill.items[0].subtotal).toBe(16000);
    expect(result.bill.items[1].name).toBe("Labor");
    expect(result.bill.items[1].rate).toBe(14000);
    expect(result.bill.grandTotal).toBe(30000);
    expect(result.bill.advancePct).toBe(50);
    expect(result.bill.advanceAmount).toBe(15000);
  });

  it("preserves Devanagari compound words like मकान/दुकान and strips leading correction interjections", () => {
    expect(normalizeDevanagariInput("मकान और दुकान का बिल")).toBe("मकान aur दुकान ka bill");

    const base = parseVoiceBill("Ramesh ji ka estimate banao: Royale 4 bucket 3200 each").bill;
    const fixed = applyVoiceFix(base, "nahi, 4 nahi 5 bucket kar do");
    expect(fixed.bill.items[0].qty).toBe(5);
    expect(fixed.appliedCorrections[0]).toBe("Updated Royale (4 -> 5 bucket)");
  });
});
