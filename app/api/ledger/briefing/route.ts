import { NextRequest, NextResponse } from "next/server";
import { getConfiguredApiKey } from "@/lib/env";
import { buildMorningBriefing } from "@/lib/ledgerService";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const lang = searchParams.get("lang") || "hi-en";

  const briefing = buildMorningBriefing(lang);
  const mode = getConfiguredApiKey("SARVAM_API_KEY")
    ? "cloud"
    : "local-zero-key";

  return NextResponse.json(
    {
      ok: true,
      mode,
      ...briefing,
    },
    { status: 200 }
  );
}
