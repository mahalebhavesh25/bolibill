"use client";

import React, { useId } from "react";
import type {
  BusinessProfile,
  LedgerBillRow,
  RevisionDiff,
  TargetLanguage,
} from "@/lib/types";
import { getUiStrings } from "@/lib/i18n";
import { fromPaise } from "@/lib/paise";
import { getBilingualBillLabels } from "@/lib/translateBridge";

export interface ParchiReceiptCardProps {
  bill: LedgerBillRow;
  diff: RevisionDiff | null;
  profile: BusinessProfile;
  buyerLang: TargetLanguage;
  isIntegrityFailed: boolean;
  isSuperseded: boolean;
  isSpeaking: boolean;
  onChangeBuyerLang: (lang: TargetLanguage) => void;
  onListenVoiceSummary: () => void;
}

function formatParchiDate(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export default function ParchiReceiptCard({
  bill,
  diff,
  profile,
  buyerLang,
  isIntegrityFailed,
  isSuperseded,
  isSpeaking,
  onChangeBuyerLang,
  onListenVoiceSummary,
}: ParchiReceiptCardProps) {
  const bt = getUiStrings(buyerLang);
  const langPickerId = useId();
  const labels = getBilingualBillLabels(buyerLang);
  const isDual = buyerLang !== "en";

  const addedOrModifiedNames = new Set(
    (diff?.changes || [])
      .filter((c) => c.changeType === "added" || c.changeType === "modified")
      .map((c) => c.name.toLowerCase())
  );

  const payablePaise =
    bill.advancePaise > 0 && bill.paidPaise === 0
      ? bill.advancePaise
      : bill.balanceDuePaise;

  return (
    <article className="bg-white rounded-t-2xl border border-slate-200 shadow-sm p-4 pb-6 parchi-serrated space-y-4 overflow-hidden">
      <div className="flex items-start justify-between border-b border-slate-100 pb-3 gap-2">
        <div className="min-w-0">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-800 block">
            {profile.businessName}
            {profile.city ? ` · ${profile.city}` : ""}
          </span>
          <h2 className="text-base font-extrabold text-slate-900 mt-0.5 truncate">
            {bill.customerName}
          </h2>
          <p className="text-xs text-slate-600">
            {formatParchiDate(bill.createdAt)} · #{bill.shortSeal}
          </p>
        </div>

        <div className="text-right shrink-0">
          <span className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[10px] font-mono font-bold block">
            {bill.docType.toUpperCase()} v{bill.version}
          </span>
          {isDual && (
            <span className="text-[10px] font-bold text-emerald-800 block mt-0.5">
              {bill.docType === "Estimate"
                ? labels.estimateNative
                : labels.invoiceNative}
            </span>
          )}
        </div>
      </div>

      {/* Dual-Language Voice Summary Bar */}
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 flex items-center justify-between gap-2">
        <button
          type="button"
          aria-pressed={isSpeaking}
          onClick={onListenVoiceSummary}
          className="min-h-11 flex items-center gap-2.5 text-left min-w-0 flex-1 rounded-lg px-1 hover:bg-slate-100 transition"
        >
          <span
            aria-hidden="true"
            className={`w-9 h-9 rounded-full text-white flex items-center justify-center text-xs shrink-0 shadow ${
              isSpeaking ? "bg-rose-600 animate-pulse" : "bg-emerald-700"
            }`}
          >
            {isSpeaking ? "■" : "🔊"}
          </span>
          <div className="min-w-0">
            <span className="text-xs font-extrabold text-slate-900 block">
              {isSpeaking ? bt.stopAudioBtn : bt.listenAudioSummaryBtn}
            </span>
            <span className="text-[11px] text-slate-600 block truncate">
              {bt.buyerLanguageLabel}
            </span>
          </div>
        </button>

        <div className="shrink-0">
          <label htmlFor={langPickerId} className="sr-only">
            {bt.buyerLanguageLabel}
          </label>
          <select
            id={langPickerId}
            aria-label={bt.buyerLanguageLabel}
            value={buyerLang}
            onChange={(e) =>
              onChangeBuyerLang(e.target.value as TargetLanguage)
            }
            className="min-h-11 bg-white border border-slate-300 rounded-xl px-2.5 text-xs font-bold text-slate-900"
          >
            <option value="en">English</option>
            <option value="mr">मराठी</option>
            <option value="hi">हिन्दी</option>
            <option value="kn">ಕನ್ನಡ</option>
            <option value="ta">தமிழ்</option>
          </select>
        </div>
      </div>

      {/* Revised v2+ Scope Diff Callout */}
      {(bill.version > 1 || diff) && (
        <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 text-xs text-blue-950">
          <strong className="block font-extrabold">
            <span aria-hidden="true">🔍 </span>
            Revised v{bill.version} Scope-Lock Update
            {diff
              ? ` (+₹${fromPaise(diff.deltaPaise).toLocaleString("en-IN")})`
              : ""}
          </strong>
          <span className="text-[11px] text-blue-900">
            Newly added or updated scope items are highlighted in blue below.
          </span>
        </div>
      )}

      {/* Itemized Breakdown */}
      <div>
        <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600 mb-1.5">
          {bt.itemsBreakdownTitle} ({bill.items.length})
        </h3>
        <div className="divide-y divide-slate-100 border-t border-slate-100">
          {bill.items.map((item) => {
            const title =
              buyerLang === "en"
                ? item.name
                : item.translatedName || item.name;
            const isV2 =
              addedOrModifiedNames.has(item.name.toLowerCase()) ||
              (bill.version > 1 && item.id.startsWith("rev_"));

            return (
              <div
                key={item.id}
                className={`py-3 flex items-start justify-between gap-3 ${
                  isV2
                    ? "bg-blue-50/70 -mx-2 px-2 rounded-xl border border-blue-200"
                    : ""
                }`}
              >
                <div className="min-w-0">
                  <div className="text-sm font-bold text-slate-900">
                    {title}
                  </div>
                  {title !== item.name && (
                    <div className="text-[11px] text-slate-600">
                      {item.name}
                    </div>
                  )}
                  {isV2 && (
                    <span className="inline-block mt-1 px-2 py-0.5 rounded bg-blue-700 text-white text-[10px] font-extrabold">
                      {bt.newInV2Badge} (v{bill.version})
                    </span>
                  )}
                </div>

                <div className="text-right font-mono shrink-0">
                  <div className="text-sm font-extrabold text-slate-900 tabular-nums">
                    {item.rateSource === "tbd"
                      ? "TBD"
                      : `₹${item.subtotal.toLocaleString("en-IN")}`}
                  </div>
                  <div className="text-[11px] text-slate-600 tabular-nums">
                    {item.qty}{" "}
                    {buyerLang === "en"
                      ? item.unit
                      : item.translatedUnit || item.unit}{" "}
                    × ₹{item.rate.toLocaleString("en-IN")}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="parchi-perforation" aria-hidden="true" />

      {/* Totals Summary */}
      <div className="space-y-2">
        <div className="flex justify-between text-xs text-slate-700">
          <span>
            Subtotal
            {isDual && labels.subtotalNative
              ? ` / ${labels.subtotalNative}`
              : ""}
          </span>
          <span className="font-mono font-semibold tabular-nums">
            ₹{fromPaise(bill.subtotalPaise).toLocaleString("en-IN")}
          </span>
        </div>

        {bill.gstPaise > 0 && (
          <div className="flex justify-between text-xs text-slate-700">
            <span>
              18% GST
              {isDual && labels.gstNative ? ` / ${labels.gstNative}` : ""}
            </span>
            <span className="font-mono font-semibold tabular-nums">
              ₹{fromPaise(bill.gstPaise).toLocaleString("en-IN")}
            </span>
          </div>
        )}

        <div className="flex justify-between items-baseline pt-1">
          <span className="text-xs font-extrabold uppercase text-slate-700">
            Grand Total
            {isDual && labels.grandTotalNative
              ? ` / ${labels.grandTotalNative}`
              : ""}
          </span>
          <span className="text-2xl font-extrabold font-mono text-slate-900 tabular-nums">
            ₹{fromPaise(bill.grandTotalPaise).toLocaleString("en-IN")}
          </span>
        </div>

        {bill.paidPaise > 0 && (
          <div className="flex justify-between text-xs font-bold text-emerald-800">
            <span>
              Paid / Settled
              {isDual && labels.paidNative ? ` (${labels.paidNative})` : ""}
            </span>
            <span className="font-mono tabular-nums">
              ₹{fromPaise(bill.paidPaise).toLocaleString("en-IN")}
            </span>
          </div>
        )}

        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 flex justify-between items-center">
          <span className="text-xs font-extrabold text-emerald-950">
            {bill.advancePaise > 0 && bill.paidPaise === 0
              ? `Advance Payable${isDual && labels.advanceNative ? ` / ${labels.advanceNative}` : ""}`
              : `Balance Due${isDual && labels.balanceDueNative ? ` / ${labels.balanceDueNative}` : ""}`}
          </span>
          <span className="text-lg font-extrabold font-mono text-emerald-900 tabular-nums">
            ₹{fromPaise(payablePaise).toLocaleString("en-IN")}
          </span>
        </div>
      </div>

      {/* Dark SHA-256 Scope Seal Card */}
      <div className="p-3 rounded-xl bg-slate-900 text-slate-200 font-mono text-[10px] space-y-1">
        <div
          className={`flex justify-between font-bold ${
            isIntegrityFailed ? "text-rose-300" : "text-emerald-300"
          }`}
        >
          <span>
            <span aria-hidden="true">🛡️ </span>
            {bt.scopeSealTitle}
          </span>
          <span>
            {isIntegrityFailed
              ? "MISMATCH"
              : isSuperseded
                ? "SUPERSEDED"
                : "VERIFIED"}
          </span>
        </div>
        <div className="break-all text-slate-300">{bill.sha256Hash}</div>
      </div>
    </article>
  );
}
