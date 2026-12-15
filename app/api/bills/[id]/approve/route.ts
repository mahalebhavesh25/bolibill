import { NextRequest } from "next/server";
import { apiError, apiOk, handleRouteError } from "@/lib/http/response";
import {
  getClientIp,
  hashClientIp,
  hydrateBillSnapshotIfNeeded,
} from "@/lib/http/security";
import {
  asOptionalBillSnapshot,
  asOptionalString,
  parseJsonBody,
} from "@/lib/http/validation";
import { approveBillWithSeal, LedgerNotFoundError } from "@/lib/ledgerService";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;

  try {
    const body = await parseJsonBody(req, { allowEmpty: true });
    const approvedBy = asOptionalString(body.approvedBy, "approvedBy", 120);
    const phone = asOptionalString(body.phone, "phone", 30);
    const ipHash = asOptionalString(body.ipHash, "ipHash", 32);
    const billSnapshot = asOptionalBillSnapshot(body.billSnapshot);

    const ipDigest = ipHash || hashClientIp(getClientIp(req));
    const approverLabel = [approvedBy, phone, `ip:${ipDigest}`]
      .filter(Boolean)
      .join(" | ");

    hydrateBillSnapshotIfNeeded(id, billSnapshot);
    const result = approveBillWithSeal(id, approverLabel);

    if (!result) {
      throw new LedgerNotFoundError("Bill not found.");
    }

    if (!result.integrityValid) {
      return apiError(
        409,
        "Bill SHA-256 integrity mismatch; approval rejected.",
        "INTEGRITY_FAILED",
        {
          status: "INTEGRITY_FAILED",
          integrityValid: false,
          bill: result.bill,
        }
      );
    }

    return apiOk({
      mode: "local-zero-key",
      integrityValid: true,
      shortSeal: result.bill.shortSeal,
      sha256Hash: result.bill.sha256Hash,
      approvedAt: result.bill.approvedAt,
      approvedBy: result.bill.approvedBy,
      bill: result.bill,
      revisionDiff: result.revisionDiff,
    });
  } catch (err) {
    return handleRouteError(err, "Failed to approve bill.");
  }
}
