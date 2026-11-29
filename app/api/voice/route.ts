import { NextRequest, NextResponse } from "next/server";
import { getConfiguredApiKey } from "@/lib/env";

export const dynamic = "force-dynamic";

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

async function callSarvamTts(apiKey: string, text: string, language: string) {
  const langCode = language === "en-IN" ? "en-IN" : "hi-IN";

  // Attempt 1: bulbul:v2 (classic speaker anushka)
  let res = await fetch("https://api.sarvam.ai/text-to-speech", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "api-subscription-key": apiKey,
    },
    body: JSON.stringify({
      inputs: [text.slice(0, 500)],
      target_language_code: langCode,
      speaker: "anushka",
      model: "bulbul:v2",
      enable_preprocessing: true,
    }),
  });

  // Attempt 2: bulbul:v3 fallback if v2 is unavailable/deprecated
  if (!res.ok && (res.status === 400 || res.status === 404 || res.status === 422)) {
    res = await fetch("https://api.sarvam.ai/text-to-speech", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "api-subscription-key": apiKey,
      },
      body: JSON.stringify({
        text: text.slice(0, 500),
        target_language_code: langCode,
        speaker: "shubh",
        model: "bulbul:v3",
      }),
    });
  }

  return res;
}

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
      : cleanMime.includes("ogg")
        ? "ogg"
        : "webm";

  const buildForm = (model: string) => {
    const form = new FormData();
    const audioFile = new File([audioBytes], `recording.${ext}`, { type: cleanMime });
    form.append("file", audioFile);
    form.append("model", model);
    if (language && language !== "unknown") {
      form.append("language_code", language);
    }
    if (model.startsWith("saaras:")) {
      form.append("mode", "transcribe");
    }
    return form;
  };

  let res = await fetch("https://api.sarvam.ai/speech-to-text", {
    method: "POST",
    headers: {
      "api-subscription-key": apiKey,
    },
    body: buildForm("saarika:v2.5"),
  });

  if (!res.ok && (res.status === 400 || res.status === 404 || res.status === 422)) {
    res = await fetch("https://api.sarvam.ai/speech-to-text", {
      method: "POST",
      headers: {
        "api-subscription-key": apiKey,
      },
      body: buildForm("saaras:v3"),
    });
  }

  return res;
}

/**
 * Dual-mode voice endpoint:
 * - Zero-Key Mode (default): If SARVAM_API_KEY is unset, returns HTTP 200
 *   { mode: "local-zero-key" } so the client runs 100% locally via Web Speech API + lib/voiceParser.ts.
 * - Cloud Mode: Lazy-checks process.env.SARVAM_API_KEY inside the handler and proxies
 *   STT or TTS requests to Sarvam AI without ever exposing keys to the browser.
 */
export async function POST(req: NextRequest) {
  const apiKey = getConfiguredApiKey("SARVAM_API_KEY");

  if (!apiKey) {
    return NextResponse.json(
      {
        mode: "local-zero-key",
        message: "Running in local zero-key mode (Web Speech API + deterministic parser).",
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

    // TTS JSON request: { action: "tts", text, language }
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

    // STT Multipart Audio upload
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

      return NextResponse.json(
        {
          mode: "sarvam-cloud",
          transcript: sttJson.transcript || "",
          language: sttJson.language_code || "hi-IN",
        },
        { status: 200 }
      );
    }

    return NextResponse.json({ mode: "sarvam-cloud", ok: true }, { status: 200 });
  } catch (err) {
    // Graceful degradation: never crash with 500 if upstream is unreachable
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
