"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { AlertTriangle, Plus } from "lucide-react";
import type {
  Bill,
  BillItem,
  BusinessProfile,
  CustomerRecord,
  TargetLanguage,
} from "@/lib/types";
import {
  buildVerificationSealData,
  buildWhatsAppShareUrl,
  downloadBillPdf,
  resolvePdfLanguagePair,
} from "@/lib/exportHelpers";
import { getUiStrings } from "@/lib/i18n";
import { HIGH_VALUE_THRESHOLD } from "@/lib/paise";
import { translateBillViaApi } from "@/lib/translateBridge";
import { recalculateBill } from "@/lib/voiceParser";
import WisprFallbackDrawer from "@/components/ui/WisprFallbackDrawer";
import LineItemRow from "./LineItemRow";
import VerificationPhase2Dock from "./VerificationPhase2Dock";
import {
  AddRateSheet,
  BilingualPdfPreviewSheet,
  DisambiguateSheet,
  SpeakFixSheet,
} from "./VerificationSheets";

export interface VerificationCardProps {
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

function createSafeItemId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `item_${crypto.randomUUID()}`;
  }
  return `item_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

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
  const advanceSelectId = useId();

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

  // Active BottomSheet state
  const [activeSheet, setActiveSheet] = useState<
    "speakfix" | "addrate" | "disambiguate" | "pdf" | null
  >(null);
  const [rateTargetId, setRateTargetId] = useState<string | null>(null);
  const [inlineRateValue, setInlineRateValue] = useState("");

  // Dispatch & PDF state
  const [customerPhone, setCustomerPhone] = useState("");
  const [pdfBusy, setPdfBusy] = useState(false);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Monotonic sequence guards for async translations
  const translateSeqRef = useRef(0);
  const latestItemsRef = useRef<BillItem[]>(bill.items);

  useEffect(() => {
    latestItemsRef.current = bill.items;
  }, [bill.items]);

  // Reset phase to 1 ONLY when loading another unconfirmed bill ID
  useEffect(() => {
    translateSeqRef.current += 1;
    setTranslating(false);
    if (phaseOverride && phaseOverride.billId === bill.id) {
      return;
    }
    setPhase(1);
    setViewMode("owner");
    setActiveSheet(null);
    setRateTargetId(null);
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

  // Stable key over translatable text fields only so qty/rate/GST edits never re-fetch
  const ownerTranslatableKey = useMemo(
    () =>
      bill.items
        .map((it) => `${it.id}\u0000${it.name}\u0000${it.unit}`)
        .join("\u0001"),
    [bill.items]
  );

  // Debounced owner-view translation when contractor language !== "en"
  useEffect(() => {
    let active = true;
    if (ownerLang === "en" || !ownerTranslatableKey) {
      setOwnerTranslatedMap({});
      return;
    }

    const timer = window.setTimeout(() => {
      translateBillViaApi({
        items: latestItemsRef.current,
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
    }, 350);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [ownerLang, bill.language, ownerTranslatableKey]);

  const handleItemChange = (itemId: string, updatedItem: BillItem) => {
    const nextItems = bill.items.map((it) =>
      it.id === itemId ? updatedItem : it
    );
    onUpdateBill(recalculateBill({ ...bill, items: nextItems }));
  };

  const handleDeleteItem = (itemId: string) => {
    if (bill.items.length <= 1) {
      onNotifyToast?.("A bill must have at least 1 line item.");
      return;
    }
    const nextItems = bill.items.filter((it) => it.id !== itemId);
    if (rateTargetId === itemId) {
      setRateTargetId(null);
      if (activeSheet === "addrate") setActiveSheet(null);
    }
    onUpdateBill(recalculateBill({ ...bill, items: nextItems }));
  };

  const handleAddRow = () => {
    const newItem: BillItem = {
      id: createSafeItemId(),
      name: "Extra Item",
      qty: 1,
      unit: "unit",
      rate: 0,
      subtotal: 0,
      rateSource: "tbd",
      needsReview: true,
      warning: "Rate TBD",
    };
    onUpdateBill(recalculateBill({ ...bill, items: [...bill.items, newItem] }));
    setRateTargetId(newItem.id);
    setInlineRateValue("");
  };

  const triggerFixWithUndo = async (spokenFix: string) => {
    setActiveSheet(null);
    await onApplyVoiceFix(spokenFix);
  };

  const rateTargetItem = useMemo(
    () =>
      rateTargetId
        ? bill.items.find((it) => it.id === rateTargetId) || null
        : null,
    [bill.items, rateTargetId]
  );

  const handleCommitInlineRate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!rateTargetItem) return;
    const rate = Math.max(0, Number(inlineRateValue));
    if (!Number.isFinite(rate) || rate <= 0) return;

    const snapshot = bill;
    const updatedItem: BillItem = {
      ...rateTargetItem,
      rate,
      ratePaise: Math.round(rate * 100),
      subtotal: Math.round(rateTargetItem.qty * rate),
      subtotalPaise: Math.round(rateTargetItem.qty * rate * 100),
      rateSource: "spoken",
      needsReview: false,
      warning: undefined,
    };
    handleItemChange(rateTargetItem.id, updatedItem);
    setActiveSheet(null);
    setRateTargetId(null);
    setInlineRateValue("");
    onTriggerUndoToast?.(
      `Saved ${rateTargetItem.name} at ₹${rate.toLocaleString("en-IN")}`,
      snapshot
    );
  };

  const applyTranslationPreview = async (
    lang: TargetLanguage,
    isManualOverride: boolean,
    sourceBill?: Bill
  ) => {
    const reqSeq = ++translateSeqRef.current;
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
      if (reqSeq !== translateSeqRef.current) return;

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
      if (reqSeq === translateSeqRef.current) {
        setTranslating(false);
      }
    }
  };

  const handleConfirmPhase1 = async () => {
    setConfirmBusy(true);
    try {
      let currentBill = bill;
      if (onConfirmAndPersist) {
        const persisted = await onConfirmAndPersist(bill, langOverridden);
        if (persisted === null) return;
        if (persisted) currentBill = persisted;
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
    const digits = customerPhone.replace(/\D/g, "");
    onNotifyToast?.(
      digits.length === 10
        ? `Opened WhatsApp for +91 ${digits}`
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
  const isHighValue =
    bill.highValueWarning || bill.grandTotal > HIGH_VALUE_THRESHOLD;
  const balanceLater = Math.max(0, bill.grandTotal - bill.advanceAmount);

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
    statusClass = "bg-amber-50 text-amber-900 border-amber-300";
  }

  return (
    <div className="space-y-4 min-w-0 w-full">
      <article className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 relative overflow-hidden">
        {/* Step Pill Header + Semantic Status Pill */}
        <div className="flex items-center justify-between gap-2 pb-3 mb-4 border-b border-slate-100">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              aria-current={phase === 1 ? "step" : undefined}
              onClick={() => {
                setPhase(1);
                setViewMode("owner");
                onPhaseChange?.(1, bill);
              }}
              className={`min-h-11 px-3 py-1.5 rounded-xl text-[11px] font-extrabold transition ${
                phase === 1
                  ? "bg-emerald-700 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              {t.step1Title}
            </button>
            <span aria-hidden="true" className="text-slate-500 text-xs">
              →
            </span>
            <button
              type="button"
              aria-current={phase === 2 ? "step" : undefined}
              onClick={() => void handleConfirmPhase1()}
              className={`min-h-11 px-3 py-1.5 rounded-xl text-[11px] font-extrabold transition ${
                phase === 2
                  ? "bg-emerald-700 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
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
                  aria-label={t.customerLabel}
                  className="min-h-11 text-base font-extrabold text-slate-900 bg-transparent border-b border-transparent focus:border-emerald-600 focus:outline-none max-w-[180px] truncate"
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
                  className="min-h-11 px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 text-xs font-bold shrink-0 transition"
                >
                  {customerMatches.length} {t.matchesLabel} ▾
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 mt-0.5 flex-wrap">
              <p className="text-xs text-slate-600 font-medium">
                {bill.notes || `${bill.items.length}-item ${bill.docType}`} · #
                {bill.billNumber}
              </p>
              <button
                type="button"
                onClick={onNewBill}
                className="min-h-11 px-2 inline-flex items-center text-xs font-bold text-emerald-800 hover:underline rounded-lg"
              >
                {t.newBillBtn}
              </button>
            </div>
          </div>

          <div
            role="group"
            aria-label="Document type"
            className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200 shrink-0"
          >
            {(["Estimate", "Invoice"] as const).map((dt) => (
              <button
                key={dt}
                type="button"
                aria-pressed={bill.docType === dt}
                onClick={() =>
                  onUpdateBill(recalculateBill({ ...bill, docType: dt }))
                }
                className={`min-h-11 px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold transition ${
                  bill.docType === dt
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-700 font-bold hover:text-slate-900"
                }`}
              >
                {dt === "Estimate" ? t.estimateLabel : t.invoiceLabel}
              </button>
            ))}
          </div>
        </div>

        {/* ZONE 2: ITEMIZED LEDGER ZONE */}
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
            {t.itemsLabel} ({bill.items.length})
          </span>
          {phase === 1 && (
            <button
              type="button"
              onClick={handleAddRow}
              className="min-h-11 inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-50 transition"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.addRowBtn}</span>
            </button>
          )}
        </div>

        <div className="divide-y divide-slate-100 border-t border-slate-100">
          {bill.items.map((item) => {
            const matchedCorrection =
              appliedCorrections.find((c) =>
                c.toLowerCase().includes(item.name.toLowerCase())
              ) || null;
            const ownerTr =
              viewMode === "owner" && ownerLang !== "en"
                ? ownerTranslatedMap[item.id]
                : undefined;

            return (
              <LineItemRow
                key={item.id}
                item={item}
                ownerLang={ownerLang}
                translatedOwner={ownerTr}
                viewMode={phase === 2 ? viewMode : "owner"}
                isHighlighted={lastModifiedItemId === item.id}
                correctionBadge={matchedCorrection}
                isRevisedAddition={
                  bill.version > 1 && item.id.startsWith("rev_")
                }
                revisionNumber={bill.version}
                canDelete={bill.items.length > 1}
                onChange={(updated) => handleItemChange(item.id, updated)}
                onDelete={() => handleDeleteItem(item.id)}
                onOpenAddRate={() => {
                  setRateTargetId(item.id);
                  setInlineRateValue(item.rate > 0 ? String(item.rate) : "");
                  setActiveSheet("addrate");
                }}
              />
            );
          })}
        </div>

        {isHighValue && (
          <div
            role="alert"
            className="mt-3 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-bold text-amber-950"
          >
            <AlertTriangle
              className="h-4 w-4 shrink-0 text-amber-700 mt-0.5"
              aria-hidden="true"
            />
            <span>{t.highValueWarningText}</span>
          </div>
        )}

        {/* Physical Parchi Perforated Tear Line */}
        <div className="parchi-perforation" aria-hidden="true" />

        {/* ZONE 3: SHADED FINANCIAL SUMMARY ZONE */}
        <div className="bg-slate-50 border border-slate-200/90 rounded-xl p-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs text-slate-700">
            <span>
              {t.subtotalLabel} ({bill.items.length})
            </span>
            <span className="font-mono font-semibold tabular-nums">
              ₹{bill.subtotal.toLocaleString("en-IN")}
            </span>
          </div>

          <div className="flex items-center justify-between text-xs">
            <label className="inline-flex items-center gap-2 cursor-pointer select-none min-h-11">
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
              <span className="font-semibold text-slate-800">
                {t.gst18Label}
              </span>
            </label>
            <span className="font-mono font-semibold text-slate-700 tabular-nums">
              ₹{bill.gstAmount.toLocaleString("en-IN")}
            </span>
          </div>

          <div className="flex items-center justify-between text-xs">
            <label
              htmlFor={advanceSelectId}
              className="font-semibold text-slate-800"
            >
              {t.advanceLabel} %
            </label>
            <select
              id={advanceSelectId}
              value={bill.advancePct}
              onChange={(e) =>
                onUpdateBill(
                  recalculateBill({
                    ...bill,
                    advancePct: Number(e.target.value),
                  })
                )
              }
              className="min-h-11 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-mono font-bold text-slate-900 focus:border-emerald-600 focus:outline-none"
            >
              <option value={0}>0%</option>
              <option value={25}>25%</option>
              <option value={40}>40%</option>
              <option value={50}>50%</option>
              <option value={100}>100%</option>
            </select>
          </div>

          <div className="pt-2.5 border-t border-slate-200 flex items-baseline justify-between gap-2">
            <span className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
              {t.grandTotalLabel}
            </span>
            <span className="text-[32px] leading-none font-extrabold font-mono text-slate-900 tabular-nums">
              ₹{bill.grandTotal.toLocaleString("en-IN")}
            </span>
          </div>

          {bill.advancePct > 0 && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 flex items-center justify-between gap-2">
              <div>
                <span className="text-xs font-extrabold text-emerald-950 block">
                  {t.advanceLabel} ({bill.advancePct}%)
                </span>
                <span className="text-xs text-emerald-800">
                  {t.balanceDueLabel}:{" "}
                  <strong className="font-mono tabular-nums">
                    ₹{balanceLater.toLocaleString("en-IN")}
                  </strong>
                </span>
              </div>
              <span className="text-xl font-extrabold font-mono text-emerald-900 tabular-nums">
                ₹{bill.advanceAmount.toLocaleString("en-IN")}
              </span>
            </div>
          )}

          {typeof bill.paidPaise === "number" && bill.paidPaise > 0 && (
            <div className="flex items-center justify-between text-xs font-bold text-emerald-900 pt-1">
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
        <div className="mt-3 px-3 py-2 rounded-xl bg-slate-100/80 border border-slate-200 flex items-center justify-between text-[11px] font-mono text-slate-700 gap-2">
          <span className="truncate">
            SHA-256: <strong className="text-slate-900">{hashDisplay}</strong>
          </span>
          <span className="text-emerald-800 font-bold shrink-0">
            <span aria-hidden="true">✓ </span>
            {t.tamperSealedLabel}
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
              <span aria-hidden="true">🎙️</span>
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
          <VerificationPhase2Dock
            bill={bill}
            ownerLang={ownerLang}
            customerLang={customerLang}
            langOverridden={langOverridden}
            viewMode={viewMode}
            translating={translating}
            customerPhone={customerPhone}
            onChangeBuyerLang={(lang) =>
              void applyTranslationPreview(lang, true)
            }
            onChangeViewMode={setViewMode}
            onChangeCustomerPhone={setCustomerPhone}
            onWhatsAppShare={handleWhatsAppShare}
            onOpenPdfPreview={() => setActiveSheet("pdf")}
          />
        )}
      </article>

      {/* Collapsible Noisy Site / Wispr Flow Dictation Fallback */}
      {onParseWisprTranscript && (
        <WisprFallbackDrawer
          ownerLang={ownerLang}
          onSubmitTranscript={(txt) => onParseWisprTranscript(txt)}
          submitLabel={t.wisprApplyBtn}
        />
      )}

      {/* UNIFIED BOTTOM SHEETS */}
      <SpeakFixSheet
        isOpen={activeSheet === "speakfix"}
        ownerLang={ownerLang}
        billLanguage={bill.language}
        voiceEngine={voiceEngine}
        onClose={() => setActiveSheet(null)}
        onApplyFix={triggerFixWithUndo}
      />

      <AddRateSheet
        isOpen={activeSheet === "addrate"}
        ownerLang={ownerLang}
        targetItem={rateTargetItem}
        rateValue={inlineRateValue}
        onChangeRateValue={setInlineRateValue}
        onClose={() => {
          setActiveSheet(null);
          setRateTargetId(null);
        }}
        onCommitRate={handleCommitInlineRate}
      />

      <DisambiguateSheet
        isOpen={activeSheet === "disambiguate"}
        ownerLang={ownerLang}
        currentCustomerName={bill.customerName}
        customerMatches={customerMatches}
        onClose={() => setActiveSheet(null)}
        onSelectCustomer={(cust) => {
          onUpdateBill({
            ...bill,
            customerId: cust.id,
            customerName: cust.name,
            customerLang: cust.preferredLang,
            langSource: cust.preferredLangExplicit ? "saved" : bill.langSource,
          });
          if (cust.phone) setCustomerPhone(cust.phone);
          setActiveSheet(null);
        }}
      />

      <BilingualPdfPreviewSheet
        isOpen={activeSheet === "pdf"}
        bill={bill}
        profile={profile}
        ownerLang={ownerLang}
        customerLang={customerLang}
        hashDisplay={hashDisplay}
        pdfBusy={pdfBusy}
        onClose={() => setActiveSheet(null)}
        onDownloadPdf={handleDownloadPdf}
      />
    </div>
  );
}
