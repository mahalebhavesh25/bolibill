import { NextRequest } from "next/server";
import { apiOk, handleRouteError, resolveAiMode } from "@/lib/http/response";
import { hydrateBillSnapshotIfNeeded } from "@/lib/http/security";
import {
  asOptionalBillSnapshot,
  asOptionalBoolean,
  asOptionalFiniteNumber,
  asOptionalString,
  HttpValidationError,
  parseJsonBody,
  validateBillItemsInput,
} from "@/lib/http/validation";
import {
  clearBillsInLedger,
  createBillInLedger,
  listBillsFromLedger,
  logPilotEvent,
} from "@/lib/ledgerService";
import type { BillItem, DocType } from "@/lib/types";
import { parseVoiceBill } from "@/lib/voiceParser";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const customerQuery =
      searchParams.get("customer")?.trim().slice(0, 120) || undefined;
    const customerId =
      searchParams.get("customerId")?.trim().slice(0, 100) || undefined;
    const status = searchParams.get("status")?.trim().slice(0, 40) || undefined;

    const data = listBillsFromLedger({ customerQuery, customerId, status });
    return apiOk({ mode: resolveAiMode(), ...data });
  } catch (err) {
    return handleRouteError(err, "Failed to load bills ledger.");
  }
}

export async function DELETE() {
  try {
    const result = clearBillsInLedger();
    return apiOk(result);
  } catch (err) {
    return handleRouteError(err, "Failed to clear bills ledger.");
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await parseJsonBody(req);

    const id = asOptionalString(body.id, "id", 80);
    const billNumber = asOptionalString(body.billNumber, "billNumber", 40);
    let customerName =
      asOptionalString(body.customerName, "customerName", 120) || "";
    const phone = asOptionalString(body.phone, "phone", 30);
    const preferredLang = asOptionalString(
      body.preferredLang,
      "preferredLang",
      16
    );
    const langOverridden = asOptionalBoolean(
      body.langOverridden,
      "langOverridden"
    );
    const sourceLang = asOptionalString(body.sourceLang, "sourceLang", 16);
    const detectedLang = asOptionalString(body.detectedLang, "detectedLang", 16);
    const langSource = asOptionalString(body.langSource, "langSource", 24);
    const rawDocType = asOptionalString(body.docType, "docType", 32);
    const transcript = asOptionalString(body.transcript, "transcript", 4000);
    const gstEnabledInput = asOptionalBoolean(body.gstEnabled, "gstEnabled");
    const advancePctInput = asOptionalFiniteNumber(
      body.advancePct,
      "advancePct",
      { min: 0, max: 100 }
    );
    const paidPaise =
      asOptionalFiniteNumber(body.paidPaise, "paidPaise", {
        min: 0,
        max: 1_000_000_000_000,
        integer: true,
      }) ?? 0;
    const version = asOptionalFiniteNumber(body.version, "version", {
      min: 1,
      max: 1_000,
      integer: true,
    });
    const parentBillId = asOptionalString(body.parentBillId, "parentBillId", 80);
    const parentBillSnapshot = asOptionalBillSnapshot(
      body.parentBillSnapshot,
      "parentBillSnapshot"
    );
    const allowDraft = asOptionalBoolean(body.allowDraft, "allowDraft");
    const timeToBillMs = asOptionalFiniteNumber(
      body.timeToBillMs,
      "timeToBillMs",
      { min: 0, max: 86_400_000, integer: true }
    );

    let docType: DocType = rawDocType === "Invoice" ? "Invoice" : "Estimate";
    let items: BillItem[] =
      body.items !== undefined ? validateBillItemsInput(body.items) : [];
    let gstEnabled = Boolean(gstEnabledInput);
    let advancePct = advancePctInput ?? 0;
    let language = preferredLang || "en";

    if (items.length === 0 && transcript) {
      const parsed = parseVoiceBill(transcript);
      customerName = customerName || parsed.bill.customerName;
      docType =
        rawDocType === "Invoice" || rawDocType === "Estimate"
          ? rawDocType
          : parsed.bill.docType;
      items = parsed.bill.items;
      gstEnabled =
        gstEnabledInput !== undefined
          ? gstEnabledInput
          : parsed.bill.gstEnabled;
      advancePct =
        advancePctInput !== undefined
          ? advancePctInput
          : parsed.bill.advancePct;
      language =
        preferredLang || (parsed.bill.language === "hi-IN" ? "hi" : "en");
    }

    if (!customerName && items.length === 0) {
      throw new HttpValidationError(
        "Provide items or a spoken transcript to create a bill."
      );
    }

    if (parentBillId) {
      hydrateBillSnapshotIfNeeded(parentBillId, parentBillSnapshot);
    }

    const bill = createBillInLedger({
      id: id || undefined,
      billNumber: billNumber || undefined,
      customerName: customerName || "Walk-in Customer",
      phone: phone || null,
      preferredLang: language,
      langOverridden: Boolean(langOverridden),
      sourceLang: sourceLang || undefined,
      detectedLang: detectedLang || undefined,
      langSource: langSource || undefined,
      docType,
      items,
      gstEnabled,
      advancePct,
      paidPaise,
      version,
      parentBillId: parentBillId || null,
      allowTbdDraft: Boolean(allowDraft),
    });

    logPilotEvent({
      eventType: bill.version > 1 ? "scope_revision" : "bill_created",
      timeToBillMs: timeToBillMs ?? null,
      language,
      billId: bill.id,
      customerId: bill.customerId,
    });

    return apiOk({
      mode: resolveAiMode(),
      bill,
      shortSeal: bill.shortSeal,
    });
  } catch (err) {
    return handleRouteError(err, "Failed to create bill in ledger.");
  }
}
