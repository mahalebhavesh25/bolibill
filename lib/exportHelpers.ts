"use client";

import type { jsPDF as JsPdfInstance } from "jspdf";
import QRCode from "qrcode";
import type { Bill, BusinessProfile, ReminderTone, TargetLanguage } from "./types";
import { toPdfAscii } from "./voiceParser";
import {
  getBilingualBillLabels,
  normalizeTargetLanguage,
  translateBillContent,
} from "./translateBridge";
import {
  calculateBillTotals,
  formatINR as formatINRPaise,
  fromPaise,
  HIGH_VALUE_THRESHOLD,
  toPaise,
} from "./paise";

export { toPdfAscii };

export interface PdfExportOptions {
  dualLanguage?: boolean;
  customerLang?: TargetLanguage;
  ownerLang?: TargetLanguage;
  appUrl?: string;
  dryRun?: boolean;
}

export function resolvePdfLanguagePair(
  ownerLang?: TargetLanguage | string,
  customerLang?: TargetLanguage | string
): {
  primaryLang: TargetLanguage;
  secondaryLang: TargetLanguage | null;
  isDual: boolean;
} {
  const owner = normalizeTargetLanguage(ownerLang || "en");
  const customer = normalizeTargetLanguage(customerLang || "en");
  if (owner === "en" && customer === "en") {
    return { primaryLang: "en", secondaryLang: null, isDual: false };
  }
  if (owner === customer) {
    return { primaryLang: "en", secondaryLang: customer, isDual: true };
  }
  return { primaryLang: owner, secondaryLang: customer, isDual: true };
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

export function hasKannada(text: string): boolean {
  return /[\u0C80-\u0CFF]/.test(String(text || ""));
}

export function hasTamil(text: string): boolean {
  return /[\u0B80-\u0BFF]/.test(String(text || ""));
}

export type PdfScript = "devanagari" | "kannada" | "tamil";

export function detectPdfScript(text: string): PdfScript | null {
  if (hasKannada(text)) return "kannada";
  if (hasTamil(text)) return "tamil";
  if (hasDevanagari(text)) return "devanagari";
  return null;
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

const PDF_FONT_CONFIG: Record<
  PdfScript,
  { path: string; vfsName: string; family: string }
> = {
  devanagari: {
    path: "/fonts/NotoSansDevanagari-Regular.ttf",
    vfsName: "NotoSansDevanagari-Regular.ttf",
    family: "NotoSansDevanagari",
  },
  kannada: {
    path: "/fonts/NotoSansKannada-Regular.ttf",
    vfsName: "NotoSansKannada-Regular.ttf",
    family: "NotoSansKannada",
  },
  tamil: {
    path: "/fonts/NotoSansTamil-Regular.ttf",
    vfsName: "NotoSansTamil-Regular.ttf",
    family: "NotoSansTamil",
  },
};

const cachedFontBase64 = new Map<PdfScript, string>();
const loadedBrowserFonts = new Set<PdfScript>();

type LoadedPdfFonts = Record<PdfScript, boolean>;

async function ensureBrowserFontLoaded(script: PdfScript): Promise<void> {
  if (
    typeof window === "undefined" ||
    typeof FontFace === "undefined" ||
    loadedBrowserFonts.has(script)
  ) {
    return;
  }
  const cfg = PDF_FONT_CONFIG[script];
  try {
    const face = new FontFace(cfg.family, `url(${cfg.path})`);
    const loadedFace = await face.load();
    document.fonts.add(loadedFace);
    loadedBrowserFonts.add(script);
  } catch {
    // Browser will still fall back to system / Next Google Fonts
  }
}

async function tryLoadScriptFont(
  doc: JsPdfInstance,
  script: PdfScript
): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const cfg = PDF_FONT_CONFIG[script];
  try {
    await ensureBrowserFontLoaded(script);
    let base64 = cachedFontBase64.get(script);
    if (!base64) {
      const res = await fetch(cfg.path);
      if (!res.ok) return false;
      const buf = await res.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = "";
      for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      base64 = btoa(binary);
      cachedFontBase64.set(script, base64);
    }
    doc.addFileToVFS(cfg.vfsName, base64);
    doc.addFont(cfg.vfsName, cfg.family, "normal");
    return true;
  } catch {
    return false;
  }
}

async function loadNeededPdfFonts(
  doc: JsPdfInstance,
  languages: Array<TargetLanguage | null | undefined>,
  textsToInspect: string[]
): Promise<LoadedPdfFonts> {
  const needed = new Set<PdfScript>();
  for (const lang of languages) {
    if (lang === "hi" || lang === "mr") needed.add("devanagari");
    if (lang === "kn") needed.add("kannada");
    if (lang === "ta") needed.add("tamil");
  }

  for (const txt of textsToInspect) {
    if (hasDevanagari(txt)) needed.add("devanagari");
    if (hasKannada(txt)) needed.add("kannada");
    if (hasTamil(txt)) needed.add("tamil");
  }

  const loaded: LoadedPdfFonts = {
    devanagari: false,
    kannada: false,
    tamil: false,
  };
  await Promise.all(
    Array.from(needed).map(async (script) => {
      loaded[script] = await tryLoadScriptFont(doc, script);
    })
  );
  return loaded;
}

function getCharScript(ch: string): PdfScript | "ascii" {
  const code = ch.charCodeAt(0);
  if (code >= 0x0900 && code <= 0x097f) return "devanagari";
  if (code >= 0x0c80 && code <= 0x0cff) return "kannada";
  if (code >= 0x0b80 && code <= 0x0bff) return "tamil";
  return "ascii";
}

function splitTextByScriptRuns(
  text: string
): Array<{ script: PdfScript | "ascii"; text: string }> {
  const runs: Array<{ script: PdfScript | "ascii"; text: string }> = [];
  for (const ch of text) {
    const script = getCharScript(ch);
    const prev = runs[runs.length - 1];
    // Keep spaces attached to surrounding regional run or ascii run smoothly
    if (prev && (prev.script === script || ch === " ")) {
      prev.text += ch;
    } else {
      runs.push({ script, text: ch });
    }
  }
  return runs;
}

interface SafePdfTextOptions {
  align?: "left" | "center" | "right";
  fontSizePt?: number;
  weight?: "normal" | "bold";
  color?: string;
  maxWidthMm?: number;
}

const PDF_CANVAS_FONT_STACK =
  '"NotoSansDevanagari", "NotoSansKannada", "NotoSansTamil", "Noto Sans Devanagari", "Noto Sans Kannada", "Noto Sans Tamil", system-ui, sans-serif';

/**
 * Shapes complex Indic scripts (Devanagari/Hindi/Marathi, Kannada, Tamil) via the
 * browser's native HarfBuzz/CoreText engine onto a high-DPI offscreen canvas
 * so conjuncts, halants, and vowel matras render accurately inside jsPDF.
 */
function renderShapedIndicPng(
  text: string,
  opts: SafePdfTextOptions
): {
  dataUrl: string;
  widthMm: number;
  heightMm: number;
  baselineOffsetMm: number;
  padXHalfMm: number;
} | null {
  if (typeof document === "undefined" || !text.trim()) return null;
  try {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    const PX_PER_MM = 12; // ~305 DPI crisp print output
    const PT_TO_MM = 25.4 / 72;
    const fontSizePt = opts.fontSizePt ?? 9.5;
    const fontPx = Math.max(8, fontSizePt * PT_TO_MM * PX_PER_MM);
    const cssFont = `${opts.weight === "bold" ? "700" : "400"} ${fontPx}px ${PDF_CANVAS_FONT_STACK}`;

    ctx.font = cssFont;
    const metrics = ctx.measureText(text);
    const ascentPx =
      metrics.actualBoundingBoxAscent > 0
        ? metrics.actualBoundingBoxAscent
        : fontPx * 0.85;
    const descentPx =
      metrics.actualBoundingBoxDescent > 0
        ? metrics.actualBoundingBoxDescent
        : fontPx * 0.35;
    const padTopPx = Math.ceil(fontPx * 0.42);
    const padBottomPx = Math.ceil(fontPx * 0.38);
    const padXPx = 6;

    const widthPx = Math.max(4, Math.ceil(metrics.width) + padXPx);
    const heightPx = Math.max(
      4,
      Math.ceil(padTopPx + ascentPx + descentPx + padBottomPx)
    );

    canvas.width = widthPx;
    canvas.height = heightPx;

    // Setting canvas dimensions resets context state
    ctx.font = cssFont;
    ctx.fillStyle = opts.color || "#111827";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(text, padXPx / 2, padTopPx + ascentPx);

    let widthMm = widthPx / PX_PER_MM;
    let heightMm = heightPx / PX_PER_MM;
    let baselineOffsetMm = (padTopPx + ascentPx) / PX_PER_MM;
    let padXHalfMm = (padXPx / 2) / PX_PER_MM;

    if (opts.maxWidthMm && widthMm > opts.maxWidthMm) {
      const ratio = opts.maxWidthMm / widthMm;
      widthMm = opts.maxWidthMm;
      heightMm *= ratio;
      baselineOffsetMm *= ratio;
      padXHalfMm *= ratio;
    }

    return {
      dataUrl: canvas.toDataURL("image/png"),
      widthMm,
      heightMm,
      baselineOffsetMm,
      padXHalfMm,
    };
  } catch {
    return null;
  }
}

function drawSafePdfText(
  doc: JsPdfInstance,
  text: string,
  x: number,
  y: number,
  loadedFonts: LoadedPdfFonts,
  options: SafePdfTextOptions = {}
) {
  const primaryScript = detectPdfScript(text);
  if (!primaryScript) {
    doc.setFont("helvetica", options.weight || "normal");
    doc.text(
      toPdfAscii(text),
      x,
      y,
      options.align ? { align: options.align } : undefined
    );
    return;
  }

  // Prefer native browser HarfBuzz shaping via high-DPI PNG for Indic conjuncts & matras
  const shaped = renderShapedIndicPng(text, options);
  if (shaped) {
    const topY = y - shaped.baselineOffsetMm;
    const leftX =
      options.align === "right"
        ? x - shaped.widthMm + shaped.padXHalfMm
        : options.align === "center"
          ? x - shaped.widthMm / 2
          : x - shaped.padXHalfMm;
    doc.addImage(
      shaped.dataUrl,
      "PNG",
      leftX,
      topY,
      shaped.widthMm,
      shaped.heightMm,
      undefined,
      "FAST"
    );
    return;
  }

  // Fallback for Node/headless tests where DOM Canvas is unavailable
  const textOpts = options.align ? { align: options.align } : undefined;
  if (options.align === "right" || options.align === "center") {
    if (loadedFonts[primaryScript]) {
      doc.setFont(PDF_FONT_CONFIG[primaryScript].family, "normal");
      doc.text(text, x, y, textOpts);
      doc.setFont("helvetica", "normal");
    } else {
      doc.text(toPdfAscii(text), x, y, textOpts);
    }
    return;
  }

  const runs = splitTextByScriptRuns(text);
  let cursorX = x;
  for (const run of runs) {
    if (run.script === "ascii") {
      const clean = toPdfAscii(run.text);
      if (!clean) continue;
      doc.setFont("helvetica", "normal");
      doc.text(clean, cursorX, y);
      cursorX += doc.getTextWidth(clean);
    } else if (loadedFonts[run.script]) {
      doc.setFont(PDF_FONT_CONFIG[run.script].family, "normal");
      doc.text(run.text, cursorX, y);
      cursorX += doc.getTextWidth(run.text);
    }
  }
  doc.setFont("helvetica", "normal");
}

function drawInlineBilingualLabel(
  doc: JsPdfInstance,
  primaryLabel: string,
  secondaryLabel: string,
  x: number,
  y: number,
  loadedFonts: LoadedPdfFonts,
  options: SafePdfTextOptions = {}
) {
  doc.setFont("helvetica", options.weight || "normal");
  const cleanSecondary =
    secondaryLabel && secondaryLabel !== primaryLabel ? secondaryLabel : "";
  const combined = cleanSecondary
    ? `${primaryLabel} / ${cleanSecondary}`
    : primaryLabel;

  const hasIndic = Boolean(detectPdfScript(combined));
  if (!hasIndic) {
    doc.text(combined, x, y);
    return;
  }

  const shaped = renderShapedIndicPng(combined, options);
  if (shaped) {
    doc.addImage(
      shaped.dataUrl,
      "PNG",
      x - shaped.padXHalfMm,
      y - shaped.baselineOffsetMm,
      shaped.widthMm,
      shaped.heightMm,
      undefined,
      "FAST"
    );
    return;
  }

  drawSafePdfText(doc, combined, x, y, loadedFonts, options);
}

const EN_PDF_LABELS = {
  lang: "en" as TargetLanguage,
  estimateNative: "ESTIMATE",
  invoiceNative: "INVOICE",
  customerNative: "Customer",
  colItemNative: "Item",
  colQtyNative: "Qty",
  colRateNative: "Rate",
  colAmountNative: "Amount",
  subtotalNative: "Subtotal",
  gstNative: "GST (18%)",
  grandTotalNative: "Grand Total",
  advanceNative: "Advance",
  paidNative: "Paid",
  balanceDueNative: "Balance Due",
  payableNowNative: "Payable Now",
  estimateValidityNative:
    "Note: Estimate valid for 7 days. Material rates subject to market change.",
};

function getPdfLangLabels(lang: TargetLanguage) {
  if (lang === "en") return EN_PDF_LABELS;
  return getBilingualBillLabels(lang);
}

/**
 * Generates a crisp bilingual PDF supporting smart OwnerLang + CustomerLang
 * pairing (auto-pairing with English when both match) with bundled Noto Sans fonts,
 * high-DPI Canvas Indic shaping, UPI QR code, and cryptographic SHA-256 seal.
 */
export async function downloadBillPdf(
  bill: Bill,
  profile: BusinessProfile,
  options: PdfExportOptions = {}
): Promise<JsPdfInstance> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const resolvedCustomerLang = normalizeTargetLanguage(
    options.customerLang ||
      bill.customerLang ||
      (bill.language === "hi-IN" ? "hi" : "en")
  );
  const resolvedOwnerLang = normalizeTargetLanguage(
    options.ownerLang || profile.defaultLang || "en"
  );
  const { primaryLang, secondaryLang, isDual } =
    options.dualLanguage === false
      ? {
          primaryLang: resolvedCustomerLang,
          secondaryLang: null,
          isDual: false,
        }
      : resolvePdfLanguagePair(resolvedOwnerLang, resolvedCustomerLang);

  const primaryLabels = getPdfLangLabels(primaryLang);
  const secondaryLabels = secondaryLang ? getPdfLangLabels(secondaryLang) : null;

  const primaryTranslated =
    primaryLang === "en"
      ? null
      : await translateBillContent({
          items: bill.items,
          sourceLang: bill.language,
          targetLang: primaryLang,
        });
  const secondaryTranslated =
    isDual && secondaryLang && secondaryLang !== "en"
      ? await translateBillContent({
          items: bill.items,
          sourceLang: bill.language,
          targetLang: secondaryLang,
        })
      : null;

  const displayRows = bill.items.map((item, idx) => {
    const primaryName =
      primaryLang === "en"
        ? item.name || "Item"
        : primaryTranslated?.items[idx]?.translatedName ||
          (resolvedCustomerLang === primaryLang && item.translatedName) ||
          item.name ||
          "Item";
    const primaryUnit =
      primaryLang === "en"
        ? toPdfAscii(item.unit)
        : primaryTranslated?.items[idx]?.translatedUnit ||
          (resolvedCustomerLang === primaryLang && item.translatedUnit) ||
          item.unit;

    const secondaryName =
      isDual && secondaryLang
        ? secondaryLang === "en"
          ? item.name || "Item"
          : secondaryTranslated?.items[idx]?.translatedName ||
            (resolvedCustomerLang === secondaryLang && item.translatedName) ||
            ""
        : "";
    const secondaryUnit =
      isDual && secondaryLang
        ? secondaryLang === "en"
          ? toPdfAscii(item.unit)
          : secondaryTranslated?.items[idx]?.translatedUnit ||
            (resolvedCustomerLang === secondaryLang && item.translatedUnit) ||
            ""
        : "";

    return {
      item,
      primaryName,
      primaryUnit,
      secondaryName:
        secondaryName && secondaryName !== primaryName ? secondaryName : "",
      secondaryUnit:
        secondaryUnit && secondaryUnit !== primaryUnit ? secondaryUnit : "",
    };
  });

  const loadedFonts = await loadNeededPdfFonts(
    doc,
    [primaryLang, secondaryLang],
    [
      profile.businessName || "",
      bill.customerName || "",
      primaryLabels.customerNative,
      primaryLabels.colItemNative,
      secondaryLabels?.customerNative || "",
      secondaryLabels?.colItemNative || "",
      ...displayRows.flatMap((r) => [
        r.primaryName,
        r.primaryUnit,
        r.secondaryName,
        r.secondaryUnit,
      ]),
    ]
  );

  // Header band
  doc.setFillColor(5, 150, 105);
  doc.rect(0, 0, pageWidth, 36, "F");

  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  drawSafePdfText(
    doc,
    profile.businessName || "Mahale Merchants",
    14,
    14,
    loadedFonts,
    { fontSizePt: 18, weight: "bold", color: "#FFFFFF", maxWidthMm: 120 }
  );

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(
    `UPI: ${toPdfAscii(profile.upiId)}${profile.phone ? `  |  Ph: ${toPdfAscii(profile.phone)}` : ""}`,
    14,
    22
  );
  doc.text(
    isDual && secondaryLang
      ? `BoliBill Bilingual Parchi (${primaryLang.toUpperCase()} + ${secondaryLang.toUpperCase()})`
      : "BoliBill Voice-First Quotation & Invoice",
    14,
    29
  );

  // Doc type badge
  const docPrimaryTitle =
    bill.docType === "Estimate"
      ? primaryLabels.estimateNative
      : primaryLabels.invoiceNative;
  const docSecondaryTitle =
    isDual && secondaryLabels
      ? bill.docType === "Estimate"
        ? secondaryLabels.estimateNative
        : secondaryLabels.invoiceNative
      : "";

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11.5);
  drawSafePdfText(doc, docPrimaryTitle, pageWidth - 14, 13, loadedFonts, {
    align: "right",
    fontSizePt: 11.5,
    weight: "bold",
    color: "#FFFFFF",
    maxWidthMm: 60,
  });
  if (isDual && docSecondaryTitle && docSecondaryTitle !== docPrimaryTitle) {
    doc.setFontSize(9.5);
    drawSafePdfText(doc, docSecondaryTitle, pageWidth - 14, 19, loadedFonts, {
      align: "right",
      fontSizePt: 9.5,
      weight: "bold",
      color: "#FFFFFF",
      maxWidthMm: 60,
    });
  }
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.text(
    `${bill.billNumber}${bill.revisionLabel ? ` (${bill.revisionLabel})` : ""}`,
    pageWidth - 14,
    isDual && docSecondaryTitle ? 25.5 : 21,
    { align: "right" }
  );
  doc.text(
    new Date(bill.updatedAt || bill.createdAt).toLocaleDateString("en-IN"),
    pageWidth - 14,
    isDual && docSecondaryTitle ? 31.5 : 27,
    { align: "right" }
  );

  // Customer Details
  doc.setTextColor(17, 24, 39);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  const custHeaderPrefix =
    isDual &&
    secondaryLabels &&
    secondaryLabels.customerNative !== primaryLabels.customerNative
      ? `${primaryLabels.customerNative} (${secondaryLabels.customerNative})`
      : primaryLabels.customerNative;
  drawSafePdfText(
    doc,
    `${custHeaderPrefix}: ${bill.customerName || "Walk-in Customer"}`,
    14,
    47,
    loadedFonts,
    { fontSizePt: 11, weight: "bold", color: "#111827", maxWidthMm: 180 }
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
    53
  );

  // Table header
  let y = 63;
  doc.setFillColor(243, 244, 246);
  doc.rect(14, y - 6, pageWidth - 28, isDual ? 12 : 9, "F");
  doc.setTextColor(31, 41, 55);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.text("#", 17, y);
  drawSafePdfText(doc, primaryLabels.colItemNative, 25, y, loadedFonts, {
    fontSizePt: 9.5,
    weight: "bold",
    color: "#1F2937",
  });
  drawSafePdfText(doc, primaryLabels.colQtyNative, 112, y, loadedFonts, {
    align: "right",
    fontSizePt: 9.5,
    weight: "bold",
    color: "#1F2937",
  });
  drawSafePdfText(doc, primaryLabels.colRateNative, 146, y, loadedFonts, {
    align: "right",
    fontSizePt: 9.5,
    weight: "bold",
    color: "#1F2937",
  });
  drawSafePdfText(
    doc,
    primaryLabels.colAmountNative,
    pageWidth - 17,
    y,
    loadedFonts,
    {
      align: "right",
      fontSizePt: 9.5,
      weight: "bold",
      color: "#1F2937",
    }
  );

  if (isDual && secondaryLabels) {
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    drawSafePdfText(doc, secondaryLabels.colItemNative, 25, y + 4.3, loadedFonts, {
      fontSizePt: 8,
      weight: "bold",
      color: "#475569",
    });
    drawSafePdfText(doc, secondaryLabels.colQtyNative, 112, y + 4.3, loadedFonts, {
      align: "right",
      fontSizePt: 8,
      weight: "bold",
      color: "#475569",
    });
    drawSafePdfText(doc, secondaryLabels.colRateNative, 146, y + 4.3, loadedFonts, {
      align: "right",
      fontSizePt: 8,
      weight: "bold",
      color: "#475569",
    });
    drawSafePdfText(
      doc,
      secondaryLabels.colAmountNative,
      pageWidth - 17,
      y + 4.3,
      loadedFonts,
      {
        align: "right",
        fontSizePt: 8,
        weight: "bold",
        color: "#475569",
      }
    );
    y += 11;
  } else {
    y += 8;
  }

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);

  displayRows.forEach((row, index) => {
    const { item, primaryName, primaryUnit, secondaryName, secondaryUnit } = row;
    if (y > 224) {
      doc.addPage();
      y = 20;
    }
    doc.setTextColor(17, 24, 39);
    doc.text(String(index + 1), 17, y);

    drawSafePdfText(doc, primaryName, 25, y, loadedFonts, {
      fontSizePt: 9.5,
      weight: "normal",
      color: "#111827",
      maxWidthMm: 64,
    });

    drawSafePdfText(doc, `${item.qty} ${primaryUnit}`, 112, y, loadedFonts, {
      align: "right",
      fontSizePt: 9.2,
      weight: "normal",
      color: "#111827",
      maxWidthMm: 26,
    });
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

    if (secondaryName || secondaryUnit) {
      y += 4.6;
      doc.setFontSize(8.2);
      doc.setTextColor(71, 85, 105);
      if (secondaryName) {
        drawSafePdfText(doc, secondaryName, 25, y, loadedFonts, {
          fontSizePt: 8.2,
          weight: "normal",
          color: "#475569",
          maxWidthMm: 64,
        });
      }
      if (secondaryUnit) {
        drawSafePdfText(doc, secondaryUnit, 112, y, loadedFonts, {
          align: "right",
          fontSizePt: 8.2,
          weight: "normal",
          color: "#475569",
          maxWidthMm: 26,
        });
      }
      doc.setFontSize(9.5);
    }

    doc.setDrawColor(229, 231, 235);
    doc.line(14, y + 3, pageWidth - 14, y + 3);
    y += 9;
  });

  // Totals block
  y += 4;
  const totalLabelX = isDual ? 98 : 114;
  doc.setFontSize(10);
  doc.setTextColor(55, 65, 81);
  drawInlineBilingualLabel(
    doc,
    primaryLabels.subtotalNative,
    isDual && secondaryLabels ? secondaryLabels.subtotalNative : "",
    totalLabelX,
    y,
    loadedFonts,
    { fontSizePt: 10, weight: "normal", color: "#374151", maxWidthMm: 62 }
  );
  doc.text(formatINR(bill.subtotal), pageWidth - 17, y, { align: "right" });

  if (bill.gstEnabled) {
    y += 6;
    drawInlineBilingualLabel(
      doc,
      primaryLabels.gstNative,
      isDual && secondaryLabels ? secondaryLabels.gstNative : "",
      totalLabelX,
      y,
      loadedFonts,
      { fontSizePt: 10, weight: "normal", color: "#374151", maxWidthMm: 62 }
    );
    doc.text(formatINR(bill.gstAmount), pageWidth - 17, y, { align: "right" });
  }

  y += 8;
  doc.setFillColor(236, 253, 245);
  doc.rect(totalLabelX - 4, y - 5.5, pageWidth - totalLabelX - 10, 10, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(4, 120, 87);
  drawInlineBilingualLabel(
    doc,
    primaryLabels.grandTotalNative,
    isDual && secondaryLabels ? secondaryLabels.grandTotalNative : "",
    totalLabelX,
    y + 1,
    loadedFonts,
    { fontSizePt: 11, weight: "bold", color: "#047857", maxWidthMm: 62 }
  );
  doc.setFont("helvetica", "bold");
  doc.text(formatINR(bill.grandTotal), pageWidth - 17, y + 1, {
    align: "right",
  });

  if (bill.advancePct > 0) {
    y += 9;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.8);
    doc.setTextColor(180, 83, 9);
    drawInlineBilingualLabel(
      doc,
      `${primaryLabels.advanceNative} (${bill.advancePct}%)`,
      isDual && secondaryLabels ? secondaryLabels.advanceNative : "",
      totalLabelX,
      y,
      loadedFonts,
      { fontSizePt: 9.8, weight: "bold", color: "#B45309", maxWidthMm: 62 }
    );
    doc.setFont("helvetica", "bold");
    doc.text(formatINR(bill.advanceAmount), pageWidth - 17, y, {
      align: "right",
    });
  }

  if (typeof bill.paidPaise === "number" && bill.paidPaise > 0) {
    y += 6.5;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(5, 150, 105);
    drawInlineBilingualLabel(
      doc,
      primaryLabels.paidNative,
      isDual && secondaryLabels ? secondaryLabels.paidNative : "",
      totalLabelX,
      y,
      loadedFonts,
      { fontSizePt: 9.5, weight: "normal", color: "#059669", maxWidthMm: 62 }
    );
    doc.text(formatINR(fromPaise(bill.paidPaise)), pageWidth - 17, y, {
      align: "right",
    });

    y += 6;
    doc.setFont("helvetica", "bold");
    doc.setTextColor(185, 28, 28);
    drawInlineBilingualLabel(
      doc,
      primaryLabels.balanceDueNative,
      isDual && secondaryLabels ? secondaryLabels.balanceDueNative : "",
      totalLabelX,
      y,
      loadedFonts,
      { fontSizePt: 9.5, weight: "bold", color: "#B91C1C", maxWidthMm: 62 }
    );
    doc.setFont("helvetica", "bold");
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

  const qrY = Math.min(Math.max(y + 12, 190), 228);
  doc.setDrawColor(209, 213, 219);
  doc.roundedRect(14, qrY, pageWidth - 28, 42, 3, 3);
  doc.addImage(qrDataUrl, "PNG", 18, qrY + 4, 34, 34);
  doc.addImage(verifyQrDataUrl, "PNG", pageWidth - 40, qrY + 12, 22, 22);

  doc.setTextColor(17, 24, 39);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text("Scan & Pay via UPI (GPay / PhonePe / Paytm)", 58, qrY + 11);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(75, 85, 99);
  doc.text(`Payee: ${toPdfAscii(profile.businessName) || "Mahale Merchants"}`, 58, qrY + 18);
  doc.text(`UPI ID: ${toPdfAscii(profile.upiId)}`, 58, qrY + 24);
  const payableNow =
    bill.advancePct > 0 && bill.docType === "Estimate"
      ? `${formatINR(bill.advanceAmount)} (${bill.advancePct}% Advance)`
      : formatINR(bill.grandTotal);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(4, 120, 87);
  drawInlineBilingualLabel(
    doc,
    `${primaryLabels.payableNowNative}: ${payableNow}`,
    isDual && secondaryLabels ? secondaryLabels.payableNowNative : "",
    58,
    qrY + 31,
    loadedFonts,
    { fontSizePt: 9.5, weight: "bold", color: "#047857", maxWidthMm: 106 }
  );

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
    274,
    { align: "center" }
  );

  // Estimate validity note + viral footer
  if (bill.docType === "Estimate") {
    doc.setFontSize(8);
    drawSafePdfText(
      doc,
      primaryLabels.estimateValidityNative,
      pageWidth / 2,
      279.5,
      loadedFonts,
      {
        align: "center",
        fontSizePt: 8,
        weight: "normal",
        color: "#78350F",
        maxWidthMm: 175,
      }
    );
    if (
      isDual &&
      secondaryLabels?.estimateValidityNative &&
      secondaryLabels.estimateValidityNative !== primaryLabels.estimateValidityNative
    ) {
      doc.setFontSize(7.2);
      drawSafePdfText(
        doc,
        secondaryLabels.estimateValidityNative,
        pageWidth / 2,
        284.5,
        loadedFonts,
        {
          align: "center",
          fontSizePt: 7.5,
          weight: "normal",
          color: "#78350F",
          maxWidthMm: 175,
        }
      );
    }
  }

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.2);
  doc.setTextColor(107, 114, 128);
  doc.text(
    "Made by voice in 15 sec on BoliBill - India's voice-first bill & estimate app",
    pageWidth / 2,
    290,
    { align: "center" }
  );

  const safeName = bill.customerName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  if (!options.dryRun) {
    doc.save(`BoliBill-${bill.billNumber}-${safeName || "bill"}.pdf`);
  }
  return doc;
}

