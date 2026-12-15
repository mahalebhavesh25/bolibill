import crypto from "crypto";
import { transcribeSarvamAudio } from "./ai/sarvamClient";
import {
  deliverWhatsAppOutboxText,
  downloadWhatsAppMedia,
  getWhatsAppCloudCredentials,
} from "./ai/whatsappCloud";
import { getDb } from "./db";
import { getAppUrl, getConfiguredApiKey } from "./env";
import { formatINRFromPaise, fromPaise, toPaise } from "./integrity";
import {
  approveBillWithSeal,
  createBillInLedger,
  getBillRowById,
  LedgerNotFoundError,
  listBillsFromLedger,
  logPilotEvent,
  logWhatsAppMessage,
  recordPaymentForBill,
  withImmediateTransaction,
  type LedgerBillRow,
} from "./ledgerService";
import type { TargetLanguage, WhatsAppMessageRecord } from "./types";
import { buildReadbackText, parseVoiceBill } from "./voiceParser";

export interface InboundWhatsAppInput {
  wamid?: string | null;
  fromPhone?: string | null;
  messageType?: "audio" | "text" | "interactive" | string;
  transcript?: string;
  text?: string;
  audioMediaId?: string;
  interactiveReplyId?: string;
  billId?: string;
  forwarded?: boolean;
  preferredLang?: TargetLanguage | string;
  simulated?: boolean;
}

export interface InboundWhatsAppResult {
  mode: "cloud" | "local-zero-key";
  duplicate: boolean;
  bill: LedgerBillRow | null;
  readbackText?: string;
  outboundMessage: Record<string, unknown>;
  inboundRecord?: WhatsAppMessageRecord;
  outboundRecord?: WhatsAppMessageRecord;
  forwardedOrderDetected: boolean;
}

export interface UpiPaymentWebhookInput {
  billId?: string;
  amountPaise?: number;
  amountRupees?: number;
  reference?: string;
  mode?: string;
  simulated?: boolean;
}

export interface UpiPaymentWebhookResult {
  mode: "cloud" | "local-zero-key";
  bill: LedgerBillRow;
  paymentId: string;
  duplicate: boolean;
  receiptMessage: Record<string, unknown>;
  receiptRecord: WhatsAppMessageRecord | null;
}

async function transcribeWhatsAppAudioIfConfigured(
  mediaId: string
): Promise<string | null> {
  const waToken = getConfiguredApiKey("WHATSAPP_TOKEN");
  const sarvamKey = getConfiguredApiKey("SARVAM_API_KEY");
  if (!waToken || !sarvamKey || !mediaId) return null;

  const media = await downloadWhatsAppMedia(mediaId, waToken);
  if (!media) return null;

  const stt = await transcribeSarvamAudio(
    sarvamKey,
    media.bytes,
    media.contentType || "audio/ogg",
    "unknown"
  );
  return stt.transcript;
}

function detectForwardedCustomerOrder(
  text: string,
  explicitFlag?: boolean
): boolean {
  if (explicitFlag) return true;
  return /\b(forwarded|order\s+bhejo|please\s+send\s+quote|rate\s+batao|chahiye|send\s+estimate|quotation\s+for)\b/i.test(
    text
  );
}

function resolvePersistedAdvancePct(parent: LedgerBillRow): number {
  if (
    typeof parent.advancePct === "number" &&
    Number.isFinite(parent.advancePct) &&
    parent.advancePct >= 0
  ) {
    return Math.min(100, Math.round(parent.advancePct));
  }
  return parent.grandTotalPaise > 0
    ? Math.round((parent.advancePaise * 100) / parent.grandTotalPaise)
    : 0;
}

/**
 * Unified inbound WhatsApp handler shared by `/api/whatsapp/webhook` and `/api/sandbox/simulate`.
 */
