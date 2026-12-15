import { generateGeminiJson } from "@/lib/ai/geminiClient";
import { getConfiguredApiKey } from "@/lib/env";
import { computeBillHash } from "@/lib/integrity";
import { findCustomerByName } from "@/lib/ledgerService";
import { toPaise } from "@/lib/paise";
import { reconcileItemRates } from "@/lib/rateMemory";
import {
  normalizeTargetLanguage,
  translateBillContent,
} from "@/lib/translateBridge";
import type {
  Bill,
  BillItem,
  BillLanguage,
  DocType,
  LangResolutionSource,
  ParseResult,
  TargetLanguage,
} from "@/lib/types";
import {
  applyVoiceFix,
  buildReadbackText,
  detectLedgerIntent,
  detectTranscriptLanguage,
  normalizeUnit,
  parseVoiceBill,
  recalculateBill,
  toPdfAscii,
  type LedgerIntent,
} from "@/lib/voiceParser";

export type ParseMode = "create" | "fix" | "scope";

export interface ParseVoiceInput {
  transcript: string;
  mode: ParseMode;
  existingBill?: Bill;
  customerLang?: string;
  spokenLang?: string;
  ownerLang?: string;
}

export interface ParseVoiceResponse extends ParseResult {
  detectedLang?: TargetLanguage;
  customerLang?: TargetLanguage;
  langSource?: LangResolutionSource;
  ledgerIntent: LedgerIntent;
  engine: "gemini-cloud" | "local-zero-key";
  model: string;
  changeSummary: string;
}

interface GeminiExtractedItem {
  name?: string;
  qty?: number;
  unit?: string;
  rate?: number;
}

interface GeminiExtractedPayload {
  customerName?: string;
  docType?: "Estimate" | "Invoice";
  gstEnabled?: boolean;
  advancePct?: number;
  items?: GeminiExtractedItem[];
  changeSummary?: string;
}

const SYSTEM_PROMPT = `You are a structured voice-billing extractor for Indian micro-contractors and local suppliers (painters, electricians, plumbers, hardware dealers).
Understand Devanagari Hindi/Marathi, Hinglish, Hindi, Marathi, and English voice transcripts.

Rules:
1. Handle Indian spoken numbers and fractions ("saade chaar hazaar" = 4500, "dedh lakh" = 150000, "dhai hazaar" = 2500, "पांच" = 5, "pachas percent" = 50).
2. Handle mid-sentence self-corrections ("nahi", "नहीं", "sorry", "badal do", "kar do"): apply the correction ONLY to the specific item whose original quantity/unit matches the replaced value (e.g., in "Asian Paints Royale 4 bucket 3,200 each, putty 4,500 — nahi, 4 nahi 5 bucket kar do", update Asian Paints Royale from 4 to 5 buckets and keep Putty at qty 1 rate 4500). Output ONLY the final corrected qty/rate, NEVER duplicate rows.
3. For mode "fix": apply the spoken edit (e.g., "labour 14000 nahi 15000 kar do", "GST hata do", "50% advance") onto existingBill and return the complete updated fields plus a concise changeSummary string (e.g., "Updated Labour to Rs. 15,000").
4. For mode "scope": append the newly spoken scope items onto existingBill's items (or merge cleanly without losing existing items) and return a concise changeSummary string.
5. Output clean Latin/English ASCII customerName, item names, and normalized English trade units (map badli/balti -> "bucket", goni/bori/katta -> "bag", dabbe -> "dabba", din/divas -> "din") so jsPDF renders zero garbled glyphs (e.g., "Bhavesh ji", "Asian Paints Royale", "Putty & Primer").
6. Return ONLY valid JSON matching this schema:
{
  "customerName": "string",
  "docType": "Estimate" | "Invoice",
  "gstEnabled": boolean,
  "advancePct": number,
  "items": [{ "name": "string", "qty": number, "unit": "string", "rate": number }],
  "changeSummary": "string"
}
7. Do NOT calculate or return subtotal, gstAmount, grandTotal, or advanceAmount—TypeScript computes all math deterministically.`;

function detectLanguageHint(
  transcript: string,
  fallback?: BillLanguage
): BillLanguage {
  if (/[\u0900-\u097F]/.test(transcript)) return "hi-IN";
  if (
    /\b(ka|ke|ki|banao|lagao|hata|nahi|kar\s+do|aur|dabba|peti|hazaar|lakh|saade|dedh|rupaye)\b/i.test(
      transcript
    )
  ) {
    return "hi-IN";
  }
  return fallback || "en-IN";
}

function isGeminiExtractResult(
  parsed: unknown
): parsed is GeminiExtractedPayload | GeminiExtractedPayload[] {
  const candidate = Array.isArray(parsed) ? parsed[0] : parsed;
  return Boolean(
    candidate &&
      typeof candidate === "object" &&
      Array.isArray((candidate as GeminiExtractedPayload).items)
  );
}

