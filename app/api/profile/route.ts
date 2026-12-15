import { NextRequest } from "next/server";
import { apiOk, handleRouteError, resolveAiMode } from "@/lib/http/response";
import {
  asOptionalNullableString,
  asOptionalString,
  parseJsonBody,
} from "@/lib/http/validation";
import {
  getBusinessProfileFromLedger,
  upsertBusinessProfileInLedger,
} from "@/lib/ledgerService";
import { normalizeTargetLanguage } from "@/lib/translateBridge";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const profile = getBusinessProfileFromLedger();
    return apiOk({ mode: resolveAiMode(), profile });
  } catch (err) {
    return handleRouteError(err, "Failed to load business profile.");
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await parseJsonBody(req, {
      errorMessage: "Invalid JSON payload for business profile.",
    });

    const shopName =
      asOptionalString(body.shopName, "shopName", 120) ||
      asOptionalString(body.businessName, "businessName", 120);
    const upiVpa =
      asOptionalString(body.upiVpa, "upiVpa", 120) ||
      asOptionalString(body.upiId, "upiId", 120);
    const phone = asOptionalNullableString(body.phone, "phone", 30);
    const rawGstin = asOptionalNullableString(body.gstin, "gstin", 20);
    const gstin =
      rawGstin === undefined
        ? undefined
        : rawGstin === null
          ? null
          : rawGstin.toUpperCase();
    const rawDefaultLang = asOptionalString(
      body.defaultLang,
      "defaultLang",
      16
    );
    const defaultLang = rawDefaultLang
      ? normalizeTargetLanguage(rawDefaultLang)
      : undefined;

    const profile = upsertBusinessProfileInLedger({
      shopName: shopName || undefined,
      upiVpa: upiVpa || undefined,
      phone,
      defaultLang,
      gstin,
    });

    return apiOk({ mode: resolveAiMode(), profile });
  } catch (err) {
    return handleRouteError(err, "Failed to save business profile.");
  }
}
