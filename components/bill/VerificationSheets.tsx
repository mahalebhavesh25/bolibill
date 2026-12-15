"use client";

import React, { useEffect, useId, useMemo, useState } from "react";
import Image from "next/image";
import { FileDown, Mic, Send, ShieldCheck } from "lucide-react";
import BottomSheet from "@/components/ui/BottomSheet";
import { useUpiQr } from "@/hooks/useUpiQr";
import { buildUpiLink } from "@/lib/exportHelpers";
import { getUiStrings } from "@/lib/i18n";
import { targetLangToSpeechLocale } from "@/lib/speech";
import { getBilingualBillLabels } from "@/lib/translateBridge";
import type {
  Bill,
  BillItem,
  BillLanguage,
  BusinessProfile,
  CustomerRecord,
  TargetLanguage,
} from "@/lib/types";
import { useVoiceCapture } from "@/lib/useVoiceCapture";

/* -------------------------------------------------------------------------- */
/* 1. Speak Fix Bottom Sheet                                                  */
/* -------------------------------------------------------------------------- */

export interface SpeakFixSheetProps {
  isOpen: boolean;
  ownerLang: TargetLanguage;
  billLanguage: BillLanguage;
  voiceEngine: "local-zero-key" | "sarvam-cloud";
  onClose: () => void;
  onApplyFix: (spokenFix: string) => void | Promise<void>;
}

export function SpeakFixSheet({
  isOpen,
  ownerLang,
  billLanguage,
  voiceEngine,
  onClose,
  onApplyFix,
}: SpeakFixSheetProps) {
  const t = getUiStrings(ownerLang);
  const fixInputId = useId();
  const [fixText, setFixText] = useState("");

  const speakFixVoice = useVoiceCapture({
    voiceEngine,
    locale: billLanguage,
    fallbackLocale: targetLangToSpeechLocale(ownerLang),
    continuous: true,
    withRms: false,
    silenceTimeoutMs: 3500,
    noSpeechTimeoutMs: 12000,
    onTranscript: (spoken) => {
      void onApplyFix(spoken);
    },
  });

  const { cancel: cancelSpeakFix } = speakFixVoice;

  useEffect(() => {
    if (!isOpen) {
      cancelSpeakFix();
    }
  }, [isOpen, cancelSpeakFix]);

  const handleClose = () => {
    speakFixVoice.cancel();
    onClose();
  };

  const handleSpeakFixMic = () => {
    if (speakFixVoice.isListening) {
      speakFixVoice.stop();
      return;
    }
    void speakFixVoice.start();
  };

  const handleManualFixSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = fixText.trim();
    if (!text) return;
    setFixText("");
    void onApplyFix(text);
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={handleClose}
      closeLabel={t.closeSheetLabel}
      title={`🎙️ ${t.speakFixBtn} (Single-Line Edit)`}
      subtitle="Speak naturally or tap an example fix — supports 10-second Undo"
    >
      <div className="space-y-3.5">
        <button
          type="button"
          disabled={speakFixVoice.isProcessing}
          aria-pressed={speakFixVoice.isListening}
          onClick={handleSpeakFixMic}
          className={`min-h-12 w-full rounded-xl font-extrabold text-xs flex items-center justify-center gap-2 transition disabled:opacity-60 ${
            speakFixVoice.isListening
              ? "bg-rose-600 text-white animate-pulse"
              : "bg-emerald-700 hover:bg-emerald-800 text-white shadow-sm"
          }`}
        >
          <Mic className="h-4 w-4" aria-hidden="true" />
          <span>
            {speakFixVoice.isProcessing
              ? "Transcribing correction..."
              : speakFixVoice.isListening
                ? "Listening... Tap to Apply Fix"
                : "Tap to Speak Correction"}
          </span>
        </button>

        {(speakFixVoice.isListening || speakFixVoice.liveTranscript) && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-900"
          >
            {speakFixVoice.liveTranscript || "Listening for fix... speak now"}
          </div>
        )}

        {speakFixVoice.error && (
          <div
            role="alert"
            className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900"
          >
            {speakFixVoice.error}
          </div>
        )}

        <form onSubmit={handleManualFixSubmit} className="flex gap-2">
          <label htmlFor={fixInputId} className="sr-only">
            {t.speakFixBtn}
          </label>
          <input
            id={fixInputId}
            type="text"
            value={fixText}
            onChange={(e) => setFixText(e.target.value)}
            placeholder='e.g. "Labour 14,000 nahi 15,000 kar do"'
            className="min-h-12 flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs text-slate-900 placeholder:text-slate-500 focus:border-emerald-600 focus:bg-white focus:outline-none"
          />
          <button
            type="submit"
            disabled={!fixText.trim()}
            aria-label="Apply spoken fix"
            className="min-h-12 min-w-12 flex items-center justify-center rounded-xl bg-slate-900 hover:bg-slate-800 px-4 text-xs font-bold text-white disabled:opacity-50 transition"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
          </button>
        </form>

        <div className="space-y-2 pt-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 block">
            Quick Spoken Fix Examples
          </span>
          <button
            type="button"
            onClick={() => void onApplyFix("Labour 14,000 nahi 15,000 kar do")}
            className="w-full min-h-12 p-3 rounded-xl bg-slate-50 hover:bg-emerald-50 border border-slate-200 hover:border-emerald-500 text-left text-xs font-extrabold text-slate-900 transition"
          >
            &ldquo;Labour 14,000 nahi 15,000 kar do&rdquo;
          </button>
          <button
            type="button"
            onClick={() => void onApplyFix("18 percent GST lagao")}
            className="w-full min-h-12 p-3 rounded-xl bg-slate-50 hover:bg-emerald-50 border border-slate-200 hover:border-emerald-500 text-left text-xs font-extrabold text-slate-900 transition"
          >
            &ldquo;18 percent GST lagao&rdquo; → Adds deterministic 18% GST
          </button>
        </div>
      </div>
    </BottomSheet>
  );
}

