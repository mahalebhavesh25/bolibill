import { describe, it, expect } from "vitest";
import {
  parseVoiceBill,
  applyVoiceFix,
  detectLedgerIntent,
  detectTranscriptLanguage,
  disambiguateCustomerMatches,
  normalizeDevanagariInput,
  normalizeIndianNumbers,
  parseConfirmationCommand,
  recalculateBill,
  transliterateIndicToLatin,
} from "./voiceParser";
import type { CustomerRecord } from "./types";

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

describe("Pan-India Dialect, Units & Number Benchmark (F0)", () => {
  it.each([
    ["saade teen hazaar", "3500"],
    ["paune chaar hazaar", "3750"],
    ["aadha lakh", "50000"],
    ["sawa lakh", "125000"],
    ["dhai lakh", "250000"],
    ["bees percent", "20%"],
    ["teen sau", "300"],
    ["pandrah hazaar", "15000"],
    ["पचास प्रतिशत", "50%"],
    ["डेढ़ लाख", "150000"],
  ])("normalizes Indian phrase '%s' -> '%s'", (spoken, expected) => {
    expect(normalizeIndianNumbers(spoken)).toBe(expected);
  });

  it("parses plumbing contract with CPVC pipes & running feet", () => {
    const res = parseVoiceBill(
      "Vikram ji ka estimate banao: Astral CPVC pipe 15 piece 320 each, 40 running feet trenching 100 each, GST lagao"
    );
    expect(res.bill.customerName).toBe("Vikram ji");
    expect(res.bill.items).toHaveLength(2);
    expect(res.bill.items[0].subtotal).toBe(4800);
    expect(res.bill.items[1].subtotal).toBe(4000);
    expect(res.bill.subtotal).toBe(8800);
    expect(res.bill.gstAmount).toBe(1584);
    expect(res.bill.grandTotal).toBe(10384);
  });

  it("parses masonry cement/sand/putty quotation with Indian bag units", () => {
    const res = parseVoiceBill(
      "Deshmukh sir ka estimate banao: Ultratech cement 12 bag 410 each, Birla putty 4 bag 950 each"
    );
    expect(res.bill.items).toHaveLength(2);
    expect(res.bill.items[0].subtotal).toBe(4920);
    expect(res.bill.items[1].subtotal).toBe(3800);
    expect(res.bill.grandTotal).toBe(8720);
  });

  it("parses catering per-plate/kg estimate in English", () => {
    const res = parseVoiceBill(
      "Wedding bill for Kulkarni: Paneer tikka 15 kg 420 each, Sweets 10 peti 650 each, 25% advance"
    );
    expect(res.bill.docType).toBe("Invoice");
    expect(res.bill.items).toHaveLength(2);
    expect(res.bill.items[0].unit).toBe("kg");
    expect(res.bill.items[1].unit).toBe("peti");
    expect(res.bill.grandTotal).toBe(12800);
    expect(res.bill.advancePct).toBe(25);
    expect(res.bill.advanceAmount).toBe(3200);
  });

  it("supports 'aadha advance' as 50% and 'no advance' to clear advance in Speak Fix", () => {
    const base = parseVoiceBill(
      "Mohan ka estimate banao: Wall putty 2 bag 950 each, aadha advance"
    ).bill;
    expect(base.advancePct).toBe(50);
    expect(base.advanceAmount).toBe(950);

    const fixed = applyVoiceFix(base, "no advance");
    expect(fixed.bill.advancePct).toBe(0);
    expect(fixed.bill.advanceAmount).toBe(0);
  });

  it("switches Invoice to Estimate via Speak Fix", () => {
    const base = parseVoiceBill(
      "Anil ka bill banao: Anchor switches 2 peti 1800 each"
    ).bill;
    expect(base.docType).toBe("Invoice");

    const fixed = applyVoiceFix(base, "estimate kar do");
    expect(fixed.bill.docType).toBe("Estimate");
  });

  it("adds a brand new line item in Speak Fix via 'add karo'", () => {
    const base = parseVoiceBill(
      "Nitin ka bill banao: Finolex wire 2 coil 1850 each"
    ).bill;
    const fixed = applyVoiceFix(base, "Dr Fixit 1 dabba 1250 add karo");
    expect(fixed.bill.items).toHaveLength(2);
    expect(fixed.bill.grandTotal).toBe(4950);
  });
});

