import { NextRequest, NextResponse } from "next/server";
import { getConfiguredApiKey } from "@/lib/env";
import { listWhatsAppMessages } from "@/lib/ledgerService";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const limit = Number(searchParams.get("limit") || 50);
  const messages = listWhatsAppMessages(limit);

  return NextResponse.json(
    {
      ok: true,
      mode: getConfiguredApiKey("WHATSAPP_TOKEN") ? "cloud" : "local-zero-key",
      messages,
    },
    { status: 200 }
  );
}
