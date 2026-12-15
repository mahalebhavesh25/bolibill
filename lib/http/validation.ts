import type { NextRequest } from "next/server";
import type { Bill, BillItem, RateSource } from "@/lib/types";

export const DEFAULT_MAX_JSON_BYTES = 256 * 1024;
export const MAX_SYNC_JSON_BYTES = 1024 * 1024;
export const MAX_AUDIO_UPLOAD_BYTES = 10 * 1024 * 1024;
export const MAX_BILL_ITEMS = 200;
export const MAX_SYNC_BILLS = 500;

export const ALLOWED_AUDIO_MIME_TYPES: ReadonlySet<string> = new Set([
  "audio/webm",
  "audio/mp4",
  "audio/m4a",
  "audio/x-m4a",
  "audio/aac",
  "audio/ogg",
  "audio/wav",
  "audio/x-wav",
  "audio/mpeg",
  "audio/mp3",
  "video/webm",
  "application/octet-stream",
]);

const VALID_RATE_SOURCES: ReadonlySet<RateSource> = new Set([
  "spoken",
  "memory",
  "tbd",
]);

export class HttpValidationError extends Error {
  readonly statusCode: number;
  readonly code: "VALIDATION_ERROR" | "PAYLOAD_TOO_LARGE";
  readonly issues?: string[];

  constructor(
    message: string,
    options?: {
      statusCode?: number;
      code?: "VALIDATION_ERROR" | "PAYLOAD_TOO_LARGE";
      issues?: string[];
    }
  ) {
    super(message);
    this.name = "HttpValidationError";
    this.statusCode = options?.statusCode ?? 400;
    this.code = options?.code ?? "VALIDATION_ERROR";
    this.issues = options?.issues;
  }
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/**
 * Reads a request body as UTF-8 text while enforcing a strict maximum byte size.
 */
export async function readTextWithLimit(
  req: NextRequest,
  maxBytes = DEFAULT_MAX_JSON_BYTES
): Promise<string> {
  const contentLengthHeader = req.headers.get("content-length");
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new HttpValidationError(
        `Request payload exceeds maximum limit of ${maxBytes} bytes.`,
        { statusCode: 413, code: "PAYLOAD_TOO_LARGE" }
      );
    }
  }

  const raw = await req.text();
  if (Buffer.byteLength(raw, "utf8") > maxBytes) {
    throw new HttpValidationError(
      `Request payload exceeds maximum limit of ${maxBytes} bytes.`,
      { statusCode: 413, code: "PAYLOAD_TOO_LARGE" }
    );
  }
  return raw;
}

/**
 * Parses an already-read JSON text payload as a plain object.
 */
export function parseRawJsonObject<
  T extends Record<string, unknown> = Record<string, unknown>,
>(
  rawBody: string,
  options?: { allowEmpty?: boolean; errorMessage?: string }
): T {
  const trimmed = rawBody.trim();
  if (!trimmed) {
    if (options?.allowEmpty) return {} as T;
    throw new HttpValidationError(
      options?.errorMessage || "Invalid JSON payload."
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new HttpValidationError(
      options?.errorMessage || "Invalid JSON payload."
    );
  }

  if (!isPlainObject(parsed)) {
    throw new HttpValidationError(
      options?.errorMessage || "JSON body must be an object."
    );
  }
  return parsed as T;
}

/**
 * Reads and parses a NextRequest JSON body with byte cap and plain-object enforcement.
 */
export async function parseJsonBody<
  T extends Record<string, unknown> = Record<string, unknown>,
>(
  req: NextRequest,
  options?: { allowEmpty?: boolean; maxBytes?: number; errorMessage?: string }
): Promise<T> {
  const raw = await readTextWithLimit(
    req,
    options?.maxBytes ?? DEFAULT_MAX_JSON_BYTES
  );
  return parseRawJsonObject<T>(raw, options);
}

export function asOptionalString(
  value: unknown,
  field: string,
  maxLen: number
): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") {
    throw new HttpValidationError(`${field} must be a string.`);
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLen) {
    throw new HttpValidationError(
      `${field} exceeds maximum length of ${maxLen} characters.`
    );
  }
  return trimmed;
}

export function asRequiredString(
  value: unknown,
  field: string,
  maxLen: number
): string {
  const parsed = asOptionalString(value, field, maxLen);
  if (!parsed) {
    throw new HttpValidationError(`${field} is required.`);
  }
  return parsed;
}

export function asOptionalNullableString(
  value: unknown,
  field: string,
  maxLen: number
): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "string") {
    throw new HttpValidationError(`${field} must be a string or null.`);
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLen) {
    throw new HttpValidationError(
      `${field} exceeds maximum length of ${maxLen} characters.`
    );
  }
  return trimmed || null;
}

export function asOptionalBoolean(
  value: unknown,
  field: string
): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") {
    throw new HttpValidationError(`${field} must be a boolean.`);
  }
  return value;
}

export function asOptionalFiniteNumber(
  value: unknown,
  field: string,
  opts?: { min?: number; max?: number; integer?: boolean }
): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new HttpValidationError(`${field} must be a finite number.`);
  }
  if (opts?.min !== undefined && value < opts.min) {
    throw new HttpValidationError(`${field} must be at least ${opts.min}.`);
  }
  if (opts?.max !== undefined && value > opts.max) {
    throw new HttpValidationError(`${field} must be at most ${opts.max}.`);
  }
  return opts?.integer ? Math.round(value) : value;
}

/**
 * Safely parses an integer query parameter, returning `fallback` when missing
 * or non-numeric (`NaN`/`Infinity`/non-digit garbage) and clamping to `[min, max]`.
 */