describe("Ledger Intents, Disambiguation & Hands-Free Confirmation Commands (F2/F3)", () => {
  it("detects Hinglish partial repayment intent with mode and integer paise", () => {
    const intent = detectLedgerIntent("Ramesh ji ne 5,000 jama kiya");
    expect(intent).toEqual({
      type: "record_payment",
      customerQuery: "Ramesh ji",
      amountRupees: 5000,
      amountPaise: 500000,
      mode: "Cash",
    });
  });

  it("detects UPI payment receipt phrase", () => {
    const intent = detectLedgerIntent("Suresh paid 2500 via UPI");
    expect(intent).toEqual({
      type: "record_payment",
      customerQuery: "Suresh",
      amountRupees: 2500,
      amountPaise: 250000,
      mode: "UPI",
    });
  });

  it("detects Devanagari repayment intent", () => {
    const intent = detectLedgerIntent("रमेश ने 3000 जमा किया");
    expect(intent.type).toBe("record_payment");
    if (intent.type === "record_payment") {
      expect(intent.customerQuery).toBe("Ramesh");
      expect(intent.amountPaise).toBe(300000);
    }
  });

  it("detects customer balance query, daily sale query, and pending udhaar summary", () => {
    expect(detectLedgerIntent("Ramesh ji ka kitna baaki hai?")).toEqual({
      type: "customer_balance",
      customerQuery: "Ramesh ji",
    });
    expect(detectLedgerIntent("Aaj ki kul sale?")).toEqual({
      type: "daily_sale",
    });
    expect(detectLedgerIntent("Kitna udhaar baaki hai?")).toEqual({
      type: "pending_summary",
    });
    expect(detectLedgerIntent("Bhavesh ka bill banao: Cement 5 bag 410 each").type).toBe(
      "bill_parse"
    );
  });

  it("flags ambiguous first-name matches across saved DB customers", () => {
    const customers: CustomerRecord[] = [
      { id: "c1", name: "Ramesh Sharma", phone: "9876543210", preferredLang: "hi", createdAt: "" },
      { id: "c2", name: "Ramesh Patil", phone: "9876500000", preferredLang: "mr", createdAt: "" },
      { id: "c3", name: "Suresh Nair", phone: null, preferredLang: "en", createdAt: "" },
    ];

    const amb = disambiguateCustomerMatches("Ramesh ji", customers);
    expect(amb.needsDisambiguation).toBe(true);
    expect(amb.matches).toHaveLength(2);

    const exact = disambiguateCustomerMatches("Ramesh Patil", customers);
    expect(exact.needsDisambiguation).toBe(false);
    expect(exact.exact?.id).toBe("c2");

    const single = disambiguateCustomerMatches("Suresh", customers);
    expect(single.needsDisambiguation).toBe(false);
    expect(single.exact?.id).toBe("c3");

    const exactWithSibling = disambiguateCustomerMatches("Ramesh", [
      { id: "r1", name: "Ramesh ji", phone: null, preferredLang: "hi", createdAt: "" },
      { id: "r2", name: "Ramesh Hardware", phone: null, preferredLang: "hi", createdAt: "" },
    ]);
    expect(exactWithSibling.needsDisambiguation).toBe(true);
    expect(exactWithSibling.matches).toHaveLength(2);
  });

  it("classifies hands-free confirmation, undo, and numeric fix commands", () => {
    expect(parseConfirmationCommand("Haan")).toBe("confirm");
    expect(parseConfirmationCommand("Sahi hai bhej do")).toBe("confirm");
    expect(parseConfirmationCommand("हाँ ठीक है")).toBe("confirm");
    expect(parseConfirmationCommand("Undo")).toBe("undo");
    expect(parseConfirmationCommand("Wapas karo pichla")).toBe("undo");
    expect(parseConfirmationCommand("Labour 14000 nahi 15000 kar do")).toBe("fix");
  });
});

