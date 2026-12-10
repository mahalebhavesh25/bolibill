import { NextRequest, NextResponse } from "next/server";
import { getConfiguredApiKey } from "@/lib/env";
import { verifyHmacSha256 } from "@/lib/integrity";
import { LedgerConflictError } from "@/lib/ledgerService";
import { processUpiPaymentWebhook } from "@/lib/webhookHandlers";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const secret = getConfiguredApiKey("PAYMENT_WEBHOOK_SECRET");

  if (secret) {
    const sig =
      req.headers.get("x-razorpay-signature") ||
      req.headers.get("x-webhook-signature");
    if (!verifyHmacSha256(rawBody, sig, secret)) {
      return NextResponse.json(
        { error: "Invalid payment webhook HMAC signature." },
        { status: 401 }
      );
    }
  }

  let body: {
    billId?: string;
    amountPaise?: number;
    amountRupees?: number;
    reference?: string;
    mode?: string;
    payload?: {
      payment?: {
        entity?: {
          id?: string;
          amount?: number;
          notes?: { billId?: string };
        };
      };
    };
  };

  try {
    body = JSON.parse(rawBody || "{}") as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const rzEntity = body.payload?.payment?.entity;
  const billId = body.billId || rzEntity?.notes?.billId;
  const amountPaise = body.amountPaise ?? rzEntity?.amount;
  const reference = body.reference || rzEntity?.id;

  if (!billId) {
    return NextResponse.json(
      { error: "billId is required in UPI webhook payload." },
      { status: 400 }
    );
  }

  try {
    const result = await processUpiPaymentWebhook({
      billId,
      amountPaise,
      amountRupees: body.amountRupees,
      reference,
      mode: body.mode || "UPI",
    });

    return NextResponse.json({ ok: true, ...result }, { status: 200 });
  } catch (err) {
    if (err instanceof LedgerConflictError) {
      return NextResponse.json(
        { error: err.code, message: err.message, ...(err.meta || {}) },
        { status: 409 }
      );
    }
    const message = err instanceof Error ? err.message : "Payment webhook error";
    const status = message.includes("not found") ? 404 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