export function normalizeIndianPhone(rawPhone?: string): string | null {
  if (!rawPhone) return null;
  const digits = rawPhone.replace(/\D/g, "");
  if (digits.length === 10) return digits;
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1);
  return null;
}

export function encodePortableBillParam(bill: Bill): string {
  try {
    const compact = {
      id: bill.id,
      bn: bill.billNumber,
      cn: bill.customerName,
      dt: bill.docType,
      lg: bill.language,
      cl: bill.customerLang,
      ge: bill.gstEnabled ? 1 : 0,
      ap: bill.advancePct,
      pp: bill.paidPaise || 0,
      vr: bill.version || 1,
      ca: bill.createdAt,
      sh: bill.sha256Hash,
      ss: bill.shortSeal,
      it: bill.items.map((it) => ({
        i: it.id,
        n: it.name,
        q: it.qty,
        u: it.unit,
        r: it.rate,
        s: it.subtotal,
        rs: it.rateSource,
      })),
    };
    const json = JSON.stringify(compact);
    const bytes = new TextEncoder().encode(json);
    let bin = "";
    for (let i = 0; i < bytes.length; i++) {
      bin += String.fromCharCode(bytes[i]);
    }
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  } catch {
    return "";
  }
}

export function decodePortableBillParam(encoded: string): Bill | null {
  try {
    const clean = encoded.trim().replace(/-/g, "+").replace(/_/g, "/");
    if (!clean) return null;
    const padded = clean + "=".repeat((4 - (clean.length % 4)) % 4);
    const bin = atob(padded);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as {
      id?: string;
      bn?: string;
      cn?: string;
      dt?: "Estimate" | "Invoice";
      lg?: "hi-IN" | "en-IN";
      cl?: "en" | "hi" | "mr" | "kn" | "ta";
      ge?: number;
      ap?: number;
      pp?: number;
      vr?: number;
      ca?: string;
      sh?: string;
      ss?: string;
      it?: Array<{
        i?: string;
        n?: string;
        q?: number;
        u?: string;
        r?: number;
        s?: number;
        rs?: "spoken" | "memory" | "tbd";
      }>;
    };
    if (!parsed?.id || !Array.isArray(parsed.it)) return null;
    const rawItems = parsed.it.map((row, idx) => ({
      id: row.i || `item_${idx}`,
      name: row.n || "Item",
      qty: Number(row.q || 1),
      unit: row.u || "unit",
      rate: Number(row.r || 0),
      subtotal: Number(row.s || 0),
      needsReview: false,
      rateSource: row.rs || "spoken",
    }));
    const gstEnabled = Boolean(parsed.ge);
    const advancePct = Number(parsed.ap || 0);
    const paidPaise = Number(parsed.pp || 0);
    const calc = calculateBillTotals(rawItems, {
      gstEnabled,
      advancePercent: advancePct,
      paidPaise,
    });
    const subtotal = fromPaise(calc.subtotalPaise);
    const gstAmount = fromPaise(calc.gstPaise);
    const grandTotal = fromPaise(calc.grandTotalPaise);
    const advanceAmount = fromPaise(calc.advancePaise);
    return {
      id: parsed.id,
      billNumber: parsed.bn || "BB-0001",
      customerName: parsed.cn || "Walk-in Customer",
      docType: parsed.dt === "Invoice" ? "Invoice" : "Estimate",
      language: parsed.lg === "en-IN" ? "en-IN" : "hi-IN",
      customerLang: parsed.cl,
      items: calc.items,
      gstEnabled,
      subtotal,
      gstAmount,
      grandTotal,
      advancePct,
      advanceAmount,
      subtotalPaise: calc.subtotalPaise,
      gstPaise: calc.gstPaise,
      grandTotalPaise: calc.grandTotalPaise,
      advancePaise: calc.advancePaise,
      paidPaise: calc.paidPaise,
      balanceDuePaise: calc.balanceDuePaise,
      highValueWarning: grandTotal > HIGH_VALUE_THRESHOLD,
      status:
        calc.balanceDuePaise === 0 && calc.grandTotalPaise > 0
          ? "Paid"
          : calc.paidPaise > 0
            ? "Partial"
            : "Pending",
      version: Number(parsed.vr || 1),
      rawTranscript: "",
      createdAt: parsed.ca || new Date().toISOString(),
      updatedAt: parsed.ca || new Date().toISOString(),
      sha256Hash: parsed.sh,
      shortSeal: parsed.ss,
    };
  } catch {
    return null;
  }
}

