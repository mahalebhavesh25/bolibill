import { NextRequest, NextResponse } from "next/server";
import { getConfiguredApiKey } from "@/lib/env";
import {
  clearBillsInLedger,
  createBillInLedger,
  ensureBillSnapshotInLedger,
  LedgerConflictError,
  listBillsFromLedger,
  logPilotEvent,
} from "@/lib/ledgerService";
import type { Bill, BillItem, DocType } from "@/lib/types";
import { parseVoiceBill } from "@/lib/voiceParser";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const customerQuery = searchParams.get("customer") || undefined;
  const customerId = searchParams.get("customerId") || undefined;
  const status = searchParams.get("status") || undefined;

  const data = listBillsFromLedger({ customerQuery, customerId, status });
  const mode =
    getConfiguredApiKey("GEMINI_API_KEY") || getConfiguredApiKey("SARVAM_API_KEY")
      ? "cloud"
      : "local-zero-key";

  return NextResponse.json({ ok: true, mode, ...data }, { status: 200 });
}

export async function DELETE() {
  try {
    const result = clearBillsInLedger();
    return NextResponse.json({ ok: true, ...result }, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to clear bills ledger.",
      },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      id?: string;
      billNumber?: string;
      customerName?: string;
      phone?: string;
      preferredLang?: string;
      langOverridden?: boolean;
      sourceLang?: string;
      detectedLang?: string | null;
      langSource?: string;
      docType?: DocType;
      items?: BillItem[];
      transcript?: string;
      gstEnabled?: boolean;
      advancePct?: number;
      paidPaise?: number;
      version?: number;
      parentBillId?: string | null;
      parentBillSnapshot?: Bill;
      allowDraft?: boolean;
      timeToBillMs?: number;
    };

    let customerName = body.customerName || "";
    let docType: DocType = body.docType === "Invoice" ? "Invoice" : "Estimate";
    let items: BillItem[] = Array.isArray(body.items) ? body.items : [];
    let gstEnabled = Boolean(body.gstEnabled);
    let advancePct = Number(body.advancePct || 0);
    let language = body.preferredLang || "en";

    if (items.length === 0 && body.transcript?.trim()) {
      const parsed = parseVoiceBill(body.transcript);
      customerName = customerName || parsed.bill.customerName;
      docType = body.docType || parsed.bill.docType;
      items = parsed.bill.items;
      gstEnabled =
        typeof body.gstEnabled === "boolean"
          ? body.gstEnabled
          : parsed.bill.gstEnabled;
      advancePct =
        typeof body.advancePct === "number"
          ? body.advancePct
          : parsed.bill.advancePct;
      language =
        body.preferredLang || (parsed.bill.language === "hi-IN" ? "hi" : "en");
    }

    if (!customerName && items.length === 0) {
      return NextResponse.json(
        { error: "Provide items or a spoken transcript to create a bill." },
        { status: 400 }
      );
    }

    if (
      body.parentBillId &&
      body.parentBillSnapshot &&
      body.parentBillSnapshot.id === body.parentBillId
    ) {
      ensureBillSnapshotInLedger(body.parentBillSnapshot);
    }

    const bill = createBillInLedger({
      id: body.id,
      billNumber: body.billNumber,
      customerName: customerName || "Walk-in Customer",
      phone: body.phone || null,
      preferredLang: language,
      langOverridden: Boolean(body.langOverridden),
      sourceLang: body.sourceLang,
      detectedLang: body.detectedLang,
      langSource: body.langSource,
      docType,
      items,
      gstEnabled,
      advancePct,
      paidPaise: Number(body.paidPaise || 0),
      version: body.version,
      parentBillId: body.parentBillId || null,
      allowTbdDraft: Boolean(body.allowDraft),
    });

    logPilotEvent({
      eventType: bill.version > 1 ? "scope_revision" : "bill_created",
      timeToBillMs: body.timeToBillMs ?? null,
      language,
      billId: bill.id,
      customerId: bill.customerId,
    });

    const mode =
      getConfiguredApiKey("GEMINI_API_KEY") || getConfiguredApiKey("SARVAM_API_KEY")
        ? "cloud"
        : "local-zero-key";

    return NextResponse.json(
      { ok: true, mode, bill, shortSeal: bill.shortSeal },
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
      {
        error:
          err instanceof Error ? err.message : "Failed to create bill in ledger.",
      },
      { status: 400 }
    );
  }
}
