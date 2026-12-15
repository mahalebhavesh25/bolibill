import { NextRequest, NextResponse } from "next/server";
import { apiOk, handleRouteError, resolveAiMode } from "@/lib/http/response";
import {
  asOptionalBoolean,
  asOptionalFiniteNumber,
  asOptionalString,
  asRequiredString,
  escapeCsvCell,
  parseJsonBody,
} from "@/lib/http/validation";
import { getPilotMetrics, logPilotEvent } from "@/lib/ledgerService";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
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
          .map((val) => escapeCsvCell(val))
          .join(",")
      );
      const csv = [header, ...rows].join("\n");
      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition":
            'attachment; filename="bolibill-pilot-metrics.csv"',
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    return apiOk({
      mode: resolveAiMode(),
      ...metrics,
    });
  } catch (err) {
    return handleRouteError(err, "Failed to load pilot metrics.");
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await parseJsonBody(req);
    const eventType = asRequiredString(body.eventType, "eventType", 80);
    const timeToBillMs = asOptionalFiniteNumber(
      body.timeToBillMs,
      "timeToBillMs",
      { min: 0, max: 86_400_000, integer: true }
    );
    const language = asOptionalString(body.language, "language", 24);
    const speakFixCount = asOptionalFiniteNumber(
      body.speakFixCount,
      "speakFixCount",
      { min: 0, max: 1_000, integer: true }
    );
    const billId = asOptionalString(body.billId, "billId", 80);
    const customerId = asOptionalString(body.customerId, "customerId", 80);
    const simulated = asOptionalBoolean(body.simulated, "simulated");

    const event = logPilotEvent({
      eventType,
      timeToBillMs,
      language,
      speakFixCount,
      billId,
      customerId,
      simulated,
    });

    return apiOk({
      mode: resolveAiMode(),
      event,
    });
  } catch (err) {
    return handleRouteError(err, "Failed to log pilot metric.");
  }
}
