import { describe, it, expect } from "vitest";
import QRCode from "qrcode";
import { jsPDF } from "jspdf";
import {
  buildUpiLink,
  buildVerificationSealData,
  buildWhatsAppShareUrl,
  buildReminderText,
  formatINR,
  hasDevanagari,
  normalizeIndianPhone,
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
      "Amount Due: Rs. 17,250 (Scan UPI QR in attached PDF)"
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
  });
});
