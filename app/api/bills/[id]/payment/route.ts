import { NextRequest, NextResponse } from "next/server";
import { toPaise } from "@/lib/integrity";
import {
  ensureBillSnapshotInLedger,
  getBillRowById,
  LedgerConflictError,
  recordPaymentForBill,
} from "@/lib/ledgerService";
import type { Bill } from "@/lib/types";
import { detectLedgerIntent } from "@/lib/voiceParser";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;

  try {
    const body = (await req.json()) as {
      amountPaise?: number;
      amountRupees?: number;
      transcript?: string;
      mode?: string;
      reference?: string;
      simulated?: boolean;
      billSnapshot?: Bill;
    };

    if (body.billSnapshot && body.billSnapshot.id === id) {
      ensureBillSnapshotInLedger(body.billSnapshot);
    }

    const existing = getBillRowById(id);
    if (!existing) {
      return NextResponse.json({ error: "Bill not found." }, { status: 404 });
    }

    let amountPaise =
      typeof body.amountPaise === "number" && Number.isFinite(body.amountPaise)
        ? Math.round(body.amountPaise)
        : typeof body.amountRupees === "number" && Number.isFinite(body.amountRupees)
          ? toPaise(body.amountRupees)
          : 0;
    let mode = body.mode || "UPI";

    if (amountPaise <= 0 && body.transcript?.trim()) {
      const intent = detectLedgerIntent(body.transcript);
      if (intent.type === "record_payment") {
        amountPaise = intent.amountPaise;
        mode = body.mode || intent.mode;
      }
    }

    if (amountPaise <= 0) {
      return NextResponse.json(
        { error: "Positive payment amount (amountPaise or amountRupees) is required." },
        { status: 400 }
      );
    }

    const result = recordPaymentForBill(id, {
      amountPaise,
      mode,
      reference: body.reference || null,
      simulated: Boolean(body.simulated),
    });

    if (!result) {
      return NextResponse.json({ error: "Bill not found." }, { status: 404 });
    }

    return NextResponse.json(
      {
        ok: true,
        mode: "local-zero-key",
        idempotent: result.idempotent,
        duplicate: result.duplicate,
        bill: result.bill,
        payment: result.payment,
        status: result.bill.status,
        paidPaise: result.bill.paidPaise,
        balanceDuePaise: result.bill.balanceDuePaise,
      },
      { status: 200 }
    );
  } catch (err) {
    if (err instanceof LedgerConflictError) {
      return NextResponse.json(
        { error: err.message, code: err.code, ...(err.meta || {}) },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to record payment." },
      { status: 400 }
    );
  }
}