describe("Multilingual Auto-Detection: detectTranscriptLanguage()", () => {
  it("detects Kannada Unicode script as 'kn'", () => {
    expect(detectTranscriptLanguage("ರಮೇಶ್ ಅವರಿಗೆ 5 ಬಕೆಟ್ ಪೇಂಟ್ 3200")).toBe("kn");
  });

  it("detects Tamil Unicode script as 'ta'", () => {
    expect(detectTranscriptLanguage("ரமேஷ் பில் 5 பக்கெட் 3200")).toBe("ta");
  });

  it("detects Devanagari and Romanized Marathi using Marathi marker words as 'mr'", () => {
    expect(
      detectTranscriptLanguage("रमेश भाऊ यांचे पेंटिंग एस्टीमेट बनवा: रॉयल 5 बादली 3200 प्रत्येकी")
    ).toBe("mr");
    expect(
      detectTranscriptLanguage("Ramesh bhau yanche estimate banva don bucket 3200 pratyeki aahe")
    ).toBe("mr");
  });

  it("detects Devanagari Hindi and Hinglish markers as 'hi'", () => {
    expect(
      detectTranscriptLanguage("भावेश जीके पेंटिंग का एस्टीमेट बनाओ: रॉयल पांच बकेट 3200")
    ).toBe("hi");
    expect(
      detectTranscriptLanguage("Ramesh ji ke painting ka estimate banao: Royale 5 bucket 3200")
    ).toBe("hi");
  });

  it("detects pure English transcripts cleanly as 'en'", () => {
    expect(
      detectTranscriptLanguage("Painting estimate for Vikram: Royale 5 bucket 3200 each")
    ).toBe("en");
  });

  it("detects 'Remind bhejo' and targeted customer reminder voice commands", () => {
    expect(detectLedgerIntent("Remind bhejo")).toEqual({
      type: "send_reminder",
    });
    expect(detectLedgerIntent("Ramesh ji ko remind bhejo")).toEqual({
      type: "send_reminder",
      customerQuery: "Ramesh ji",
    });
    expect(detectLedgerIntent("Send reminder to Anand Kulkarni")).toEqual({
      type: "send_reminder",
      customerQuery: "Anand Kulkarni",
    });
  });

  it("parses Marathi sathi + pratyeki + banav phrasing accurately", () => {
    const res = parseVoiceBill(
      "Patil saheb sathi 2 bucket Asian Paints Royale 3200 pratyeki banav"
    );
    expect(res.bill.customerName).toBe("Patil Saheb");
    expect(res.bill.items).toHaveLength(1);
    expect(res.bill.items[0].name).toBe("Asian Paints Royale");
    expect(res.bill.items[0].qty).toBe(2);
    expect(res.bill.items[0].unit).toBe("bucket");
    expect(res.bill.items[0].rate).toBe(3200);
    expect(res.bill.grandTotal).toBe(6400);
  });

  it("extracts Devanagari Hindi customer + qty + unit ('रमेश जी 4 बकेट रोयाल 3200'), Tamil prefix, and colon shop header", () => {
    const hiRes = parseVoiceBill("रमेश जी 4 बकेट रोयाल 3200");
    expect(hiRes.bill.customerName).toBe("Ramesh ji");
    expect(hiRes.bill.items[0].qty).toBe(4);
    expect(hiRes.bill.items[0].unit).toBe("bucket");
    expect(hiRes.bill.items[0].rate).toBe(3200);
    expect(hiRes.bill.grandTotal).toBe(12800);

    const taRes = parseVoiceBill("சுரேஷ் Anchor switches 2 peti 1920 each");
    expect(taRes.bill.customerName).toBe("Suresh");
    expect(taRes.bill.items[0].name).toBe("Anchor Switches");
    expect(taRes.bill.grandTotal).toBe(3840);

    const colonRes = parseVoiceBill("KeytermTest Shop: Neon Primer 2 bucket 1500 each");
    expect(colonRes.bill.customerName).toBe("KeytermTest Shop");
    expect(colonRes.bill.items[0].name).toBe("Neon Primer");
    expect(colonRes.bill.grandTotal).toBe(3000);

    const selfFixGst = parseVoiceBill(
      "Ramesh ji ka estimate banao: Asian Paints Royale 4 bucket 3,200 each, putty 4,500 — nahi, 4 nahi 5 bucket kar do, 18% GST, 50% advance"
    );
    expect(selfFixGst.bill.items).toHaveLength(2);
    expect(selfFixGst.bill.items[0].qty).toBe(5);
    expect(selfFixGst.bill.gstEnabled).toBe(true);
    expect(selfFixGst.bill.grandTotal).toBe(24190);
    expect(selfFixGst.bill.advanceAmount).toBe(12095);
  });

  it("resolves Devanagari & Indic Khata queries like 'रमेश जी का कितना बाकी है?' and matches SQLite customers", () => {
    expect(transliterateIndicToLatin("अमित")).toBe("amit");
    expect(transliterateIndicToLatin("पाटील")).toBe("patil");
    expect(transliterateIndicToLatin("कुलकर्णी")).toBe("kulakarni");
    expect(transliterateIndicToLatin("ರಮೇಶ್")).toBe("ramesh");
    expect(transliterateIndicToLatin("ரமேஷ்")).toBe("ramesh");

    expect(detectLedgerIntent("रमेश जी का कितना बाकी है?")).toEqual({
      type: "customer_balance",
      customerQuery: "Ramesh ji",
    });
    expect(detectLedgerIntent("अमित का कितना बाकी है?")).toEqual({
      type: "customer_balance",
      customerQuery: "Amit",
    });
    expect(detectLedgerIntent("पाटील यांचे किती बाकी आहे?")).toEqual({
      type: "customer_balance",
      customerQuery: "Patil ji",
    });
    expect(detectLedgerIntent("सबसे ज्यादा बाकी किसका है?")).toEqual({
      type: "top_debtors",
    });

    const records: CustomerRecord[] = [
      { id: "c_ram", name: "Ramesh Sharma", phone: null, preferredLang: "hi", createdAt: "" },
      { id: "c_pat", name: "Patil ji", phone: null, preferredLang: "mr", createdAt: "" },
      { id: "c_amit", name: "Amit Verma", phone: null, preferredLang: "en", createdAt: "" },
      { id: "c_kul", name: "Anand Kulkarni", phone: null, preferredLang: "mr", createdAt: "" },
    ];
    expect(disambiguateCustomerMatches("रमेश जी", records).exact?.id).toBe("c_ram");
    expect(disambiguateCustomerMatches("पाटील", records).exact?.id).toBe("c_pat");
    expect(disambiguateCustomerMatches("अमित", records).exact?.id).toBe("c_amit");
    expect(disambiguateCustomerMatches("कुलकर्णी", records).exact?.id).toBe("c_kul");
  });

  it("handles off-script English phrasing, leading 'of', and unpriced <qty> <unit> <name> clauses", () => {
    const withColon = parseVoiceBill(
      "Make a bill for Rahul: 3 bags of Ultratech Cement 410 per bag"
    );
    expect(withColon.bill.customerName).toBe("Rahul");
    expect(withColon.bill.items[0]).toMatchObject({
      name: "Ultratech Cement",
      qty: 3,
      unit: "bag",
      rate: 410,
      subtotal: 1230,
    });

    const unpriced = parseVoiceBill(
      "Bill for Vikram Contractor 2 buckets of Royale"
    );
    expect(unpriced.bill.customerName).toBe("Vikram Contractor");
    expect(unpriced.bill.items[0]).toMatchObject({
      name: "Royale",
      qty: 2,
      unit: "bucket",
      rate: 0,
      needsReview: true,
    });

    const bareUnpriced = parseVoiceBill("3 bag Asian Tile Adhesive");
    expect(bareUnpriced.bill.items[0]).toMatchObject({
      name: "Asian Tile Adhesive",
      qty: 3,
      unit: "bag",
      rate: 0,
      needsReview: true,
    });
  });
});
