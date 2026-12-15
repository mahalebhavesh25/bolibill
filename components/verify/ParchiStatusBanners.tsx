"use client";

import React from "react";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import type { LedgerBillRow } from "@/lib/types";

export interface ParchiStatusBannersProps {
  bill: LedgerBillRow | null;
  isIntegrityFailed: boolean;
  isSuperseded: boolean;
  isDisputed: boolean;
  actionNotice: string | null;
  returnHref: string;
}

export default function ParchiStatusBanners({
  bill,
  isIntegrityFailed,
  isSuperseded,
  isDisputed,
  actionNotice,
  returnHref,
}: ParchiStatusBannersProps) {
  const fromTabParam = returnHref.includes("tab=")
    ? new URLSearchParams(returnHref.split("?")[1] || "").get("tab") || "khata"
    : null;

  return (
    <>
      {isIntegrityFailed && bill && (
        <div
          role="alert"
          className="rounded-xl border-2 border-rose-400 bg-rose-50 p-3.5 text-xs text-rose-950 space-y-1"
        >
          <div className="font-extrabold flex items-center gap-1.5 text-rose-800">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            Cryptographic Seal Mismatch (INTEGRITY_FAILED)
          </div>
          <p className="font-medium">
            This parchi failed SHA-256 verification against its sealed line
            items and totals. Sign-off and payment actions are locked.
          </p>
        </div>
      )}

      {isSuperseded && bill && (
        <div
          role="status"
          className="rounded-xl border border-blue-300 bg-blue-50 p-3.5 text-xs text-blue-950 space-y-2"
        >
          <div className="font-extrabold">
            Superseded by Newer Scope Revision
          </div>
          <p className="font-medium text-blue-900">
            This v{bill.version} parchi has been replaced. Sign-off and payments
            apply only to the latest revision.
          </p>
          {bill.supersededByBillId && (
            <Link
              href={`/verify/${encodeURIComponent(bill.supersededByBillId)}${
                fromTabParam
                  ? `?from=${encodeURIComponent(fromTabParam)}`
                  : ""
              }`}
              className="min-h-11 inline-flex items-center gap-1.5 rounded-xl bg-blue-700 hover:bg-blue-800 px-3.5 py-2 text-xs font-extrabold text-white transition"
            >
              Open Latest Revision →
            </Link>
          )}
        </div>
      )}

      {isDisputed && bill && (
        <div
          role="alert"
          className="rounded-xl border border-rose-300 bg-rose-50 p-3.5 text-xs text-rose-950 space-y-1"
        >
          <div className="font-extrabold">Scope Issue Flagged by Buyer</div>
          {bill.disputeReason && (
            <p className="font-medium text-rose-900">
              Reason: {bill.disputeReason}
            </p>
          )}
        </div>
      )}

      {actionNotice && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-extrabold text-emerald-950"
        >
          {actionNotice}
        </div>
      )}
    </>
  );
}