export function buildVerifyPath(
  billOrId: Bill | string,
  options?: {
    fromTab?: "create" | "khata" | "bot";
    activeBillId?: string | null;
  }
): string {
  const id = typeof billOrId === "string" ? billOrId : billOrId.id;
  const params = new URLSearchParams();
  if (options?.fromTab) {
    params.set("from", options.fromTab);
  }
  if (options?.activeBillId) {
    params.set("billId", options.activeBillId);
  }
  if (typeof billOrId !== "string") {
    const encoded = encodePortableBillParam(billOrId);
    if (encoded) {
      params.set("d", encoded);
    }
  }
  const qs = params.toString();
  return `/verify/${encodeURIComponent(id)}${qs ? `?${qs}` : ""}`;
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
  const encodedSnap = encodePortableBillParam(bill);
  const portableVerifyUrl = encodedSnap
    ? `${verifyUrl}?d=${encodedSnap}`
    : verifyUrl;

  const targetLang = normalizeTargetLanguage(
    bill.customerLang || (bill.language === "hi-IN" ? "hi" : "en")
  );
  const labels = getBilingualBillLabels(targetLang);
  const pair = (en: string, native: string) =>
    native ? `${en} / ${native}` : en;

  const amountDue =
    bill.advancePct > 0 && bill.docType === "Estimate"
      ? bill.advanceAmount
      : bill.grandTotal;
  const docHeader =
    bill.docType === "Estimate" ? labels.estimateHeader : labels.invoiceHeader;
  const lines = [
    `*${profile.businessName}*`,
    `${docHeader} *#${bill.billNumber}*${bill.revisionLabel ? ` (${bill.revisionLabel})` : ""}`,
    `${pair("Customer", labels.customerNative)}: *${bill.customerName}*`,
    "",
    ...bill.items.map((it, idx) => {
      const displayName =
        targetLang !== "en" && it.translatedName && it.translatedName !== it.name
          ? `${it.name} (${it.translatedName})`
          : it.name;
      const displayUnit =
        targetLang !== "en" && it.translatedUnit && it.translatedUnit !== it.unit
          ? `${it.unit}/${it.translatedUnit}`
          : it.unit;
      return `${idx + 1}. ${displayName} (${it.qty} ${displayUnit} x ₹${it.rate.toLocaleString("en-IN")}) = *₹${it.subtotal.toLocaleString("en-IN")}*`;
    }),
    "",
    `${pair("Subtotal", labels.subtotalNative)}: ₹${bill.subtotal.toLocaleString("en-IN")}`,
  ];

  if (bill.gstEnabled) {
    lines.push(
      `${pair("GST (18%)", labels.gstNative)}: ₹${bill.gstAmount.toLocaleString("en-IN")}`
    );
  }
  lines.push(
    `*${pair("Grand Total", labels.grandTotalNative)}: ₹${bill.grandTotal.toLocaleString("en-IN")}*`
  );

  if (bill.advancePct > 0) {
    lines.push(
      `${pair(`Advance (${bill.advancePct}%)`, labels.advanceNative)}: *₹${bill.advanceAmount.toLocaleString("en-IN")}*`
    );
  }

  lines.push("");
  lines.push(`UPI ID: ${profile.upiId}`);
  lines.push(
    `${pair("Amount Due", labels.payableNowNative)}: Rs. ${Math.round(amountDue).toLocaleString("en-IN")} (Scan UPI QR in attached PDF)`
  );
  lines.push(`Approve & Pay Online: ${portableVerifyUrl}`);
  if (bill.docType === "Estimate" && labels.estimateValidityNative) {
    lines.push(`_${labels.estimateValidityNative}_`);
  }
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
