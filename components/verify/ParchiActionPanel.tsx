"use client";

import React, { useId } from "react";
import { CheckCircle2, FileDown, ShieldCheck } from "lucide-react";
import type {
  BusinessProfile,
  LedgerBillRow,
  TargetLanguage,
} from "@/lib/types";
import { getUiStrings } from "@/lib/i18n";
import { fromPaise } from "@/lib/paise";

export interface ParchiActionPanelProps {
  bill: LedgerBillRow;
  profile: BusinessProfile;
  buyerLang: TargetLanguage;
  qrUrl: string | null;
  approverName: string;
  approveBusy: boolean;
  payBusy: boolean;
  disputeBusy: boolean;
  pdfBusy: boolean;
  disputeOpen: boolean;
  disputeText: string;
  approveError: string | null;
  isIntegrityFailed: boolean;
  isSuperseded: boolean;
  isDisputed: boolean;
  isLocked: boolean;
  isPaid: boolean;
  isApproved: boolean;
  onChangeApproverName: (val: string) => void;
  onApproveScope: () => void;
  onSimulateUpiPay: () => void;
  onOpenDispute: (open: boolean) => void;
  onChangeDisputeText: (val: string) => void;
  onSubmitDispute: () => void;
  onDownloadPdf: () => void;
}

export default function ParchiActionPanel({
  bill,
  profile,
  buyerLang,
  qrUrl,
  approverName,
  approveBusy,
  payBusy,
  disputeBusy,
  pdfBusy,
  disputeOpen,
  disputeText,
  approveError,
  isIntegrityFailed,
  isSuperseded,
  isDisputed,
  isLocked,
  isPaid,
  isApproved,
  onChangeApproverName,
  onApproveScope,
  onSimulateUpiPay,
  onOpenDispute,
  onChangeDisputeText,
  onSubmitDispute,
  onDownloadPdf,
}: ParchiActionPanelProps) {
  const bt = getUiStrings(buyerLang);
  const approverInputId = useId();
  const disputeInputId = useId();

  const payablePaise =
    bill.advancePaise > 0 && bill.paidPaise === 0
      ? bill.advancePaise
      : bill.balanceDuePaise;

  return (
    <section
      aria-label={bt.scanToPayTitle}
      className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 text-center space-y-3"
    >
      {qrUrl && !isLocked && (
        <div className="inline-block p-3 bg-white border-2 border-slate-900 rounded-2xl">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={qrUrl}
            alt={`UPI QR for ${profile.upiId}`}
            className="h-32 w-32"
          />
        </div>
      )}

      {!isLocked && (
        <div>
          <div className="text-xs font-extrabold text-slate-900">
            {bt.scanToPayTitle}
          </div>
          <div className="text-[11px] font-mono text-slate-600 mt-0.5">
            {profile.upiId}
          </div>
        </div>
      )}

      {isLocked ? (
        <div
          role="status"
          className="p-3.5 rounded-xl bg-slate-100 border border-slate-300 text-slate-900 text-xs font-extrabold"
        >
          {isIntegrityFailed
            ? "⛔ Verification locked due to hash mismatch."
            : isSuperseded
              ? "🔒 Superseded revision — use the latest parchi link above."
              : "🔒 This parchi is voided."}
        </div>
      ) : !isPaid ? (
        <div className="space-y-2.5 pt-1 text-left">
          {!isApproved && (
            <div>
              <label
                htmlFor={approverInputId}
                className="block text-xs font-bold text-slate-700 mb-1"
              >
                {bt.yourNameSignOffLabel}
              </label>
              <input
                id={approverInputId}
                type="text"
                autoComplete="name"
                value={approverName}
                onChange={(e) => onChangeApproverName(e.target.value)}
                placeholder={bill.customerName}
                className="min-h-12 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-sm font-semibold text-slate-900 placeholder:text-slate-500 focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </div>
          )}

          {approveError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs font-bold text-rose-800"
            >
              {approveError}
            </div>
          )}

          {isApproved ? (
            <div
              role="status"
              className="w-full min-h-12 px-4 rounded-xl bg-blue-100 text-blue-950 border border-blue-300 font-extrabold text-xs flex items-center justify-center gap-1.5"
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              <span>
                {bt.scopeApprovedPill} ({bill.approvedBy})
              </span>
            </div>
          ) : (
            <button
              type="button"
              onClick={onApproveScope}
              disabled={approveBusy || isDisputed}
              className="w-full min-h-12 px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white shadow-md font-extrabold text-xs flex items-center justify-center gap-1.5 transition disabled:opacity-50"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>
                {approveBusy
                  ? bt.verifyingSealBtn
                  : bt.approveScopeConfirmBtn}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={onSimulateUpiPay}
            disabled={payBusy}
            className="w-full min-h-12 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-sm shadow-md transition disabled:opacity-50"
          >
            {payBusy
              ? bt.processingBtn
              : `⚡ ${bt.payNowDemoBtn} — ₹${fromPaise(payablePaise).toLocaleString("en-IN")}`}
          </button>

          {!isDisputed && (
            <div className="pt-1">
              {!disputeOpen ? (
                <button
                  type="button"
                  onClick={() => onOpenDispute(true)}
                  className="w-full min-h-11 rounded-xl border border-rose-200 bg-rose-50/70 hover:bg-rose-100 text-xs font-bold text-rose-900 transition"
                >
                  <span aria-hidden="true">🚩 </span>
                  {bt.flagScopeIssueBtn}
                </button>
              ) : (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 space-y-2">
                  <label
                    htmlFor={disputeInputId}
                    className="block text-xs font-bold text-rose-950"
                  >
                    {bt.flagScopeIssueBtn}
                  </label>
                  <textarea
                    id={disputeInputId}
                    rows={2}
                    value={disputeText}
                    onChange={(e) => onChangeDisputeText(e.target.value)}
                    placeholder="Describe quantity or rate mismatch..."
                    className="w-full rounded-lg border border-rose-300 bg-white p-2.5 text-xs text-slate-900 placeholder:text-slate-500 focus:border-rose-600 focus:outline-none"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={onSubmitDispute}
                      disabled={disputeBusy}
                      className="flex-1 min-h-11 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-extrabold disabled:opacity-50 transition"
                    >
                      {disputeBusy ? bt.processingBtn : bt.submitDisputeBtn}
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenDispute(false)}
                      className="px-3.5 min-h-11 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-800 transition"
                    >
                      {bt.cancel}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div
          role="status"
          className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-950 text-xs font-extrabold"
        >
          ✅ {bt.paidVerifiedPill}
        </div>
      )}

      {!isLocked && (
        <button
          type="button"
          onClick={onDownloadPdf}
          disabled={pdfBusy}
          className="w-full min-h-12 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-900 font-extrabold text-xs flex items-center justify-center gap-1.5 transition disabled:opacity-50"
        >
          <FileDown className="h-4 w-4" aria-hidden="true" />
          <span>
            {pdfBusy
              ? bt.generatingPdfBtn
              : `${bt.downloadPdfBtn} (${buyerLang.toUpperCase()})`}
          </span>
        </button>
      )}
    </section>
  );
}
