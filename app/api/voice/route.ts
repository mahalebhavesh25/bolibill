import { NextRequest, NextResponse } from "next/server";
import { getConfiguredApiKey } from "@/lib/env";
import { callSarvamTts, normalizeSarvamLang } from "@/lib/sarvamTts";
import { getTopTradeKeyterms } from "@/lib/tradeVocabulary";
import { normalizeTargetLanguage } from "@/lib/translateBridge";
import { detectTranscriptLanguage } from "@/lib/voiceParser";

export const dynamic = "force-dynamic";

export async function GET() {
  const hasSarvamKey = Boolean(getConfiguredApiKey("SARVAM_API_KEY"));
  const keyterms = getTopTradeKeyterms(50);
  return NextResponse.json(
    {
      ok: true,
      mode: hasSarvamKey ? "cloud" : "local-zero-key",
      keyterms,
    },
    { status: 200 }
  );
}

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 30;
const requestLog = new Map<string, number[]>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const timestamps = (requestLog.get(ip) || []).filter(
    (t) => now - t < RATE_LIMIT_WINDOW_MS
  );
  if (timestamps.length >= RATE_LIMIT_MAX) {
    requestLog.set(ip, timestamps);
    return true;
  }
  timestamps.push(now);
  requestLog.set(ip, timestamps);
  return false;
}

/**
 * Calls Sarvam STT using saaras:v4 (mode: "codemix") biased with the merchant's
 * top-50 recurring trade keyterms, falling back gracefully to saarika:v2.5 / saaras:v3.
 */
async function callSarvamStt(
  apiKey: string,
  audioBytes: ArrayBuffer,
  mimeType: string,
  language: string
) {
  const cleanMime = (mimeType || "audio/webm").split(";")[0].trim() || "audio/webm";
  const ext = cleanMime.includes("wav")
    ? "wav"
    : cleanMime.includes("mp4") || cleanMime.includes("m4a")
      ? "m4a"
      : cleanMime.includes("aac")
        ? "aac"
        : cleanMime.includes("ogg")
          ? "ogg"
          : "webm";

  const keyterms = getTopTradeKeyterms(50);

  const buildForm = (model: string, withKeyterms: boolean) => {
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

  // Attempt 1: saaras:v4 (codemix + top-50 keyterms)
  let res = await fetch("https://api.sarvam.ai/speech-to-text", {
    method: "POST",
    headers: { "api-subscription-key": apiKey },
    body: buildForm("saaras:v4", true),
    signal: AbortSignal.timeout(8000),
  });

  // Attempt 2: saarika:v2.5 fallback
  if (!res.ok && (res.status === 400 || res.status === 404 || res.status === 422)) {
    res = await fetch("https://api.sarvam.ai/speech-to-text", {
      method: "POST",
      headers: { "api-subscription-key": apiKey },
      body: buildForm("saarika:v2.5", false),
      signal: AbortSignal.timeout(8000),
    });
  }

  // Attempt 3: saaras:v3 fallback
  if (!res.ok && (res.status === 400 || res.status === 404 || res.status === 422)) {
    res = await fetch("https://api.sarvam.ai/speech-to-text", {
      method: "POST",
      headers: { "api-subscription-key": apiKey },
      body: buildForm("saaras:v3", false),
      signal: AbortSignal.timeout(8000),
    });
  }

  return res;
}

/**
 * Dual-mode voice endpoint (F4 & AB4):
 * - Zero-Key Mode (default): If SARVAM_API_KEY is unset, returns HTTP 200
 *   { mode: "local-zero-key" } so the client runs locally via Web Speech API + deterministic parser.
 * - Cloud Mode: Lazy-checks process.env.SARVAM_API_KEY and calls Sarvam bulbul:v4-flash TTS /
 *   saaras:v4 STT (with top-50 SQLite trade keyterms) and graceful fallback chain.
 */
export async function POST(req: NextRequest) {
  const apiKey = getConfiguredApiKey("SARVAM_API_KEY");

  if (!apiKey) {
    return NextResponse.json(
      {
        mode: "local-zero-key",
        message: "Running in local zero-key mode (Web Speech API + deterministic parser).",
        keytermCount: getTopTradeKeyterms(50).length,
      },
      { status: 200 }
    );
  }

  const clientIp =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (isRateLimited(clientIp)) {
    return NextResponse.json(
      { mode: "sarvam-cloud", error: "Rate limit exceeded. Try again shortly." },
      { status: 429 }
    );
  }

  try {
    const contentType = req.headers.get("content-type") || "";

    if (contentType.includes("application/json")) {
      const body = (await req.json()) as {
        action?: string;
        text?: string;
        language?: string;
      };

      if (body.action === "tts" && body.text) {
        const ttsRes = await callSarvamTts(
          apiKey,
          body.text,
          body.language || "hi-IN"
        );

        if (!ttsRes.ok) {
          const errDetail = await ttsRes.text().catch(() => "");
          return NextResponse.json(
            {
              mode: "local-zero-key",
              fallbackReason: `Sarvam TTS unavailable (HTTP ${ttsRes.status})`,
              detail: errDetail.slice(0, 180),
            },
            { status: 200 }
          );
        }

        const ttsJson = (await ttsRes.json()) as { audios?: string[] };
        return NextResponse.json(
          {
            mode: "sarvam-cloud",
            audioBase64: ttsJson.audios?.[0] || null,
          },
          { status: 200 }
        );
      }

      return NextResponse.json(
        { mode: "sarvam-cloud", ok: true },
        { status: 200 }
      );
    }

    if (contentType.includes("multipart/form-data")) {
      const incomingForm = await req.formData();
      const file = incomingForm.get("file");
      const language = String(incomingForm.get("language") || "unknown");

      if (!file || !(file instanceof Blob)) {
        return NextResponse.json(
          { mode: "sarvam-cloud", error: "No audio file provided." },
          { status: 400 }
        );
      }

      const audioBytes = await file.arrayBuffer();
      if (audioBytes.byteLength < 100) {
        return NextResponse.json(
          {
            mode: "local-zero-key",
            fallbackReason: "Empty audio recording received",
          },
          { status: 200 }
        );
      }

      const sttRes = await callSarvamStt(
        apiKey,
        audioBytes,
        file.type || "audio/webm",
        language
      );

      if (!sttRes.ok) {
        const errDetail = await sttRes.text().catch(() => "");
        return NextResponse.json(
          {
            mode: "local-zero-key",
            fallbackReason: `Sarvam STT unavailable (HTTP ${sttRes.status})`,
            detail: errDetail.slice(0, 180),
          },
          { status: 200 }
        );
      }

      const sttJson = (await sttRes.json()) as {
        transcript?: string;
        language_code?: string;
      };

      const transcript = sttJson.transcript || "";
      const rawLangCode = sttJson.language_code;
      const detectedLang =
        rawLangCode && rawLangCode !== "unknown"
          ? normalizeTargetLanguage(rawLangCode)
          : detectTranscriptLanguage(transcript);

      return NextResponse.json(
        {
          mode: "sarvam-cloud",
          transcript,
          language: rawLangCode && rawLangCode !== "unknown" ? rawLangCode : "hi-IN",
          detectedLang,
        },
        { status: 200 }
      );
    }

    return NextResponse.json({ mode: "sarvam-cloud", ok: true }, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      {
        mode: "local-zero-key",
        fallbackReason: "Cloud fallback",
        detail: err instanceof Error ? err.message.slice(0, 140) : undefined,
      },
      { status: 200 }
    );
  }
}
