const VALID_SARVAM_LANGS: Record<string, string> = {
  "en-in": "en-IN",
  en: "en-IN",
  "hi-in": "hi-IN",
  hi: "hi-IN",
  "mr-in": "mr-IN",
  mr: "mr-IN",
  "kn-in": "kn-IN",
  kn: "kn-IN",
  "ta-in": "ta-IN",
  ta: "ta-IN",
};

export function normalizeSarvamLang(raw?: string): string {
  const clean = String(raw || "hi-IN").toLowerCase().trim();
  return VALID_SARVAM_LANGS[clean] || "hi-IN";
}

/**
 * Calls Sarvam TTS using bulbul:v4-flash first, automatically falling back to
 * bulbul:v3 and bulbul:v2 on model/parameter unavailability.
 */
export async function callSarvamTts(
  apiKey: string,
  text: string,
  language: string
): Promise<Response> {
  const langCode = normalizeSarvamLang(language);
  const clipped = text.slice(0, 500);

  let res = await fetch("https://api.sarvam.ai/text-to-speech", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "api-subscription-key": apiKey,
    },
    body: JSON.stringify({
      text: clipped,
      target_language_code: langCode,
      speaker: "shubh",
      model: "bulbul:v4-flash",
      enable_preprocessing: true,
    }),
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok && (res.status === 400 || res.status === 404 || res.status === 422)) {
    res = await fetch("https://api.sarvam.ai/text-to-speech", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "api-subscription-key": apiKey,
      },
      body: JSON.stringify({
        text: clipped,
        target_language_code: langCode,
        speaker: "shubh",
        model: "bulbul:v3",
      }),
      signal: AbortSignal.timeout(8000),
    });
  }

  if (!res.ok && (res.status === 400 || res.status === 404 || res.status === 422)) {
    res = await fetch("https://api.sarvam.ai/text-to-speech", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "api-subscription-key": apiKey,
      },
      body: JSON.stringify({
        inputs: [clipped],
        target_language_code: langCode,
        speaker: "anushka",
        model: "bulbul:v2",
        enable_preprocessing: true,
      }),
      signal: AbortSignal.timeout(8000),
    });
  }

  return res;
}

export async function synthesizeSarvamTtsBase64(
  apiKey: string,
  text: string,
  language: string
): Promise<string | null> {
  try {
    const res = await callSarvamTts(apiKey, text, language);
    if (!res.ok) return null;
    const json = (await res.json()) as { audios?: string[] };
    return json.audios?.[0] || null;
  } catch {
    return null;
  }
}
