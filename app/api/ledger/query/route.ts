import type { NextRequest } from "next/server";
import { apiOk, handleRouteError } from "@/lib/http/response";
import {
  asOptionalString,
  asRequiredString,
  HttpValidationError,
  MAX_SYNC_BILLS,
  MAX_SYNC_JSON_BYTES,
  parseJsonBody,
} from "@/lib/http/validation";
import {
  executeKhataQuery,
  type CustomerSummaryInput,
} from "@/lib/services/khataQueryService";
import type { LedgerBillRow } from "@/lib/types";

export const dynamic = "force-dynamic";

const MAX_CUSTOMER_SUMMARIES = 500;

export async function POST(req: NextRequest) {
  try {
    const body = await parseJsonBody(req, {
      maxBytes: MAX_SYNC_JSON_BYTES,
      errorMessage: "Invalid ledger query payload.",
    });

    const query = asRequiredString(body.query, "query", 1000);
    const responseLang = asOptionalString(body.responseLang, "responseLang", 32);

    if (body.customers !== undefined) {
      if (!Array.isArray(body.customers)) {
        throw new HttpValidationError("customers must be an array.");
      }
      if (body.customers.length > MAX_CUSTOMER_SUMMARIES) {
        throw new HttpValidationError(
          `customers cannot exceed ${MAX_CUSTOMER_SUMMARIES} entries.`
        );
      }
    }

    if (body.bills !== undefined) {
      if (!Array.isArray(body.bills)) {
        throw new HttpValidationError("bills must be an array.");
      }
      if (body.bills.length > MAX_SYNC_BILLS) {
        throw new HttpValidationError(
          `bills cannot exceed ${MAX_SYNC_BILLS} entries.`
        );
      }
    }

    const result = await executeKhataQuery({
      query,
      responseLang,
      customers: body.customers as CustomerSummaryInput[] | undefined,
      bills: body.bills as LedgerBillRow[] | undefined,
    });

    return apiOk(result, 200);
  } catch (err) {
    return handleRouteError(err, "Ledger query failed.");
  }
}