/* -------------------------------------------------------------------------- */
/* 2. + Add Rate Bottom Sheet                                                 */
/* -------------------------------------------------------------------------- */

export interface AddRateSheetProps {
  isOpen: boolean;
  ownerLang: TargetLanguage;
  targetItem: BillItem | null;
  rateValue: string;
  onChangeRateValue: (value: string) => void;
  onClose: () => void;
  onCommitRate: (e: React.FormEvent) => void;
}

export function AddRateSheet({
  isOpen,
  ownerLang,
  targetItem,
  rateValue,
  onChangeRateValue,
  onClose,
  onCommitRate,
}: AddRateSheetProps) {
  const t = getUiStrings(ownerLang);
  const rateInputId = useId();

  return (
    <BottomSheet
      isOpen={isOpen && Boolean(targetItem)}
      onClose={onClose}
      closeLabel={t.closeSheetLabel}
      title={`${t.addRateBtn} · ${targetItem?.name || "Item"}`}
      subtitle={
        targetItem
          ? `${t.qtyLabel}: ${targetItem.qty} ${targetItem.unit}. Saved to SQLite Rate Memory on Confirm.`
          : undefined
      }
    >
      <form onSubmit={onCommitRate} className="space-y-4">
        <div>
          <label
            htmlFor={rateInputId}
            className="block text-xs font-bold text-slate-800 mb-1.5"
          >
            {t.rateLabel}
          </label>
          <input
            id={rateInputId}
            type="number"
            min={1}
            step="any"
            required
            autoFocus
            value={rateValue}
            onChange={(e) => onChangeRateValue(e.target.value)}
            placeholder="1450"
            className="w-full min-h-12 px-4 rounded-xl border-2 border-amber-500 font-mono text-xl font-extrabold text-slate-900 placeholder:text-slate-500 focus:outline-none focus:border-emerald-600"
          />
        </div>
        <button
          type="submit"
          className="w-full min-h-12 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-sm shadow transition"
        >
          Save Rate &amp; Update Total
        </button>
      </form>
    </BottomSheet>
  );
}

/* -------------------------------------------------------------------------- */
/* 3. Duplicate Customer Disambiguation Sheet                                 */
/* -------------------------------------------------------------------------- */

