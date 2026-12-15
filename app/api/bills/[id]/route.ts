import { NextRequest } from "next/server";
import { ledgerRowToClientBill } from "@/lib/clientMappers";
import { apiError, apiOk, handleRouteError } from "@/lib/http/response";
import { hydrateBillSnapshotIfNeeded } from "@/lib/http/security";
import {
  asOptionalBillSnapshot,
  asOptionalBoolean,
  asOptionalFiniteNumber,
  asOptionalString,
  parseJsonBody,
  validateBillItemsInput,
} from "@/lib/http/validation";
import {
  getBillDetailFromLedger,
  getBillRowById,
  LedgerNotFoundError,
  logPilotEvent,
  updateBillItemsInLedger,
  updateCustomerPreferredLang,
} from "@/lib/ledgerService";
import { normalizeTargetLanguage } from "@/lib/translateBridge";
import type { DocType } from "@/lib/types";
import { applyVoiceFix } from "@/lib/voiceParser";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const detail = getBillDetailFromLedger(id);
    if (!detail) {
      throw new LedgerNotFoundError("Bill not found.");
    }
    if (!detail.integrityValid) {
      return apiError(409, "INTEGRITY_FAILED", "INTEGRITY_FAILED", {
        status: "INTEGRITY_FAILED",
        ...detail,
      });
    }
    return apiOk(detail);
  } catch (err) {
    return handleRouteError(err, "Failed to load bill details.");
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;

  try {
    const body = await parseJsonBody(req);
    const action = asOptionalString(body.action, "action", 24);
    const transcript = asOptionalString(body.transcript, "transcript", 4000);
    const gstEnabled = asOptionalBoolean(body.gstEnabled, "gstEnabled");
    const advancePct = asOptionalFiniteNumber(body.advancePct, "advancePct", {
      min: 0,
      max: 100,
    });
    const rawDocType = asOptionalString(body.docType, "docType", 32);
    const docType: DocType | undefined =
      rawDocType === "Invoice" || rawDocType === "Estimate"
        ? rawDocType
        : undefined;
    const preferredLang = asOptionalString(
      body.preferredLang,
      "preferredLang",
      16
    );
    const langOverridden = asOptionalBoolean(
      body.langOverridden,
      "langOverridden"
    );
    const billSnapshot = asOptionalBillSnapshot(body.billSnapshot);
    const items =
      body.items !== undefined ? validateBillItemsInput(body.items) : undefined;

    let existing = getBillRowById(id);
    if (!existing && billSnapshot) {
      hydrateBillSnapshotIfNeeded(id, billSnapshot);
      existing = getBillRowById(id);
    }
    if (!existing) {
      throw new LedgerNotFoundError("Bill not found.");
    }

    if (langOverridden && preferredLang) {
      updateCustomerPreferredLang(
        existing.customerId,
        normalizeTargetLanguage(preferredLang)
      );
    }

    if (action === "undo") {
      if (!existing.parentBillId) {
        return apiOk({
          mode: "local-zero-key",
          undone: false,
          message: "No previous revision to undo.",
          bill: existing,
        });
      }
      const parent = getBillRowById(existing.parentBillId);
      if (!parent) {
        throw new LedgerNotFoundError("Parent revision not found.");
      }
      const restored = updateBillItemsInLedger(id, {
        items: parent.items,
        gstEnabled: parent.gstEnabled,
        advancePct: parent.advancePct,
        docType: parent.docType,
      });
      return apiOk({
        mode: "local-zero-key",
        undone: true,
        bill: restored,
      });
    }

    if (transcript) {
      const asBill = ledgerRowToClientBill(existing);
      const fixed = applyVoiceFix(asBill, transcript);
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
        billId: existing.id,
        customerId: existing.customerId,
      });

      return apiOk({
        mode: "local-zero-key",
        bill: updated,
        appliedCorrections: fixed.appliedCorrections,
        readbackText: fixed.readbackText,
      });
    }

    const hasContentUpdates =
      items !== undefined ||
      gstEnabled !== undefined ||
      advancePct !== undefined ||
      docType !== undefined;

    if (!hasContentUpdates) {
      const refreshed = getBillRowById(id) ?? existing;
      return apiOk({ mode: "local-zero-key", bill: refreshed });
    }

    const updated = updateBillItemsInLedger(id, {
      items: items ?? existing.items,
      gstEnabled,
      advancePct,
      docType,
    });

    return apiOk({ mode: "local-zero-key", bill: updated });
  } catch (err) {
    return handleRouteError(err, "Failed to update bill.");
  }
}
