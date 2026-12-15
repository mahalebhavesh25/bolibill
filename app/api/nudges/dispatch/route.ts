import type { NextRequest } from "next/server";
import { apiError, apiOk, handleRouteError } from "@/lib/http/response";
import {
  asOptionalBillSnapshot,
  asOptionalBoolean,
  asOptionalString,
  asRequiredString,
  parseJsonBody,
} from "@/lib/http/validation";
import { dispatchPaymentNudge } from "@/lib/services/nudgeService";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await parseJsonBody(req);

    const billId = asRequiredString(body.billId, "billId", 120);
    const tone = asOptionalString(body.tone, "tone", 24);
    const targetLang = asOptionalString(body.targetLang, "targetLang", 32);
    const langOverridden = asOptionalBoolean(body.langOverridden, "langOverridden");
    const preview = asOptionalBoolean(body.preview, "preview");
    const synthesizeAudio = asOptionalBoolean(
      body.synthesizeAudio,
      "synthesizeAudio"
    );
    const force = asOptionalBoolean(body.force, "force");
    const billSnapshot = asOptionalBillSnapshot(body.billSnapshot);

    const outcome = await dispatchPaymentNudge({
      billId,
      tone,
      targetLang,
      langOverridden,
      preview,
      synthesizeAudio,
      force,
      billSnapshot,
    });

    if (outcome.cooldownActive) {
      return apiError(
        429,
        "Please wait before sending the same reminder tone again.",
        "NUDGE_COOLDOWN_ACTIVE",
        { retryAfterSeconds: outcome.retryAfterSeconds },
        { "Retry-After": String(outcome.retryAfterSeconds) }
      );
    }

    const { cooldownActive: _ignored, ...payload } = outcome;
    void _ignored;
    return apiOk(payload, 200);
  } catch (err) {
    return handleRouteError(err, "Failed to dispatch payment reminder.");
  }
}
