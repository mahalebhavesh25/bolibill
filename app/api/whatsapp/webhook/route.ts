import { NextRequest, NextResponse } from "next/server";
import { getConfiguredApiKey } from "@/lib/env";
import { verifyHmacSha256 } from "@/lib/integrity";
import { processInboundWhatsAppPayload } from "@/lib/webhookHandlers";

export const dynamic = "force-dynamic";

/**
 * Meta Cloud API Webhook Verification Challenge (AB1).
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge") || "";

  const expectedToken =
    getConfiguredApiKey("WHATSAPP_VERIFY_TOKEN") || "bolibill-verify";

  if (mode === "subscribe" && token === expectedToken) {
    return new NextResponse(challenge, { status: 200 });
  }

  return NextResponse.json(
    {
      error: "Webhook verification failed.",
      mode: getConfiguredApiKey("WHATSAPP_VERIFY_TOKEN")
        ? "cloud"
        : "local-zero-key",
    },
    { status: 403 }
  );
}

interface MetaWebhookBody {
  entry?: Array<{
    changes?: Array<{
      value?: {
        messages?: Array<{
          id?: string;
          from?: string;
          type?: string;
          text?: { body?: string };
          audio?: { id?: string };
          interactive?: { button_reply?: { id?: string } };
          context?: { forwarded?: boolean };
        }>;
      };
    }>;
  }>;
  wamid?: string;
  from?: string;
  phone?: string;
  type?: string;
  text?: string;
  transcript?: string;
  audioMediaId?: string;
  interactiveReplyId?: string;
  billId?: string;
  forwarded?: boolean;
}

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const appSecret = getConfiguredApiKey("WHATSAPP_APP_SECRET");

  if (appSecret) {
    const sig = req.headers.get("x-hub-signature-256");
    if (!sig || !sig.startsWith("sha256=") || !verifyHmacSha256(rawBody, sig, appSecret)) {
      return NextResponse.json(
        { error: "Invalid X-Hub-Signature-256 signature." },
        { status: 401 }
      );
    }
  }

  let parsed: MetaWebhookBody;
  try {
    parsed = JSON.parse(rawBody || "{}") as MetaWebhookBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  // Handle Meta Cloud API nested structure if present
  const firstMsg = parsed.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
  if (firstMsg) {
    const result = await processInboundWhatsAppPayload({
      wamid: firstMsg.id,
      fromPhone: firstMsg.from,
      messageType: firstMsg.type,
      text: firstMsg.text?.body,
      audioMediaId: firstMsg.audio?.id,
      interactiveReplyId: firstMsg.interactive?.button_reply?.id,
      forwarded: Boolean(firstMsg.context?.forwarded),
    });
    return NextResponse.json({ ok: true, ...result }, { status: 200 });
  }

  const result = await processInboundWhatsAppPayload({
    wamid: parsed.wamid,
    fromPhone: parsed.from || parsed.phone,
    messageType: parsed.type || "text",
    transcript: parsed.transcript,
    text: parsed.text,
    audioMediaId: parsed.audioMediaId,
    interactiveReplyId: parsed.interactiveReplyId,
    billId: parsed.billId,
    forwarded: Boolean(parsed.forwarded),
  });

  return NextResponse.json({ ok: true, ...result }, { status: 200 });
}
