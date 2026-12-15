import { NextRequest } from "next/server";
import { getConfiguredApiKey } from "@/lib/env";
import { apiOk, handleRouteError } from "@/lib/http/response";
import { parseSafeIntParam } from "@/lib/http/validation";
import { listWhatsAppMessages } from "@/lib/ledgerService";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const limit = parseSafeIntParam(searchParams.get("limit"), 50, 1, 200);
    const messages = listWhatsAppMessages(limit);

    return apiOk({
      mode: getConfiguredApiKey("WHATSAPP_TOKEN") ? "cloud" : "local-zero-key",
      messages,
    });
  } catch (err) {
    return handleRouteError(err, "Failed to load WhatsApp messages.");
  }
}
