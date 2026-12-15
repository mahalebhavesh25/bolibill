import type { DatabaseSync } from "node:sqlite";
import { getDb } from "../db";
import type {
  DeliveryStatus,
  NudgeRecord,
  TargetLanguage,
  WhatsAppMessageRecord,
} from "../types";
import {
  isUniqueConstraintError,
  makeEntityId,
  normalizeDeliveryStatus,
  safeJsonObject,
  withImmediateTransaction,
} from "./tx";

export const MAX_OUTBOX_RETRIES = 5;

const DEFAULT_NUDGE_COOLDOWN_MS = 5 * 60 * 1000;

export function computeNextRetryIso(retryCount: number): string | null {
  if (retryCount >= MAX_OUTBOX_RETRIES) return null;
  const backoffSeconds = 30 * Math.pow(2, Math.max(0, retryCount));
  return new Date(Date.now() + backoffSeconds * 1000).toISOString();
}

function rowToWhatsAppMessage(
  row: Record<string, unknown>
): WhatsAppMessageRecord {
  return {
    id: String(row.id),
    wamid: row.wamid ? String(row.wamid) : null,
    direction: row.direction === "outbound" ? "outbound" : "inbound",
    phone: row.phone ? String(row.phone) : null,
    billId: row.bill_id ? String(row.bill_id) : null,
    payload: safeJsonObject(row.payload_json),
    deliveryStatus: normalizeDeliveryStatus(row.delivery_status),
    retryCount: Number(row.retry_count || 0),
    nextRetryAt: row.next_retry_at ? String(row.next_retry_at) : null,
    createdAt: String(row.created_at),
  };
}

/**
 * Atomically logs an inbound/outbound WhatsApp message with race-safe `wamid`
 * deduplication via `INSERT OR IGNORE` inside an IMMEDIATE transaction.
 */
