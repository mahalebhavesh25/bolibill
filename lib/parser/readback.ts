import type { Bill, TargetLanguage } from "../types";

/**
 * Builds the localized 5-second TTS verification readback script across all 5 supported languages.
 */
export function buildReadbackText(
  bill: Bill,
  preferredLang?: TargetLanguage | string
): string {
  const count = bill.items.length;
  const totalFormatted = bill.grandTotal.toLocaleString("en-IN");
  const advFormatted = bill.advanceAmount.toLocaleString("en-IN");
  const cleanPref = String(preferredLang || "").trim().toLowerCase();
  const resolved: TargetLanguage =
    cleanPref.startsWith("mr")
      ? "mr"
      : cleanPref.startsWith("kn")
        ? "kn"
        : cleanPref.startsWith("ta")
          ? "ta"
          : cleanPref.startsWith("hi")
            ? "hi"
            : cleanPref.startsWith("en")
              ? "en"
              : bill.language === "hi-IN"
                ? "hi"
                : "en";

  if (resolved === "mr") {
    const docMr = bill.docType === "Estimate" ? "अंदाजपत्रक" : "बिल";
    const advPart =
      bill.advancePct > 0 ? `, ${bill.advancePct}% आगाऊ ${advFormatted} रुपये` : "";
    const gstPart = bill.gstEnabled ? " (18% GST सह)" : "";
    return `${bill.customerName} यांचे ${docMr} तयार आहे: ${count} वस्तू, एकूण ${totalFormatted} रुपये${gstPart}${advPart}. पाठवण्यासाठी 'हो' म्हणा किंवा बदलण्यासाठी Speak Fix दाबा.`;
  }

  if (resolved === "kn") {
    const docKn = bill.docType === "Estimate" ? "ಅಂದಾಜು ಪಟ್ಟಿ" : "ಬಿಲ್";
    const advPart =
      bill.advancePct > 0 ? `, ${bill.advancePct}% ಮುಂಗಡ ${advFormatted} ರೂಪಾಯಿ` : "";
    const gstPart = bill.gstEnabled ? " (18% GST ಸಹಿತ)" : "";
    return `${bill.customerName} ಅವರ ${docKn} ಸಿದ್ಧವಾಗಿದೆ: ${count} ವಸ್ತುಗಳು, ಒಟ್ಟು ${totalFormatted} ರೂಪಾಯಿ${gstPart}${advPart}. ಕಳುಹಿಸಲು 'Confirm' ಒತ್ತಿ ಅಥವಾ ತಿದ್ದಲು Speak Fix ಒತ್ತಿ.`;
  }

  if (resolved === "ta") {
    const docTa = bill.docType === "Estimate" ? "மதிப்பீடு" : "பில்";
    const advPart =
      bill.advancePct > 0 ? `, ${bill.advancePct}% முன்பணம் ${advFormatted} ரூபாய்` : "";
    const gstPart = bill.gstEnabled ? " (18% GST உடன்)" : "";
    return `${bill.customerName} அவர்களுக்கான ${docTa} தயார்: ${count} பொருட்கள், மொத்தம் ${totalFormatted} ரூபாய்${gstPart}${advPart}. அனுப்ப Confirm அழுத்தவும் அல்லது மாற்ற Speak Fix அழுத்தவும்.`;
  }

  if (resolved === "hi") {
    const docLabelHi = bill.docType === "Estimate" ? "estimate" : "bill";
    const advPart =
      bill.advancePct > 0
        ? `, ${bill.advancePct}% advance ${advFormatted} rupaye`
        : "";
    const gstPart = bill.gstEnabled ? " (18% GST sahit)" : "";
    const reviewPart = bill.items.some((i) => i.needsReview)
      ? " Kuch items ka rate check kar lijiye."
      : "";
    return `${bill.customerName} ka ${docLabelHi} taiyaar hai: ${count} items, total ${totalFormatted} rupaye${gstPart}${advPart}.${reviewPart} Bhejne ke liye Send dabaiye ya badalne ke liye Speak Fix dabaiye.`;
  }

  const advEn =
    bill.advancePct > 0
      ? `, ${bill.advancePct}% advance ₹${advFormatted}`
      : "";
  const gstEn = bill.gstEnabled ? " including 18% GST" : "";
  return `${bill.docType} for ${bill.customerName} is ready: ${count} items, grand total ₹${totalFormatted}${gstEn}${advEn}. Tap Confirm to send or Speak Fix to edit.`;
}
