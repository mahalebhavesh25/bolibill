"use client";

import React, { useId } from "react";
import Link from "next/link";
import type { Bill, TargetLanguage } from "@/lib/types";
import { buildVerifyPath } from "@/lib/exportHelpers";
import { getUiStrings } from "@/lib/i18n";
import { saveReturnContext } from "@/lib/storage";
import {
  getLanguageChipLabel,
  getShortLanguageLabel,
} from "@/lib/voiceParser";

export const BUYER_LANG_OPTIONS: Array<{ code: TargetLanguage; label: string }> = [
  { code: "en", label: "English" },
  { code: "mr", label: "मराठी (Marathi)" },
  { code: "hi", label: "हिन्दी (Hindi)" },
  { code: "kn", label: "ಕನ್ನಡ (Kannada)" },
  { code: "ta", label: "தமிழ் (Tamil)" },
];

export interface VerificationPhase2DockProps {
  bill: Bill;
  ownerLang: TargetLanguage;
  customerLang: TargetLanguage;
  langOverridden: boolean;
  viewMode: "owner" | "customer";
  translating: boolean;
  customerPhone: string;
  onChangeBuyerLang: (lang: TargetLanguage) => void;
  onChangeViewMode: (mode: "owner" | "customer") => void;
  onChangeCustomerPhone: (phone: string) => void;
  onWhatsAppShare: () => void;
  onOpenPdfPreview: () => void;
}

export default function VerificationPhase2Dock({
  bill,
  ownerLang,
  customerLang,
  langOverridden,
  viewMode,
  translating,
  customerPhone,
  onChangeBuyerLang,
  onChangeViewMode,
  onChangeCustomerPhone,
  onWhatsAppShare,
  onOpenPdfPreview,
}: VerificationPhase2DockProps) {
  const t = getUiStrings(ownerLang);
  const buyerLangSelectId = useId();
  const phoneInputId = useId();

  return (
    <div className="mt-4 pt-4 border-t border-slate-200 space-y-3">
      {/* Asymmetric Buyer-Seller Language Bridge */}
      <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor={buyerLangSelectId}
            className="text-xs font-extrabold text-blue-950"
          >
            {bill.langSource === "saved" || langOverridden
              ? `${bill.customerName}: ${getLanguageChipLabel(customerLang)}`
              : `${t.customerLangTitle}: ${getShortLanguageLabel(customerLang)}`}
          </label>

          <select
            id={buyerLangSelectId}
            value={customerLang}
            onChange={(e) =>
              onChangeBuyerLang(e.target.value as TargetLanguage)
            }
            className="min-h-11 bg-white border border-blue-300 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-900 focus:border-emerald-600 focus:outline-none"
          >
            {BUYER_LANG_OPTIONS.map((opt) => (
              <option key={opt.code} value={opt.code}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div
            role="group"
            aria-label={t.customerLangTitle}
            className="inline-flex bg-white p-0.5 rounded-lg border border-blue-200"
          >
            <button
              type="button"
              aria-pressed={viewMode === "owner"}
              onClick={() => onChangeViewMode("owner")}
              className={`min-h-11 px-3 py-1 rounded text-xs transition ${
                viewMode === "owner"
                  ? "font-extrabold bg-blue-700 text-white"
                  : "font-bold text-blue-900 hover:bg-blue-50"
              }`}
            >
              {t.ownerViewTab}
            </button>
            <button
              type="button"
              aria-pressed={viewMode === "customer"}
              onClick={() => onChangeViewMode("customer")}
              className={`min-h-11 px-3 py-1 rounded text-xs transition ${
                viewMode === "customer"
                  ? "font-extrabold bg-blue-700 text-white"
                  : "font-bold text-blue-900 hover:bg-blue-50"
              }`}
            >
              {t.customerViewTab}
            </button>
          </div>

          <span
            role="status"
            aria-live="polite"
            className="text-[11px] font-mono font-semibold text-blue-900"
          >
            {translating ? (
              t.translating
            ) : (
              <>
                <span aria-hidden="true">🔒 </span>
                {t.digitsLocked}
              </>
            )}
          </span>
        </div>
      </div>

      {/* Optional 10-digit WhatsApp Input */}
      <div>
        <label
          htmlFor={phoneInputId}
          className="block text-xs font-bold text-slate-800 mb-1"
        >
          {t.whatsappPhoneLabel}
        </label>
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="min-h-12 px-3 rounded-xl bg-slate-100 border border-slate-300 text-xs font-mono font-bold text-slate-800 flex items-center"
          >
            +91
          </span>
          <input
            id={phoneInputId}
            type="tel"
            inputMode="numeric"
            maxLength={10}
            value={customerPhone}
            onChange={(e) => onChangeCustomerPhone(e.target.value)}
            placeholder="10-digit mobile"
            className="flex-1 min-h-12 px-3.5 rounded-xl border border-slate-300 text-sm font-mono font-semibold text-slate-900 placeholder:text-slate-500 focus:outline-none focus:border-emerald-600"
          />
        </div>
      </div>

      {/* Primary Dispatch CTA */}
      <button
        type="button"
        onClick={onWhatsAppShare}
        className="w-full min-h-12 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-md transition"
      >
        <span aria-hidden="true">📲</span>
        <span>{t.sendOnWhatsappBtn}</span>
      </button>

      {/* Secondary PDF & Buyer Sign-Off Actions */}
      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={onOpenPdfPreview}
          className="min-h-12 px-3 rounded-xl bg-white hover:bg-slate-50 text-slate-900 border border-slate-300 font-extrabold text-xs flex items-center justify-center gap-1.5 transition"
        >
          <span aria-hidden="true">📄</span>
          <span>{t.bilingualPdfBtn}</span>
        </button>

        <Link
          href={buildVerifyPath(bill, {
            fromTab: "create",
            activeBillId: bill.id,
          })}
          onClick={() =>
            saveReturnContext({
              tab: "create",
              billId: bill.id,
              phase: 2,
            })
          }
          className="min-h-12 px-3 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-900 border border-blue-200 font-extrabold text-xs flex items-center justify-center gap-1.5 transition"
        >
          <span aria-hidden="true">🔐</span>
          <span>{t.buyerSignOffBtn}</span>
        </Link>
      </div>
    </div>
  );
}