export function logWhatsAppMessage(
  input: {
    wamid?: string | null;
    direction: "inbound" | "outbound";
    phone?: string | null;
    billId?: string | null;
    payload: Record<string, unknown>;
    deliveryStatus?: DeliveryStatus;
    retryCount?: number;
    nextRetryAt?: string | null;
  },
  db: DatabaseSync = getDb()
): { record: WhatsAppMessageRecord; duplicate: boolean } {
  const cleanWamid = input.wamid?.trim() || null;

  return withImmediateTransaction(db, () => {
    if (cleanWamid) {
      const existing = db
        .prepare("SELECT * FROM whatsapp_messages WHERE wamid = ? LIMIT 1")
        .get(cleanWamid);
      if (existing) {
        return {
          record: rowToWhatsAppMessage(existing),
          duplicate: true,
        };
      }
    }

    const id = makeEntityId("wa");
    const createdAt = new Date().toISOString();
    const deliveryStatus: DeliveryStatus = input.deliveryStatus || "sent";
    const retryCount = Math.max(0, Math.round(input.retryCount || 0));
    const nextRetryAt = input.nextRetryAt || null;

    try {
      const res = db
        .prepare(
          `INSERT OR IGNORE INTO whatsapp_messages
            (id, wamid, direction, phone, bill_id, payload_json, delivery_status, retry_count, next_retry_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          cleanWamid,
          input.direction,
          input.phone || null,
          input.billId || null,
          JSON.stringify(input.payload),
          deliveryStatus,
          retryCount,
          nextRetryAt,
          createdAt
        );

      if (res.changes === 0 && cleanWamid) {
        const existing = db
          .prepare("SELECT * FROM whatsapp_messages WHERE wamid = ? LIMIT 1")
          .get(cleanWamid);
        if (existing) {
          return {
            record: rowToWhatsAppMessage(existing),
            duplicate: true,
          };
        }
      }
    } catch (err) {
      if (cleanWamid && isUniqueConstraintError(err)) {
        const existing = db
          .prepare("SELECT * FROM whatsapp_messages WHERE wamid = ? LIMIT 1")
          .get(cleanWamid);
        if (existing) {
          return {
            record: rowToWhatsAppMessage(existing),
            duplicate: true,
          };
        }
      }
      throw err;
    }

    return {
      record: {
        id,
        wamid: cleanWamid,
        direction: input.direction,
        phone: input.phone || null,
        billId: input.billId || null,
        payload: input.payload,
        deliveryStatus,
        retryCount,
        nextRetryAt,
        createdAt,
      },
      duplicate: false,
    };
  });
}

export function updateWhatsAppDeliveryStatus(
  messageId: string,
  deliveryStatus: DeliveryStatus,
  retryCount: number,
  nextRetryAt: string | null = null,
  db: DatabaseSync = getDb()
): void {
  db.prepare(
    `UPDATE whatsapp_messages
     SET delivery_status = ?, retry_count = ?, next_retry_at = ?
     WHERE id = ?`
  ).run(deliveryStatus, retryCount, nextRetryAt, messageId);
}

export function listWhatsAppMessages(
  limit = 50,
  db: DatabaseSync = getDb()
): WhatsAppMessageRecord[] {
  const finiteLimit = Number.isFinite(limit) ? limit : 50;
  const safeLimit = Math.max(1, Math.min(200, Math.round(finiteLimit)));
  const rows = db
    .prepare(
      "SELECT * FROM whatsapp_messages ORDER BY created_at DESC LIMIT ?"
    )
    .all(safeLimit);

  return rows.map(rowToWhatsAppMessage);
}

export function checkNudgeCooldown(
  billId: string,
  tone: string,
  cooldownMs = DEFAULT_NUDGE_COOLDOWN_MS,
  db: DatabaseSync = getDb()
): { cooldownActive: boolean; retryAfterSeconds: number } {
  const row = db
    .prepare(
      `SELECT created_at FROM nudges
       WHERE bill_id = ? AND LOWER(tone) = LOWER(?) AND delivery_status = 'sent'
       ORDER BY created_at DESC LIMIT 1`
    )
    .get<{ created_at?: string }>(billId, tone);

  if (!row?.created_at) {
    return { cooldownActive: false, retryAfterSeconds: 0 };
  }

  const elapsed = Date.now() - Date.parse(row.created_at);
  if (Number.isFinite(elapsed) && elapsed < cooldownMs) {
    return {
      cooldownActive: true,
      retryAfterSeconds: Math.max(1, Math.ceil((cooldownMs - elapsed) / 1000)),
    };
  }
  return { cooldownActive: false, retryAfterSeconds: 0 };
}

export function recordNudgeInLedger(
  input: {
    billId: string;
    customerId: string;
    tone: string;
    targetLang: TargetLanguage;
    channel?: string;
    deliveryStatus?: DeliveryStatus;
    retryCount?: number;
    nextRetryAt?: string | null;
    sentAt?: string | null;
  },
  db: DatabaseSync = getDb()
): NudgeRecord {
  const id = makeEntityId("ndg");
  const createdAt = new Date().toISOString();
  const deliveryStatus: DeliveryStatus = input.deliveryStatus || "sent";
  const sentAt =
    input.sentAt !== undefined
      ? input.sentAt
      : deliveryStatus === "sent"
        ? createdAt
        : null;
  const retryCount = Math.max(0, Math.round(input.retryCount || 0));

  db.prepare(
    `INSERT INTO nudges
      (id, bill_id, customer_id, tone, target_lang, channel, delivery_status, retry_count, next_retry_at, sent_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.billId,
    input.customerId,
    input.tone,
    input.targetLang,
    input.channel || "whatsapp",
    deliveryStatus,
    retryCount,
    input.nextRetryAt || null,
    sentAt,
    createdAt
  );

  return {
    id,
    billId: input.billId,
    customerId: input.customerId,
    tone: input.tone,
    targetLang: input.targetLang,
    channel: input.channel || "whatsapp",
    deliveryStatus,
    retryCount,
    nextRetryAt: input.nextRetryAt || null,
    sentAt,
    createdAt,
  };
}
