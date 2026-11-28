import { NextRequest, NextResponse } from "next/server";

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

/**
 * Dual-mode voice endpoint:
 * - Zero-Key Mode (default): If SARVAM_API_KEY is unset, returns HTTP 200
 *   { mode: "local-zero-key" } so the client runs 100% locally via Web Speech API + lib/voiceParser.ts.
 * - Cloud Mode: Lazy-checks process.env.SARVAM_API_KEY inside the handler and proxies
 *   STT or TTS requests to Sarvam AI without ever exposing keys to the browser.
 */
export async function POST(req: NextRequest) {
  const apiKey = process.env.SARVAM_API_KEY?.trim();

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
        const ttsRes = await fetch("https://api.sarvam.ai/text-to-speech", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "api-subscription-key": apiKey,
          },
          body: JSON.stringify({
            inputs: [body.text.slice(0, 500)],
            target_language_code: body.language === "en-IN" ? "en-IN" : "hi-IN",
            speaker: "anushka",
            model: "bulbul:v2",
            enable_preprocessing: true,
          }),
        });

        if (!ttsRes.ok) {
          return NextResponse.json(
            { mode: "local-zero-key", fallbackReason: "Sarvam TTS unavailable" },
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

      const sarvamForm = new FormData();
      sarvamForm.append("file", file, "recording.webm");
      sarvamForm.append("model", "saarika:v2.5");
      if (language && language !== "unknown") {
        sarvamForm.append("language_code", language);
      }

      const sttRes = await fetch("https://api.sarvam.ai/speech-to-text", {
        method: "POST",
        headers: {
          "api-subscription-key": apiKey,
        },
        body: sarvamForm,
      });

      if (!sttRes.ok) {
        return NextResponse.json(
          { mode: "local-zero-key", fallbackReason: "Sarvam STT unavailable" },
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
  } catch {
    // Graceful degradation: never crash with 500 if upstream is unreachable
    return NextResponse.json(
      { mode: "local-zero-key", fallbackReason: "Cloud fallback" },
      { status: 200 }
    );
  }
}
