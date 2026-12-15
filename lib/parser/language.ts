import type { BillLanguage, TargetLanguage } from "../types";

/**
 * Deterministic pan-India transcript language detector (Upgrade 1):
 * Inspects native Unicode script blocks + Marathi/Hinglish lexical markers.
 */
export function detectTranscriptLanguage(text: string): TargetLanguage {
  const raw = String(text || "").trim();
  if (!raw) return "hi";

  // 1. Kannada Unicode block
  if (/[\u0C80-\u0CFF]/.test(raw)) return "kn";

  // 2. Tamil Unicode block
  if (/[\u0B80-\u0BFF]/.test(raw)) return "ta";

  // 3. Marathi markers (Devanagari Marathi or Romanized Marathi)
  const marathiScriptRegex =
    /(?:आहे|आहेत|बनव|बनवा|प्रत्येकी|भाऊ|यांचे|यांचा|त्यांचे|बादली|गोणी|नग|साठी|कृपया|अंदाजपत्रक|(?<![\u0900-\u097F])दोन(?![\u0900-\u097F]))/;
  const marathiRomanRegex =
    /\b(aahe|aahet|ahe|banav|banva|pratyeki|don|bhau|yaanche|yancha|yanche|tyanche|kade|sathi|madhe|badli|goni|divas|krupaya)\b/i;

  if (marathiScriptRegex.test(raw) || marathiRomanRegex.test(raw)) {
    return "mr";
  }

  // 4. Devanagari Hindi or Hinglish markers
  if (/[\u0900-\u097F]/.test(raw)) return "hi";

  const hinglishMarkers =
    /\b(ka|ke|ki|banao|bhejo|lagao|hata|nahi|kar\s+do|karo|aur|dabba|peti|din|aadha|hazaar|lakh|saade|dedh|dhai|sawa|rupaye|mein|liye|chahiye|jama|baaki|kitna)\b/i;
  if (hinglishMarkers.test(raw)) return "hi";

  // 5. Pure English
  return "en";
}

export function getShortLanguageLabel(lang?: string | null): string {
  switch (String(lang || "hi").toLowerCase().split("-")[0]) {
    case "mr":
      return "Marathi";
    case "kn":
      return "Kannada";
    case "ta":
      return "Tamil";
    case "en":
      return "English";
    case "hi":
    default:
      return "Hindi";
  }
}

export function getLanguageChipLabel(lang?: string | null): string {
  switch (String(lang || "hi").toLowerCase().split("-")[0]) {
    case "mr":
      return "मराठी";
    case "kn":
      return "ಕನ್ನಡ";
    case "ta":
      return "தமிழ்";
    case "en":
      return "English";
    case "hi":
    default:
      return "हिन्दी";
  }
}

export function detectBillLanguage(rawTranscript: string): BillLanguage {
  const detected = detectTranscriptLanguage(rawTranscript);
  return detected === "en" ? "en-IN" : "hi-IN";
}
