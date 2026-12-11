import fs from "fs";
import path from "path";
import { describe, it, expect } from "vitest";
import QRCode from "qrcode";
import { jsPDF } from "jspdf";
import {
  buildUpiLink,
  buildVerificationSealData,
  buildWhatsAppShareUrl,
  buildReminderText,
  decodePortableBillParam,
  detectPdfScript,
  downloadBillPdf,
  encodePortableBillParam,
  formatINR,
  hasDevanagari,
  hasKannada,
  hasTamil,
  normalizeIndianPhone,
  resolvePdfLanguagePair,
  toPdfAscii,
} from "./exportHelpers";
import { parseVoiceBill } from "./voiceParser";
import { DEFAULT_PROFILE } from "./storage";

describe("exportHelpers PDF, UPI QR & WhatsApp integrity", () => {
  it("normalizes non-ASCII / Unicode characters to clean ASCII for jsPDF Helvetica", () => {
    expect(toPdfAscii("Estimate / Anumaan — ₹34,500")).toBe(
      "Estimate / Anumaan - Rs. 34,500"
    );
    expect(toPdfAscii("Ramesh ji बिल")).toBe("Ramesh ji");
    expect(formatINR(34500)).toBe("Rs. 34,500");
  });

  it("generates a crisp UPI QR data URL with Mahale Merchants default profile", async () => {
    const { bill } = parseVoiceBill(
      "Ramesh ji ke 2BHK painting ka estimate banao: Asian Paints Royale 4 bucket 3,200 each, putty aur primer 4,500, labour 14,000, 50% advance—nahi, 4 nahi 5 bucket kar do."
    );
    expect(DEFAULT_PROFILE.businessName).toBe("Mahale Merchants");
    expect(DEFAULT_PROFILE.upiId).toBe("mahalemerchants@upi");

    const upiLink = buildUpiLink(bill, DEFAULT_PROFILE);
    expect(upiLink).toContain("upi://pay?");
    expect(upiLink).toContain("pa=mahalemerchants%40upi");
    expect(upiLink).toContain("am=17250");

    const qrDataUrl = await QRCode.toDataURL(upiLink, {
      width: 240,
      margin: 1,
      errorCorrectionLevel: "M",
    });
    expect(qrDataUrl.startsWith("data:image/png;base64,")).toBe(true);

    const doc = new jsPDF({ unit: "mm", format: "a4" });
    doc.setFont("helvetica", "bold");
    doc.text("ESTIMATE / ANUMAAN", 14, 15);
    doc.text("Grand Total / Kul Rashi: Rs. 34,500", 14, 25);
    doc.text("Advance (50%) / Peshgi: Rs. 17,250", 14, 35);
    doc.addImage(qrDataUrl, "PNG", 18, 45, 34, 34);

    const pdfBytes = doc.output("arraybuffer");
    expect(pdfBytes.byteLength).toBeGreaterThan(1000);
  });

  it("formats clean WhatsApp text without raw upi://pay URLs and supports unsaved 10-digit numbers", () => {
    const { bill } = parseVoiceBill(
      "Ramesh ji ke 2BHK painting ka estimate banao: Asian Paints Royale 5 bucket 3,200 each, putty aur primer 4,500, labour 14,000, 50% advance"
    );

    const genericUrl = buildWhatsAppShareUrl(bill, DEFAULT_PROFILE);
    expect(genericUrl.startsWith("https://wa.me/?text=")).toBe(true);
    const decodedGeneric = decodeURIComponent(genericUrl.split("text=")[1]);
    expect(decodedGeneric).not.toContain("upi://pay");
    expect(decodedGeneric).toContain("UPI ID: mahalemerchants@upi");
    expect(decodedGeneric).toContain(
      "Amount Due / अभी देय: Rs. 17,250 (Scan UPI QR in attached PDF)"
    );
    expect(decodedGeneric).toContain(`/verify/${bill.id}`);

    expect(normalizeIndianPhone("+91 98765 43210")).toBe("9876543210");
    const directUrl = buildWhatsAppShareUrl(bill, DEFAULT_PROFILE, "9876543210");
    expect(directUrl.startsWith("https://wa.me/919876543210?text=")).toBe(true);

    const reminder = buildReminderText(bill, DEFAULT_PROFILE, "Gentle");
    expect(reminder.message).not.toContain("upi://pay");
    expect(reminder.message).toContain("UPI ID: mahalemerchants@upi");
  });

  it("builds deterministic SHA-256 verification seal and verify URL for PDFs (F5)", () => {
    const { bill } = parseVoiceBill(
      "Bhavesh ji ka estimate banao: Asian Paints Royale 5 bucket 3200 each"
    );
    const sealA = buildVerificationSealData(
      { ...bill, sha256Hash: "abcdef1234567890abcdef1234567890" },
      "https://bolibill.vercel.app"
    );
    expect(sealA.shortSeal).toBe("ABCDEF123456");
    expect(sealA.verifyUrl).toBe(`https://bolibill.vercel.app/verify/${bill.id}`);
    expect(sealA.sealLine).toContain("SHA-256 Seal: ABCDEF123456");

    const fallbackSeal1 = buildVerificationSealData(bill);
    const fallbackSeal2 = buildVerificationSealData(bill);
    expect(fallbackSeal1.shortSeal).toHaveLength(12);
    expect(fallbackSeal1.shortSeal).toBe(fallbackSeal2.shortSeal);
  });

  it("detects Devanagari script and includes dual-language labels in WhatsApp output (F4/AB2)", () => {
    expect(hasDevanagari("रमेश जी")).toBe(true);
    expect(hasDevanagari("Ramesh ji")).toBe(false);

    const { bill } = parseVoiceBill(
      "Ramesh ji ka estimate banao: Royale 2 bucket 3200 each"
    );
    bill.items[0].translatedName = "रॉयल पेंट";
    const url = buildWhatsAppShareUrl(bill, DEFAULT_PROFILE);
    const decoded = decodeURIComponent(url.split("text=")[1]);
    expect(decoded).toContain("Royale (रॉयल पेंट)");
    expect(decoded).toContain(`/verify/${bill.id}?d=`);
  });

  it("encodes and decodes portable base64url bill snapshots across devices", () => {
    const { bill } = parseVoiceBill(
      "रमेश जी ka estimate banao: Royale 3 bucket 3200 each"
    );
    const taggedBill = {
      ...bill,
      sha256Hash: "abcdef1234567890abcdef1234567890",
      shortSeal: "ABCDEF123456",
    };
    const encoded = encodePortableBillParam(taggedBill);
    expect(encoded.length).toBeGreaterThan(20);
    expect(encoded).not.toMatch(/[+/=]/);

    const decoded = decodePortableBillParam(encoded);
    expect(decoded).not.toBeNull();
    expect(decoded?.id).toBe(taggedBill.id);
    expect(decoded?.customerName).toBe(taggedBill.customerName);
    expect(decoded?.items[0].name).toBe(taggedBill.items[0].name);
    expect(decoded?.sha256Hash).toBe(taggedBill.sha256Hash);
    expect(decodePortableBillParam("not-valid-base64!!!")).toBeNull();
  });

  it("supports customer language in WhatsApp share, regional script detection, and multi-script jsPDF registration", async () => {
    expect(hasKannada("ಏಷ್ಯನ್ ಪೇಂಟ್ಸ್")).toBe(true);
    expect(hasTamil("ஏசியன் பெயிண்ட்ஸ்")).toBe(true);
    expect(detectPdfScript("अंदाजपत्रक")).toBe("devanagari");
    expect(detectPdfScript("ಅಂದಾಜು ಪಟ್ಟಿ")).toBe("kannada");
    expect(detectPdfScript("மதிப்பீடு")).toBe("tamil");
    expect(detectPdfScript("Estimate")).toBeNull();

    const { bill } = parseVoiceBill(
      "Kiran ji ka estimate banao: Royale 2 bucket 3200 each"
    );

    const mrUrl = buildWhatsAppShareUrl(
      { ...bill, customerLang: "mr" },
      DEFAULT_PROFILE
    );
    const mrText = decodeURIComponent(mrUrl.split("text=")[1]);
    expect(mrText).toContain("Estimate / अंदाजपत्रक");
    expect(mrText).toContain("Grand Total / एकूण रक्कम");
    expect(mrText).not.toContain("Anumaan");

    const knUrl = buildWhatsAppShareUrl(
      { ...bill, customerLang: "kn" },
      DEFAULT_PROFILE
    );
    const knText = decodeURIComponent(knUrl.split("text=")[1]);
    expect(knText).toContain("Estimate / ಅಂದಾಜು ಪಟ್ಟಿ");
    expect(knText).toContain("Grand Total / ಒಟ್ಟು ಮೊತ್ತ");

    const taUrl = buildWhatsAppShareUrl(
      { ...bill, customerLang: "ta" },
      DEFAULT_PROFILE
    );
    const taText = decodeURIComponent(taUrl.split("text=")[1]);
    expect(taText).toContain("Estimate / மதிப்பீடு");
    expect(taText).toContain("Subtotal / கூட்டுத்தொகை");

    const enUrl = buildWhatsAppShareUrl(
      { ...bill, customerLang: "en" },
      DEFAULT_PROFILE
    );
    const enText = decodeURIComponent(enUrl.split("text=")[1]);
    expect(enText).toContain("ESTIMATE *#");
    expect(enText).not.toContain("Anumaan");

    // Verify all 3 regional TTF fonts exist in public/fonts and register cleanly in jsPDF
    for (const fontName of [
      "NotoSansDevanagari-Regular.ttf",
      "NotoSansKannada-Regular.ttf",
      "NotoSansTamil-Regular.ttf",
    ]) {
      const fontPath = path.join(process.cwd(), "public", "fonts", fontName);
      const buf = fs.readFileSync(fontPath);
      expect(buf.byteLength).toBeGreaterThan(50000);
      const doc = new jsPDF();
      doc.addFileToVFS(fontName, buf.toString("base64"));
      doc.addFont(fontName, fontName.replace("-Regular.ttf", ""), "normal");
    }

    for (const lang of ["en", "hi", "mr", "kn", "ta"] as const) {
      const generatedDoc = await downloadBillPdf(
        { ...bill, customerLang: lang },
        DEFAULT_PROFILE,
        { dualLanguage: lang !== "en", customerLang: lang, dryRun: true }
      );
      expect(generatedDoc.output("arraybuffer").byteLength).toBeGreaterThan(1000);
    }

    // Smart OwnerLang + CustomerLang pairing (auto-pairs with English when both match)
    expect(resolvePdfLanguagePair("en", "en")).toEqual({
      primaryLang: "en",
      secondaryLang: null,
      isDual: false,
    });
    expect(resolvePdfLanguagePair("mr", "mr")).toEqual({
      primaryLang: "en",
      secondaryLang: "mr",
      isDual: true,
    });
    expect(resolvePdfLanguagePair("mr", "kn")).toEqual({
      primaryLang: "mr",
      secondaryLang: "kn",
      isDual: true,
    });

    const crossScriptPdf = await downloadBillPdf(
      { ...bill, customerLang: "kn" },
      { ...DEFAULT_PROFILE, defaultLang: "mr" },
      { ownerLang: "mr", customerLang: "kn", dryRun: true }
    );
    expect(crossScriptPdf.output("arraybuffer").byteLength).toBeGreaterThan(1000);
  });
});
