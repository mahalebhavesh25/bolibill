"use client";

import { jsPDF } from "jspdf";
import QRCode from "qrcode";
import type { Bill, BusinessProfile, ReminderTone } from "./types";
import { toPdfAscii } from "./voiceParser";

export { toPdfAscii };

export function formatINR(amount: number): string {
  return `Rs. ${Math.round(amount).toLocaleString("en-IN")}`;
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

/**
 * Generates a crisp bilingual (English + Romanized Hindi/Hinglish) PDF with
 * embedded UPI QR code using jsPDF + qrcode. Uses ASCII-safe Hinglish labels
 * so default PDF fonts never render garbled Devanagari glyphs.
 */
export async function downloadBillPdf(
  bill: Bill,
  profile: BusinessProfile
): Promise<void> {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();

  // Header band
  doc.setFillColor(5, 150, 105);
  doc.rect(0, 0, pageWidth, 34, "F");

  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.text(toPdfAscii(profile.businessName) || "Mahale Merchants", 14, 15);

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
  doc.text(`Grahak / Customer: ${toPdfAscii(bill.customerName) || "Walk-in Customer"}`, 14, 46);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(75, 85, 99);
  doc.text(
    `Status: ${bill.status}  |  GST Mode: ${bill.gstEnabled ? "18% GST Included" : "Non-GST Estimate/Bill"}`,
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
    if (y > 235) {
      doc.addPage();
      y = 20;
    }
    doc.setTextColor(17, 24, 39);
    doc.text(String(index + 1), 17, y);
    const wrapped = doc.splitTextToSize(toPdfAscii(item.name) || "Item", 75) as string[];
    doc.text(wrapped[0], 25, y);
    doc.text(`${item.qty} ${toPdfAscii(item.unit)}`, 112, y, { align: "right" });
    doc.text(formatINR(item.rate), 146, y, { align: "right" });
    doc.setFont("helvetica", "bold");
    doc.text(formatINR(item.subtotal), pageWidth - 17, y, { align: "right" });
    doc.setFont("helvetica", "normal");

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

  // UPI QR section
  const upiLink = buildUpiLink(bill, profile);
  const qrDataUrl = await QRCode.toDataURL(upiLink, {
    width: 240,
    margin: 1,
    errorCorrectionLevel: "M",
  });

  const qrY = Math.min(Math.max(y + 14, 195), 235);
  doc.setDrawColor(209, 213, 219);
  doc.roundedRect(14, qrY, pageWidth - 28, 42, 3, 3);
  doc.addImage(qrDataUrl, "PNG", 18, qrY + 4, 34, 34);

  doc.setTextColor(17, 24, 39);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text("Scan & Pay via UPI (GPay / PhonePe / Paytm)", 58, qrY + 13);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(75, 85, 99);
  doc.text(`Payee: ${toPdfAscii(profile.businessName) || "Mahale Merchants"}`, 58, qrY + 20);
  doc.text(`UPI ID: ${toPdfAscii(profile.upiId)}`, 58, qrY + 26);
  const payableNow =
    bill.advancePct > 0 && bill.docType === "Estimate"
      ? `${formatINR(bill.advanceAmount)} (${bill.advancePct}% Advance)`
      : formatINR(bill.grandTotal);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(4, 120, 87);
  doc.text(`Payable Now: ${payableNow}`, 58, qrY + 33);

  // Estimate validity note + viral footer
  if (bill.docType === "Estimate") {
    doc.setFont("helvetica", "italic");
    doc.setFontSize(8.5);
    doc.setTextColor(120, 53, 15);
    doc.text(
      "Note: Estimate valid for 7 days. Material rates subject to market change.",
      pageWidth / 2,
      281,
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
  customerPhone?: string
): string {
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
        `${idx + 1}. ${it.name} (${it.qty} ${it.unit} x ₹${it.rate.toLocaleString("en-IN")}) = *₹${it.subtotal.toLocaleString("en-IN")}*`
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

  if (tone === "Gentle") {
    const message = `Namaste ${bill.customerName}, ${profile.businessName} se chhota sa reminder tha — Bill #${bill.billNumber} (Rs. ${amount}) ka payment jab convenient ho UPI par kar dijiyega.\nUPI ID: ${profile.upiId}\nAmount Due: Rs. ${amount} (Scan UPI QR in attached PDF)\nDhanyawad!\n\n_Made by voice in 15 sec on BoliBill_`;
    const speechText = `Namaste ${bill.customerName}, ${profile.businessName} se chhota sa reminder tha. Aapka bill ${amount} rupaye pending hai, jab convenient ho UPI par bhej dijiyega. Dhanyawad.`;
    return { message, speechText };
  }

  if (tone === "Firm") {
    const message = `Namaste ${bill.customerName}, ${profile.businessName} ka Bill #${bill.billNumber} (Rs. ${amount}) abhi tak pending hai. Kripya aaj sham tak clear kar dein taaki aage ka material dispatch ho sake.\nUPI ID: ${profile.upiId}\nAmount Due: Rs. ${amount} (Scan UPI QR in attached PDF)\n\n_Made by voice in 15 sec on BoliBill_`;
    const speechText = `Namaste ${bill.customerName}, ${profile.businessName} ka ${amount} rupaye ka bill abhi tak pending hai. Kripya aaj sham tak UPI par payment clear kar dijiye.`;
    return { message, speechText };
  }

  const message = `Namaste ${bill.customerName}, ${profile.businessName} se final follow-up: Bill #${bill.billNumber} ka Rs. ${amount} kaafi dinon se overdue hai. Aaj hi UPI par payment complete karein aur screenshot bhej dein.\nUPI ID: ${profile.upiId}\nAmount Due: Rs. ${amount} (Scan UPI QR in attached PDF)\n\n_Made by voice in 15 sec on BoliBill_`;
  const speechText = `Namaste ${bill.customerName}, ${profile.businessName} se final reminder hai. Aapke ${amount} rupaye kaafi dinon se overdue hain. Kripya aaj hi UPI par payment complete karein.`;
  return { message, speechText };
}
