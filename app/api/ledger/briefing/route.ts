import { NextRequest } from "next/server";
import { getConfiguredApiKey } from "@/lib/env";
import { apiOk, handleRouteError } from "@/lib/http/response";
import { buildMorningBriefing } from "@/lib/ledgerService";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const rawLang = searchParams.get("lang")?.trim().slice(0, 20);
    const lang = rawLang || "hi-en";

    const briefing = buildMorningBriefing(lang);
    const mode = getConfiguredApiKey("SARVAM_API_KEY")
      ? "cloud"
      : "local-zero-key";

    return apiOk({
      mode,
      ...briefing,
    });
  } catch (err) {
    return handleRouteError(err, "Failed to build morning briefing.");
  }
}
