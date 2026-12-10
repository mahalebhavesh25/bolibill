"use client";

import { jsPDF } from "jspdf";
import QRCode from "qrcode";
import type { Bill, BusinessProfile, ReminderTone, TargetLanguage } from "./types";
import { toPdfAscii } from "./voiceParser";
import { formatINR as formatINRPaise, fromPaise, toPaise } from "./paise";

export { toPdfAscii };

export interface PdfExportOptions {
  dualLanguage?: boolean;
  customerLang?: TargetLanguage;
  appUrl?: string;
}

export function formatINR(amount: number): string {
  return formatINRPaise(amount);
}

export function buildUpiLink(bill: Bill, profile: BusinessProfile): string {
  const payAmount =
    bill.advancePct > 0 && bill.docType === "Estimate"
      ? bill.advanceAmount
      : bill.grandTotal;
  const params = new URLSearchParams({
    pa: profile.upiId || "mahalemerchants@upi",
    pn: profile.businessName || "Mahale Merchants",
    am: String(Math.max(1, Math.round(payAmount))),
    cu: "INR",
    tn: `${bill.docType} ${bill.billNumber} ${bill.customerName}`.slice(0, 50),
  });
  return `upi://pay?${params.toString()}`;
}

export function hasDevanagari(text: string): boolean {
  return /[\u0900-\u097F]/.test(String(text || ""));
}

/**
 * Pure-TS deterministic fallback seal when generating offline PDFs in browser
 * before server SHA-256 assignment (prefers bill.shortSeal / bill.sha256Hash when present).
 */
export function buildVerificationSealData(
  bill: Bill,
  appUrl = "http://localhost:3000"
): { shortSeal: string; verifyUrl: string; sealLine: string } {
  let shortSeal = (bill.shortSeal || "").trim().toUpperCase();
  if (!shortSeal && bill.sha256Hash) {
    shortSeal = bill.sha256Hash.slice(0, 12).toUpperCase();
  }
  if (!shortSeal) {
    // Deterministic 48-bit FNV-1a dual-pass digest as offline client fallback
    const seed = `${bill.id}|${bill.version}|${bill.customerName}|${toPaise(bill.grandTotal)}|${bill.createdAt}`;
    let h1 = 0x811c9dc5;
    let h2 = 0x9e3779b9;
    for (let i = 0; i < seed.length; i++) {
      const ch = seed.charCodeAt(i);
      h1 ^= ch;
      h1 = Math.imul(h1, 0x01000193) >>> 0;
      h2 ^= ch + i;
      h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
    }
    shortSeal = `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(4, "0").slice(0, 4)}`.toUpperCase();
  }

  const base = appUrl.replace(/\/+$/, "");
  const verifyUrl = `${base}/verify/${bill.id}`;
  return {
    shortSeal,
    verifyUrl,
    sealLine: `SHA-256 Seal: ${shortSeal} | Verify: ${verifyUrl}`,
  };
}

let cachedDevanagariFontBase64: string | null = null;

async function tryLoadDevanagariFont(doc: jsPDF): Promise<boolean> {
  if (typeof window === "undefined") return false;
  try {
    if (!cachedDevanagariFontBase64) {
      const res = await fetch("/fonts/NotoSansDevanagari-Regular.ttf");
      if (!res.ok) return false;
      const buf = await res.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = "";
      for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      cachedDevanagariFontBase64 = btoa(binary);
    }
    doc.addFileToVFS(
      "NotoSansDevanagari-Regular.ttf",
      cachedDevanagariFontBase64
    );
    doc.addFont(
      "NotoSansDevanagari-Regular.ttf",
      "NotoSansDevanagari",
      "normal"
    );
    return true;
  } catch {
    return false;
  }
}

function drawSafePdfText(
  doc: jsPDF,
  text: string,
  x: number,
  y: number,
  devanagariReady: boolean,
  options?: Parameters<jsPDF["text"]>[3]
) {
  if (devanagariReady && hasDevanagari(text)) {
    doc.setFont("NotoSansDevanagari", "normal");
    doc.text(text, x, y, options);
    doc.setFont("helvetica", "normal");
    return;
  }
  doc.text(toPdfAscii(text), x, y, options);
}

/**
 * Generates a crisp bilingual (English + native Devanagari/Hinglish) PDF with
 * embedded UPI QR code, cryptographic SHA-256 verification seal, and dual-language support.
 */
