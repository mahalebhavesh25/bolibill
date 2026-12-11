import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  approveBillWithSeal,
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
  let body: {
    approvedBy?: string;
    phone?: string;
    ipHash?: string;
    billSnapshot?: Bill;
  } = {};
  try {
    const raw = await req.text();
    if (raw.trim()) {
      body = JSON.parse(raw) as typeof body;
    }
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const forwardedIp =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const ipDigest =
    body.ipHash ||
    crypto.createHash("sha256").update(forwardedIp).digest("hex").slice(0, 8);

  const approverLabel = [
    body.approvedBy?.trim(),
    body.phone?.trim(),
    `ip:${ipDigest}`,
  ]
    .filter(Boolean)
    .join(" | ");

  let result;
  try {
    if (body.billSnapshot && body.billSnapshot.id === id) {
      ensureBillSnapshotInLedger(body.billSnapshot);
    }
    result = approveBillWithSeal(id, approverLabel);
  } catch (err) {
    if (err instanceof LedgerConflictError) {
      return NextResponse.json(
        { error: err.message, code: err.code, ...(err.meta || {}) },
        { status: 409 }
      );
    }
    throw err;
  }

  if (!result) {
    return NextResponse.json({ error: "Bill not found." }, { status: 404 });
  }

  if (!result.integrityValid) {
    return NextResponse.json(
      {
        error: "Bill SHA-256 integrity mismatch; approval rejected.",
        status: "INTEGRITY_FAILED",
        integrityValid: false,
        bill: result.bill,
      },
      { status: 409 }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      mode: "local-zero-key",
      integrityValid: true,
      shortSeal: result.bill.shortSeal,
      sha256Hash: result.bill.sha256Hash,
      approvedAt: result.bill.approvedAt,
      approvedBy: result.bill.approvedBy,
      bill: result.bill,
      revisionDiff: result.revisionDiff,
    },
    { status: 200 }
  );
}
