import { describe, it, expect } from "vitest";
import QRCode from "qrcode";
import { jsPDF } from "jspdf";
import { buildUpiLink, formatINR, toPdfAscii } from "./exportHelpers";
import { parseVoiceBill } from "./voiceParser";
import { DEFAULT_PROFILE } from "./storage";

describe("exportHelpers PDF & UPI QR integrity", () => {
  it("normalizes non-ASCII / Unicode characters to clean ASCII for jsPDF Helvetica", () => {
    expect(toPdfAscii("Estimate / Anumaan — ₹34,500")).toBe(
      "Estimate / Anumaan - Rs. 34,500"
    );
    expect(toPdfAscii("Ramesh ji बिल")).toBe("Ramesh ji");
    expect(formatINR(34500)).toBe("Rs. 34,500");
  });

  it("generates a crisp UPI QR data URL and valid ASCII-safe jsPDF document", async () => {
    const { bill } = parseVoiceBill(
      "Ramesh ji ke 2BHK painting ka estimate banao: Asian Paints Royale 4 bucket 3,200 each, putty aur primer 4,500, labour 14,000, 50% advance—nahi, 4 nahi 5 bucket kar do."
    );
    const upiLink = buildUpiLink(bill, DEFAULT_PROFILE);
    expect(upiLink).toContain("upi://pay?");
    expect(upiLink).toContain("pa=sharmapaints%40upi");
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
});
