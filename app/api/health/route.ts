import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const hasSarvamKey = Boolean(process.env.SARVAM_API_KEY?.trim());
  return NextResponse.json(
    {
      ok: true,
      engine: hasSarvamKey ? "sarvam-cloud" : "local-zero-key",
    },
    { status: 200 }
  );
}
