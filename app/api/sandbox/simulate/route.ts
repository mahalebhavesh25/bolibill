import { NextRequest } from "next/server";
import { apiOk, handleRouteError } from "@/lib/http/response";
import { hydrateBillSnapshotIfNeeded } from "@/lib/http/security";
import {
  asOptionalBillSnapshot,
  asOptionalFiniteNumber,
  asOptionalString,
  HttpValidationError,
  parseJsonBody,
} from "@/lib/http/validation";
import { getBillRowById, LedgerNotFoundError } from "@/lib/ledgerService";
import {
  processInboundWhatsAppPayload,
  processUpiPaymentWebhook,
} from "@/lib/webhookHandlers";

export const dynamic = "force-dynamic";

const DEFAULT_SANDBOX_TRANSCRIPT =
  "Ramesh ji ke 2BHK painting ka estimate banao: Asian Paints Royale 5 bucket 3,200 each, putty aur primer 4,500, labour 14,000, 50% advance";

export async function POST(req: NextRequest) {
  try {
    const body = await parseJsonBody(req);
    const action = asOptionalString(body.action, "action", 40);
    const billId = asOptionalString(body.billId, "billId", 80);
    const transcript = asOptionalString(body.transcript, "transcript", 4000);
    const phone = asOptionalString(body.phone, "phone", 30);
    const amountPaise = asOptionalFiniteNumber(body.amountPaise, "amountPaise", {
      min: 1,
      max: 1_000_000_000_000,
      integer: true,
    });
    const billSnapshot = asOptionalBillSnapshot(body.billSnapshot);

    if (action === "whatsapp_voice_note") {
      const result = await processInboundWhatsAppPayload({
        fromPhone: phone || "919876543210",
        messageType: "audio",
        transcript: transcript || DEFAULT_SANDBOX_TRANSCRIPT,
        billId: billId || undefined,
        simulated: true,
      });

      return apiOk({
        ...result,
        simulated: true,
        action,
        mode: "local-zero-key",
      });
    }

    if (action === "upi_payment_received") {
      if (billId) {
        hydrateBillSnapshotIfNeeded(billId, billSnapshot);
        if (!getBillRowById(billId)) {
          throw new LedgerNotFoundError(`Bill ${billId} not found.`);
        }
      }

      const result = await processUpiPaymentWebhook({
        billId: billId || undefined,
        amountPaise,
        simulated: true,
      });

      return apiOk({
        ...result,
        simulated: true,
        action,
        mode: "local-zero-key",
      });
    }

    throw new HttpValidationError(
      'Unsupported action. Expected "whatsapp_voice_note" or "upi_payment_received".'
    );
  } catch (err) {
    return handleRouteError(err, "Sandbox simulation error.");
  }
}
