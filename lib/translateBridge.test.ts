import { describe, it, expect, afterEach } from "vitest";
import {
  getBilingualBillLabels,
  normalizeTargetLanguage,
  translateBillContent,
  translateUnitOffline,
} from "./translateBridge";
import type { BillItem } from "./types";

describe("AB2 Asymmetric Buyer-Seller Language Bridge", () => {
  const origGemini = process.env.GEMINI_API_KEY;

  afterEach(() => {
    if (origGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = origGemini;
  });

  const sampleItems: BillItem[] = [
    {
      id: "i1",
      name: "Asian Paints Royale",
      qty: 5,
      unit: "bucket",
      rate: 3200,
      ratePaise: 320000,
      subtotal: 16000,
      subtotalPaise: 1600000,
      needsReview: false,
    },
    {
      id: "i2",
      name: "Painter Labour",
      qty: 6,
      unit: "day",
      rate: 800,
      ratePaise: 80000,
      subtotal: 4800,
      subtotalPaise: 480000,
      needsReview: false,
    },
  ];

  it("normalizes supported target languages with safe 'en' default", () => {
    expect(normalizeTargetLanguage("mr-IN")).toBe("mr");
    expect(normalizeTargetLanguage("hi-IN")).toBe("hi");
    expect(normalizeTargetLanguage("kn")).toBe("kn");
    expect(normalizeTargetLanguage("ta")).toBe("ta");
    expect(normalizeTargetLanguage("fr")).toBe("en");
  });

  it("translates items offline into Hindi, Marathi, Kannada, and Tamil without API keys", async () => {
    delete process.env.GEMINI_API_KEY;

    const hiRes = await translateBillContent({ items: sampleItems, targetLang: "hi" });
    expect(hiRes.mode).toBe("local-zero-key");
    expect(hiRes.items[0].translatedName).toBe("एशियन पेंट्स रॉयल");
    expect(hiRes.items[1].translatedUnit).toBe("दिन");

    const mrRes = await translateBillContent({ items: sampleItems, targetLang: "mr" });
    expect(mrRes.items[0].translatedUnit).toBe("बादली");
    expect(mrRes.items[1].translatedName).toBe("पेंटर मजुरी / लेबर");

    const knRes = await translateBillContent({ items: sampleItems, targetLang: "kn" });
    expect(knRes.items[0].translatedName).toBe("ಏಷ್ಯನ್ ಪೇಂಟ್ಸ್ ರಾಯಲ್");

    const taRes = await translateBillContent({ items: sampleItems, targetLang: "ta" });
    expect(taRes.items[0].translatedName).toBe("ஏசியன் பெயிண்ட்ஸ் ராயல்");
  });

  it("strictly locks numeric qty, rate, paise, and subtotals during translation", async () => {
    delete process.env.GEMINI_API_KEY;
    const result = await translateBillContent({
      items: sampleItems,
      notes: "Estimate valid for 7 days",
      targetLang: "mr",
    });
    expect(result.items[0].qty).toBe(5);
    expect(result.items[0].rate).toBe(3200);
    expect(result.items[0].ratePaise).toBe(320000);
    expect(result.items[0].subtotal).toBe(16000);
    expect(result.items[0].subtotalPaise).toBe(1600000);
    expect(result.translatedNotes).toContain("7");
  });

  it("translates trade units deterministically via offline unit glossary", () => {
    expect(translateUnitOffline("coil", "hi")).toBe("कॉइल");
    expect(translateUnitOffline("bag", "mr")).toBe("गोणी");
    expect(translateUnitOffline("piece", "ta")).toBe("துண்டு");
    expect(translateUnitOffline("bucket", "kn")).toBe("ಬಕೆಟ್");
  });

  it("translates compound/custom contractor items cleanly offline and prevents cross-language carryover", async () => {
    delete process.env.GEMINI_API_KEY;
    const customItems: BillItem[] = [
      {
        id: "c1",
        name: "8-way MCB Box",
        qty: 1,
        unit: "piece",
        rate: 1450,
        ratePaise: 145000,
        subtotal: 1450,
        subtotalPaise: 145000,
        needsReview: false,
        translatedName: "पुराना मराठी नाव",
      },
      {
        id: "c2",
        name: "Bathroom Waterproofing",
        qty: 1,
        unit: "job",
        rate: 3800,
        ratePaise: 380000,
        subtotal: 3800,
        subtotalPaise: 380000,
        needsReview: false,
      },
    ];

    const knRes = await translateBillContent({ items: customItems, targetLang: "kn" });
    expect(knRes.items[0].translatedName).toBe("8-way ಎಂಸಿಬಿ ಬಾಕ್ಸ್");
    expect(knRes.items[1].translatedName).toBe("ಬಾತ್ರೂಮ್ ವಾಟರ್‌ಪ್ರೂಫಿಂಗ್");
    expect(knRes.items[0].qty).toBe(1);
    expect(knRes.items[0].rate).toBe(1450);

    const taRes = await translateBillContent({ items: customItems, targetLang: "ta" });
    expect(taRes.items[0].translatedName).toBe("8-way எம்சிபி பாக்ஸ்");
    expect(taRes.items[1].translatedName).toBe("பாத்ரூம் வாட்டர்ப்ரூபிங்");
  });

  it("provides localized bilingual document labels for all 5 customer languages", () => {
    const en = getBilingualBillLabels("en");
    expect(en.estimateHeader).toBe("ESTIMATE");
    expect(en.grandTotalNative).toBe("");

    const hi = getBilingualBillLabels("hi");
    expect(hi.estimateNative).toBe("अनुमान");
    expect(hi.grandTotalNative).toBe("कुल राशि");

    const mr = getBilingualBillLabels("mr");
    expect(mr.estimateNative).toBe("अंदाजपत्रक");
    expect(mr.colItemNative).toBe("वस्तू");
    expect(mr.subtotalNative).toBe("उप-एकूण");

    const kn = getBilingualBillLabels("kn");
    expect(kn.estimateNative).toBe("ಅಂದಾಜು ಪಟ್ಟಿ");
    expect(kn.grandTotalNative).toBe("ಒಟ್ಟು ಮೊತ್ತ");

    const ta = getBilingualBillLabels("ta");
    expect(ta.estimateNative).toBe("மதிப்பீடு");
    expect(ta.grandTotalNative).toBe("மொத்த தொகை");
  });
});
