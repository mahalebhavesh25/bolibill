import type { NextRequest } from "next/server";
import { apiOk, handleRouteError } from "@/lib/http/response";
import {
  asOptionalString,
  MAX_BILL_ITEMS,
  parseJsonBody,
  validateBillItemsInput,
} from "@/lib/http/validation";
import {
  normalizeTargetLanguage,
  translateBillContent,
} from "@/lib/translateBridge";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await parseJsonBody(req, {
      errorMessage: "Invalid JSON payload for translation bridge.",
    });

    const items =
      body.items === undefined
        ? []
        : validateBillItemsInput(body.items, MAX_BILL_ITEMS);
    const notes = asOptionalString(body.notes, "notes", 2000);
    const sourceLang = asOptionalString(body.sourceLang, "sourceLang", 32);
    const targetLang = normalizeTargetLanguage(
      asOptionalString(body.targetLang, "targetLang", 32) || "hi"
    );

    const result = await translateBillContent({
      items,
      notes,
      sourceLang,
      targetLang,
    });

    return apiOk(result, 200);
  } catch (err) {
    return handleRouteError(err, "Translation request failed.");
  }
}
