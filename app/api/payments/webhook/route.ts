import { NextRequest } from "next/server";
import { getConfiguredApiKey } from "@/lib/env";
import { apiError, apiOk, handleRouteError } from "@/lib/http/response";
import { verifyWebhookSignature } from "@/lib/http/security";
import {
  asOptionalFiniteNumber,
  asOptionalString,
  HttpValidationError,
  isPlainObject,
  parseRawJsonObject,
  readTextWithLimit,
} from "@/lib/http/validation";
import { getBillRowById, LedgerNotFoundError } from "@/lib/ledgerService";
import { processUpiPaymentWebhook } from "@/lib/webhookHandlers";

export const dynamic = "force-dynamic";

interface RazorpayEntityShape {
  id?: unknown;
  amount?: unknown;
  notes?: { billId?: unknown };
}

function extractRazorpayEntity(
  body: Record<string, unknown>
): RazorpayEntityShape | undefined {
  if (!isPlainObject(body.payload)) return undefined;
  if (!isPlainObject(body.payload.payment)) return undefined;
  if (!isPlainObject(body.payload.payment.entity)) return undefined;
  return body.payload.payment.entity as RazorpayEntityShape;
}

export async function POST(req: NextRequest) {
  try {
    const rawBody = await readTextWithLimit(req);
    const secret = getConfiguredApiKey("PAYMENT_WEBHOOK_SECRET");

    if (secret) {
      const sig =
        req.headers.get("x-razorpay-signature") ||
        req.headers.get("x-webhook-signature");
      if (!verifyWebhookSignature(rawBody, sig, secret)) {
        return apiError(
          401,
          "Invalid payment webhook HMAC signature.",
          "INVALID_SIGNATURE"
        );
      }
    }

    const body = parseRawJsonObject(rawBody, { allowEmpty: true });
    const rzEntity = extractRazorpayEntity(body);

    const billId =
      asOptionalString(body.billId, "billId", 80) ||
      asOptionalString(rzEntity?.notes?.billId, "payload.payment.entity.notes.billId", 80);
    if (!billId) {
      throw new HttpValidationError("billId is required in UPI webhook payload.");
    }

    const amountPaise =
      asOptionalFiniteNumber(body.amountPaise, "amountPaise", {
        min: 1,
        max: 1_000_000_000_000,
        integer: true,
      }) ??
      asOptionalFiniteNumber(rzEntity?.amount, "payload.payment.entity.amount", {
        min: 1,
        max: 1_000_000_000_000,
        integer: true,
      });
    const amountRupees = asOptionalFiniteNumber(
      body.amountRupees,
      "amountRupees",
      { min: 0.01, max: 10_000_000_000 }
    );
    const reference =
      asOptionalString(body.reference, "reference", 120) ||
      asOptionalString(rzEntity?.id, "payload.payment.entity.id", 120);
    const mode = asOptionalString(body.mode, "mode", 40) || "UPI";

    if (!getBillRowById(billId)) {
      throw new LedgerNotFoundError(`Bill ${billId} not found.`);
    }

    const result = await processUpiPaymentWebhook({
      billId,
      amountPaise,
      amountRupees,
      reference: reference || undefined,
      mode,
    });

    return apiOk(result);
  } catch (err) {
    return handleRouteError(err, "Payment webhook error.");
  }
}
