import { type NextRequest, NextResponse } from "next/server";
import { getConfiguredApiKey } from "@/lib/env";
import { apiError, apiOk, handleRouteError } from "@/lib/http/response";
import { verifyConstantTimeToken, verifyWebhookSignature } from "@/lib/http/security";
import { asOptionalBoolean, asOptionalString, DEFAULT_MAX_JSON_BYTES, parseRawJsonObject, readTextWithLimit } from "@/lib/http/validation";
import { processInboundWhatsAppPayload } from "@/lib/webhookHandlers";

export const dynamic = "force-dynamic";

interface MetaMessage {
  id?: string;
  from?: string;
  type?: string;
  text?: { body?: string };
  audio?: { id?: string };
  interactive?: { button_reply?: { id?: string } };
  context?: { forwarded?: boolean };
}

interface MetaWebhookBody extends Record<string, unknown> {
  entry?: Array<{ changes?: Array<{ value?: { messages?: MetaMessage[]; statuses?: unknown[] } }> }>;
}

function extractFirstMetaMessage(entry: MetaWebhookBody["entry"]): MetaMessage | null {
  if (!Array.isArray(entry)) return null;
  for (const item of entry) {
    for (const change of item?.changes || []) {
      const msg = change?.value?.messages?.[0];
      if (msg) return msg;
    }
  }
  return null;
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge") || "";
  const expectedToken = getConfiguredApiKey("WHATSAPP_VERIFY_TOKEN") || "bolibill-verify";

  if (mode === "subscribe" && verifyConstantTimeToken(token, expectedToken)) {
    return new NextResponse(challenge, {
      status: 200,
      headers: { "Content-Type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff" },
    });
  }

  return apiError(403, "Webhook verification failed.", "FORBIDDEN", {
    mode: getConfiguredApiKey("WHATSAPP_VERIFY_TOKEN") ? "cloud" : "local-zero-key",
  });
}

export async function POST(req: NextRequest) {
  try {
    const rawBody = await readTextWithLimit(req, DEFAULT_MAX_JSON_BYTES);
    const appSecret = getConfiguredApiKey("WHATSAPP_APP_SECRET");
    if (appSecret) {
      const sig = req.headers.get("x-hub-signature-256");
      if (!verifyWebhookSignature(rawBody, sig, appSecret, { requireSha256Prefix: true })) {
        return apiError(401, "Invalid X-Hub-Signature-256 signature.", "INVALID_SIGNATURE");
      }
    }

    const parsed = parseRawJsonObject<MetaWebhookBody>(rawBody, { allowEmpty: true });

    if (Array.isArray(parsed.entry)) {
      const firstMsg = extractFirstMetaMessage(parsed.entry);
      if (!firstMsg) return apiOk({ ignored: true, reason: "status_update" }, 200);
      const result = await processInboundWhatsAppPayload({
        wamid: firstMsg.id,
        fromPhone: firstMsg.from,
        messageType: firstMsg.type,
        text: firstMsg.text?.body,
        audioMediaId: firstMsg.audio?.id,
        interactiveReplyId: firstMsg.interactive?.button_reply?.id,
        forwarded: Boolean(firstMsg.context?.forwarded),
      });
      return apiOk(result, 200);
    }

    const result = await processInboundWhatsAppPayload({
      wamid: asOptionalString(parsed.wamid, "wamid", 128),
      fromPhone: asOptionalString(parsed.from, "from", 40) || asOptionalString(parsed.phone, "phone", 40),
      messageType: asOptionalString(parsed.type, "type", 32) || "text",
      transcript: asOptionalString(parsed.transcript, "transcript", 4000),
      text: asOptionalString(parsed.text, "text", 4000),
      audioMediaId: asOptionalString(parsed.audioMediaId, "audioMediaId", 256),
      interactiveReplyId: asOptionalString(parsed.interactiveReplyId, "interactiveReplyId", 64),
      billId: asOptionalString(parsed.billId, "billId", 120),
      forwarded: asOptionalBoolean(parsed.forwarded, "forwarded") ?? false,
    });
    return apiOk(result, 200);
  } catch (err) {
    return handleRouteError(err, "WhatsApp webhook processing failed.");
  }
}