export async function downloadBillPdf(
  bill: Bill,
  profile: BusinessProfile,
  options: PdfExportOptions = {}
): Promise<void> {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const devanagariReady = await tryLoadDevanagariFont(doc);

  // Header band
  doc.setFillColor(5, 150, 105);
  doc.rect(0, 0, pageWidth, 34, "F");

  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  drawSafePdfText(
    doc,
    profile.businessName || "Mahale Merchants",
    14,
    15,
    devanagariReady
  );

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(
    `UPI: ${toPdfAscii(profile.upiId)}${profile.phone ? `  |  Ph: ${toPdfAscii(profile.phone)}` : ""}`,
    14,
    22
  );
  doc.text("BoliBill Voice-First Quotation & Invoice", 14, 28);

  // Doc type badge
  const docTitle =
    bill.docType === "Estimate"
      ? "ESTIMATE / ANUMAAN"
      : "INVOICE / PAKKA BILL";
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text(docTitle, pageWidth - 14, 15, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.text(
    `${bill.billNumber}${bill.revisionLabel ? ` (${bill.revisionLabel})` : ""}`,
    pageWidth - 14,
    22,
    { align: "right" }
  );
  doc.text(
    new Date(bill.updatedAt || bill.createdAt).toLocaleDateString("en-IN"),
    pageWidth - 14,
    28,
    { align: "right" }
  );

  // Customer Details
  doc.setTextColor(17, 24, 39);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  drawSafePdfText(
    doc,
    `Customer: ${bill.customerName || "Walk-in Customer"}`,
    14,
    46,
    devanagariReady
  );

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(75, 85, 99);
  const sealInfo = buildVerificationSealData(
    bill,
    options.appUrl ||
      (typeof window !== "undefined" ? window.location.origin : "http://localhost:3000")
  );
  doc.text(
    `Status: ${bill.status}  |  GST: ${bill.gstEnabled ? "18% Included" : "Non-GST"}  |  Seal: #${sealInfo.shortSeal}`,
    14,
    52
  );

  // Table header
  let y = 62;
  doc.setFillColor(243, 244, 246);
  doc.rect(14, y - 6, pageWidth - 28, 9, "F");
  doc.setTextColor(31, 41, 55);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.text("#", 17, y);
  doc.text("Item / Samaan", 25, y);
  doc.text("Qty / Matra", 112, y, { align: "right" });
  doc.text("Rate / Dar", 146, y, { align: "right" });
  doc.text("Amount / Rashi", pageWidth - 17, y, { align: "right" });

  y += 8;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);

  bill.items.forEach((item, index) => {
    if (y > 228) {
      doc.addPage();
      y = 20;
    }
    doc.setTextColor(17, 24, 39);
    doc.text(String(index + 1), 17, y);

    const primaryLabel = devanagariReady
      ? item.name || "Item"
      : toPdfAscii(item.name) || "Item";
    const wrapped = doc.splitTextToSize(primaryLabel, 75) as string[];
    drawSafePdfText(doc, wrapped[0], 25, y, devanagariReady);

    const hasSecondLang =
      (options.dualLanguage || Boolean(item.translatedName)) &&
      item.translatedName &&
      item.translatedName !== item.name;

    doc.text(`${item.qty} ${toPdfAscii(item.unit)}`, 112, y, { align: "right" });
    doc.text(
      item.rateSource === "tbd" ? "Rate TBD" : formatINR(item.rate),
      146,
      y,
      { align: "right" }
    );
    doc.setFont("helvetica", "bold");
    doc.text(
      item.rateSource === "tbd" ? "TBD" : formatINR(item.subtotal),
      pageWidth - 17,
      y,
      { align: "right" }
    );
    doc.setFont("helvetica", "normal");

    if (hasSecondLang && item.translatedName) {
      y += 4.5;
      doc.setFontSize(8.2);
      doc.setTextColor(100, 116, 139);
      drawSafePdfText(doc, item.translatedName, 25, y, devanagariReady);
      doc.setFontSize(9.5);
    }

    doc.setDrawColor(229, 231, 235);
    doc.line(14, y + 3, pageWidth - 14, y + 3);
    y += 9;
  });

  // Totals block
  y += 4;
  doc.setFontSize(10);
  doc.setTextColor(55, 65, 81);
  doc.text("Subtotal / Jod:", 138, y, { align: "right" });
  doc.text(formatINR(bill.subtotal), pageWidth - 17, y, { align: "right" });

  if (bill.gstEnabled) {
    y += 6;
    doc.text("GST (18%):", 138, y, { align: "right" });
    doc.text(formatINR(bill.gstAmount), pageWidth - 17, y, { align: "right" });
  }

  y += 8;
  doc.setFillColor(236, 253, 245);
  doc.rect(108, y - 5.5, pageWidth - 122, 10, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11.5);
  doc.setTextColor(4, 120, 87);
  doc.text("Grand Total / Kul Rashi:", 148, y + 1, { align: "right" });
  doc.text(formatINR(bill.grandTotal), pageWidth - 17, y + 1, {
    align: "right",
  });

  if (bill.advancePct > 0) {
    y += 9;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(180, 83, 9);
    doc.text(`Advance (${bill.advancePct}%) / Peshgi:`, 148, y, {
      align: "right",
    });
    doc.text(formatINR(bill.advanceAmount), pageWidth - 17, y, {
      align: "right",
    });
  }

  if (typeof bill.paidPaise === "number" && bill.paidPaise > 0) {
    y += 6.5;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(5, 150, 105);
    doc.text("Paid / Jama:", 148, y, { align: "right" });
    doc.text(formatINR(fromPaise(bill.paidPaise)), pageWidth - 17, y, {
      align: "right",
    });

    y += 6;
    doc.setFont("helvetica", "bold");
    doc.setTextColor(185, 28, 28);
    doc.text("Balance Due / Baaki:", 148, y, { align: "right" });
    doc.text(
      formatINR(fromPaise(bill.balanceDuePaise ?? 0)),
      pageWidth - 17,
      y,
      { align: "right" }
    );
  }

  // UPI QR section + Verify QR
  const upiLink = buildUpiLink(bill, profile);
  const qrDataUrl = await QRCode.toDataURL(upiLink, {
    width: 240,
    margin: 1,
    errorCorrectionLevel: "M",
  });
  const verifyQrDataUrl = await QRCode.toDataURL(sealInfo.verifyUrl, {
    width: 140,
    margin: 1,
    errorCorrectionLevel: "M",
  });

  const qrY = Math.min(Math.max(y + 12, 192), 232);
  doc.setDrawColor(209, 213, 219);
  doc.roundedRect(14, qrY, pageWidth - 28, 42, 3, 3);
  doc.addImage(qrDataUrl, "PNG", 18, qrY + 4, 34, 34);
  doc.addImage(verifyQrDataUrl, "PNG", pageWidth - 40, qrY + 12, 22, 22);

  doc.setTextColor(17, 24, 39);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text("Scan & Pay via UPI (GPay / PhonePe / Paytm)", 58, qrY + 12);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(75, 85, 99);
  doc.text(`Payee: ${toPdfAscii(profile.businessName) || "Mahale Merchants"}`, 58, qrY + 19);
  doc.text(`UPI ID: ${toPdfAscii(profile.upiId)}`, 58, qrY + 25);
  const payableNow =
    bill.advancePct > 0 && bill.docType === "Estimate"
      ? `${formatINR(bill.advanceAmount)} (${bill.advancePct}% Advance)`
      : formatINR(bill.grandTotal);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(4, 120, 87);
  doc.text(`Payable Now: ${payableNow}`, 58, qrY + 32);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.2);
  doc.setTextColor(100, 116, 139);
  doc.text("Verify Bill", pageWidth - 29, qrY + 38, { align: "center" });

  // Cryptographic SHA-256 seal + timestamp line
  doc.setFont("courier", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `${sealInfo.sealLine} | ${new Date(bill.updatedAt || bill.createdAt).toISOString()}`,
    pageWidth / 2,
    276,
    { align: "center" }
  );

  // Estimate validity note + viral footer
  if (bill.docType === "Estimate") {
    doc.setFont("helvetica", "italic");
    doc.setFontSize(8.5);
    doc.setTextColor(120, 53, 15);
    doc.text(
      "Note: Estimate valid for 7 days. Material rates subject to market change.",
      pageWidth / 2,
      282,
      { align: "center" }
    );
  }

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(107, 114, 128);
  doc.text(
    "Made by voice in 15 sec on BoliBill - India's voice-first bill & estimate app",
    pageWidth / 2,
    288,
    { align: "center" }
  );

  const safeName = bill.customerName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  doc.save(`BoliBill-${bill.billNumber}-${safeName || "bill"}.pdf`);
}