function buildBillFromGemini(
  extracted: GeminiExtractedPayload,
  transcript: string,
  mode: ParseMode,
  existingBill?: Bill
): ParseResult {
  const now = new Date().toISOString();
  const baseVersion = existingBill?.version || 1;
  const nextVersion =
    mode === "scope" && existingBill ? baseVersion + 1 : baseVersion;
  const existingItems = Array.isArray(existingBill?.items)
    ? existingBill.items
    : [];

  const docType: DocType =
    extracted.docType === "Invoice" || extracted.docType === "Estimate"
      ? extracted.docType
      : existingBill?.docType || "Estimate";

  const items: BillItem[] = (extracted.items || []).map((raw, idx) => {
    const existingMatch = existingItems[idx];
    const cleanName = toPdfAscii(raw.name || "") || "Misc Item";
    const cleanUnit = normalizeUnit(toPdfAscii(raw.unit || "") || "unit");
    const qty = Number.isFinite(Number(raw.qty)) ? Number(raw.qty) : 1;
    const rate = Number.isFinite(Number(raw.rate)) ? Number(raw.rate) : 0;
    return {
      id: existingMatch?.id || `item_${Date.now()}_${idx}`,
      name: cleanName,
      qty,
      unit: cleanUnit,
      rate,
      subtotal: 0,
      needsReview: false,
    };
  });

  const draft: Bill = {
    id: existingBill?.id || `bill_${Math.random().toString(36).slice(2, 9)}`,
    billNumber:
      existingBill?.billNumber ||
      `BB-${Math.floor(1000 + Math.random() * 9000)}`,
    customerName:
      toPdfAscii(extracted.customerName || "") ||
      existingBill?.customerName ||
      "Walk-in Customer",
    docType,
    language: detectLanguageHint(transcript, existingBill?.language),
    items,
    gstEnabled:
      typeof extracted.gstEnabled === "boolean"
        ? extracted.gstEnabled
        : existingBill?.gstEnabled || false,
    subtotal: 0,
    gstAmount: 0,
    grandTotal: 0,
    advancePct:
      typeof extracted.advancePct === "number" &&
      Number.isFinite(extracted.advancePct)
        ? extracted.advancePct
        : existingBill?.advancePct || 0,
    advanceAmount: 0,
    highValueWarning: false,
    status: existingBill?.status || "Pending",
    version: nextVersion,
    revisionLabel:
      nextVersion > 1
        ? `Revised v${nextVersion}`
        : existingBill?.revisionLabel,
    rawTranscript: existingBill
      ? `${existingBill.rawTranscript}\n${mode === "fix" ? "[Fix]" : "+"} ${transcript}`
      : transcript,
    createdAt: existingBill?.createdAt || now,
    updatedAt: now,
  };

  const bill = recalculateBill(draft);
  const summary = toPdfAscii(extracted.changeSummary || "");
  const warnings: string[] = [];
  for (const it of bill.items) {
    if (it.needsReview) warnings.push(`${it.name}: ${it.warning || "Needs review"}`);
  }
  if (bill.highValueWarning) {
    warnings.push(
      `High-value bill (> ₹5,00,000): ₹${bill.grandTotal.toLocaleString("en-IN")}.`
    );
  }

  return {
    bill,
    appliedCorrections: summary ? [summary] : [],
    warnings,
    readbackText: buildReadbackText(bill),
  };
}

function runLocalFallback(
  transcript: string,
  mode: ParseMode,
  existingBill?: Bill
): ParseResult {
  if (mode === "fix" && existingBill && Array.isArray(existingBill.items)) {
    return applyVoiceFix(existingBill, transcript);
  }
  if (mode === "scope" && existingBill && Array.isArray(existingBill.items)) {
    return parseVoiceBill(transcript, existingBill);
  }
  return parseVoiceBill(transcript);
}

async function enrichParseResult(
  result: ParseResult,
  transcript: string,
  requestedCustomerLang?: string,
  spokenLangHint?: string,
  ownerLangHint?: string
): Promise<ParseResult> {
  let enrichedItems = result.bill.items;
  try {
    enrichedItems = reconcileItemRates(result.bill.items);
  } catch {
    // Graceful skip if SQLite isn't writable
  }

  const detectedLang: TargetLanguage = spokenLangHint
    ? normalizeTargetLanguage(spokenLangHint)
    : detectTranscriptLanguage(transcript);

  let savedCustomerPref: TargetLanguage | null = null;
  try {
    const existingCustomer = findCustomerByName(result.bill.customerName);
    if (existingCustomer?.preferredLangExplicit) {
      savedCustomerPref = existingCustomer.preferredLang;
    }
  } catch {
    // Ignore SQLite lookup failure
  }

  const normalizedOwnerLang = ownerLangHint
    ? normalizeTargetLanguage(ownerLangHint)
    : null;
  let resolvedLang: TargetLanguage = normalizedOwnerLang || "hi";
  let langSource: LangResolutionSource = "default";

  if (requestedCustomerLang) {
    resolvedLang = normalizeTargetLanguage(requestedCustomerLang);
    langSource = "manual";
  } else if (savedCustomerPref) {
    resolvedLang = savedCustomerPref;
    langSource = "saved";
  } else if (detectedLang) {
    resolvedLang = detectedLang;
    langSource = "detected";
  }

  if (resolvedLang !== "en") {
    const bridge = await translateBillContent({
      items: enrichedItems,
      sourceLang: result.bill.language,
      targetLang: resolvedLang,
    });
    enrichedItems = bridge.items;
  }

  const recalculated = recalculateBill({
    ...result.bill,
    items: enrichedItems,
    customerLang: resolvedLang,
    detectedLang,
    langSource,
  });

  const seal = computeBillHash({
    billId: recalculated.id,
    version: recalculated.version,
    customerName: recalculated.customerName,
    items: recalculated.items,
    grandTotalPaise:
      recalculated.grandTotalPaise ?? toPaise(recalculated.grandTotal),
    createdAt: recalculated.createdAt,
  });

  recalculated.sha256Hash = seal.fullHash;
  recalculated.shortSeal = seal.shortSeal;

  return {
    ...result,
    bill: recalculated,
    readbackText: buildReadbackText(recalculated, normalizedOwnerLang || undefined),
  };
}

