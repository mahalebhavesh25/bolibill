import type { DatabaseSync } from "node:sqlite";
import { getConfiguredApiKey } from "../env";
import {
  computeNextRetryIso,
  MAX_OUTBOX_RETRIES,
  updateWhatsAppDeliveryStatus,
} from "../ledgerService";

export const WHATSAPP_GRAPH_API_VERSION = "v21.0";
export const WHATSAPP_DEFAULT_TIMEOUT_MS = 8000;
export const MAX_WHATSAPP_MEDIA_BYTES = 10 * 1024 * 1024;
const MAX_MEDIA_REDIRECTS = 2;

export const ALLOWED_META_MEDIA_DOMAINS: readonly string[] = [
  "fbsbx.com",
  "fbcdn.net",
  "facebook.com",
  "whatsapp.net",
  "whatsapp.com",
];

export interface WhatsAppCloudCredentials {
  token: string;
  phoneNumberId: string;
}

export interface SendWhatsAppTextParams {
  to: string;
  body: string;
  token?: string;
  phoneNumberId?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface SendWhatsAppTextResult {
  ok: boolean;
  status: number;
  skipped?: boolean;
  error?: string;
}

export interface DeliverWhatsAppOutboxParams {
  messageId: string;
  to: string;
  body: string;
  token?: string;
  phoneNumberId?: string;
  currentRetryCount?: number;
  db?: DatabaseSync;
  timeoutMs?: number;
}

export interface DeliverWhatsAppOutboxResult {
  delivered: boolean;
  status: "sent" | "failed";
  retryCount: number;
  nextRetryAt: string | null;
  httpStatus: number;
}

export interface DownloadedWhatsAppMedia {
  bytes: ArrayBuffer;
  contentType: string;
  url: string;
}

function buildAbortSignal(timeoutMs: number, externalSignal?: AbortSignal): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!externalSignal) return timeoutSignal;
  if (typeof AbortSignal.any === "function") {
    return AbortSignal.any([externalSignal, timeoutSignal]);
  }
  return timeoutSignal;
}

/**
 * Lazily retrieves configured Meta WhatsApp Cloud credentials without throwing
 * or accessing env vars at module import time.
 */
export function getWhatsAppCloudCredentials(): WhatsAppCloudCredentials | null {
  const token = getConfiguredApiKey("WHATSAPP_TOKEN");
  const phoneNumberId = getConfiguredApiKey("WHATSAPP_PHONE_NUMBER_ID");
  if (!token || !phoneNumberId) return null;
  return { token, phoneNumberId };
}

/**
 * Strictly validates that a Meta Cloud API media URL uses HTTPS on default port 443,
 * carries no embedded userinfo credentials, and resolves to an allowlisted Meta CDN host.
 * Prevents SSRF and `Authorization: Bearer` token exfiltration to arbitrary hosts.
 */
export function isAllowedMetaMediaUrl(rawUrl: string): boolean {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return false;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return false;
  }

  if (parsed.protocol !== "https:") return false;
  if (parsed.username !== "" || parsed.password !== "") return false;
  if (parsed.port !== "" && parsed.port !== "443") return false;

  const host = parsed.hostname.toLowerCase();
  if (!host || host.endsWith(".")) return false;

  return ALLOWED_META_MEDIA_DOMAINS.some(
    (domain) => host === domain || host.endsWith(`.${domain}`)
  );
}

/**
 * Sends a single text message via Meta WhatsApp Cloud API.
 */
