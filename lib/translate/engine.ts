import { generateGeminiJson } from "../ai/geminiClient";
import { getConfiguredApiKey } from "../env";
import type { BillItem, TargetLanguage } from "../types";
import {
  normalizeTargetLanguage,
  translateOfflineLabel,
  translateUnitOffline,
} from "./glossary";

export interface TranslateBridgeRequest {
  items: BillItem[];
  notes?: string;
  sourceLang?: TargetLanguage | string;
  targetLang: TargetLanguage;
}

export interface TranslatedBillItem extends BillItem {
  translatedName: string;
  translatedUnit: string;
}

export interface TranslateBridgeResult {
  targetLang: TargetLanguage;
  mode: "cloud" | "local-zero-key";
  items: TranslatedBillItem[];
  notes?: string;
  translatedNotes?: string;
}

const GEMINI_LANG_NAMES: Record<TargetLanguage, string> = {
  en: "English",
  hi: "Hindi (Devanagari)",
  mr: "Marathi (Devanagari)",
  kn: "Kannada",
  ta: "Tamil",
};

async function translateUnknownStringsWithGemini(
  texts: string[],
  targetLang: TargetLanguage,
  apiKey: string
): Promise<string[] | null> {
  if (texts.length === 0) return [];

  const result = await generateGeminiJson<string[]>({
    apiKey,
    userPrompt: `Translate only these Indian hardware/construction item names/notes into ${GEMINI_LANG_NAMES[targetLang]}. Return ONLY a JSON array of strings in exact order, keeping brand names accurate and NEVER modifying numbers:\n${JSON.stringify(texts)}`,
    validate: (parsed): parsed is string[] =>
      Array.isArray(parsed) && parsed.length === texts.length,
  });

  if (!result.ok) return null;
  return result.data.map((v, i) =>
    typeof v === "string" && v.trim() ? v.trim() : texts[i]
  );
}

/**
 * Asymmetric Buyer-Seller Language Bridge (AB2).
 * Translates descriptive names & notes while keeping numeric qty, rate, GST,
 * and paise subtotals strictly locked in TypeScript.
 */
export async function translateBillContent(
  input: TranslateBridgeRequest
): Promise<TranslateBridgeResult> {
  const targetLang = normalizeTargetLanguage(input.targetLang);
  const items = Array.isArray(input.items) ? input.items : [];

  const offlineNames: Array<string | null> = items.map((it) =>
    translateOfflineLabel(it.name, targetLang)
  );

  const missingIndices: number[] = [];
  const missingTexts: string[] = [];

  offlineNames.forEach((val, idx) => {
    if (!val && targetLang !== "en") {
      missingIndices.push(idx);
      missingTexts.push(items[idx].name);
    }
  });

  if (input.notes && input.notes.trim() && targetLang !== "en") {
    missingTexts.push(input.notes.trim());
  }

  let usedCloud = false;
  let cloudTranslations: string[] | null = null;
  const geminiKey = getConfiguredApiKey("GEMINI_API_KEY");

  if (geminiKey && missingTexts.length > 0) {
    cloudTranslations = await translateUnknownStringsWithGemini(
      missingTexts,
      targetLang,
      geminiKey
    );
    if (cloudTranslations) {
      usedCloud = true;
    }
  }

  const translatedItems: TranslatedBillItem[] = items.map((item, idx) => {
    let translatedName =
      targetLang === "en" ? item.name : offlineNames[idx] || item.name;
    if (cloudTranslations) {
      const missingPos = missingIndices.indexOf(idx);
      if (missingPos !== -1 && cloudTranslations[missingPos]) {
        translatedName = cloudTranslations[missingPos];
      }
    }

    return {
      ...item,
      // Numeric lock: preserve qty, rate, ratePaise, subtotal, subtotalPaise untouched
      qty: item.qty,
      rate: item.rate,
      ratePaise: item.ratePaise,
      subtotal: item.subtotal,
      subtotalPaise: item.subtotalPaise,
      translatedName,
      translatedUnit: translateUnitOffline(item.unit, targetLang),
    };
  });

  let translatedNotes = input.notes;
  if (input.notes && input.notes.trim()) {
    if (cloudTranslations && cloudTranslations.length > missingIndices.length) {
      translatedNotes = cloudTranslations[cloudTranslations.length - 1];
    } else if (targetLang === "hi") {
      translatedNotes =
        translateOfflineLabel(input.notes, "hi") ||
        `${input.notes.trim()} (अनुमान 7 दिनों के लिए वैध)`;
    } else if (targetLang === "mr") {
      translatedNotes =
        translateOfflineLabel(input.notes, "mr") ||
        `${input.notes.trim()} (अंदाजपत्रक 7 दिवसांसाठी वैध)`;
    }
  }

  return {
    targetLang,
    mode: usedCloud ? "cloud" : "local-zero-key",
    items: translatedItems,
    notes: input.notes,
    translatedNotes,
  };
}

/**
 * Client-side helper invoking POST /api/translate so cloud Gemini translation
 * runs on the server for arbitrary unlisted items, falling back gracefully offline.
 */
export async function translateBillViaApi(
  input: TranslateBridgeRequest
): Promise<TranslateBridgeResult> {
  const targetLang = normalizeTargetLanguage(input.targetLang);
  if (targetLang === "en") {
    return translateBillContent({ ...input, targetLang: "en" });
  }
  try {
    const res = await fetch("/api/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...input, targetLang }),
    });
    if (res.ok) {
      const data = (await res.json()) as TranslateBridgeResult;
      if (Array.isArray(data?.items)) {
        return data;
      }
    }
  } catch {
    // Offline fallback below
  }
  return translateBillContent({ ...input, targetLang });
}
