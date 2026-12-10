import { NextRequest, NextResponse } from "next/server";
import {
  normalizeTargetLanguage,
  translateBillContent,
} from "@/lib/translateBridge";
import type { BillItem } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      items?: BillItem[];
      notes?: string;
      sourceLang?: string;
      targetLang?: string;
    };

    const items = Array.isArray(body.items) ? body.items : [];
    const targetLang = normalizeTargetLanguage(body.targetLang || "hi");

    const result = await translateBillContent({
      items,
      notes: body.notes,
      sourceLang: body.sourceLang,
      targetLang,
    });

    return NextResponse.json({ ok: true, ...result }, { status: 200 });
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload for translation bridge." },
      { status: 400 }
    );
  }
}
