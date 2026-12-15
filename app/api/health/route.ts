import { getDb } from "@/lib/db";
import { getConfiguredApiKey, getDemoVideoUrl } from "@/lib/env";
import { apiOk } from "@/lib/http/response";

export const dynamic = "force-dynamic";

export async function GET() {
  const hasGeminiKey = Boolean(getConfiguredApiKey("GEMINI_API_KEY"));
  const hasSarvamKey = Boolean(getConfiguredApiKey("SARVAM_API_KEY"));

  const voiceEngine = hasSarvamKey ? "sarvam-cloud" : "local-zero-key";
  const parseEngine = hasGeminiKey ? "gemini-cloud" : "local-zero-key";

  const engine =
    hasSarvamKey && hasGeminiKey
      ? "sarvam-gemini-cloud"
      : hasSarvamKey
        ? "sarvam-cloud"
        : hasGeminiKey
          ? "gemini-cloud"
          : "local-zero-key";

  const label =
    hasSarvamKey && hasGeminiKey
      ? "AI Voice · Sarvam + Gemini"
      : hasSarvamKey
        ? "Sarvam AI Cloud"
        : hasGeminiKey
          ? "AI Voice · Gemini Cloud"
          : "Local Voice · Zero-Key";

  let dbStatus: "sqlite" | "unavailable" = "sqlite";
  try {
    getDb().prepare("SELECT 1 AS ok").get();
  } catch {
    dbStatus = "unavailable";
  }

  return apiOk({
    status: "ok",
    mode: hasSarvamKey || hasGeminiKey ? "cloud" : "local-zero-key",
    db: dbStatus,
    features: ["F0-F5", "AB0-AB5"],
    engine,
    voiceEngine,
    parseEngine,
    label,
    demoVideoUrl: getDemoVideoUrl(),
  });
}