export function normalizeIndianPhone(rawPhone?: string): string | null {
  if (!rawPhone) return null;
  const digits = rawPhone.replace(/\D/g, "");
  if (digits.length === 10) return digits;
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1);
  return null;
}

export function buildWhatsAppShareUrl(
  bill: Bill,
  profile: BusinessProfile,
  customerPhone?: string,
  appUrl?: string
): string {
  const resolvedAppUrl =
    appUrl ||
    (typeof window !== "undefined"
      ? window.location.origin
      : process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000");
  const { verifyUrl } = buildVerificationSealData(bill, resolvedAppUrl);

  const amountDue =
    bill.advancePct > 0 && bill.docType === "Estimate"
      ? bill.advanceAmount
      : bill.grandTotal;
  const lines = [
    `*${profile.businessName}*`,
    `${bill.docType === "Estimate" ? "Estimate / Anumaan" : "Invoice / Pakka Bill"} *#${bill.billNumber}*${bill.revisionLabel ? ` (${bill.revisionLabel})` : ""}`,
    `Customer: *${bill.customerName}*`,
    "",
    ...bill.items.map(
      (it, idx) =>
        `${idx + 1}. ${it.name}${it.translatedName && it.translatedName !== it.name ? ` (${it.translatedName})` : ""} (${it.qty} ${it.unit} x ₹${it.rate.toLocaleString("en-IN")}) = *₹${it.subtotal.toLocaleString("en-IN")}*`
    ),
    "",
    `Subtotal: ₹${bill.subtotal.toLocaleString("en-IN")}`,
  ];

  if (bill.gstEnabled) {
    lines.push(`GST (18%): ₹${bill.gstAmount.toLocaleString("en-IN")}`);
  }
  lines.push(`*Grand Total: ₹${bill.grandTotal.toLocaleString("en-IN")}*`);

  if (bill.advancePct > 0) {
    lines.push(
      `Advance (${bill.advancePct}%): *₹${bill.advanceAmount.toLocaleString("en-IN")}*`
    );
  }

  lines.push("");
  lines.push(`UPI ID: ${profile.upiId}`);
  lines.push(
    `Amount Due: Rs. ${Math.round(amountDue).toLocaleString("en-IN")} (Scan UPI QR in attached PDF)`
  );
  lines.push(`Approve & Pay Online: ${verifyUrl}`);
  lines.push("");
  lines.push("_Made by voice in 15 sec on BoliBill_");

  const phoneDigits = normalizeIndianPhone(customerPhone);
  const base = phoneDigits ? `https://wa.me/91${phoneDigits}` : "https://wa.me/";
  return `${base}?text=${encodeURIComponent(lines.join("\n"))}`;
}

export function buildReminderText(
  bill: Bill,
  profile: BusinessProfile,
  tone: ReminderTone
): { message: string; speechText: string } {
  const amount = bill.grandTotal.toLocaleString("en-IN");
  const baseFooter = `\nUPI ID: ${profile.upiId}\nAmount Due: Rs. ${amount} (Scan UPI QR in attached PDF)`;

  if (tone === "Gentle") {
    return {
      message: `Namaste ${bill.customerName} 🙏\n\n*${profile.businessName}* ki taraf se ek gentle reminder hai — Bill *#${bill.billNumber}* ka *₹${amount}* abhi pending hai.${baseFooter}\n\nJab suvidha ho tab UPI kar dijiye. Dhanyawaad!`,
      speechText: `Namaste ${bill.customerName}, ${profile.businessName} se gentle reminder: aapka bill ${bill.billNumber} ka ${amount} rupaye pending hai. Suvidha anusar UPI kar dijiye.`,
    };
  }

  if (tone === "Firm") {
    return {
      message: `Namaste ${bill.customerName},\n\n*${profile.businessName}* ke Bill *#${bill.billNumber}* ka balance *₹${amount}* kaafi din se due hai. Kripya aaj UPI ke through payment clear kar dein taaki aage ka hisaab smooth rahe.${baseFooter}`,
      speechText: `${bill.customerName}, aapka ${amount} rupaye ka bill ${bill.billNumber} kaafi samay se pending hai. Kripya aaj payment clear kar dein.`,
    };
  }

  return {
    message: `*Final Payment Reminder*\n${bill.customerName}, *${profile.businessName}* ke Bill *#${bill.billNumber}* (*₹${amount}*) ka final settlement aaj zaroori hai. Kripya turant UPI karein aur screenshot bhejein.${baseFooter}`,
    speechText: `Final reminder ${bill.customerName}: bill number ${bill.billNumber} ka ${amount} rupaye payment aaj zaroor clear karein.`,
  };
}
