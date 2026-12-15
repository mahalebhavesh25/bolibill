"use client";

import React, { useId } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  MessageCircle,
  ShieldCheck,
  Volume2,
} from "lucide-react";
import type {
  BusinessProfile,
  LedgerBillRow,
  ReminderTone,
  RevisionDiff,
  TargetLanguage,
} from "@/lib/types";
import { ledgerRowToClientBill } from "@/lib/clientMappers";
import { buildReminderText, buildVerifyPath } from "@/lib/exportHelpers";
import { getUiStrings } from "@/lib/i18n";
import { fromPaise } from "@/lib/paise";
import { saveReturnContext } from "@/lib/storage";
import { getLanguageChipLabel, getShortLanguageLabel } from "@/lib/voiceParser";
import BottomSheet from "@/components/ui/BottomSheet";

export interface RecordPaymentSheetProps {
  bill: LedgerBillRow | null;
  ownerLang: TargetLanguage;
  amountRupees: string;
  mode: "UPI" | "Cash";
  busy: boolean;
  error: string | null;
  onChangeAmount: (val: string) => void;
  onChangeMode: (mode: "UPI" | "Cash") => void;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
}

export function RecordPaymentSheet({
  bill,
  ownerLang,
  amountRupees,
  mode,
  busy,
  error,
  onChangeAmount,
  onChangeMode,
  onSubmit,
  onClose,
}: RecordPaymentSheetProps) {
  const t = getUiStrings(ownerLang);
  const amountInputId = useId();
  const errorId = useId();

  return (
    <BottomSheet
      isOpen={Boolean(bill)}
      onClose={onClose}
      closeLabel={t.closeSheetLabel}
      title={bill ? `+ ${t.recordPaymentTitle} · ${bill.customerName}` : undefined}
      subtitle={
        bill
          ? `${t.balanceDueLabel}: ₹${fromPaise(bill.balanceDuePaise).toLocaleString("en-IN")}`
          : undefined
      }
    >
      {bill && (
        <form onSubmit={onSubmit} className="space-y-4">
          <div>
            <label
              htmlFor={amountInputId}
              className="block text-xs font-bold text-slate-800 mb-1"
            >
              {t.amountReceivedLabel}
            </label>
            <input
              id={amountInputId}
              type="number"
              inputMode="decimal"
              min={1}
              step="any"
              required
              value={amountRupees}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? errorId : undefined}
              onChange={(e) => onChangeAmount(e.target.value)}
              className="min-h-12 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-lg font-extrabold text-slate-900 font-mono tabular-nums focus:border-emerald-600 focus:bg-white focus:outline-none"
            />
          </div>

          <div
            role="group"
            aria-label="Payment mode"
            className="grid grid-cols-2 gap-2"
          >
            {(["UPI", "Cash"] as const).map((paymentMode) => (
              <button
                key={paymentMode}
                type="button"
                aria-pressed={mode === paymentMode}
                onClick={() => onChangeMode(paymentMode)}
                className={`min-h-12 rounded-xl text-xs font-extrabold border transition ${
                  mode === paymentMode
                    ? "border-emerald-700 bg-emerald-50 text-emerald-900"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                {paymentMode}
              </button>
            ))}
          </div>

          <button
            type="submit"
            disabled={busy}
            className="min-h-12 w-full rounded-xl bg-emerald-700 hover:bg-emerald-800 text-sm font-extrabold text-white shadow disabled:opacity-50 transition"
          >
            {busy ? t.savingBtn : t.savePaymentBtn}
          </button>

          {error && (
            <div
              id={errorId}
              role="alert"
              className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs font-bold text-rose-800"
            >
              {error}
            </div>
          )}
        </form>
      )}
    </BottomSheet>
  );
}

export interface ScopeRevisionSheetProps {
  bill: LedgerBillRow | null;
  ownerLang: TargetLanguage;
  scopeText: string;
  busy: boolean;
  result: { bill: LedgerBillRow; diff: RevisionDiff | null } | null;
  onChangeScopeText: (val: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
}

export function ScopeRevisionSheet({
  bill,
  ownerLang,
  scopeText,
  busy,
  result,
  onChangeScopeText,
  onSubmit,
  onClose,
}: ScopeRevisionSheetProps) {
  const t = getUiStrings(ownerLang);
  const scopeInputId = useId();

  return (
    <BottomSheet
      isOpen={Boolean(bill)}
      onClose={onClose}
      closeLabel={t.closeSheetLabel}
      title={
        bill
          ? `🔒 ${t.addScopeV2Title} · ${bill.customerName}`
          : undefined
      }
      subtitle={
        bill
          ? `Base ₹${fromPaise(bill.grandTotalPaise).toLocaleString("en-IN")} · SHA-256 v${bill.version + 1}`
          : undefined
      }
    >
      {bill &&
        (!result ? (
          <form onSubmit={onSubmit} className="space-y-3.5">
            <div>
              <label
                htmlFor={scopeInputId}
                className="block text-xs font-bold text-slate-800 mb-1"
              >
                {t.addScopeV2Title}
              </label>
              <textarea
                id={scopeInputId}
                rows={3}
                required
                value={scopeText}
                onChange={(e) => onChangeScopeText(e.target.value)}
                placeholder='e.g. "bathroom waterproofing 3,800 aur extra primer bucket 1,200"'
                className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3 text-sm text-slate-900 placeholder:text-slate-500 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={busy || !scopeText.trim()}
              className="min-h-12 w-full rounded-xl bg-blue-700 hover:bg-blue-800 text-sm font-extrabold text-white shadow disabled:opacity-50 transition"
            >
              {busy ? t.processingBtn : `${t.issueRevisedV2Btn} (v${bill.version + 1})`}
            </button>
          </form>
        ) : (
          <div className="space-y-3.5">
            <div className="rounded-xl border border-blue-200 bg-blue-50 p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs font-extrabold text-blue-900">
                <span>
                  v{result.diff?.previousVersion || bill.version} → Revised v
                  {result.bill.version} Diff
                </span>
                <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />#
                  {result.bill.shortSeal}
                </span>
              </div>

              {result.diff?.changes.map((chg, idx) => (
                <div
                  key={`${chg.name}-${chg.changeType}-${idx}`}
                  className="flex items-center justify-between text-xs font-semibold text-slate-900"
                >
                  <span>
                    + {chg.name} ({chg.changeType})
                  </span>
                  <span className="font-mono font-bold text-blue-900 tabular-nums">
                    +₹
                    {fromPaise(chg.currentSubtotalPaise || 0).toLocaleString(
                      "en-IN"
                    )}
                  </span>
                </div>
              ))}

              <div className="border-t border-blue-200 pt-2 flex justify-between text-xs font-extrabold text-slate-900">
                <span>{t.grandTotalLabel}</span>
                <span className="font-mono text-emerald-800 tabular-nums">
                  ₹{fromPaise(result.bill.grandTotalPaise).toLocaleString("en-IN")}
                </span>
              </div>
            </div>

            <Link
              href={buildVerifyPath(ledgerRowToClientBill(result.bill), {
                fromTab: "khata",
              })}
              onClick={() => saveReturnContext({ tab: "khata" })}
              className="min-h-12 w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-sm font-extrabold text-white shadow transition"
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              {t.buyerSignOffBtn}
            </Link>
          </div>
        ))}
    </BottomSheet>
  );
}

const REMIND_LANGUAGE_OPTIONS: ReadonlyArray<{
  id: TargetLanguage;
  label: string;
}> = [
  { id: "hi", label: "हिन्दी" },
  { id: "mr", label: "मराठी" },
  { id: "kn", label: "ಕನ್ನಡ" },
  { id: "ta", label: "தமிழ்" },
  { id: "en", label: "EN" },
];

export interface RemindCustomerSheetProps {
  bill: LedgerBillRow | null;
  profile: BusinessProfile;
  ownerLang: TargetLanguage;
  tone: ReminderTone;
  lang: TargetLanguage;
  langOverridden: boolean;
  preview: string | null;
  busy: boolean;
  speaking: boolean;
  audioNotice: string | null;
  onSelectTone: (tone: ReminderTone) => void;
  onSelectLang: (lang: TargetLanguage) => void;
  onToggleAudioPreview: () => void;
  onSendWhatsApp: () => void;
  onClose: () => void;
}

export function RemindCustomerSheet({
  bill,
  profile,
  ownerLang,
  tone,
  lang,
  langOverridden,
  preview,
  busy,
  speaking,
  audioNotice,
  onSelectTone,
  onSelectLang,
  onToggleAudioPreview,
  onSendWhatsApp,
  onClose,
}: RemindCustomerSheetProps) {
  const t = getUiStrings(ownerLang);

  const toneLabels: Record<ReminderTone, string> = {
    Gentle: t.toneGentle,
    Firm: t.toneFirm,
    Final: t.toneFinal,
  };

  return (
    <BottomSheet
      isOpen={Boolean(bill)}
      onClose={onClose}
      closeLabel={t.closeSheetLabel}
      title={bill ? `🔔 ${t.remindTitle} · ${bill.customerName}` : undefined}
      subtitle={
        bill
          ? `${t.balanceDueLabel} ₹${fromPaise(bill.balanceDuePaise).toLocaleString("en-IN")}`
          : undefined
      }
    >
      {bill && (
        <div className="space-y-4">
          <div
            role="group"
            aria-label="Reminder tone"
            className="grid grid-cols-3 gap-2"
          >
            {(["Gentle", "Firm", "Final"] as const).map((toneOption) => (
              <button
                key={toneOption}
                type="button"
                aria-pressed={tone === toneOption}
                onClick={() => onSelectTone(toneOption)}
                className={`min-h-12 rounded-xl text-xs font-extrabold border transition ${
                  tone === toneOption
                    ? "border-amber-600 bg-amber-50 text-amber-950"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                {toneLabels[toneOption]}
              </button>
            ))}
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] font-extrabold text-emerald-800">
              {bill.customerLangExplicit || langOverridden
                ? `${bill.customerName}: ${getLanguageChipLabel(lang)}`
                : `${t.customerLangTitle}: Auto (${getShortLanguageLabel(lang)})`}
            </div>
            <div
              role="group"
              aria-label={t.customerLangTitle}
              className="grid grid-cols-5 gap-1.5"
            >
              {REMIND_LANGUAGE_OPTIONS.map((langOpt) => (
                <button
                  key={langOpt.id}
                  type="button"
                  aria-pressed={lang === langOpt.id}
                  onClick={() => onSelectLang(langOpt.id)}
                  className={`min-h-12 rounded-xl text-xs font-bold border transition ${
                    lang === langOpt.id
                      ? "border-emerald-700 bg-emerald-50 text-emerald-900"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {langOpt.label}
                </button>
              ))}
            </div>
          </div>

          <div
            aria-live="polite"
            className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs font-medium text-slate-900 leading-relaxed whitespace-pre-line"
          >
            {preview ||
              (busy && lang !== "hi" && lang !== "en"
                ? `${t.translating} (${getShortLanguageLabel(lang)})`
                : buildReminderText(ledgerRowToClientBill(bill), profile, tone)
                    .message)}
          </div>

          {audioNotice && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-[11px] font-semibold text-blue-900"
            >
              <span aria-hidden="true">🔊 </span>
              {audioNotice}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onToggleAudioPreview}
              disabled={busy}
              aria-pressed={speaking}
              className={`min-h-12 flex items-center justify-center gap-2 rounded-xl border text-xs font-extrabold transition disabled:opacity-50 ${
                speaking
                  ? "border-emerald-700 bg-emerald-50 text-emerald-900"
                  : "border-slate-300 bg-white text-slate-900 hover:bg-slate-50"
              }`}
            >
              <Volume2
                className={`h-4 w-4 text-emerald-700 ${
                  speaking ? "animate-pulse" : ""
                }`}
                aria-hidden="true"
              />
              <span>
                {busy
                  ? t.processingBtn
                  : speaking
                    ? t.stopAudioBtn
                    : t.previewAudioBtn}
              </span>
            </button>

            <button
              type="button"
              onClick={onSendWhatsApp}
              className="min-h-12 flex items-center justify-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-xs font-extrabold text-white shadow transition"
            >
              <MessageCircle className="h-4 w-4" aria-hidden="true" />
              <span>{t.sendWhatsappReminderBtn}</span>
            </button>
          </div>
        </div>
      )}
    </BottomSheet>
  );
}