/**
 * Orchestrates voice-transcript parsing: tries Gemini Cloud extraction (with
 * primary -> fallback model retry) when `GEMINI_API_KEY` is configured, falls
 * back deterministically to the local zero-key parser, and computes all totals,
 * paise values, rate reconciliation, translations, and SHA-256 seals in TypeScript.
 */
export async function parseVoiceTranscript(
  input: ParseVoiceInput
): Promise<ParseVoiceResponse> {
  const { transcript, mode, existingBill, customerLang, spokenLang, ownerLang } =
    input;

  const ledgerIntent: LedgerIntent =
    mode === "create"
      ? detectLedgerIntent(transcript)
      : { type: "bill_parse" };

  const apiKey = getConfiguredApiKey("GEMINI_API_KEY");

  if (apiKey) {
    const safeItems = Array.isArray(existingBill?.items)
      ? existingBill.items.map(({ name, qty, unit, rate }) => ({
          name,
          qty,
          unit,
          rate,
        }))
      : [];

    const userPrompt = existingBill
      ? `Mode: ${mode}\nExisting Bill JSON:\n${JSON.stringify({
          customerName: existingBill.customerName || "Walk-in Customer",
          docType: existingBill.docType || "Estimate",
          gstEnabled: Boolean(existingBill.gstEnabled),
          advancePct: Number(existingBill.advancePct || 0),
          items: safeItems,
        })}\n\nNew Spoken Transcript:\n"${transcript}"`
      : `Mode: ${mode}\nSpoken Transcript:\n"${transcript}"`;

    const geminiAttempt = await generateGeminiJson<
      GeminiExtractedPayload | GeminiExtractedPayload[]
    >({
      apiKey,
      systemPrompt: SYSTEM_PROMPT,
      userPrompt,
      validate: isGeminiExtractResult,
    });

    if (geminiAttempt.ok) {
      const extracted = Array.isArray(geminiAttempt.data)
        ? geminiAttempt.data[0]
        : geminiAttempt.data;

      if (extracted) {
        let rawResult = buildBillFromGemini(
          extracted,
          transcript,
          mode,
          existingBill
        );
        let effectiveModel = geminiAttempt.model;

        if (
          mode === "create" &&
          /\b\d+(?:\.\d+)?\s+(?:nahi|na|not|instead\s+of|नहीं)\s+\d+/i.test(
            transcript
          )
        ) {
          const deterministicSelfFix = parseVoiceBill(transcript);
          if (deterministicSelfFix.appliedCorrections.length > 0) {
            const totalUnitsDet = deterministicSelfFix.bill.items.reduce(
              (s, i) => s + i.qty,
              0
            );
            const totalUnitsAi = rawResult.bill.items.reduce(
              (s, i) => s + i.qty,
              0
            );
            if (
              totalUnitsDet !== totalUnitsAi ||
              rawResult.bill.grandTotal !== deterministicSelfFix.bill.grandTotal
            ) {
              rawResult = deterministicSelfFix;
              effectiveModel = `${geminiAttempt.model}+deterministic-fix`;
            }
          }
        }

        const result = await enrichParseResult(
          rawResult,
          transcript,
          customerLang,
          spokenLang,
          ownerLang
        );

        return {
          ...result,
          detectedLang: result.bill.detectedLang,
          customerLang: result.bill.customerLang,
          langSource: result.bill.langSource,
          ledgerIntent,
          engine: "gemini-cloud",
          model: effectiveModel,
          changeSummary:
            toPdfAscii(extracted.changeSummary || "") ||
            result.appliedCorrections.join(" • "),
        };
      }
    }
  }

  const rawFallback = runLocalFallback(transcript, mode, existingBill);
  const fallbackResult = await enrichParseResult(
    rawFallback,
    transcript,
    customerLang,
    spokenLang,
    ownerLang
  );

  return {
    ...fallbackResult,
    detectedLang: fallbackResult.bill.detectedLang,
    customerLang: fallbackResult.bill.customerLang,
    langSource: fallbackResult.bill.langSource,
    ledgerIntent,
    engine: "local-zero-key",
    model: apiKey ? "local-parser-fallback" : "local-parser",
    changeSummary: fallbackResult.appliedCorrections.join(" • "),
  };
}
