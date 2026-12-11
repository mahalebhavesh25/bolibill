import { NextRequest, NextResponse } from "next/server";
import {
  ensureBillSnapshotInLedger,
  LedgerConflictError,
} from "@/lib/ledgerService";
import type { Bill } from "@/lib/types";
import {
  processInboundWhatsAppPayload,
  processUpiPaymentWebhook,
} from "@/lib/webhookHandlers";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      action?: "whatsapp_voice_note" | "upi_payment_received";
      billId?: string;
      transcript?: string;
      amountPaise?: number;
      phone?: string;
      billSnapshot?: Bill;
    };

    if (body.action === "whatsapp_voice_note") {
      const result = await processInboundWhatsAppPayload({
        fromPhone: body.phone || "919876543210",
        messageType: "audio",
        transcript:
          body.transcript ||
          "Ramesh ji ke 2BHK painting ka estimate banao: Asian Paints Royale 5 bucket 3,200 each, putty aur primer 4,500, labour 14,000, 50% advance",
        billId: body.billId,
        simulated: true,
      });

      return NextResponse.json(
        {
          ...result,
          ok: true,
          simulated: true,
          action: body.action,
          mode: "local-zero-key",
        },
        { status: 200 }
      );
    }

    if (body.action === "upi_payment_received") {
      if (body.billSnapshot && body.billId && body.billSnapshot.id === body.billId) {
        ensureBillSnapshotInLedger(body.billSnapshot);
      }
      const result = await processUpiPaymentWebhook({
        billId: body.billId,
        amountPaise: body.amountPaise,
        simulated: true,
      });

      return NextResponse.json(
        {
          ...result,
          ok: true,
          simulated: true,
          action: body.action,
          mode: "local-zero-key",
        },
        { status: 200 }
      );
    }

    return NextResponse.json(
      {
        error:
          'Unsupported action. Expected "whatsapp_voice_note" or "upi_payment_received".',
      },
      { status: 400 }
    );
  } catch (err) {
    if (err instanceof LedgerConflictError) {
      return NextResponse.json(
        { error: err.message, code: err.code, ...(err.meta || {}) },
        { status: 409 }
      );
    }
    const message = err instanceof Error ? err.message : "Sandbox simulation error.";
    const status = message.includes("not found") ? 404 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