export interface DisambiguateSheetProps {
  isOpen: boolean;
  ownerLang: TargetLanguage;
  currentCustomerName: string;
  customerMatches: CustomerRecord[];
  onClose: () => void;
  onSelectCustomer: (customer: CustomerRecord) => void;
}

export function DisambiguateSheet({
  isOpen,
  ownerLang,
  currentCustomerName,
  customerMatches,
  onClose,
  onSelectCustomer,
}: DisambiguateSheetProps) {
  const t = getUiStrings(ownerLang);

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      closeLabel={t.closeSheetLabel}
      title={`👥 ${t.customerLabel}`}
      subtitle={`${customerMatches.length} ${t.matchesLabel} found in SQLite:`}
    >
      <div className="space-y-2.5">
        {customerMatches.map((cust, i) => {
          const isSelected =
            cust.name.toLowerCase() === currentCustomerName.toLowerCase();
          return (
            <button
              key={cust.id}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onSelectCustomer(cust)}
              className={`w-full min-h-12 p-3.5 rounded-xl border text-left text-xs transition ${
                isSelected
                  ? "bg-emerald-50 border-emerald-300 font-extrabold text-emerald-950"
                  : "bg-slate-50 border-slate-200 font-bold text-slate-800 hover:bg-slate-100"
              }`}
            >
              {i + 1}. {cust.name}
              {cust.phone ? ` · ${cust.phone}` : ""}
            </button>
          );
        })}
      </div>
    </BottomSheet>
  );
}

/* -------------------------------------------------------------------------- */
/* 4. Bilingual PDF + UPI QR Preview Sheet                                    */
/* -------------------------------------------------------------------------- */

export interface BilingualPdfPreviewSheetProps {
  isOpen: boolean;
  bill: Bill;
  profile: BusinessProfile;
  ownerLang: TargetLanguage;
  customerLang: TargetLanguage;
  hashDisplay: string;
  pdfBusy: boolean;
  onClose: () => void;
  onDownloadPdf: () => void | Promise<void>;
}

