import { NextRequest, NextResponse } from "next/server";
import { getConfiguredApiKey } from "@/lib/env";
import { getPilotMetrics, logPilotEvent } from "@/lib/ledgerService";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const format = searchParams.get("format");
  const metrics = getPilotMetrics();

  if (format === "csv") {
    const header =
      "id,event_type,time_to_bill_ms,language,speak_fix_count,simulated,created_at";
    const rows = metrics.events.map((e) =>
      [
        e.id,
        e.eventType,
        e.timeToBillMs ?? "",
        e.language ?? "",
        e.speakFixCount,
        e.simulated ? 1 : 0,
        e.createdAt,
      ]
        .map((val) => `"${String(val).replace(/"/g, '""')}"`)
        .join(",")
    );
    const csv = [header, ...rows].join("\n");
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="bolibill-pilot-metrics.csv"',
      },
    });
  }

  const mode =
    getConfiguredApiKey("GEMINI_API_KEY") || getConfiguredApiKey("SARVAM_API_KEY")
      ? "cloud"
      : "local-zero-key";

  return NextResponse.json(
    {
      ok: true,
      mode,
      ...metrics,
    },
    { status: 200 }
  );
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      eventType?: string;
      timeToBillMs?: number;
      language?: string;
      speakFixCount?: number;
      simulated?: boolean;
    };

    const eventType = String(body.eventType || "").trim();
    if (!eventType) {
      return NextResponse.json(
        { error: "eventType is required." },
        { status: 400 }
      );
    }

    const event = logPilotEvent({
      eventType,
      timeToBillMs: body.timeToBillMs,
      language: body.language,
      speakFixCount: body.speakFixCount,
      simulated: body.simulated,
    });

    const mode =
      getConfiguredApiKey("GEMINI_API_KEY") || getConfiguredApiKey("SARVAM_API_KEY")
        ? "cloud"
        : "local-zero-key";

    return NextResponse.json(
      { ok: true, mode, event },
      { status: 200 }
    );
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }
}
