"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import QRCode from "qrcode";
import { Plus, Send, Mic, FileDown, ShieldCheck } from "lucide-react";
import type {
  Bill,
  BillItem,
  BusinessProfile,
  CustomerRecord,
  TargetLanguage,
} from "@/lib/types";
import {
  getLanguageChipLabel,
  getShortLanguageLabel,
  recalculateBill,
} from "@/lib/voiceParser";
import {
  buildUpiLink,
  buildVerificationSealData,
  buildVerifyPath,
  buildWhatsAppShareUrl,
  downloadBillPdf,
  resolvePdfLanguagePair,
} from "@/lib/exportHelpers";
import { getUiStrings } from "@/lib/i18n";
import { saveReturnContext } from "@/lib/storage";
import {
  getBilingualBillLabels,
  translateBillViaApi,
} from "@/lib/translateBridge";
import { targetLangToSpeechLocale } from "@/lib/speech";
import { useVoiceCapture } from "@/lib/useVoiceCapture";
import LineItemRow from "./LineItemRow";
import BottomSheet from "@/components/ui/BottomSheet";

interface VerificationCardProps {
  bill: Bill;
  profile: BusinessProfile;
  ownerLang?: TargetLanguage;
  voiceEngine?: "local-zero-key" | "sarvam-cloud";
  appliedCorrections: string[];
  customerMatches?: CustomerRecord[];
  lastModifiedItemId?: string | null;
  isApplyingFix?: boolean;
  phaseOverride?: { billId: string; phase: 1 | 2; tick: number } | null;
  onUpdateBill: (updated: Bill) => void;
  onApplyVoiceFix: (fixTranscript: string) => void | Promise<void>;
  onConfirmAndPersist?: (
    confirmedBill: Bill,
    langOverridden?: boolean
  ) => Promise<Bill | null | void> | void;
  onParseWisprTranscript?: (transcript: string) => void | Promise<void>;
  onNewBill: () => void;
  onPhaseChange?: (phase: 1 | 2, bill: Bill, prevBill?: Bill) => void;
  onTriggerUndoToast?: (message: string, snapshot: Bill) => void;
  onNotifyToast?: (message: string) => void;
}

const BUYER_LANG_OPTIONS: Array<{ code: TargetLanguage; label: string }> = [
  { code: "en", label: "English" },
  { code: "mr", label: "मराठी (Marathi)" },
  { code: "hi", label: "हिन्दी (Hindi)" },
  { code: "kn", label: "ಕನ್ನಡ (Kannada)" },
  { code: "ta", label: "தமிழ் (Tamil)" },
];