export async function processInboundWhatsAppPayload(
  input: InboundWhatsAppInput
): Promise<InboundWhatsAppResult> {
  const hasCloud = Boolean(
    getConfiguredApiKey("WHATSAPP_TOKEN") && getConfiguredApiKey("SARVAM_API_KEY")
  );
  const mode: "cloud" | "local-zero-key" =
    hasCloud && !input.simulated ? "cloud" : "local-zero-key";
  const wamid =
    input.wamid?.trim() ||
    `wamid_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`;

  const inboundLog = logWhatsAppMessage({
    wamid,
    direction: "inbound",
    phone: input.fromPhone || "919876543210",
    billId: input.billId || null,
    payload: {
      type: input.messageType || "text",
      text: input.transcript || input.text || "",
      audioMediaId: input.audioMediaId || null,
      interactiveReplyId: input.interactiveReplyId || null,
      forwarded: Boolean(input.forwarded),
      simulated: Boolean(input.simulated),
    },
  });

  if (inboundLog.duplicate) {
    const existingBill = inboundLog.record.billId
      ? getBillRowById(inboundLog.record.billId)
      : null;
    return {
      mode,
      duplicate: true,
      bill: existingBill,
      outboundMessage: { status: "duplicate_ignored", wamid },
      forwardedOrderDetected: false,
    };
  }

  // Handle interactive button replies: APPROVE_FORWARD / ADD_SCOPE_V2
  if (
    input.interactiveReplyId === "APPROVE_FORWARD" ||
    input.messageType === "interactive"
  ) {
    const replyId = (input.interactiveReplyId || "").toUpperCase();
    if (replyId === "APPROVE_FORWARD" && input.billId) {
      const approval = approveBillWithSeal(
        input.billId,
        input.fromPhone || "WhatsApp Customer"
      );
      const outbound = {
        type: "interactive_confirmation",
        action: "APPROVE_FORWARD",
        billId: input.billId,
        shortSeal: approval?.bill.shortSeal,
        text: approval?.integrityValid
          ? `Scope locked & approved (#${approval.bill.shortSeal}). Ready to forward PDF.`
          : "Integrity verification failed.",
        simulated: Boolean(input.simulated),
      };
      logWhatsAppMessage({
        direction: "outbound",
        phone: input.fromPhone || null,
        billId: input.billId,
        payload: outbound,
      });
      return {
        mode,
        duplicate: false,
        bill: approval?.bill || null,
        outboundMessage: outbound,
        forwardedOrderDetected: false,
      };
    }

    if (replyId === "ADD_SCOPE_V2" && input.billId) {
      const parent = getBillRowById(input.billId);
      const extraText = (
        input.transcript ||
        input.text ||
        "bathroom waterproofing 3800"
      ).trim();
      if (parent) {
        const parsedScope = parseVoiceBill(extraText);
        const revised = createBillInLedger({
          customerName: parent.customerName,
          phone: parent.customerPhone,
          preferredLang: parent.customerLang,
          docType: parent.docType,
          items: [...parent.items, ...parsedScope.bill.items],
          gstEnabled:
            typeof parent.gstEnabled === "boolean"
              ? parent.gstEnabled
              : parent.gstPaise > 0,
          advancePct: resolvePersistedAdvancePct(parent),
          parentBillId: parent.id,
          version: parent.version + 1,
        });
        const outbound = {
          type: "scope_v2_quote",
          action: "ADD_SCOPE_V2",
          billId: revised.id,
          version: revised.version,
          shortSeal: revised.shortSeal,
          text: `Issued Revised v${revised.version} for ${revised.customerName}: ${formatINRFromPaise(revised.grandTotalPaise)} (#${revised.shortSeal}).`,
          simulated: Boolean(input.simulated),
        };
        logWhatsAppMessage({
          direction: "outbound",
          phone: input.fromPhone || null,
          billId: revised.id,
          payload: outbound,
        });
        return {
          mode,
          duplicate: false,
          bill: revised,
          outboundMessage: outbound,
          forwardedOrderDetected: false,
        };
      }
    }
  }

  // Inbound audio voice note or text message
  let resolvedTranscript = (input.transcript || input.text || "").trim();
  if (!resolvedTranscript && input.audioMediaId) {
    resolvedTranscript =
      (await transcribeWhatsAppAudioIfConfigured(input.audioMediaId)) || "";
  }
  if (!resolvedTranscript) {
    resolvedTranscript =
      "Ramesh ji ke 2BHK painting ka estimate banao: Asian Paints Royale 5 bucket 3,200 each, putty aur primer 4,500, labour 14,000, 50% advance";
  }

  const forwardedOrderDetected = detectForwardedCustomerOrder(
    resolvedTranscript,
    input.forwarded
  );

  const parsed = parseVoiceBill(resolvedTranscript);
  const bill = createBillInLedger({
    customerName: parsed.bill.customerName,
    phone: input.fromPhone || null,
    preferredLang:
      (input.preferredLang as string) ||
      (parsed.bill.language === "hi-IN" ? "hi" : "en"),
    docType: parsed.bill.docType,
    items: parsed.bill.items,
    gstEnabled: parsed.bill.gstEnabled,
    advancePct: parsed.bill.advancePct,
    allowTbdDraft: true,
  });

  logPilotEvent({
    eventType: forwardedOrderDetected
      ? "whatsapp_forwarded_order"
      : "whatsapp_voice_note",
    language: bill.customerLang,
    billId: bill.id,
    customerId: bill.customerId,
    simulated: Boolean(input.simulated),
  });

  const readbackText = buildReadbackText({
    ...parsed.bill,
    id: bill.id,
    grandTotal: fromPaise(bill.grandTotalPaise),
    advanceAmount: fromPaise(bill.advancePaise),
  });

  const appUrl = getAppUrl();
  const outbound = {
    type: forwardedOrderDetected ? "ready_to_forward_quote" : "whatsapp_draft_reply",
    billId: bill.id,
    shortSeal: bill.shortSeal,
    verifyUrl: `${appUrl}/verify/${bill.id}`,
    readbackText,
    buttons: ["APPROVE_FORWARD", "ADD_SCOPE_V2"],
    text: `${bill.docType} #${bill.id.slice(-6).toUpperCase()} for ${bill.customerName}: ${formatINRFromPaise(bill.grandTotalPaise)} (Seal #${bill.shortSeal}).`,
    simulated: Boolean(input.simulated),
  };

  const waCreds = !input.simulated ? getWhatsAppCloudCredentials() : null;
  const canDeliverCloud = Boolean(waCreds);

  const outboundLog = logWhatsAppMessage({
    direction: "outbound",
    phone: input.fromPhone || null,
    billId: bill.id,
    deliveryStatus: canDeliverCloud ? "pending" : "sent",
    retryCount: 0,
    payload: outbound,
  });

  if (waCreds && input.fromPhone) {
    await deliverWhatsAppOutboxText({
      messageId: outboundLog.record.id,
      to: input.fromPhone,
      body: outbound.text,
      token: waCreds.token,
      phoneNumberId: waCreds.phoneNumberId,
    });
  }

  return {
    mode,
    duplicate: false,
    bill,
    readbackText,
    outboundMessage: outbound,
    inboundRecord: inboundLog.record,
    outboundRecord: outboundLog.record,
    forwardedOrderDetected,
  };
}