export function BilingualPdfPreviewSheet({
  isOpen,
  bill,
  profile,
  ownerLang,
  customerLang,
  hashDisplay,
  pdfBusy,
  onClose,
  onDownloadPdf,
}: BilingualPdfPreviewSheetProps) {
  const t = getUiStrings(ownerLang);
  const pdfLabels = getBilingualBillLabels(customerLang);
  const isDual = customerLang !== "en";
  const docNative =
    bill.docType === "Estimate"
      ? pdfLabels.estimateNative
      : pdfLabels.invoiceNative;

  const upiLink = useMemo(
    () => (isOpen ? buildUpiLink(bill, profile) : null),
    [bill, isOpen, profile]
  );
  const { qrDataUrl } = useUpiQr(upiLink, 200);

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      closeLabel={t.closeSheetLabel}
      title={`📄 ${t.bilingualPdfBtn}`}
    >
      <div className="space-y-4">
        <div className="border-2 border-slate-300 rounded-2xl p-4 bg-white space-y-3">
          <div className="flex justify-between items-start border-b border-slate-200 pb-2 gap-2">
            <div>
              <div className="text-sm font-extrabold text-slate-900">
                {profile.businessName.toUpperCase()}
              </div>
              <div className="text-[11px] text-slate-600">
                {profile.city || "Pune"} · UPI: {profile.upiId}
              </div>
            </div>
            <div className="text-right shrink-0">
              <span className="px-2 py-0.5 rounded bg-slate-900 text-white text-[10px] font-mono font-bold block">
                {bill.docType.toUpperCase()} v{bill.version}
              </span>
              {isDual && docNative && (
                <span className="text-[10px] font-bold text-emerald-800 block mt-0.5">
                  {docNative}
                </span>
              )}
            </div>
          </div>

          <div className="text-xs text-slate-900">
            <strong>
              To
              {isDual && pdfLabels.customerNative
                ? ` (${pdfLabels.customerNative})`
                : ""}
              :
            </strong>{" "}
            {bill.customerName} (
            {isDual ? `EN + ${pdfLabels.languageName}` : "English"})
          </div>

          {isDual && (
            <div className="flex justify-between text-[11px] font-bold text-slate-600 bg-slate-50 px-2 py-1 rounded">
              <span>Item / {pdfLabels.colItemNative}</span>
              <span>Amount / {pdfLabels.colAmountNative}</span>
            </div>
          )}

          <div className="divide-y divide-dashed divide-slate-300 border-y border-dashed border-slate-300 text-xs">
            {bill.items.map((it) => {
              const showDualRow =
                isDual &&
                it.translatedName &&
                it.translatedName !== it.name;
              const unitDisplay =
                isDual && it.translatedUnit && it.translatedUnit !== it.unit
                  ? `${it.unit} / ${it.translatedUnit}`
                  : it.unit;

              return (
                <div key={it.id} className="py-2 flex justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-semibold text-slate-900 block">
                      {isDual ? it.translatedName || it.name : it.name} ({it.qty}{" "}
                      {unitDisplay})
                    </span>
                    {showDualRow && (
                      <span className="text-[11px] text-slate-600 block">
                        {it.name}
                      </span>
                    )}
                  </div>
                  <span className="font-mono font-bold tabular-nums text-slate-900 shrink-0">
                    {it.rateSource === "tbd"
                      ? "TBD"
                      : `₹${it.subtotal.toLocaleString("en-IN")}`}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-xs text-slate-700">
                {t.subtotalLabel}
                {isDual && pdfLabels.subtotalNative
                  ? ` (${pdfLabels.subtotalNative})`
                  : ""}
                :{" "}
                <span className="font-mono font-semibold tabular-nums">
                  ₹{bill.subtotal.toLocaleString("en-IN")}
                </span>
              </div>
              <div className="text-xs font-extrabold text-slate-900 mt-0.5">
                {t.grandTotalLabel}
                {isDual && pdfLabels.grandTotalNative
                  ? ` (${pdfLabels.grandTotalNative})`
                  : ""}
                :{" "}
                <span className="font-mono tabular-nums">
                  ₹{bill.grandTotal.toLocaleString("en-IN")}
                </span>
              </div>
              {bill.advancePct > 0 && (
                <div className="text-xs text-emerald-800 font-bold">
                  {t.advanceLabel}
                  {isDual && pdfLabels.advanceNative
                    ? ` (${pdfLabels.advanceNative})`
                    : ""}
                  : ₹{bill.advanceAmount.toLocaleString("en-IN")}
                </div>
              )}
              <div className="text-[11px] font-mono text-slate-600 mt-1 inline-flex items-center gap-1">
                <ShieldCheck
                  className="h-3.5 w-3.5 text-emerald-700"
                  aria-hidden="true"
                />
                SHA-256: {hashDisplay}
              </div>
            </div>

            {qrDataUrl && (
              <div className="p-1.5 border border-slate-900 rounded-lg shrink-0 bg-white">
                <Image
                  src={qrDataUrl}
                  alt={`UPI QR for ${profile.upiId}`}
                  width={64}
                  height={64}
                  unoptimized
                  className="h-16 w-16"
                />
              </div>
            )}
          </div>

          <div className="text-[11px] text-slate-600 border-t border-slate-200 pt-2 space-y-0.5">
            <p>
              {bill.docType === "Estimate"
                ? "Note: Estimate valid for 7 days. Material rates subject to market change. Made by voice on BoliBill."
                : "Made by voice in 15 sec on BoliBill."}
            </p>
            {bill.docType === "Estimate" &&
              isDual &&
              pdfLabels.estimateValidityNative && (
                <p className="text-amber-900 font-medium">
                  {pdfLabels.estimateValidityNative}
                </p>
              )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => void onDownloadPdf()}
          disabled={pdfBusy}
          className="min-h-12 w-full rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-md disabled:opacity-60 transition"
        >
          <FileDown className="h-4 w-4" aria-hidden="true" />
          <span>
            {pdfBusy
              ? t.generatingPdfBtn
              : isDual
                ? `${t.downloadPdfBtn} (EN + ${pdfLabels.lang.toUpperCase()})`
                : t.downloadPdfBtn}
          </span>
        </button>
      </div>
    </BottomSheet>
  );
}
