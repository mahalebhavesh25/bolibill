"use client";

import React, { useState, useEffect, useRef } from "react";
import QRCode from "qrcode";
import {
  Volume2,
  VolumeX,
  RotateCcw,
  Mic,
  FileDown,
  MessageCircle,
  AlertTriangle,
  CheckCircle2,
  Plus,
  Trash2,
  QrCode,
  ArrowLeft,
  Send,
} from "lucide-react";
import type { Bill, BillItem, BusinessProfile } from "@/lib/types";
import { recalculateBill } from "@/lib/voiceParser";
import {
  buildUpiLink,
  buildWhatsAppShareUrl,
  downloadBillPdf,
} from "@/lib/exportHelpers";

interface VerificationCardProps {
  bill: Bill;
  profile: BusinessProfile;
  readbackText: string;
  appliedCorrections: string[];
  statusToast?: string | null;
  isApplyingFix?: boolean;
  isMuted: boolean;
  isSpeaking: boolean;
  onToggleMute: () => void;
  onReplayReadback: () => void;
  onUpdateBill: (updated: Bill) => void;
  onApplyVoiceFix: (fixTranscript: string) => void | Promise<void>;
  onNewBill: () => void;
}

interface SpeechRecSimple {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult:
    | ((e: {
        results: {
          length: number;
          [k: number]: {
            isFinal: boolean;
            [k: number]: { transcript: string };
          };
        };
      }) => void)
    | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export default function VerificationCard({
  bill,
  profile,
  readbackText,
  appliedCorrections,
  statusToast,
  isApplyingFix = false,
  isMuted,
  isSpeaking,
  onToggleMute,
  onReplayReadback,
  onUpdateBill,
  onApplyVoiceFix,
  onNewBill,
}: VerificationCardProps) {
  const [showFixInput, setShowFixInput] = useState(false);
  const [fixText, setFixText] = useState("");
  const [liveFixText, setLiveFixText] = useState("");
  const [fixNotice, setFixNotice] = useState<string | null>(null);
  const [isRecordingFix, setIsRecordingFix] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [qrUrl, setQrUrl] = useState<string>("");
  const [pdfBusy, setPdfBusy] = useState(false);
  const [customerPhone, setCustomerPhone] = useState("");
  const fixRecRef = useRef<SpeechRecSimple | null>(null);
  const fixFinalRef = useRef("");
  const fixInterimRef = useRef("");
  const fixCommittedRef = useRef(false);
  const fixErroredRef = useRef(false);
  const fixHasSpokenRef = useRef(false);
  const fixSilenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fixSafetyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearFixTimers = () => {
    if (fixSilenceTimerRef.current) {
      clearTimeout(fixSilenceTimerRef.current);
      fixSilenceTimerRef.current = null;
    }
    if (fixSafetyTimerRef.current) {
      clearTimeout(fixSafetyTimerRef.current);
      fixSafetyTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearFixTimers();
      fixRecRef.current?.stop();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const upi = buildUpiLink(bill, profile);
    QRCode.toDataURL(upi, { width: 180, margin: 1 })
      .then((url) => {
        if (!cancelled) setQrUrl(url);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [bill, profile]);

  const handleItemChange = (
    id: string,
    field: keyof BillItem,
    value: string | number
  ) => {
    const nextItems = bill.items.map((item) => {
      if (item.id !== id) return item;
      if (field === "name" || field === "unit") {
        return { ...item, [field]: String(value) };
      }
      const num = Number(value);
      return {
        ...item,
        [field]: Number.isFinite(num) && num >= 0 ? num : 0,
      };
    });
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
      needsReview: true,
      warning: "Rate missing — tap to enter ₹",
    };
    onUpdateBill(recalculateBill({ ...bill, items: [...bill.items, newItem] }));
  };

  const handleRemoveRow = (id: string) => {
    if (bill.items.length <= 1) return;
    onUpdateBill(
      recalculateBill({
        ...bill,
        items: bill.items.filter((it) => it.id !== id),
      })
    );
  };

  const handleSpeakFixButton = () => {
    if (isRecordingFix) {
      clearFixTimers();
      fixRecRef.current?.stop();
      setIsRecordingFix(false);
      return;
    }

    clearFixTimers();
    setFixNotice(null);
    setLiveFixText("");
    fixFinalRef.current = "";
    fixInterimRef.current = "";
    fixCommittedRef.current = false;
    fixErroredRef.current = false;
    fixHasSpokenRef.current = false;

    const SpeechRecCtor =
      (
        window as unknown as {
          SpeechRecognition?: new () => SpeechRecSimple;
          webkitSpeechRecognition?: new () => SpeechRecSimple;
        }
      ).SpeechRecognition ||
      (
        window as unknown as {
          webkitSpeechRecognition?: new () => SpeechRecSimple;
        }
      ).webkitSpeechRecognition;

    if (!SpeechRecCtor) {
      setFixNotice("Mic SpeechRecognition unavailable — type or dictate your fix below.");
      setShowFixInput(true);
      return;
    }

    try {
      const rec = new SpeechRecCtor();
      rec.lang = bill.language;
      rec.continuous = true;
      rec.interimResults = true;

      rec.onresult = (e) => {
        let finalText = "";
        let interimText = "";
        for (let i = 0; i < e.results.length; i++) {
          const r = e.results[i];
          const text = r?.[0]?.transcript || "";
          if (r?.isFinal) {
            finalText += text + " ";
          } else {
            interimText += text + " ";
          }
        }
        fixFinalRef.current = finalText.trim();
        fixInterimRef.current = interimText.trim();
        const combined = `${fixFinalRef.current} ${fixInterimRef.current}`.trim();
        setLiveFixText(combined);

        if (combined) {
          if (!fixHasSpokenRef.current) {
            fixHasSpokenRef.current = true;
            if (fixSafetyTimerRef.current) {
              clearTimeout(fixSafetyTimerRef.current);
              fixSafetyTimerRef.current = null;
            }
          }
          if (fixSilenceTimerRef.current) {
            clearTimeout(fixSilenceTimerRef.current);
          }
          fixSilenceTimerRef.current = setTimeout(() => {
            rec.stop();
          }, 3500);
        }
      };

      rec.onerror = (e) => {
        clearFixTimers();
        fixErroredRef.current = true;
        setIsRecordingFix(false);
        setShowFixInput(true);
        setFixNotice(
          e?.error === "no-speech"
            ? "Kuch sunai nahi diya — phir bolein ya neeche type karein."
            : `Mic issue (${e?.error || "blocked"}) — type or dictate your fix below.`
        );
      };

      rec.onend = () => {
        clearFixTimers();
        setIsRecordingFix(false);
        const spoken = `${fixFinalRef.current} ${fixInterimRef.current}`.trim();
        if (spoken && !fixCommittedRef.current) {
          fixCommittedRef.current = true;
          setLiveFixText("");
          setFixNotice(`Heard: "${spoken}"`);
          void onApplyVoiceFix(spoken);
        } else if (!spoken && !fixErroredRef.current) {
          setShowFixInput(true);
          setFixNotice("No speech captured — speak closer to mic or type your fix below.");
        }
      };

      fixRecRef.current = rec;
      setIsRecordingFix(true);
      setShowFixInput(true);
      rec.start();
      fixSafetyTimerRef.current = setTimeout(() => {
        if (!fixHasSpokenRef.current) {
          rec.stop();
        }
      }, 12000);
    } catch {
      clearFixTimers();
      setIsRecordingFix(false);
      setShowFixInput(true);
      setFixNotice("Could not start mic — type your fix below.");
    }
  };

  const handleManualFixSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fixText.trim()) return;
    setFixNotice(null);
    void onApplyVoiceFix(fixText.trim());
    setFixText("");
    setShowFixInput(false);
  };

  const handleDownloadPdf = async () => {
    setPdfBusy(true);
    try {
      await downloadBillPdf(bill, profile);
    } finally {
      setPdfBusy(false);
    }
  };

  const handleWhatsAppShare = () => {
    const url = buildWhatsAppShareUrl(bill, profile, customerPhone);
    window.open(url, "_blank", "noopener,noreferrer");
  };

  return (
    <div className="space-y-3.5">
      {/* Top Bar Back + Readback Banner */}
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={onNewBill}
          className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 border border-slate-200 hover:bg-slate-50"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          New Voice Bill
        </button>

        <div className="flex items-center gap-1.5">
          {bill.revisionLabel && (
            <span className="rounded-full bg-amber-100 border border-amber-300 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
              {bill.revisionLabel}
            </span>
          )}
          <span className="rounded-full bg-slate-200/80 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
            #{bill.billNumber}
          </span>
        </div>
      </div>

      {/* 5-Second Spoken Readback Control Bar */}
      <div className="rounded-2xl bg-emerald-950 text-white p-3.5 shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Volume2
              className={`h-5 w-5 shrink-0 mt-0.5 text-emerald-400 ${
                isSpeaking ? "animate-pulse" : ""
              }`}
            />
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                5-Second Voice Check
              </p>
              <p className="mt-0.5 text-xs leading-relaxed text-emerald-50/95">
                {readbackText}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={onReplayReadback}
              title="Replay voice readback"
              aria-label="Replay voice readback"
              className="rounded-lg bg-emerald-800/80 p-2 text-emerald-100 hover:bg-emerald-700"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onToggleMute}
              title={isMuted ? "Unmute readback" : "Mute readback"}
              aria-label={isMuted ? "Unmute readback" : "Mute readback"}
              className="rounded-lg bg-emerald-800/80 p-2 text-emerald-100 hover:bg-emerald-700"
            >
              {isMuted ? (
                <VolumeX className="h-4 w-4 text-rose-300" />
              ) : (
                <Volume2 className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Status Toast after Speak Fix / AI Parse */}
      {statusToast && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl bg-emerald-600 text-white px-3.5 py-2.5 text-xs font-semibold shadow-sm"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-100" />
          <span>{statusToast}</span>
        </div>
      )}

      {/* Applied Self-Corrections Pill */}
      {appliedCorrections.length > 0 && (
        <div className="flex items-center gap-2 rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2 text-xs font-medium text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>
            Self-corrected automatically:{" "}
            <strong>{appliedCorrections.join(" • ")}</strong>
          </span>
        </div>
      )}

      {/* High Value Warning (> ₹5,00,000) */}
      {bill.highValueWarning && (
        <div className="flex items-start gap-2 rounded-xl bg-yellow-50 border border-yellow-300 px-3.5 py-2.5 text-xs font-semibold text-yellow-900">
          <AlertTriangle className="h-4 w-4 shrink-0 text-yellow-600 mt-0.5" />
          <span>
            High-value bill above ₹5,00,000! Please verify every item rate
            carefully before sending.
          </span>
        </div>
      )}

      {/* Main Confirmation Card */}
      <section className="rounded-2xl bg-white p-4 shadow-sm border border-slate-200/80 space-y-4">
        {/* Customer & DocType Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex-1 min-w-0">
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Customer / Party Name
            </label>
            <input
              type="text"
              value={bill.customerName}
              onChange={(e) =>
                onUpdateBill({ ...bill, customerName: e.target.value })
              }
              className="w-full text-base font-extrabold text-slate-900 bg-transparent border-b border-transparent focus:border-emerald-500 focus:outline-none py-0.5"
            />
          </div>

          <div
            className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-bold shrink-0"
            role="group"
            aria-label="Document type"
          >
            <button
              type="button"
              onClick={() => onUpdateBill({ ...bill, docType: "Estimate" })}
              className={`rounded-lg px-2.5 py-1.5 transition ${
                bill.docType === "Estimate"
                  ? "bg-white text-emerald-700 shadow-xs"
                  : "text-slate-600"
              }`}
            >
              Estimate
            </button>
            <button
              type="button"
              onClick={() => onUpdateBill({ ...bill, docType: "Invoice" })}
              className={`rounded-lg px-2.5 py-1.5 transition ${
                bill.docType === "Invoice"
                  ? "bg-white text-emerald-700 shadow-xs"
                  : "text-slate-600"
              }`}
            >
              Invoice
            </button>
          </div>
        </div>

        {/* Itemized Rows */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Items ({bill.items.length})
            </span>
            <button
              type="button"
              onClick={handleAddRow}
              className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Row
            </button>
          </div>

          {bill.items.map((item) => (
            <div
              key={item.id}
              className={`rounded-xl border p-3 transition ${
                item.needsReview
                  ? "border-amber-300 bg-amber-50/80"
                  : "border-slate-200 bg-slate-50/50"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <input
                  type="text"
                  value={item.name}
                  onChange={(e) =>
                    handleItemChange(item.id, "name", e.target.value)
                  }
                  className="flex-1 bg-transparent text-sm font-bold text-slate-900 focus:outline-none border-b border-transparent focus:border-emerald-500"
                  aria-label="Item name"
                />
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-sm font-extrabold text-slate-900">
                    ₹{item.subtotal.toLocaleString("en-IN")}
                  </span>
                  {bill.items.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveRow(item.id)}
                      aria-label={`Remove ${item.name}`}
                      className="text-slate-400 hover:text-rose-600 p-0.5"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="mt-2 grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500">
                    Qty
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={item.qty}
                    onChange={(e) =>
                      handleItemChange(item.id, "qty", e.target.value)
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-900 focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500">
                    Unit
                  </label>
                  <input
                    type="text"
                    value={item.unit}
                    onChange={(e) =>
                      handleItemChange(item.id, "unit", e.target.value)
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500">
                    Rate (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={item.rate}
                    onChange={(e) =>
                      handleItemChange(item.id, "rate", e.target.value)
                    }
                    className={`w-full rounded-lg border px-2.5 py-1.5 text-xs font-bold focus:outline-none ${
                      item.needsReview && item.rate <= 0
                        ? "border-amber-400 bg-amber-50 text-amber-950 focus:border-amber-600"
                        : "border-slate-300 bg-white text-slate-900 focus:border-emerald-600"
                    }`}
                  />
                </div>
              </div>

              {item.needsReview && item.warning && (
                <p className="mt-1.5 flex items-center gap-1 text-[11px] font-semibold text-amber-800">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  {item.warning}
                </p>
              )}
            </div>
          ))}
        </div>

        {/* GST & Advance Controls */}
        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            onClick={() =>
              onUpdateBill(
                recalculateBill({ ...bill, gstEnabled: !bill.gstEnabled })
              )
            }
            className={`flex items-center justify-between rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
              bill.gstEnabled
                ? "border-emerald-500 bg-emerald-50 text-emerald-900"
                : "border-slate-200 bg-slate-50 text-slate-700"
            }`}
          >
            <span>18% GST</span>
            <span
              className={`rounded-md px-2 py-0.5 text-[10px] ${
                bill.gstEnabled
                  ? "bg-emerald-600 text-white"
                  : "bg-slate-200 text-slate-600"
              }`}
            >
              {bill.gstEnabled ? "ON" : "OFF"}
            </span>
          </button>

          <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
            <span className="text-xs font-bold text-slate-700">Advance</span>
            <select
              value={bill.advancePct}
              onChange={(e) =>
                onUpdateBill(
                  recalculateBill({
                    ...bill,
                    advancePct: Number(e.target.value),
                  })
                )
              }
              aria-label="Advance percentage"
              className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold text-slate-900 focus:outline-none"
            >
              <option value={0}>0%</option>
              <option value={25}>25%</option>
              <option value={50}>50%</option>
              <option value={75}>75%</option>
              <option value={100}>100%</option>
            </select>
          </div>
        </div>

        {/* Deterministic Totals Summary */}
        <div className="rounded-xl bg-slate-900 p-4 text-white space-y-1.5">
          <div className="flex justify-between text-xs text-slate-300">
            <span>Subtotal</span>
            <span>₹{bill.subtotal.toLocaleString("en-IN")}</span>
          </div>
          {bill.gstEnabled && (
            <div className="flex justify-between text-xs text-slate-300">
              <span>GST (18%)</span>
              <span>₹{bill.gstAmount.toLocaleString("en-IN")}</span>
            </div>
          )}
          <div className="flex justify-between items-baseline border-t border-slate-700 pt-2">
            <span className="text-sm font-bold text-slate-100">
              Grand Total
            </span>
            <span className="text-2xl font-extrabold tracking-tight text-emerald-400">
              ₹{bill.grandTotal.toLocaleString("en-IN")}
            </span>
          </div>
          {bill.advancePct > 0 && (
            <div className="flex justify-between text-xs font-bold text-amber-300 pt-0.5">
              <span>Advance Due ({bill.advancePct}%)</span>
              <span>₹{bill.advanceAmount.toLocaleString("en-IN")}</span>
            </div>
          )}
        </div>

        {/* Speak Fix Button & Inline Voice/Text Fix Drawer */}
        <div>
          <button
            type="button"
            onClick={handleSpeakFixButton}
            disabled={isApplyingFix}
            className={`w-full flex items-center justify-center gap-2 rounded-xl border-2 py-2.5 text-sm font-bold transition disabled:opacity-60 ${
              isRecordingFix
                ? "border-rose-500 bg-rose-50 text-rose-700"
                : "border-emerald-600 bg-emerald-50/60 text-emerald-800 hover:bg-emerald-100/70"
            }`}
          >
            <Mic className={`h-4 w-4 ${isRecordingFix ? "animate-pulse" : ""}`} />
            {isApplyingFix
              ? "Applying Fix..."
              : isRecordingFix
                ? "Tap to Apply Fix (Stop)"
                : 'Speak Fix (e.g. "Labour 14,000 nahi 15,000 kar do")'}
          </button>

          {liveFixText && (
            <div className="mt-2 rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-950">
              <span className="font-bold uppercase tracking-wider text-[10px] text-emerald-700 mr-1.5">
                Listening:
              </span>
              {liveFixText}
            </div>
          )}

          {fixNotice && (
            <div className="mt-2 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-900">
              {fixNotice}
            </div>
          )}

          {showFixInput && (
            <form onSubmit={handleManualFixSubmit} className="mt-2.5 space-y-2">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={fixText}
                  onChange={(e) => setFixText(e.target.value)}
                  placeholder='e.g. "Labour 14,000 nahi 15,000 kar do aur GST hata do"'
                  className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800 inline-flex items-center gap-1"
                >
                  <Send className="h-3.5 w-3.5" />
                  Apply
                </button>
              </div>
              <button
                type="button"
                onClick={() =>
                  onApplyVoiceFix(
                    "Labour 14,000 nahi 15,000 kar do aur GST hata do"
                  )
                }
                className="text-[11px] font-semibold text-emerald-700 hover:underline"
              >
                Try sample fix: &ldquo;Labour 14,000 nahi 15,000 kar do aur GST hata do&rdquo;
              </button>
            </form>
          )}
        </div>

        {/* Optional Inline UPI QR Toggle */}
        <div>
          <button
            type="button"
            onClick={() => setShowQr((v) => !v)}
            className="flex w-full items-center justify-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-emerald-700 py-1"
          >
            <QrCode className="h-4 w-4" />
            {showQr ? "Hide UPI QR Preview" : `Preview UPI QR (${profile.upiId})`}
          </button>
          {showQr && qrUrl && (
            <div className="mt-2 flex flex-col items-center rounded-xl border border-slate-200 bg-slate-50 p-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={qrUrl}
                alt="UPI Payment QR Code"
                className="h-36 w-36 rounded-lg bg-white p-1.5 shadow-xs"
              />
              <p className="mt-1.5 text-xs font-bold text-slate-800">
                {profile.businessName} · {profile.upiId}
              </p>
            </div>
          )}
        </div>

        {/* Optional Unsaved Customer WhatsApp Number */}
        <div>
          <label
            htmlFor="customer-whatsapp-phone"
            className="block text-[11px] font-medium text-slate-600 mb-1"
          >
            Customer WhatsApp (optional, no need to save)
          </label>
          <input
            id="customer-whatsapp-phone"
            type="tel"
            inputMode="numeric"
            value={customerPhone}
            onChange={(e) => setCustomerPhone(e.target.value)}
            placeholder="10-digit mobile number e.g. 9876543210"
            className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:bg-white focus:outline-none"
          />
        </div>

        {/* Action Bar: Download PDF + Send on WhatsApp */}
        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={pdfBusy}
            className="flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white py-3 text-sm font-bold text-slate-800 shadow-xs hover:bg-slate-50 active:scale-[0.99] disabled:opacity-60"
          >
            <FileDown className="h-4 w-4 text-emerald-700" />
            {pdfBusy ? "Generating..." : "Download PDF"}
          </button>

          <button
            type="button"
            onClick={handleWhatsAppShare}
            className="flex items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white shadow-sm hover:bg-emerald-700 active:scale-[0.99]"
          >
            <MessageCircle className="h-4 w-4" />
            Send on WhatsApp
          </button>
        </div>
      </section>
    </div>
  );
}
