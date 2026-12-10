import { NextRequest, NextResponse } from "next/server";
import { getConfiguredApiKey } from "@/lib/env";
import {
  getBusinessProfileFromLedger,
  upsertBusinessProfileInLedger,
} from "@/lib/ledgerService";
import { normalizeTargetLanguage } from "@/lib/translateBridge";

export const dynamic = "force-dynamic";

function resolveMode(): "cloud" | "local-zero-key" {
  return getConfiguredApiKey("GEMINI_API_KEY") ||
    getConfiguredApiKey("SARVAM_API_KEY")
    ? "cloud"
    : "local-zero-key";
}

export async function GET() {
  const profile = getBusinessProfileFromLedger();
  return NextResponse.json(
    { ok: true, mode: resolveMode(), profile },
    { status: 200 }
  );
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      businessName?: string;
      shopName?: string;
      upiId?: string;
      upiVpa?: string;
      phone?: string | null;
      defaultLang?: string;
      gstin?: string | null;
    };

    const shopName = (body.shopName || body.businessName || "").trim();
    const upiVpa = (body.upiVpa || body.upiId || "").trim();
    const phone =
      body.phone !== undefined ? (body.phone?.trim() || null) : undefined;
    const gstin =
      body.gstin !== undefined
        ? body.gstin?.trim().toUpperCase() || null
        : undefined;
    const defaultLang = body.defaultLang
      ? normalizeTargetLanguage(body.defaultLang)
      : undefined;

    const profile = upsertBusinessProfileInLedger({
      shopName: shopName || undefined,
      upiVpa: upiVpa || undefined,
      phone,
      defaultLang,
      gstin,
    });

    return NextResponse.json(
      { ok: true, mode: resolveMode(), profile },
      { status: 200 }
    );
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload for business profile." },
      { status: 400 }
    );
  }
}
