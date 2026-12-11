import { NextRequest, NextResponse } from "next/server";
import { fromPaise } from "@/lib/integrity";
import {
  ensureBillSnapshotInLedger,
  getBillDetailFromLedger,
  getBillRowById,
  LedgerConflictError,
  logPilotEvent,
  updateBillItemsInLedger,
  updateCustomerPreferredLang,
} from "@/lib/ledgerService";
import { normalizeTargetLanguage } from "@/lib/translateBridge";
import type { Bill, BillItem, DocType } from "@/lib/types";
import { applyVoiceFix } from "@/lib/voiceParser";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const detail = getBillDetailFromLedger(id);
  if (!detail) {
    return NextResponse.json({ error: "Bill not found." }, { status: 404 });
  }
  if (!detail.integrityValid) {
    return NextResponse.json(
      {
        ok: false,
        error: "INTEGRITY_FAILED",
        status: "INTEGRITY_FAILED",
        ...detail,
      },
      { status: 409 }
    );
  }
  return NextResponse.json({ ok: true, ...detail }, { status: 200 });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;

  try {
    const body = (await req.json()) as {
      action?: "fix" | "undo" | "update";
      transcript?: string;
      items?: BillItem[];
      gstEnabled?: boolean;
      advancePct?: number;
      docType?: DocType;
      preferredLang?: string;
      langOverridden?: boolean;
      billSnapshot?: Bill;
    };

    let existing = getBillRowById(id);
    if (!existing && body.billSnapshot && body.billSnapshot.id === id) {
      ensureBillSnapshotInLedger(body.billSnapshot);
      existing = getBillRowById(id);
    }
    if (!existing) {
      return NextResponse.json({ error: "Bill not found." }, { status: 404 });
    }

    if (body.langOverridden && body.preferredLang) {
      updateCustomerPreferredLang(
        existing.customerId,
        normalizeTargetLanguage(body.preferredLang)
      );
    }

    if (body.action === "undo") {
      if (!existing.parentBillId) {
        return NextResponse.json(
          {
            ok: true,
            mode: "local-zero-key",
            undone: false,
            message: "No previous revision to undo.",
            bill: existing,
          },
          { status: 200 }
        );
      }
      const parent = getBillRowById(existing.parentBillId);
      if (!parent) {
        return NextResponse.json(
          { error: "Parent revision not found." },
          { status: 404 }
        );
      }
      const restored = updateBillItemsInLedger(id, {
        items: parent.items,
        gstEnabled: parent.gstPaise > 0,
        advancePct:
          parent.grandTotalPaise > 0
            ? Math.round((parent.advancePaise * 100) / parent.grandTotalPaise)
            : 0,
        docType: parent.docType,
      });
      return NextResponse.json(
        {
          ok: true,
          mode: "local-zero-key",
          undone: true,
          bill: restored,
        },
        { status: 200 }
      );
    }

    if (body.transcript?.trim()) {
      const asBill: Bill = {
        id: existing.id,
        billNumber: existing.id.slice(-6).toUpperCase(),
        customerId: existing.customerId,
        customerName: existing.customerName,
        docType: existing.docType,
        language: existing.customerLang === "en" ? "en-IN" : "hi-IN",
        items: existing.items,
        gstEnabled: existing.gstPaise > 0,
        subtotal: fromPaise(existing.subtotalPaise),
        gstAmount: fromPaise(existing.gstPaise),
        grandTotal: fromPaise(existing.grandTotalPaise),
        advancePct:
          existing.grandTotalPaise > 0
            ? Math.round((existing.advancePaise * 100) / existing.grandTotalPaise)
            : 0,
        advanceAmount: fromPaise(existing.advancePaise),
        highValueWarning: false,
        status: existing.status === "PAID" ? "Paid" : "Pending",
        version: existing.version,
        parentBillId: existing.parentBillId,
        rawTranscript: "",
        createdAt: existing.createdAt,
        updatedAt: new Date().toISOString(),
        paidPaise: existing.paidPaise,
        balanceDuePaise: existing.balanceDuePaise,
      };

      const fixed = applyVoiceFix(asBill, body.transcript);
      const updated = updateBillItemsInLedger(id, {
        items: fixed.bill.items,
        gstEnabled: fixed.bill.gstEnabled,
        advancePct: fixed.bill.advancePct,
        docType: fixed.bill.docType,
      });

      logPilotEvent({
        eventType: "speak_fix",
        speakFixCount: 1,
        language: existing.customerLang,
      });

      return NextResponse.json(
        {
          ok: true,
          mode: "local-zero-key",
          bill: updated,
          appliedCorrections: fixed.appliedCorrections,
          readbackText: fixed.readbackText,
        },
        { status: 200 }
      );
    }

    const updated = updateBillItemsInLedger(id, {
      items: Array.isArray(body.items) ? body.items : existing.items,
      gstEnabled: body.gstEnabled,
      advancePct: body.advancePct,
      docType: body.docType,
    });

    return NextResponse.json(
      { ok: true, mode: "local-zero-key", bill: updated },
      { status: 200 }
    );
  } catch (err) {
    if (err instanceof LedgerConflictError) {
      return NextResponse.json(
        { error: err.code, message: err.message, ...(err.meta || {}) },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update bill." },
      { status: 400 }
    );
  }
}