export default function VerificationCard({
  bill,
  profile,
  ownerLang = "en",
  voiceEngine = "local-zero-key",
  appliedCorrections,
  customerMatches = [],
  lastModifiedItemId = null,
  isApplyingFix = false,
  phaseOverride = null,
  onUpdateBill,
  onApplyVoiceFix,
  onConfirmAndPersist,
  onParseWisprTranscript,
  onNewBill,
  onPhaseChange,
  onTriggerUndoToast,
  onNotifyToast,
}: VerificationCardProps) {
  const t = getUiStrings(ownerLang);
  const [phase, setPhase] = useState<1 | 2>(1);
  const [viewMode, setViewMode] = useState<"owner" | "customer">("owner");
  const [ownerTranslatedMap, setOwnerTranslatedMap] = useState<
    Record<string, { name: string; unit: string }>
  >({});
  const [customerLang, setCustomerLang] = useState<TargetLanguage>(
    bill.customerLang || bill.detectedLang || ownerLang
  );
  const [langOverridden, setLangOverridden] = useState<boolean>(
    bill.langSource === "manual"
  );
  const [translating, setTranslating] = useState(false);

  // Active BottomSheet state inside VerificationCard
  const [activeSheet, setActiveSheet] = useState<
    "speakfix" | "addrate" | "disambiguate" | "pdf" | null
  >(null);
  const [rateTargetIndex, setRateTargetIndex] = useState<number | null>(null);
  const [inlineRateValue, setInlineRateValue] = useState("");

  // Speak Fix state
  const [fixText, setFixText] = useState("");

  // Dispatch & PDF state
  const [customerPhone, setCustomerPhone] = useState("");
  const [qrUrl, setQrUrl] = useState("");
  const [pdfBusy, setPdfBusy] = useState(false);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [wisprText, setWisprText] = useState("");
  const [wisprBusy, setWisprBusy] = useState(false);

  // Reset phase to 1 ONLY when loading another unconfirmed bill ID
  useEffect(() => {
    if (phaseOverride && phaseOverride.billId === bill.id) {
      return;
    }
    setPhase(1);
    setViewMode("owner");
    setActiveSheet(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bill.id]);

  // Advance to Phase 2 when hands-free "Haan, bhej do" confirmation persists the bill
  useEffect(() => {
    if (!phaseOverride || phaseOverride.billId !== bill.id) return;
    setPhase(phaseOverride.phase);
    if (phaseOverride.phase === 1) {
      setViewMode("owner");
    } else {
      const activeLang = bill.customerLang || bill.detectedLang || "hi";
      if (activeLang !== "en") {
        setViewMode("customer");
      }
    }
    setActiveSheet(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phaseOverride]);

  // Keep customer language synced without resetting active step/phase
  useEffect(() => {
    setCustomerLang(bill.customerLang || bill.detectedLang || ownerLang);
    setLangOverridden(bill.langSource === "manual");
  }, [bill.customerLang, bill.detectedLang, bill.langSource, ownerLang]);

  // Translate Owner View items cleanly when contractor sets ownerLang !== "en"
  useEffect(() => {
    let active = true;
    if (ownerLang === "en") {
      setOwnerTranslatedMap({});
      return;
    }
    translateBillViaApi({
      items: bill.items,
      sourceLang: bill.language,
      targetLang: ownerLang,
    })
      .then((res) => {
        if (!active) return;
        const map: Record<string, { name: string; unit: string }> = {};
        for (const it of res.items) {
          map[it.id] = {
            name: it.translatedName || it.name,
            unit: it.translatedUnit || it.unit,
          };
        }
        setOwnerTranslatedMap(map);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [ownerLang, bill.items, bill.language]);

  // Generate real scannable UPI QR code
  useEffect(() => {
    let active = true;
    const upi = buildUpiLink(bill, profile);
    QRCode.toDataURL(upi, { width: 200, margin: 1, errorCorrectionLevel: "M" })
      .then((url) => {
        if (active) setQrUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [bill, profile]);

  const handleItemChange = (idx: number, updatedItem: BillItem) => {
    const nextItems = bill.items.map((it, i) => (i === idx ? updatedItem : it));
    onUpdateBill(recalculateBill({ ...bill, items: nextItems }));
  };

  const handleDeleteItem = (idx: number) => {
    const nextItems = bill.items.filter((_, i) => i !== idx);
    onUpdateBill(recalculateBill({ ...bill, items: nextItems }));
  };

  const handleAddRow = () => {
    const newItem: BillItem = {
      id: `item_${Date.now()}`,
      name: "Extra Item",
      qty: 1,
      unit: "unit",
      rate: 0,
      subtotal: 0,
      rateSource: "tbd",
      needsReview: true,
      warning: "Rate TBD",
    };
    const nextIndex = bill.items.length;
    onUpdateBill(recalculateBill({ ...bill, items: [...bill.items, newItem] }));
    setRateTargetIndex(nextIndex);
    setInlineRateValue("");
  };

  const triggerFixWithUndo = async (spokenFix: string) => {
    setActiveSheet(null);
    await onApplyVoiceFix(spokenFix);
  };

  const speakFixVoice = useVoiceCapture({
    voiceEngine,
    locale: bill.language,
    fallbackLocale: targetLangToSpeechLocale(ownerLang),
    continuous: true,
    withRms: false,
    silenceTimeoutMs: 3500,
    noSpeechTimeoutMs: 12000,
    onTranscript: (spoken) => {
      void triggerFixWithUndo(spoken);
    },
  });

  const handleSpeakFixMic = () => {
    if (speakFixVoice.isListening) {
      speakFixVoice.stop();
      return;
    }
    void speakFixVoice.start();
  };

  const handleManualFixSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fixText.trim()) return;
    const text = fixText.trim();
    setFixText("");
    void triggerFixWithUndo(text);
  };

  const handleCommitInlineRate = (e: React.FormEvent) => {
    e.preventDefault();
    if (rateTargetIndex === null) return;
    const rate = Math.max(0, Number(inlineRateValue));
    if (!Number.isFinite(rate) || rate <= 0) return;
    const target = bill.items[rateTargetIndex];
    if (!target) return;

    const snapshot = bill;
    const updatedItem: BillItem = {
      ...target,
      rate,
      ratePaise: Math.round(rate * 100),
      subtotal: Math.round(target.qty * rate),
      subtotalPaise: Math.round(target.qty * rate * 100),
      rateSource: "spoken",
      needsReview: false,
      warning: undefined,
    };
    handleItemChange(rateTargetIndex, updatedItem);
    setActiveSheet(null);
    setRateTargetIndex(null);
    setInlineRateValue("");
    onTriggerUndoToast?.(
      `Saved ${target.name} at ₹${rate.toLocaleString("en-IN")}`,
      snapshot
    );
  };

  const applyTranslationPreview = async (
    lang: TargetLanguage,
    isManualOverride: boolean,
    sourceBill?: Bill
  ) => {
    const activeTarget = sourceBill || bill;
    setCustomerLang(lang);
    if (isManualOverride) {
      setLangOverridden(true);
    }
    setTranslating(true);
    try {
      const translated = await translateBillViaApi({
        items: activeTarget.items,
        sourceLang: activeTarget.language,
        targetLang: lang,
      });
      onUpdateBill({
        ...activeTarget,
        customerLang: lang,
        langSource: isManualOverride ? "manual" : activeTarget.langSource,
        items: translated.items,
      });
      setViewMode(lang === "en" ? "owner" : "customer");

      if (isManualOverride && phase === 2) {
        fetch(`/api/bills/${encodeURIComponent(activeTarget.id)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            preferredLang: lang,
            langOverridden: true,
            billSnapshot: activeTarget,
          }),
        }).catch(() => {});
      }
    } finally {
      setTranslating(false);
    }
  };

  const handleConfirmPhase1 = async () => {
    setConfirmBusy(true);
    try {
      let currentBill = bill;
      if (onConfirmAndPersist) {
        const persisted = await onConfirmAndPersist(bill, langOverridden);
        if (persisted === null) {
          return;
        }
        if (persisted) {
          currentBill = persisted;
        }
      }
      if (customerLang !== "en") {
        const alreadyTranslated =
          currentBill.customerLang === customerLang &&
          currentBill.items.some(
            (it) => Boolean(it.translatedName) && it.translatedName !== it.name
          );
        if (alreadyTranslated) {
          setViewMode("customer");
        } else {
          await applyTranslationPreview(customerLang, false, currentBill);
        }
      }
      setPhase(2);
      onPhaseChange?.(2, currentBill, bill);
      onNotifyToast?.("Bill verified & sealed! Choose buyer language & dispatch.");
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleDownloadPdf = async () => {
    setPdfBusy(true);
    try {
      let billForPdf: Bill = { ...bill, customerLang };
      if (
        customerLang !== "en" &&
        billForPdf.items.some((it) => !it.translatedName)
      ) {
        const translated = await translateBillViaApi({
          items: billForPdf.items,
          sourceLang: billForPdf.language,
          targetLang: customerLang,
        });
        billForPdf = { ...billForPdf, items: translated.items };
      }
      const pair = resolvePdfLanguagePair(ownerLang, customerLang);
      await downloadBillPdf(billForPdf, { ...profile, defaultLang: ownerLang }, {
        dualLanguage: pair.isDual,
        ownerLang,
        customerLang,
      });
      const labelPair = pair.secondaryLang
        ? `${pair.primaryLang.toUpperCase()} + ${pair.secondaryLang.toUpperCase()}`
        : pair.primaryLang.toUpperCase();
      onNotifyToast?.(`Downloaded PDF (${labelPair})!`);
    } finally {
      setPdfBusy(false);
    }
  };

  const handleWhatsAppShare = () => {
    const url = buildWhatsAppShareUrl(
      { ...bill, customerLang },
      profile,
      customerPhone
    );
    window.open(url, "_blank", "noopener,noreferrer");
    onNotifyToast?.(
      customerPhone.replace(/\D/g, "").length === 10
        ? `Opened WhatsApp for +91 ${customerPhone.replace(/\D/g, "")}`
        : "Opened WhatsApp share sheet"
    );
  };

  const sealInfo = buildVerificationSealData(bill);
  const fullHash = bill.sha256Hash || sealInfo.shortSeal;
  const hashDisplay =
    fullHash.length > 14
      ? `${fullHash.slice(0, 8)}...${fullHash.slice(-4)}`
      : `#${sealInfo.shortSeal}`;
  const hasTbd = bill.items.some(
    (it) => it.rateSource === "tbd" || (it.rate <= 0 && it.needsReview)
  );
  const balanceLater = Math.max(0, bill.grandTotal - bill.advanceAmount);

  // Semantic Status Pill
  let statusText = `${bill.docType.toUpperCase()} v${bill.version}`;
  let statusClass = "bg-emerald-50 text-emerald-800 border-emerald-200";
  if (bill.status === "Paid") {
    statusText = t.paidVerifiedPill;
    statusClass = "bg-emerald-600 text-white border-emerald-600";
  } else if (bill.version > 1) {
    statusText = `REVISED v${bill.version}`;
    statusClass = "bg-blue-50 text-blue-800 border-blue-200";
  } else if (hasTbd) {
    statusText = t.needsRateBadge;
    statusClass = "bg-amber-50 text-amber-800 border-amber-200";
  }

  return (
    <div className="space-y-4 min-w-0 w-full">
      {/* Main Daylight Parchi Verification Card */}
      <article className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 relative overflow-hidden">
        {/* Step Pill Header + Semantic Status Pill */}
        <div className="flex items-center justify-between gap-2 pb-3 mb-4 border-b border-slate-100">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setPhase(1);
                setViewMode("owner");
              }}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold transition ${
                phase === 1
                  ? "bg-emerald-700 text-white"
                  : "bg-slate-100 text-slate-500 hover:bg-slate-200"
              }`}
            >
              {t.step1Title}
            </button>
            <span className="text-slate-300 text-xs">→</span>
            <button
              type="button"
              onClick={() => void handleConfirmPhase1()}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold transition ${
                phase === 2
                  ? "bg-emerald-700 text-white"
                  : "bg-slate-100 text-slate-500 hover:bg-slate-200"
              }`}
            >
              {t.step2Title}
            </button>
          </div>

          <span
            className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wide border shrink-0 ${statusClass}`}
          >
            {statusText}
          </span>
        </div>

        {/* ZONE 1: CUSTOMER HEADER + DISAMBIGUATION + DOCTYPE SWITCHER */}
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              {phase === 1 ? (
                <input
                  type="text"
                  value={bill.customerName}
                  onChange={(e) =>
                    onUpdateBill({ ...bill, customerName: e.target.value })
                  }
                  aria-label="Customer name"
                  className="text-base font-extrabold text-slate-900 bg-transparent border-b border-transparent focus:border-emerald-600 focus:outline-none max-w-[180px] truncate"
                />
              ) : (
                <h2 className="text-base font-extrabold text-slate-900 truncate">
                  {bill.customerName}
                </h2>
              )}

              {customerMatches.length > 1 && (
                <button
                  type="button"
                  onClick={() => setActiveSheet("disambiguate")}
                  className="px-2 py-0.5 rounded-md bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-bold shrink-0"
                >
                  {customerMatches.length} matches ▾
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 mt-0.5 flex-wrap">
              <p className="text-xs text-slate-500 font-medium">
                {bill.notes || `${bill.items.length}-item ${bill.docType}`} · #
                {bill.billNumber}
              </p>
              <button
                type="button"
                onClick={onNewBill}
                className="text-[11px] font-bold text-emerald-700 hover:underline"
              >
                New Bill
              </button>
            </div>
          </div>

          {/* Segmented Estimate | Invoice Switcher */}
          <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200 shrink-0">
            {(["Estimate", "Invoice"] as const).map((dt) => (
              <button
                key={dt}
                type="button"
                onClick={() =>
                  onUpdateBill(recalculateBill({ ...bill, docType: dt }))
                }
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold transition ${
                  bill.docType === dt
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-500 font-bold"
                }`}
              >
                {dt}
              </button>
            ))}
          </div>
        </div>

        {/* ZONE 2: ITEMIZED LEDGER ZONE */}
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
            Items ({bill.items.length})
          </span>
          {phase === 1 && (
            <button
              type="button"
              onClick={handleAddRow}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold text-emerald-700 hover:bg-emerald-50"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Row
            </button>
          )}
        </div>

        <div className="divide-y divide-slate-100 border-t border-slate-100">
          {bill.items.map((item, idx) => {
            const matchedCorrection =
              appliedCorrections.find((c) =>
                c.toLowerCase().includes(item.name.toLowerCase())
              ) || null;
            const ownerTr =
              viewMode === "owner" && ownerLang !== "en"
                ? ownerTranslatedMap[item.id]
                : undefined;
            const displayItem = ownerTr
              ? { ...item, name: ownerTr.name, unit: ownerTr.unit }
              : item;
            return (
              <LineItemRow
                key={item.id}
                item={displayItem}
                viewMode={phase === 2 ? viewMode : "owner"}
                isHighlighted={lastModifiedItemId === item.id}
                correctionBadge={matchedCorrection}
                isRevisedAddition={
                  bill.version > 1 && item.id.startsWith("rev_")
                }
                revisionNumber={bill.version}
                onChange={(updated) => handleItemChange(idx, updated)}
                onDelete={() => handleDeleteItem(idx)}
                onOpenAddRate={() => {
                  setRateTargetIndex(idx);
                  setInlineRateValue(item.rate > 0 ? String(item.rate) : "");
                  setActiveSheet("addrate");
                }}
              />
            );
          })}
        </div>

        {/* Physical Parchi Perforated Tear Line */}
        <div className="parchi-perforation" />

        {/* ZONE 3: SHADED FINANCIAL SUMMARY ZONE */}
        <div className="bg-slate-50 border border-slate-200/90 rounded-xl p-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs text-slate-600">
            <span>{t.subtotalLabel} ({bill.items.length})</span>
            <span className="font-mono font-semibold tabular-nums">
              ₹{bill.subtotal.toLocaleString("en-IN")}
            </span>
          </div>

          <div className="flex items-center justify-between text-xs">
            <label className="inline-flex items-center gap-2 cursor-pointer select-none min-h-8">
              <input
                type="checkbox"
                checked={bill.gstEnabled}
                onChange={(e) =>
                  onUpdateBill(
                    recalculateBill({ ...bill, gstEnabled: e.target.checked })
                  )
                }
                className="w-4 h-4 rounded text-emerald-700 border-slate-300 focus:ring-emerald-600"
              />
              <span className="font-semibold text-slate-700">
                {t.gst18Label}
              </span>
            </label>
            <span className="font-mono font-semibold text-slate-600 tabular-nums">
              ₹{bill.gstAmount.toLocaleString("en-IN")}
            </span>
          </div>

          <div className="flex items-center justify-between text-xs">
            <label
              htmlFor="advance-pct-select"
              className="font-semibold text-slate-700"
            >
              {t.advanceLabel} %
            </label>
            <select
              id="advance-pct-select"
              value={bill.advancePct}
              onChange={(e) =>
                onUpdateBill(
                  recalculateBill({
                    ...bill,
                    advancePct: Number(e.target.value),
                  })
                )
              }
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-mono font-bold text-slate-900 focus:border-emerald-600 focus:outline-none"
            >
              <option value={0}>0%</option>
              <option value={25}>25%</option>
              <option value={40}>40%</option>
              <option value={50}>50%</option>
              <option value={100}>100%</option>
            </select>
          </div>

          {/* Primary Focal Point: Grand Total (32px Bold Tabular) */}
          <div className="pt-2.5 border-t border-slate-200 flex items-baseline justify-between gap-2">
            <span className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
              {t.grandTotalLabel}
            </span>
            <span className="text-[32px] leading-none font-extrabold font-mono text-slate-900 tabular-nums">
              ₹{bill.grandTotal.toLocaleString("en-IN")}
            </span>
          </div>

          {/* Advance / Balance Due Callout Box */}
          {bill.advancePct > 0 && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 flex items-center justify-between gap-2">
              <div>
                <span className="text-xs font-extrabold text-emerald-950 block">
                  {t.advanceLabel} ({bill.advancePct}%)
                </span>
                <span className="text-[11px] text-emerald-700">
                  {t.balanceDueLabel}:{" "}
                  <strong className="font-mono tabular-nums">
                    ₹{balanceLater.toLocaleString("en-IN")}
                  </strong>
                </span>
              </div>
              <span className="text-xl font-extrabold font-mono text-emerald-800 tabular-nums">
                ₹{bill.advanceAmount.toLocaleString("en-IN")}
              </span>
            </div>
          )}

          {typeof bill.paidPaise === "number" && bill.paidPaise > 0 && (
            <div className="flex items-center justify-between text-xs font-bold text-emerald-800 pt-1">
              <span>{t.balanceDueLabel}</span>
              <span className="font-mono tabular-nums">
                ₹
                {Math.round((bill.balanceDuePaise || 0) / 100).toLocaleString(
                  "en-IN"
                )}
              </span>
            </div>
          )}
        </div>

        {/* Tertiary Provenance Layer: SHA-256 Scope Seal */}
        <div className="mt-3 px-3 py-2 rounded-xl bg-slate-100/80 border border-slate-200 flex items-center justify-between text-[11px] font-mono text-slate-500 gap-2">
          <span className="truncate">
            SHA-256: <strong className="text-slate-700">{hashDisplay}</strong>
          </span>
          <span className="text-emerald-700 font-bold shrink-0">
            ✓ {t.tamperSealedLabel}
          </span>
        </div>

        {/* PHASE 1 ACTION DOCK */}
        {phase === 1 && (
          <div className="mt-4 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setActiveSheet("speakfix")}
              disabled={isApplyingFix}
              className="min-h-12 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-900 border border-slate-300 font-extrabold text-xs flex items-center justify-center gap-2 transition disabled:opacity-60"
            >
              <span>🎙️</span>
              <span>{isApplyingFix ? t.processingBtn : t.speakFixBtn}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleConfirmPhase1()}
              disabled={confirmBusy}
              className="min-h-12 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-md transition disabled:opacity-60"
            >
              <span>{confirmBusy ? t.savingBtn : t.confirmBillBtn}</span>
            </button>
          </div>
        )}

        {/* PHASE 2 ACTION DOCK */}
        {phase === 2 && (
          <div className="mt-4 pt-4 border-t border-slate-200 space-y-3">
            {/* Asymmetric Buyer-Seller Language Bridge */}
            <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="buyer-lang-picker"
                  className="text-xs font-extrabold text-blue-950"
                >
                  {bill.langSource === "saved" || langOverridden
                    ? `${bill.customerName}: ${getLanguageChipLabel(customerLang)}`
                    : `${t.customerLangTitle}: ${getShortLanguageLabel(customerLang)}`}
                </label>

                <select
                  id="buyer-lang-picker"
                  value={customerLang}
                  onChange={(e) =>
                    void applyTranslationPreview(
                      e.target.value as TargetLanguage,
                      true
                    )
                  }
                  className="bg-white border border-blue-300 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-900 focus:outline-none"
                >
                  {BUYER_LANG_OPTIONS.map((opt) => (
                    <option key={opt.code} value={opt.code}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex bg-white p-0.5 rounded-lg border border-blue-200">
                  <button
                    type="button"
                    onClick={() => setViewMode("owner")}
                    className={`px-2.5 py-1 rounded text-[11px] transition ${
                      viewMode === "owner"
                        ? "font-extrabold bg-blue-700 text-white"
                        : "font-bold text-blue-800"
                    }`}
                  >
                    {t.ownerViewTab}
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode("customer")}
                    className={`px-2.5 py-1 rounded text-[11px] transition ${
                      viewMode === "customer"
                        ? "font-extrabold bg-blue-700 text-white"
                        : "font-bold text-blue-800"
                    }`}
                  >
                    {t.customerViewTab}
                  </button>
                </div>

                <span className="text-[10px] font-mono font-semibold text-blue-800">
                  {translating ? t.translating : `🔒 ${t.digitsLocked}`}
                </span>
              </div>
            </div>

            {/* Optional 10-digit WhatsApp Input */}
            <div>
              <label
                htmlFor="wa-recipient-phone"
                className="block text-xs font-bold text-slate-700 mb-1"
              >
                {t.whatsappPhoneLabel}
              </label>
              <div className="flex items-center gap-2">
                <span className="min-h-12 px-3 rounded-xl bg-slate-100 border border-slate-300 text-xs font-mono font-bold text-slate-700 flex items-center">
                  +91
                </span>
                <input
                  id="wa-recipient-phone"
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="10-digit mobile"
                  className="flex-1 min-h-12 px-3.5 rounded-xl border border-slate-300 text-sm font-mono font-semibold text-slate-900 focus:outline-none focus:border-emerald-600"
                />
              </div>
            </div>

            {/* Primary Dispatch CTA */}
            <button
              type="button"
              onClick={handleWhatsAppShare}
              className="w-full min-h-12 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-md transition"
            >
              <span>📲</span>
              <span>{t.sendOnWhatsappBtn}</span>
            </button>

            {/* Secondary PDF & Buyer Sign-Off Actions */}
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setActiveSheet("pdf")}
                className="min-h-12 px-3 rounded-xl bg-white hover:bg-slate-50 text-slate-900 border border-slate-300 font-extrabold text-xs flex items-center justify-center gap-1.5"
              >
                <span>📄</span>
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
                className="min-h-12 px-3 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-900 border border-blue-200 font-extrabold text-xs flex items-center justify-center gap-1.5"
              >
                <span>🔐</span>
                <span>{t.buyerSignOffBtn}</span>
              </Link>
            </div>
          </div>
        )}
      </article>

      {/* Collapsible Noisy Site / Wispr Flow Dictation Fallback */}
      <details className="bg-white rounded-2xl border border-slate-200 p-4">
        <summary className="text-xs font-extrabold text-slate-700 cursor-pointer select-none flex items-center justify-between">
          <span>⌨️ {t.wisprDrawerTitle}</span>
          <span className="text-[11px] font-medium text-slate-400">+</span>
        </summary>
        <div className="mt-3 space-y-2.5">
          <textarea
            rows={2}
            value={wisprText}
            onChange={(e) => setWisprText(e.target.value)}
            placeholder="Dictate via Wispr Flow or type: e.g. 'Patil sir 4 coil Finolex wire, 2 peti Anchor switches...'"
            className="w-full p-3 rounded-xl border border-slate-300 text-xs font-medium text-slate-900 focus:outline-none focus:border-emerald-600"
          />
          <button
            type="button"
            disabled={wisprBusy || !wisprText.trim()}
            onClick={async () => {
              if (!wisprText.trim()) return;
              setWisprBusy(true);
              try {
                await onParseWisprTranscript?.(wisprText.trim());
                setWisprText("");
              } finally {
                setWisprBusy(false);
              }
            }}
            className="w-full min-h-12 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs disabled:opacity-50"
          >
            {wisprBusy ? "Parsing..." : "Parse Transcript Deterministically"}
          </button>
        </div>
      </details>

      {/* UNIFIED BOTTOM SHEETS FOR VERIFICATION CARD */}

      {/* 1. Speak Fix Bottom Sheet */}
      <BottomSheet
        isOpen={activeSheet === "speakfix"}
        onClose={() => {
          speakFixVoice.cancel();
          setActiveSheet(null);
        }}
        title="🎙️ Speak Fix (Single-Line Edit)"
        subtitle="Speak naturally or tap an example fix — supports 10-second Undo"
      >
        <div className="space-y-3.5">
          <button
            type="button"
            disabled={speakFixVoice.isProcessing}
            onClick={handleSpeakFixMic}
            className={`min-h-12 w-full rounded-xl font-extrabold text-xs flex items-center justify-center gap-2 transition disabled:opacity-60 ${
              speakFixVoice.isListening
                ? "bg-rose-600 text-white animate-pulse"
                : "bg-emerald-700 hover:bg-emerald-800 text-white shadow-sm"
            }`}
          >
            <Mic className="h-4 w-4" />
            {speakFixVoice.isProcessing
              ? "Transcribing correction..."
              : speakFixVoice.isListening
                ? "Listening... Tap to Apply Fix"
                : "Tap to Speak Correction"}
          </button>

          {(speakFixVoice.isListening || speakFixVoice.liveTranscript) && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
              {speakFixVoice.liveTranscript || "Listening for fix... speak now"}
            </div>
          )}

          {speakFixVoice.error && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
              {speakFixVoice.error}
            </div>
          )}

          <form onSubmit={handleManualFixSubmit} className="flex gap-2">
            <input
              type="text"
              value={fixText}
              onChange={(e) => setFixText(e.target.value)}
              placeholder='e.g. "Labour 14,000 nahi 15,000 kar do"'
              className="min-h-12 flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              disabled={!fixText.trim()}
              className="min-h-12 rounded-xl bg-slate-900 px-4 text-xs font-bold text-white disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>

          <div className="space-y-2 pt-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
              Quick Spoken Fix Examples
            </span>
            <button
              type="button"
              onClick={() =>
                void triggerFixWithUndo("Labour 14,000 nahi 15,000 kar do")
              }
              className="w-full min-h-12 p-3 rounded-xl bg-slate-50 hover:bg-emerald-50 border border-slate-200 hover:border-emerald-500 text-left text-xs font-extrabold text-slate-900"
            >
              &ldquo;Labour 14,000 nahi 15,000 kar do&rdquo;
            </button>
            <button
              type="button"
              onClick={() => void triggerFixWithUndo("18 percent GST lagao")}
              className="w-full min-h-12 p-3 rounded-xl bg-slate-50 hover:bg-emerald-50 border border-slate-200 hover:border-emerald-500 text-left text-xs font-extrabold text-slate-900"
            >
              &ldquo;18 percent GST lagao&rdquo; → Adds deterministic 18% GST
            </button>
          </div>
        </div>
      </BottomSheet>

      {/* 2. + Add Rate Bottom Sheet */}
      <BottomSheet
        isOpen={activeSheet === "addrate" && rateTargetIndex !== null}
        onClose={() => {
          setActiveSheet(null);
          setRateTargetIndex(null);
        }}
        title={`+ Add Rate · ${
          rateTargetIndex !== null
            ? bill.items[rateTargetIndex]?.name || "Item"
            : "Item"
        }`}
        subtitle={
          rateTargetIndex !== null && bill.items[rateTargetIndex]
            ? `Quantity: ${bill.items[rateTargetIndex].qty} ${bill.items[rateTargetIndex].unit}. Saved to SQLite Rate Memory on Confirm.`
            : undefined
        }
      >
        <form onSubmit={handleCommitInlineRate} className="space-y-4">
          <input
            type="number"
            min={1}
            step="any"
            required
            autoFocus
            value={inlineRateValue}
            onChange={(e) => setInlineRateValue(e.target.value)}
            placeholder="1450"
            className="w-full min-h-12 px-4 rounded-xl border-2 border-amber-400 font-mono text-xl font-extrabold text-slate-900 focus:outline-none focus:border-emerald-600"
          />
          <button
            type="submit"
            className="w-full min-h-12 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-sm shadow"
          >
            Save Rate &amp; Update Total
          </button>
        </form>
      </BottomSheet>

      {/* 3. Duplicate Customer Disambiguation Sheet */}
      <BottomSheet
        isOpen={activeSheet === "disambiguate"}
        onClose={() => setActiveSheet(null)}
        title="👥 Select Customer Account"
        subtitle={`${customerMatches.length} matching records found in SQLite:`}
      >
        <div className="space-y-2.5">
          {customerMatches.map((cust, i) => {
            const isSelected =
              cust.name.toLowerCase() === bill.customerName.toLowerCase();
            return (
              <button
                key={cust.id}
                type="button"
                onClick={() => {
                  onUpdateBill({
                    ...bill,
                    customerId: cust.id,
                    customerName: cust.name,
                    customerLang: cust.preferredLang,
                    langSource: cust.preferredLangExplicit
                      ? "saved"
                      : bill.langSource,
                  });
                  if (cust.phone) setCustomerPhone(cust.phone);
                  setActiveSheet(null);
                }}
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

      {/* 4. Bilingual PDF + UPI QR Preview Sheet */}
      {(() => {
        const pdfLabels = getBilingualBillLabels(customerLang);
        const isDual = customerLang !== "en";
        const docNative =
          bill.docType === "Estimate"
            ? pdfLabels.estimateNative
            : pdfLabels.invoiceNative;

        return (
          <BottomSheet
            isOpen={activeSheet === "pdf"}
            onClose={() => setActiveSheet(null)}
            title="📄 Bilingual Parchi PDF Preview"
          >
            <div className="space-y-4">
              <div className="border-2 border-slate-300 rounded-2xl p-4 bg-white space-y-3">
                <div className="flex justify-between items-start border-b border-slate-200 pb-2 gap-2">
                  <div>
                    <div className="text-sm font-extrabold text-slate-900">
                      {profile.businessName.toUpperCase()}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      {profile.city || "Shirpur"} · UPI: {profile.upiId}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="px-2 py-0.5 rounded bg-slate-900 text-white text-[10px] font-mono font-bold block">
                      {bill.docType.toUpperCase()} v{bill.version}
                    </span>
                    {isDual && docNative && (
                      <span className="text-[10px] font-bold text-emerald-700 block mt-0.5">
                        {docNative}
                      </span>
                    )}
                  </div>
                </div>

                <div className="text-xs">
                  <strong>
                    To{isDual && pdfLabels.customerNative ? ` (${pdfLabels.customerNative})` : ""}:
                  </strong>{" "}
                  {bill.customerName} (
                  {isDual ? `EN + ${pdfLabels.languageName}` : "English"})
                </div>

                {isDual && (
                  <div className="flex justify-between text-[10px] font-bold text-slate-500 bg-slate-50 px-2 py-1 rounded">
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
                            {isDual ? it.translatedName || it.name : it.name} (
                            {it.qty} {unitDisplay})
                          </span>
                          {showDualRow && (
                            <span className="text-[10px] text-slate-500 block">
                              {it.name}
                            </span>
                          )}
                        </div>
                        <span className="font-mono font-bold tabular-nums shrink-0">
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
                    <div className="text-[11px] text-slate-600">
                      Subtotal
                      {isDual && pdfLabels.subtotalNative
                        ? ` (${pdfLabels.subtotalNative})`
                        : ""}
                      :{" "}
                      <span className="font-mono font-semibold">
                        ₹{bill.subtotal.toLocaleString("en-IN")}
                      </span>
                    </div>
                    <div className="text-xs font-extrabold text-slate-900 mt-0.5">
                      Grand Total
                      {isDual && pdfLabels.grandTotalNative
                        ? ` (${pdfLabels.grandTotalNative})`
                        : ""}
                      :{" "}
                      <span className="font-mono">
                        ₹{bill.grandTotal.toLocaleString("en-IN")}
                      </span>
                    </div>
                    {bill.advancePct > 0 && (
                      <div className="text-xs text-emerald-800 font-bold">
                        Advance Due
                        {isDual && pdfLabels.advanceNative
                          ? ` (${pdfLabels.advanceNative})`
                          : ""}
                        : ₹{bill.advanceAmount.toLocaleString("en-IN")}
                      </div>
                    )}
                    <div className="text-[10px] font-mono text-slate-400 mt-1 inline-flex items-center gap-1">
                      <ShieldCheck className="h-3 w-3 text-emerald-600" />
                      SHA-256: {hashDisplay}
                    </div>
                  </div>

                  {qrUrl && (
                    <div className="p-1.5 border border-slate-900 rounded-lg shrink-0">
                      <img
                        src={qrUrl}
                        alt={`UPI QR for ${profile.upiId}`}
                        className="h-16 w-16"
                      />
                    </div>
                  )}
                </div>

                <div className="text-[10px] text-slate-400 border-t border-slate-100 pt-2 space-y-0.5">
                  <p>
                    {bill.docType === "Estimate"
                      ? "Note: Estimate valid for 7 days. Material rates subject to market change. Made by voice on BoliBill."
                      : "Made by voice in 15 sec on BoliBill."}
                  </p>
                  {bill.docType === "Estimate" &&
                    isDual &&
                    pdfLabels.estimateValidityNative && (
                      <p className="text-amber-800/80 font-medium">
                        {pdfLabels.estimateValidityNative}
                      </p>
                    )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => void handleDownloadPdf()}
                disabled={pdfBusy}
                className="min-h-12 w-full rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-md disabled:opacity-60"
              >
                <FileDown className="h-4 w-4" />
                {pdfBusy
                  ? "Generating PDF..."
                  : isDual
                    ? `Download Bilingual PDF (EN + ${pdfLabels.lang.toUpperCase()})`
                    : "Download English PDF"}
              </button>
            </div>
          </BottomSheet>
        );
      })()}
    </div>
  );
}
