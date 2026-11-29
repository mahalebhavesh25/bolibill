import { NextResponse } from "next/server";
import { getConfiguredApiKey } from "@/lib/env";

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

  return NextResponse.json(
    {
      ok: true,
      engine,
      voiceEngine,
      parseEngine,
      label,
    },
    { status: 200 }
  );
}
