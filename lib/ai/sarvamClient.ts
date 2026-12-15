export const SARVAM_DEFAULT_TIMEOUT_MS = 8000;

export const SARVAM_TTS_MODELS = [
  "bulbul:v4-flash",
  "bulbul:v3",
  "bulbul:v2",
] as const;

export const SARVAM_STT_MODELS = [
  "saaras:v4",
  "saarika:v2.5",
  "saaras:v3",
] as const;

export interface SarvamRequestOptions {
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface SarvamSttOptions extends SarvamRequestOptions {
  keyterms?: readonly string[];
}

export interface SarvamSttTranscriptResult {
  ok: boolean;
  status: number;
  transcript: string | null;
  languageCode: string | null;
}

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

const FALLBACK_HTTP_STATUSES = new Set([400, 404, 422]);

function buildRequestSignal(options?: SarvamRequestOptions): AbortSignal {
  const timeoutMs =
    typeof options?.timeoutMs === "number" && options.timeoutMs > 0
      ? options.timeoutMs
      : SARVAM_DEFAULT_TIMEOUT_MS;
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!options?.signal) return timeoutSignal;
  if (typeof AbortSignal.any === "function") {
    return AbortSignal.any([options.signal, timeoutSignal]);
  }
  return timeoutSignal;
}

export function normalizeSarvamLang(raw?: string): string {
  const clean = String(raw || "hi-IN").toLowerCase().trim();
  return VALID_SARVAM_LANGS[clean] || "hi-IN";
}

/**
 * Calls Sarvam TTS using bulbul:v4-flash first, automatically falling back to
 * bulbul:v3 and bulbul:v2 on model/parameter unavailability (400 / 404 / 422).
 */
export async function callSarvamTts(
  apiKey: string,
  text: string,
  language: string,
  options?: SarvamRequestOptions
): Promise<Response> {
  const langCode = normalizeSarvamLang(language);
  const clipped = text.slice(0, 500);

  const payloads: Array<Record<string, unknown>> = [
    {
      text: clipped,
      target_language_code: langCode,
      speaker: "shubh",
      model: "bulbul:v4-flash",
      enable_preprocessing: true,
    },
    {
      text: clipped,
      target_language_code: langCode,
      speaker: "shubh",
      model: "bulbul:v3",
    },
    {
      inputs: [clipped],
      target_language_code: langCode,
      speaker: "anushka",
      model: "bulbul:v2",
      enable_preprocessing: true,
    },
  ];

  let res!: Response;
  for (let i = 0; i < payloads.length; i += 1) {
    res = await fetch("https://api.sarvam.ai/text-to-speech", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "api-subscription-key": apiKey,
      },
      body: JSON.stringify(payloads[i]),
      signal: buildRequestSignal(options),
    });

    if (res.ok || !FALLBACK_HTTP_STATUSES.has(res.status)) {
      return res;
    }
  }

  return res;
}

export async function synthesizeSarvamTtsBase64(
  apiKey: string,
  text: string,
  language: string,
  options?: SarvamRequestOptions
): Promise<string | null> {
  try {
    const res = await callSarvamTts(apiKey, text, language, options);
    if (!res.ok) return null;
    const json = (await res.json()) as { audios?: string[] };
    return json.audios?.[0] || null;
  } catch {
    return null;
  }
}

function resolveAudioExtension(cleanMime: string): string {
  if (cleanMime.includes("wav")) return "wav";
  if (cleanMime.includes("mp4") || cleanMime.includes("m4a")) return "m4a";
  if (cleanMime.includes("aac")) return "aac";
  if (cleanMime.includes("ogg")) return "ogg";
  return "webm";
}

/**
 * Calls Sarvam STT using saaras:v4 (mode: "codemix") biased with optional trade
 * keyterms, falling back gracefully to saarika:v2.5 and saaras:v3 on 400/404/422.
 */
export async function callSarvamStt(
  apiKey: string,
  audioBytes: ArrayBuffer,
  mimeType: string,
  language = "unknown",
  options?: SarvamSttOptions
): Promise<Response> {
  const cleanMime = (mimeType || "audio/webm").split(";")[0].trim() || "audio/webm";
  const ext = resolveAudioExtension(cleanMime);
  const keyterms = options?.keyterms ?? [];

  const buildForm = (model: string, withKeyterms: boolean): FormData => {
    const form = new FormData();
    const audioFile = new File([audioBytes], `recording.${ext}`, { type: cleanMime });
    form.append("file", audioFile);
    form.append("model", model);

    const isAuto = !language || language === "auto" || language === "unknown";
    if (isAuto) {
      form.append("language_code", "unknown");
    } else {
      form.append("language_code", normalizeSarvamLang(language));
    }

    if (model.startsWith("saaras:v4")) {
      form.append("mode", "codemix");
      if (withKeyterms && keyterms.length > 0) {
        form.append("prompt", keyterms.join(", "));
      }
    } else if (model.startsWith("saaras:")) {
      form.append("mode", "transcribe");
    }
    return form;
  };

  const attempts: Array<{ model: string; withKeyterms: boolean }> = [
    { model: "saaras:v4", withKeyterms: true },
    { model: "saarika:v2.5", withKeyterms: false },
    { model: "saaras:v3", withKeyterms: false },
  ];

  let res!: Response;
  for (let i = 0; i < attempts.length; i += 1) {
    res = await fetch("https://api.sarvam.ai/speech-to-text", {
      method: "POST",
      headers: { "api-subscription-key": apiKey },
      body: buildForm(attempts[i].model, attempts[i].withKeyterms),
      signal: buildRequestSignal(options),
    });

    if (res.ok || !FALLBACK_HTTP_STATUSES.has(res.status)) {
      return res;
    }
  }

  return res;
}

/**
 * Convenience wrapper around `callSarvamStt` that parses transcript + language code
 * and never throws on network/parse failures.
 */
export async function transcribeSarvamAudio(
  apiKey: string,
  audioBytes: ArrayBuffer,
  mimeType: string,
  language = "unknown",
  options?: SarvamSttOptions
): Promise<SarvamSttTranscriptResult> {
  try {
    const res = await callSarvamStt(apiKey, audioBytes, mimeType, language, options);
    if (!res.ok) {
      return { ok: false, status: res.status, transcript: null, languageCode: null };
    }
    const json = (await res.json()) as {
      transcript?: string;
      language_code?: string;
    };
    const transcript = json.transcript?.trim() || null;
    const languageCode =
      json.language_code && json.language_code !== "unknown"
        ? json.language_code
        : null;
    return {
      ok: Boolean(transcript),
      status: res.status,
      transcript,
      languageCode,
    };
  } catch {
    return { ok: false, status: 500, transcript: null, languageCode: null };
  }
}
