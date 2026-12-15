import type { NextRequest } from "next/server";
import { apiOk, handleRouteError } from "@/lib/http/response";
import {
  asOptionalString,
  asRequiredString,
  DEFAULT_MAX_JSON_BYTES,
  HttpValidationError,
  isPlainObject,
  MAX_BILL_ITEMS,
  readTextWithLimit,
} from "@/lib/http/validation";
import { parseVoiceTranscript, type ParseMode } from "@/lib/services/parseService";
import type { Bill } from "@/lib/types";

export const dynamic = "force-dynamic";

function parseIncomingPayload(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (!isPlainObject(parsed)) {
      throw new HttpValidationError(
        "Invalid JSON payload. Expected { transcript, mode?, existingBill?, customerLang? }."
      );
    }
    return parsed;
  } catch (err) {
    if (err instanceof HttpValidationError) throw err;
    if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) {
      return { transcript: trimmed, mode: "create" };
    }
    throw new HttpValidationError(
      "Invalid JSON payload. Expected { transcript, mode?, existingBill?, customerLang? }."
    );
  }
}

function validateOptionalExistingBill(value: unknown): Bill | undefined {
  if (value === undefined || value === null) return undefined;
  if (!isPlainObject(value)) {
    throw new HttpValidationError("existingBill must be an object.");
  }
  if (value.items !== undefined) {
    if (!Array.isArray(value.items)) {
      throw new HttpValidationError("existingBill.items must be an array.");
    }
    if (value.items.length > MAX_BILL_ITEMS) {
      throw new HttpValidationError(
        `existingBill.items cannot exceed ${MAX_BILL_ITEMS} entries.`
      );
    }
  }
  return value as unknown as Bill;
}

export async function POST(req: NextRequest) {
  try {
    const raw = await readTextWithLimit(req, DEFAULT_MAX_JSON_BYTES);
    const body = parseIncomingPayload(raw);

    const transcript = asRequiredString(body.transcript, "transcript", 4000);
    const rawMode = asOptionalString(body.mode, "mode", 16);
    const mode: ParseMode =
      rawMode === "fix" || rawMode === "scope" ? rawMode : "create";
    const existingBill = validateOptionalExistingBill(body.existingBill);
    const customerLang = asOptionalString(body.customerLang, "customerLang", 32);
    const spokenLang = asOptionalString(body.spokenLang, "spokenLang", 32);
    const ownerLang = asOptionalString(body.ownerLang, "ownerLang", 32);

    const result = await parseVoiceTranscript({
      transcript,
      mode,
      existingBill,
      customerLang,
      spokenLang,
      ownerLang,
    });

    return apiOk(result, 200);
  } catch (err) {
    return handleRouteError(err, "Failed to parse voice transcript.");
  }
}
