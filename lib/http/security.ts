import crypto from "crypto";
import type { NextRequest } from "next/server";
import { verifyConstantTimeSecret, verifyHmacSha256 } from "@/lib/integrity";
import { ensureBillSnapshotInLedger } from "@/lib/ledgerService";
import type { Bill } from "@/lib/types";

export function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = req.headers.get("x-real-ip")?.trim();
  const raw = forwarded || realIp || "local";
  return raw.slice(0, 64);
}

export function hashClientIp(ip: string): string {
  return crypto
    .createHash("sha256")
    .update(ip || "local", "utf8")
    .digest("hex")
    .slice(0, 8);
}

export function verifyConstantTimeToken(
  provided: string | null | undefined,
  expected: string | null | undefined
): boolean {
  return verifyConstantTimeSecret(provided, expected);
}

export function verifyWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  secret: string,
  options?: { requireSha256Prefix?: boolean }
): boolean {
  if (!signatureHeader || !secret) return false;
  if (
    options?.requireSha256Prefix &&
    !/^sha256=/i.test(signatureHeader.trim())
  ) {
    return false;
  }
  return verifyHmacSha256(rawBody, signatureHeader, secret);
}

/**
 * Hydrates a client-supplied bill snapshot into SQLite when the snapshot ID
 * matches the target bill ID (supports cold serverless containers safely).
 */
export function hydrateBillSnapshotIfNeeded(
  billId: string,
  snapshot?: Bill | null
): void {
  if (billId && snapshot && snapshot.id === billId) {
    ensureBillSnapshotInLedger(snapshot);
  }
}