export function parseSafeIntParam(
  raw: string | null,
  fallback: number,
  min: number,
  max: number
): number {
  if (raw === null) return fallback;
  const trimmed = raw.trim();
  if (!trimmed || !/^-?\d+$/.test(trimmed)) return fallback;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

/**
 * Validates and normalizes an array of BillItem payloads, enforcing item count,
 * string length bounds, and finite non-negative numeric values.
 */
export function validateBillItemsInput(
  raw: unknown,
  maxItems = MAX_BILL_ITEMS
): BillItem[] {
  if (!Array.isArray(raw)) {
    throw new HttpValidationError("items must be an array.");
  }
  if (raw.length > maxItems) {
    throw new HttpValidationError(`items cannot exceed ${maxItems} entries.`);
  }

  return raw.map((entry, idx) => {
    if (!isPlainObject(entry)) {
      throw new HttpValidationError(`items[${idx}] must be an object.`);
    }

    const name = asOptionalString(entry.name, `items[${idx}].name`, 200) || "Misc Item";
    const unit = asOptionalString(entry.unit, `items[${idx}].unit`, 40) || "unit";
    const id =
      asOptionalString(entry.id, `items[${idx}].id`, 80) || `item_${idx + 1}`;
    const qty =
      asOptionalFiniteNumber(entry.qty, `items[${idx}].qty`, {
        min: 0,
        max: 1_000_000,
      }) ?? 1;
    const rate =
      asOptionalFiniteNumber(entry.rate, `items[${idx}].rate`, {
        min: 0,
        max: 1_000_000_000,
      }) ?? 0;
    const subtotal =
      asOptionalFiniteNumber(entry.subtotal, `items[${idx}].subtotal`, {
        min: 0,
        max: 1_000_000_000_000,
      }) ?? 0;
    const ratePaise = asOptionalFiniteNumber(
      entry.ratePaise,
      `items[${idx}].ratePaise`,
      { min: 0, max: 100_000_000_000, integer: true }
    );
    const subtotalPaise = asOptionalFiniteNumber(
      entry.subtotalPaise,
      `items[${idx}].subtotalPaise`,
      { min: 0, max: 100_000_000_000_000, integer: true }
    );

    const rawSource =
      typeof entry.rateSource === "string"
        ? (entry.rateSource.trim().toLowerCase() as RateSource)
        : undefined;
    const rateSource =
      rawSource && VALID_RATE_SOURCES.has(rawSource) ? rawSource : undefined;

    const item: BillItem = {
      id,
      name,
      qty,
      unit,
      rate,
      subtotal,
      needsReview: Boolean(entry.needsReview),
    };

    if (typeof entry.warning === "string" && entry.warning.trim()) {
      item.warning = entry.warning.trim().slice(0, 200);
    }
    if (rateSource) item.rateSource = rateSource;
    if (typeof ratePaise === "number") item.ratePaise = ratePaise;
    if (typeof subtotalPaise === "number") item.subtotalPaise = subtotalPaise;
    if (
      typeof entry.rateChangedFrom === "number" &&
      Number.isFinite(entry.rateChangedFrom) &&
      entry.rateChangedFrom >= 0
    ) {
      item.rateChangedFrom = entry.rateChangedFrom;
    }
    if (
      typeof entry.rateChangedFromPaise === "number" &&
      Number.isFinite(entry.rateChangedFromPaise) &&
      entry.rateChangedFromPaise >= 0
    ) {
      item.rateChangedFromPaise = Math.round(entry.rateChangedFromPaise);
    }
    if (typeof entry.translatedName === "string" && entry.translatedName.trim()) {
      item.translatedName = entry.translatedName.trim().slice(0, 200);
    }
    if (typeof entry.translatedUnit === "string" && entry.translatedUnit.trim()) {
      item.translatedUnit = entry.translatedUnit.trim().slice(0, 60);
    }

    return item;
  });
}

/**
 * Validates an optional client Bill snapshot before serverless hydration.
 */
export function asOptionalBillSnapshot(
  value: unknown,
  field = "billSnapshot"
): Bill | undefined {
  if (value === undefined || value === null) return undefined;
  if (!isPlainObject(value) || typeof value.id !== "string" || !value.id.trim()) {
    throw new HttpValidationError(`${field} must be a valid Bill snapshot object.`);
  }
  if (!Array.isArray(value.items)) {
    throw new HttpValidationError(`${field}.items must be an array.`);
  }
  validateBillItemsInput(value.items);
  return value as unknown as Bill;
}

/**
 * Validates audio upload size (default 10 MB) and MIME allowlist.
 */
export function validateAudioUpload(
  file: Blob,
  maxBytes = MAX_AUDIO_UPLOAD_BYTES
): { ok: true; mimeType: string; size: number } | { ok: false; status: number; error: string } {
  if (file.size > maxBytes) {
    return {
      ok: false,
      status: 413,
      error: `Audio file exceeds maximum limit of ${Math.round(maxBytes / (1024 * 1024))}MB.`,
    };
  }
  const baseMime = (file.type || "audio/webm").split(";")[0].trim().toLowerCase() || "audio/webm";
  if (!ALLOWED_AUDIO_MIME_TYPES.has(baseMime)) {
    return {
      ok: false,
      status: 415,
      error: `Unsupported audio MIME type: ${baseMime}.`,
    };
  }
  return { ok: true, mimeType: baseMime, size: file.size };
}

/**
 * Escapes a value for RFC-4180 CSV output while neutralizing spreadsheet formula
 * injection payloads starting with `=`, `+`, `-`, `@`, `\t`, or `\r`.
 */
export function escapeCsvCell(value: unknown): string {
  let str = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}
