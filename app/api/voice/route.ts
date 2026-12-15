import type { NextRequest } from "next/server";
import { callSarvamStt, callSarvamTts } from "@/lib/ai/sarvamClient";
import { getConfiguredApiKey } from "@/lib/env";
import { getNamedRateLimiter } from "@/lib/http/rateLimit";
import { apiError, apiOk, handleRouteError } from "@/lib/http/response";
import { getClientIp } from "@/lib/http/security";
import { asOptionalString, HttpValidationError, parseJsonBody, validateAudioUpload } from "@/lib/http/validation";
import { getTopTradeKeyterms } from "@/lib/tradeVocabulary";
import { normalizeTargetLanguage } from "@/lib/translateBridge";
import { detectTranscriptLanguage } from "@/lib/voiceParser";

export const dynamic = "force-dynamic";

export async function GET() {
  const hasSarvamKey = Boolean(getConfiguredApiKey("SARVAM_API_KEY"));
  return apiOk({ mode: hasSarvamKey ? "cloud" : "local-zero-key", keyterms: getTopTradeKeyterms(50) });
}

async function handleJsonVoice(req: NextRequest, apiKey: string) {
  const body = await parseJsonBody(req);
  const action = asOptionalString(body.action, "action", 32);
  const text = asOptionalString(body.text, "text", 2000);
  const language = asOptionalString(body.language, "language", 32) || "hi-IN";
  if (action !== "tts" || !text) return apiOk({ mode: "sarvam-cloud" });

  const ttsRes = await callSarvamTts(apiKey, text, language);
  if (!ttsRes.ok) {
    return apiOk({ mode: "local-zero-key", fallbackReason: `Sarvam TTS unavailable (HTTP ${ttsRes.status})` });
  }
  const ttsJson = (await ttsRes.json()) as { audios?: string[] };
  return apiOk({ mode: "sarvam-cloud", audioBase64: ttsJson.audios?.[0] || null });
}

async function handleMultipartVoice(req: NextRequest, apiKey: string) {
  const incomingForm = await req.formData();
  const file = incomingForm.get("file");
  const language = String(incomingForm.get("language") || "unknown").slice(0, 32);
  if (!file || !(file instanceof Blob)) {
    return apiError(400, "No audio file provided.", "VALIDATION_ERROR", { mode: "sarvam-cloud" });
  }
  const check = validateAudioUpload(file);
  if (!check.ok) {
    const code = check.status === 413 ? "PAYLOAD_TOO_LARGE" : "UNSUPPORTED_MEDIA_TYPE";
    return apiError(check.status, check.error, code, { mode: "sarvam-cloud" });
  }
  const audioBytes = await file.arrayBuffer();
  if (audioBytes.byteLength < 100) {
    return apiOk({ mode: "local-zero-key", fallbackReason: "Empty audio recording received" });
  }
  const sttRes = await callSarvamStt(apiKey, audioBytes, check.mimeType, language, {
    keyterms: getTopTradeKeyterms(50),
  });
  if (!sttRes.ok) {
    return apiOk({ mode: "local-zero-key", fallbackReason: `Sarvam STT unavailable (HTTP ${sttRes.status})` });
  }
  const sttJson = (await sttRes.json()) as { transcript?: string; language_code?: string };
  const transcript = sttJson.transcript || "";
  const rawLang = sttJson.language_code;
  const detectedLang =
    rawLang && rawLang !== "unknown" ? normalizeTargetLanguage(rawLang) : detectTranscriptLanguage(transcript);
  return apiOk({
    mode: "sarvam-cloud",
    transcript,
    language: rawLang && rawLang !== "unknown" ? rawLang : "hi-IN",
    detectedLang,
  });
}

export async function POST(req: NextRequest) {
  const apiKey = getConfiguredApiKey("SARVAM_API_KEY");
  if (!apiKey) {
    return apiOk({
      mode: "local-zero-key",
      message: "Running in local zero-key mode (Web Speech API + deterministic parser).",
      keytermCount: getTopTradeKeyterms(50).length,
    });
  }

  const decision = getNamedRateLimiter("voice", { windowMs: 60_000, maxRequests: 30, maxBuckets: 2_000 })
    .check(getClientIp(req));
  if (!decision.allowed) {
    return apiError(429, "Rate limit exceeded. Try again shortly.", "RATE_LIMITED", { mode: "sarvam-cloud", retryAfterSeconds: decision.retryAfterSeconds }, { "Retry-After": String(decision.retryAfterSeconds) });
  }

  try {
    const contentType = req.headers.get("content-type") || "";
    if (contentType.includes("application/json")) return await handleJsonVoice(req, apiKey);
    if (contentType.includes("multipart/form-data")) return await handleMultipartVoice(req, apiKey);
    return apiOk({ mode: "sarvam-cloud" });
  } catch (err) {
    if (err instanceof HttpValidationError) return handleRouteError(err);
    return apiOk({ mode: "local-zero-key", fallbackReason: "Cloud voice fallback" });
  }
}
