import { NextRequest } from "next/server";
import { apiOk, handleRouteError } from "@/lib/http/response";
import { hydrateBillSnapshotIfNeeded } from "@/lib/http/security";
import {
  asOptionalBillSnapshot,
  asOptionalBoolean,
  asOptionalFiniteNumber,
  asOptionalString,
  HttpValidationError,
  parseJsonBody,
} from "@/lib/http/validation";
import { toPaise } from "@/lib/integrity";
import {
  getBillRowById,
  LedgerNotFoundError,
  recordPaymentForBill,
} from "@/lib/ledgerService";
import { detectLedgerIntent } from "@/lib/voiceParser";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;

  try {
    const body = await parseJsonBody(req);
    const billSnapshot = asOptionalBillSnapshot(body.billSnapshot);
    const rawAmountPaise = asOptionalFiniteNumber(
      body.amountPaise,
      "amountPaise",
      { min: 0, max: 1_000_000_000_000, integer: true }
    );
    const rawAmountRupees = asOptionalFiniteNumber(
      body.amountRupees,
      "amountRupees",
      { min: 0, max: 10_000_000_000 }
    );
    const transcript = asOptionalString(body.transcript, "transcript", 500);
    const rawMode = asOptionalString(body.mode, "mode", 40);
    const reference = asOptionalString(body.reference, "reference", 120);
    const simulated = asOptionalBoolean(body.simulated, "simulated");

    hydrateBillSnapshotIfNeeded(id, billSnapshot);

    const existing = getBillRowById(id);
    if (!existing) {
      throw new LedgerNotFoundError("Bill not found.");
    }

    let amountPaise =
      rawAmountPaise !== undefined
        ? rawAmountPaise
        : rawAmountRupees !== undefined
          ? toPaise(rawAmountRupees)
          : 0;
    let mode = rawMode || "UPI";

    if (amountPaise <= 0 && transcript) {
      const intent = detectLedgerIntent(transcript);
      if (intent.type === "record_payment") {
        amountPaise = intent.amountPaise;
        mode = rawMode || intent.mode;
      }
    }

    if (amountPaise <= 0) {
      throw new HttpValidationError(
        "Positive payment amount (amountPaise or amountRupees) is required."
      );
    }

    const result = recordPaymentForBill(id, {
      amountPaise,
      mode,
      reference: reference || null,
      simulated: Boolean(simulated),
    });

    if (!result) {
      throw new LedgerNotFoundError("Bill not found.");
    }

    return apiOk({
      mode: "local-zero-key",
      idempotent: result.idempotent,
      duplicate: result.duplicate,
      bill: result.bill,
      payment: result.payment,
      status: result.bill.status,
      paidPaise: result.bill.paidPaise,
      balanceDuePaise: result.bill.balanceDuePaise,
    });
  } catch (err) {
    return handleRouteError(err, "Failed to record payment.");
  }
}
