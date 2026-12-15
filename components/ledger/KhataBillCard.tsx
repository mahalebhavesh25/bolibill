"use client";

import React from "react";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import type { Bill, LedgerBillRow, TargetLanguage } from "@/lib/types";
import { isBillOpen, ledgerRowToClientBill } from "@/lib/clientMappers";
import { buildVerifyPath } from "@/lib/exportHelpers";
import { getUiStrings } from "@/lib/i18n";
import { fromPaise } from "@/lib/paise";
import { saveReturnContext } from "@/lib/storage";

export interface KhataBillCardProps {
  bill: LedgerBillRow;
  customerName: string;
  allBills: LedgerBillRow[];
  ownerLang: TargetLanguage;
  onOpenInCreate?: (bill: Bill) => void;
  onStartPayment: (bill: LedgerBillRow) => void;
  onStartScope: (bill: LedgerBillRow) => void;
  onStartRemind: (bill: LedgerBillRow) => void;
}

export default function KhataBillCard({
  bill,
  customerName,
  allBills,
  ownerLang,
  onOpenInCreate,
  onStartPayment,
  onStartScope,
  onStartRemind,
}: KhataBillCardProps) {
  const t = getUiStrings(ownerLang);

  const isSuperseded = bill.status === "SUPERSEDED";
  const isVoided = bill.status === "VOIDED";
  const isIntegrityFailed = bill.status === "INTEGRITY_FAILED";
  const isDisputed = bill.status === "DISPUTED";
  const open = isBillOpen(bill);
  const isPaid =
    !isSuperseded &&
    !isVoided &&
    !isIntegrityFailed &&
    (bill.status === "PAID" || bill.balanceDuePaise === 0);
  const isClosed = !open || isPaid;
  const isSigned =
    (Boolean(bill.approvedAt) || bill.status === "SCOPE_APPROVED") &&
    !isClosed &&
    !isDisputed;

  const latestRow =
    isSuperseded && bill.supersededByBillId
      ? allBills.find((b) => b.id === bill.supersededByBillId)
      : undefined;
  const latestHref =
    isSuperseded && bill.supersededByBillId
      ? latestRow
        ? buildVerifyPath(ledgerRowToClientBill(latestRow), {
            fromTab: "khata",
          })
        : buildVerifyPath(bill.supersededByBillId, { fromTab: "khata" })
      : null;

  const clientBill = ledgerRowToClientBill(bill);

  return (
    <article
      className={`bg-white rounded-2xl p-4 border shadow-sm space-y-3 ${
        isIntegrityFailed
          ? "border-rose-300 bg-rose-50/30"
          : isSuperseded
            ? "border-slate-200 opacity-80"
            : "border-slate-200"
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-[15px] font-extrabold text-slate-900">
              {customerName}
            </h3>
            {isIntegrityFailed ? (
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-700 text-white">
                {t.sealMismatchPill}
              </span>
            ) : isSuperseded ? (
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-slate-200 text-slate-800">
                {t.supersededPill}
              </span>
            ) : isDisputed ? (
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-100 text-rose-900 border border-rose-200">
                {t.disputedPill}
              </span>
            ) : isPaid ? (
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-900">
                {t.paidVerifiedPill}
              </span>
            ) : isSigned ? (
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-blue-100 text-blue-900">
                {t.scopeApprovedPill} v{bill.version}
              </span>
            ) : (
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-50 text-amber-900 border border-amber-200">
                {bill.status}
              </span>
            )}
          </div>

          {isDisputed && bill.disputeReason && (
            <p className="text-[11px] font-semibold text-rose-800 mt-1">
              <span aria-hidden="true">🚩 </span>
              {bill.disputeReason}
            </p>
          )}

          {latestHref && (
            <p className="text-[11px] font-semibold text-slate-600 mt-1">
              Replaced by newer revision{" "}
              <Link
                href={latestHref}
                onClick={() => saveReturnContext({ tab: "khata" })}
                className="text-blue-700 hover:underline font-bold"
              >
                View latest →
              </Link>
            </p>
          )}

          <div className="flex items-center gap-1.5 mt-1 flex-wrap">
            <p className="text-xs text-slate-600">
              {bill.docType} v{bill.version} · #{bill.shortSeal}
            </p>
            {onOpenInCreate && (
              <button
                type="button"
                onClick={() => onOpenInCreate(clientBill)}
                className="min-h-9 px-2 rounded-lg text-xs font-bold text-emerald-800 hover:bg-emerald-50 transition"
              >
                {t.openBtn}
              </button>
            )}
            <Link
              href={buildVerifyPath(clientBill, { fromTab: "khata" })}
              onClick={() => saveReturnContext({ tab: "khata" })}
              className="min-h-9 px-2 rounded-lg inline-flex items-center gap-1 text-xs font-bold text-blue-800 hover:bg-blue-50 transition"
            >
              <span>{t.signOffLink}</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>

        <div className="text-right shrink-0">
          <span className="text-[10px] font-bold uppercase text-slate-600 block">
            {t.balanceDueLabel}
          </span>
          <span
            className={`text-lg font-extrabold font-mono tabular-nums ${
              bill.balanceDuePaise === 0 ? "text-emerald-800" : "text-slate-900"
            }`}
          >
            ₹{fromPaise(bill.balanceDuePaise).toLocaleString("en-IN")}
          </span>
        </div>
      </div>

      <div className="flex items-center justify-between text-xs bg-slate-50 px-3 py-2 rounded-xl border border-slate-200/70 font-mono text-slate-700">
        <span>
          {t.billedLabel}:{" "}
          <strong className="text-slate-900">
            ₹{fromPaise(bill.grandTotalPaise).toLocaleString("en-IN")}
          </strong>
        </span>
        <span>
          {t.paidLabel}:{" "}
          <strong className="text-emerald-800">
            ₹{fromPaise(bill.paidPaise).toLocaleString("en-IN")}
          </strong>
        </span>
      </div>

      {/* Uniform 3-Button Action Triggers (48px touch targets) */}
      <div className="grid grid-cols-3 gap-2 pt-1">
        <button
          type="button"
          onClick={() => onStartPayment(bill)}
          disabled={isClosed}
          className="min-h-12 px-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-200 text-xs font-extrabold disabled:opacity-45 transition truncate"
        >
          {t.paymentBtn}
        </button>

        <button
          type="button"
          onClick={() => onStartScope(bill)}
          disabled={isSuperseded || isVoided || isIntegrityFailed}
          className="min-h-12 px-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-900 border border-blue-200 text-xs font-extrabold disabled:opacity-45 transition truncate"
        >
          {t.addScopeV2Btn} (v{bill.version + 1})
        </button>

        <button
          type="button"
          onClick={() => onStartRemind(bill)}
          disabled={isClosed}
          className="min-h-12 px-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-950 border border-amber-200 text-xs font-extrabold disabled:opacity-45 transition truncate"
        >
          <span aria-hidden="true">🔔 </span>
          {t.remindBtn}
        </button>
      </div>
    </article>
  );
}