export async function sendWhatsAppCloudText(
  params: SendWhatsAppTextParams
): Promise<SendWhatsAppTextResult> {
  const creds =
    params.token && params.phoneNumberId
      ? { token: params.token, phoneNumberId: params.phoneNumberId }
      : getWhatsAppCloudCredentials();

  if (!creds) {
    return {
      ok: false,
      status: 0,
      skipped: true,
      error: "WhatsApp Cloud credentials not configured.",
    };
  }

  const timeoutMs =
    typeof params.timeoutMs === "number" && params.timeoutMs > 0
      ? params.timeoutMs
      : WHATSAPP_DEFAULT_TIMEOUT_MS;

  try {
    const res = await fetch(
      `https://graph.facebook.com/${WHATSAPP_GRAPH_API_VERSION}/${encodeURIComponent(creds.phoneNumberId)}/messages`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${creds.token}`,
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: params.to,
          type: "text",
          text: { body: params.body },
        }),
        redirect: "error",
        signal: buildAbortSignal(timeoutMs, params.signal),
      }
    );

    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: `WhatsApp Graph API HTTP ${res.status}`,
      };
    }

    return { ok: true, status: res.status };
  } catch (err) {
    return {
      ok: false,
      status: 504,
      error: err instanceof Error ? err.message : "WhatsApp Cloud send failed.",
    };
  }
}

/**
 * Deduplicated WhatsApp Cloud outbox delivery + SQLite delivery status & exponential
 * retry backoff updater used by inbound webhook replies and UPI paid receipts.
 */
export async function deliverWhatsAppOutboxText(
  params: DeliverWhatsAppOutboxParams
): Promise<DeliverWhatsAppOutboxResult> {
  const currentRetry = Math.max(0, Math.floor(params.currentRetryCount ?? 0));
  updateWhatsAppDeliveryStatus(params.messageId, "sending", currentRetry, null, params.db);

  const sendResult = await sendWhatsAppCloudText({
    to: params.to,
    body: params.body,
    token: params.token,
    phoneNumberId: params.phoneNumberId,
    timeoutMs: params.timeoutMs,
  });

  if (sendResult.ok) {
    updateWhatsAppDeliveryStatus(params.messageId, "sent", currentRetry, null, params.db);
    return {
      delivered: true,
      status: "sent",
      retryCount: currentRetry,
      nextRetryAt: null,
      httpStatus: sendResult.status,
    };
  }

  const nextRetry = Math.min(MAX_OUTBOX_RETRIES, currentRetry + 1);
  const nextRetryAt = computeNextRetryIso(nextRetry);
  updateWhatsAppDeliveryStatus(
    params.messageId,
    "failed",
    nextRetry,
    nextRetryAt,
    params.db
  );

  return {
    delivered: false,
    status: "failed",
    retryCount: nextRetry,
    nextRetryAt,
    httpStatus: sendResult.status,
  };
}

/**
 * Resolves a WhatsApp Cloud media ID and downloads its binary content while
 * strictly enforcing HTTPS + Meta CDN hostname validation before sending the
 * `Authorization: Bearer` header (including on any redirect hops).
 */
export async function downloadWhatsAppMedia(
  mediaId: string,
  token?: string,
  timeoutMs = WHATSAPP_DEFAULT_TIMEOUT_MS
): Promise<DownloadedWhatsAppMedia | null> {
  const waToken = token ?? getConfiguredApiKey("WHATSAPP_TOKEN");
  const cleanId = String(mediaId || "").trim();
  if (!waToken || !cleanId || !/^[A-Za-z0-9._-]{1,256}$/.test(cleanId)) {
    return null;
  }

  try {
    const metaRes = await fetch(
      `https://graph.facebook.com/${WHATSAPP_GRAPH_API_VERSION}/${encodeURIComponent(cleanId)}`,
      {
        headers: { Authorization: `Bearer ${waToken}` },
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      }
    );
    if (!metaRes.ok) return null;

    const metaJson = (await metaRes.json()) as { url?: string };
    const initialUrl = metaJson.url?.trim();
    if (!initialUrl || !isAllowedMetaMediaUrl(initialUrl)) {
      return null;
    }

    let currentUrl = initialUrl;
    let mediaRes: Response | null = null;

    for (let hop = 0; hop <= MAX_MEDIA_REDIRECTS; hop += 1) {
      if (!isAllowedMetaMediaUrl(currentUrl)) {
        return null;
      }
      const res = await fetch(currentUrl, {
        headers: { Authorization: `Bearer ${waToken}` },
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get("location");
        if (!location || hop === MAX_MEDIA_REDIRECTS) {
          return null;
        }
        try {
          currentUrl = new URL(location, currentUrl).toString();
        } catch {
          return null;
        }
        continue;
      }

      mediaRes = res;
      break;
    }

    if (!mediaRes || !mediaRes.ok) return null;

    const declaredLength = Number(mediaRes.headers.get("content-length") || "0");
    if (Number.isFinite(declaredLength) && declaredLength > MAX_WHATSAPP_MEDIA_BYTES) {
      return null;
    }

    const bytes = await mediaRes.arrayBuffer();
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_WHATSAPP_MEDIA_BYTES) {
      return null;
    }

    const contentType =
      (mediaRes.headers.get("content-type") || "audio/ogg").split(";")[0].trim() ||
      "audio/ogg";

    return {
      bytes,
      contentType,
      url: currentUrl,
    };
  } catch {
    return null;
  }
}
