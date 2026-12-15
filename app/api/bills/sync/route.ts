import { NextRequest } from "next/server";
import { apiOk, handleRouteError } from "@/lib/http/response";
import {
  HttpValidationError,
  isPlainObject,
  MAX_SYNC_BILLS,
  MAX_SYNC_JSON_BYTES,
  parseJsonBody,
  validateBillItemsInput,
} from "@/lib/http/validation";
import { syncLegacyBillsToLedger } from "@/lib/ledgerService";
import type { Bill } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await parseJsonBody(req, { maxBytes: MAX_SYNC_JSON_BYTES });
    if (!Array.isArray(body.bills)) {
      throw new HttpValidationError("Expected { bills: Bill[] } payload.");
    }
    if (body.bills.length > MAX_SYNC_BILLS) {
      throw new HttpValidationError(
        `Cannot sync more than ${MAX_SYNC_BILLS} bills in a single request.`
      );
    }

    const validatedBills: Bill[] = body.bills.map((entry, idx) => {
      if (!isPlainObject(entry) || typeof entry.id !== "string" || !entry.id.trim()) {
        throw new HttpValidationError(
          `bills[${idx}] must be a Bill object with a non-empty string id.`
        );
      }
      if (entry.items !== undefined) {
        validateBillItemsInput(entry.items);
      }
      return entry as unknown as Bill;
    });

    const summary = syncLegacyBillsToLedger(validatedBills);
    return apiOk({
      mode: "local-zero-key",
      ...summary,
    });
  } catch (err) {
    return handleRouteError(err, "Failed to sync legacy bills.");
  }
}
