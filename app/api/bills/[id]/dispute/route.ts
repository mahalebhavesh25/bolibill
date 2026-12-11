import { NextRequest, NextResponse } from "next/server";
import {
  disputeBillInLedger,
  ensureBillSnapshotInLedger,
  LedgerConflictError,
} from "@/lib/ledgerService";
import type { Bill } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;

  let body: { reason?: string; billSnapshot?: Bill } = {};
  try {
    const raw = await req.text();
    if (raw.trim()) {
      body = JSON.parse(raw) as { reason?: string; billSnapshot?: Bill };
    }
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  try {
    if (body.billSnapshot && body.billSnapshot.id === id) {
      ensureBillSnapshotInLedger(body.billSnapshot);
    }
    const bill = disputeBillInLedger(id, body.reason || "");
    if (!bill) {
      return NextResponse.json({ error: "Bill not found." }, { status: 404 });
    }
    return NextResponse.json(
      {
        ok: true,
        mode: "local-zero-key",
        status: bill.status,
        bill,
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
      { error: err instanceof Error ? err.message : "Failed to record dispute." },
      { status: 400 }
    );
  }
}
