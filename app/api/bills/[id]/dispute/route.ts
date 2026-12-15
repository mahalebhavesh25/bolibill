import { NextRequest } from "next/server";
import { apiOk, handleRouteError } from "@/lib/http/response";
import { hydrateBillSnapshotIfNeeded } from "@/lib/http/security";
import {
  asOptionalBillSnapshot,
  asOptionalString,
  parseJsonBody,
} from "@/lib/http/validation";
import { disputeBillInLedger, LedgerNotFoundError } from "@/lib/ledgerService";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;

  try {
    const body = await parseJsonBody(req, { allowEmpty: true });
    const reason = asOptionalString(body.reason, "reason", 500) || "";
    const billSnapshot = asOptionalBillSnapshot(body.billSnapshot);

    hydrateBillSnapshotIfNeeded(id, billSnapshot);
    const bill = disputeBillInLedger(id, reason);
    if (!bill) {
      throw new LedgerNotFoundError("Bill not found.");
    }

    return apiOk({
      mode: "local-zero-key",
      status: bill.status,
      bill,
    });
  } catch (err) {
    return handleRouteError(err, "Failed to record dispute.");
  }
}
