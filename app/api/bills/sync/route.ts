import { NextRequest, NextResponse } from "next/server";
import { syncLegacyBillsToLedger } from "@/lib/ledgerService";
import type { Bill } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { bills?: Bill[] };
    if (!Array.isArray(body?.bills)) {
      return NextResponse.json(
        { error: "Expected { bills: Bill[] } payload." },
        { status: 400 }
      );
    }

    const summary = syncLegacyBillsToLedger(body.bills);
    return NextResponse.json(
      {
        ok: true,
        mode: "local-zero-key",
        ...summary,
      },
      { status: 200 }
    );
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }
}