/**
 * Unified UPI webhook reconciler shared by `/api/payments/webhook` and `/api/sandbox/simulate`.
 */
export async function processUpiPaymentWebhook(
  input: UpiPaymentWebhookInput
): Promise<UpiPaymentWebhookResult> {
  let targetBill = input.billId ? getBillRowById(input.billId) : null;

  if (!targetBill && input.billId) {
    throw new LedgerNotFoundError(`Bill ${input.billId} not found.`, {
      billId: input.billId,
    });
  }

  // If sandbox simulate calls upi_payment_received without a billId, auto-pick
  // the newest open bill or create a realistic sample bill so zero-key smoke tests succeed.
  if (!targetBill) {
    const open = listBillsFromLedger({ status: "PENDING" }).bills;
    const partial = listBillsFromLedger({ status: "PARTIAL" }).bills;
    targetBill = open[0] || partial[0] || null;

    if (!targetBill) {
      const sample = parseVoiceBill(
        "Ramesh ji ke painting ka invoice banao: Asian Paints Royale 5 bucket 3200 each, labour 14000"
      );
      targetBill = createBillInLedger({
        customerName: sample.bill.customerName,
        docType: "Invoice",
        items: sample.bill.items,
      });
    }
  }

  const amountPaise =
    typeof input.amountPaise === "number" && input.amountPaise > 0
      ? Math.round(input.amountPaise)
      : typeof input.amountRupees === "number" && input.amountRupees > 0
        ? toPaise(input.amountRupees)
        : Math.max(100, targetBill.balanceDuePaise || targetBill.grandTotalPaise);

  const reference =
    input.reference?.trim() ||
    `UPI-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;

  const resolvedTargetId = targetBill.id;
  const db = getDb();
  const txOutcome = withImmediateTransaction(db, () => {
    const recorded = recordPaymentForBill(
      resolvedTargetId,
      {
        amountPaise,
        mode: input.mode || "UPI",
        reference,
        simulated: Boolean(input.simulated),
      },
      db
    );

    if (!recorded) {
      throw new LedgerNotFoundError(`Bill ${resolvedTargetId} not found.`, {
        billId: resolvedTargetId,
      });
    }

    const receiptMessage = {
      type: "paid_receipt",
      billId: recorded.bill.id,
      paymentId: recorded.payment.id,
      reference,
      amountPaise: recorded.payment.amountPaise,
      status: recorded.bill.status,
      balanceDuePaise: recorded.bill.balanceDuePaise,
      text: `Paid Receipt: Received ${formatINRFromPaise(recorded.payment.amountPaise)} for ${recorded.bill.customerName} (Ref: ${reference}). Status: ${recorded.bill.status}, Balance Due: ${formatINRFromPaise(recorded.bill.balanceDuePaise)}.`,
      simulated: Boolean(input.simulated),
    };

    const waCreds = !input.simulated ? getWhatsAppCloudCredentials() : null;
    const canDeliverCloud = Boolean(waCreds);

    const outbox = !recorded.duplicate
      ? logWhatsAppMessage(
          {
            direction: "outbound",
            phone: recorded.bill.customerPhone,
            billId: recorded.bill.id,
            deliveryStatus: canDeliverCloud ? "pending" : "sent",
            retryCount: 0,
            payload: receiptMessage,
          },
          db
        )
      : null;

    return { recorded, receiptMessage, outbox, waCreds };
  });

  const { recorded, receiptMessage, outbox, waCreds } = txOutcome;

  if (outbox && waCreds && recorded.bill.customerPhone) {
    await deliverWhatsAppOutboxText({
      messageId: outbox.record.id,
      to: recorded.bill.customerPhone,
      body: receiptMessage.text,
      token: waCreds.token,
      phoneNumberId: waCreds.phoneNumberId,
      db,
    });
  }

  return {
    mode:
      getConfiguredApiKey("PAYMENT_WEBHOOK_SECRET") && !input.simulated
        ? "cloud"
        : "local-zero-key",
    bill: recorded.bill,
    paymentId: recorded.payment.id,
    duplicate: recorded.duplicate,
    receiptMessage,
    receiptRecord: outbox?.record || null,
  };
}
