"use client";

import React, { useState } from "react";
import {
  CheckCircle2,
  Clock,
  Layers,
  BellRing,
  Volume2,
  Square,
  MessageCircle,
  X,
  FileText,
  Mic,
} from "lucide-react";
import type { Bill, BusinessProfile, ReminderTone } from "@/lib/types";
import { buildReminderText } from "@/lib/exportHelpers";
import { speakReadback, stopSpeaking } from "@/lib/speech";

interface PendingBillsTabProps {
  bills: Bill[];
  profile: BusinessProfile;
  engineMode: "local-zero-key" | "gemini-cloud" | "sarvam-cloud";
  onToggleStatus: (billId: string) => void;
  onSelectBill: (bill: Bill) => void;
  onAddScope: (bill: Bill, scopeTranscript: string) => void | Promise<void>;
}

export default function PendingBillsTab({
  bills,
  profile,
  engineMode,
  onToggleStatus,
  onSelectBill,
  onAddScope,
}: PendingBillsTabProps) {
  const [remindBill, setRemindBill] = useState<Bill | null>(null);
  const [tone, setTone] = useState<ReminderTone>("Gentle");
  const [isPlayingVoice, setIsPlayingVoice] = useState(false);

  const [scopeBill, setScopeBill] = useState<Bill | null>(null);
  const [scopeText, setScopeText] = useState("");
  const [isListeningScope, setIsListeningScope] = useState(false);

  const pendingTotal = bills
    .filter((b) => b.status === "Pending")
    .reduce((sum, b) => sum + b.grandTotal, 0);

  const paidTotal = bills
    .filter((b) => b.status === "Paid")
    .reduce((sum, b) => sum + b.grandTotal, 0);

  const handlePlayReminderVoice = () => {
    if (!remindBill) return;
    if (isPlayingVoice) {
      stopSpeaking();
      setIsPlayingVoice(false);
      return;
    }
    const { speechText } = buildReminderText(remindBill, profile, tone);
    speakReadback(
      speechText,
      "hi-IN",
      engineMode === "sarvam-cloud" ? "sarvam-cloud" : "local-zero-key",
      () => setIsPlayingVoice(true),
      () => setIsPlayingVoice(false)
    );
  };

  const handleOpenWhatsAppReminder = () => {
    if (!remindBill) return;
    const { message } = buildReminderText(remindBill, profile, tone);
    const url = `https://wa.me/?text=${encodeURIComponent(message)}`;
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const handleVoiceScopeCapture = () => {
    const SpeechRecCtor =
      (
        window as unknown as {
          SpeechRecognition?: new () => {
            lang: string;
            onresult: ((e: { results: { [k: number]: { [k: number]: { transcript: string } } } }) => void) | null;
            onerror: (() => void) | null;
            onend: (() => void) | null;
            start: () => void;
          };
          webkitSpeechRecognition?: new () => {
            lang: string;
            onresult: ((e: { results: { [k: number]: { [k: number]: { transcript: string } } } }) => void) | null;
            onerror: (() => void) | null;
            onend: (() => void) | null;
            start: () => void;
          };
        }
      ).SpeechRecognition ||
      (
        window as unknown as {
          webkitSpeechRecognition?: new () => {
            lang: string;
            onresult: ((e: { results: { [k: number]: { [k: number]: { transcript: string } } } }) => void) | null;
            onerror: (() => void) | null;
            onend: (() => void) | null;
            start: () => void;
          };
        }
      ).webkitSpeechRecognition;

    if (!SpeechRecCtor) return;
    try {
      const rec = new SpeechRecCtor();
      rec.lang = scopeBill?.language || "hi-IN";
      rec.onresult = (e) => {
        const text = e.results?.[0]?.[0]?.transcript || "";
        if (text.trim()) setScopeText(text.trim());
      };
      rec.onerror = () => setIsListeningScope(false);
      rec.onend = () => setIsListeningScope(false);
      setIsListeningScope(true);
      rec.start();
    } catch {
      setIsListeningScope(false);
    }
  };

  const handleScopeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!scopeBill || !scopeText.trim()) return;
    void onAddScope(scopeBill, scopeText.trim());
    setScopeText("");
    setScopeBill(null);
  };

  return (
    <div className="space-y-4">
      {/* Udhaar Summary Cards */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3.5">
          <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800">
            Pending Udhaar
          </span>
          <p className="mt-1 text-xl font-extrabold text-amber-950">
            ₹{pendingTotal.toLocaleString("en-IN")}
          </p>
        </div>
        <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-3.5">
          <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
            Collected (Paid)
          </span>
          <p className="mt-1 text-xl font-extrabold text-emerald-950">
            ₹{paidTotal.toLocaleString("en-IN")}
          </p>
        </div>
      </div>

      {/* Bills List */}
      <div className="space-y-3">
        {bills.length === 0 ? (
          <div className="rounded-2xl bg-white p-8 text-center border border-slate-200">
            <p className="text-sm font-semibold text-slate-600">
              No saved bills yet. Speak your first bill in Tab 1!
            </p>
          </div>
        ) : (
          bills.map((bill) => (
            <div
              key={bill.id}
              className="rounded-2xl bg-white p-4 shadow-sm border border-slate-200/80 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-base font-extrabold text-slate-900">
                      {bill.customerName}
                    </h3>
                    {bill.revisionLabel && (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                        {bill.revisionLabel}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {bill.docType} #{bill.billNumber} · {bill.items.length} items ·{" "}
                    {new Date(bill.updatedAt || bill.createdAt).toLocaleDateString(
                      "en-IN"
                    )}
                  </p>
                </div>

                <div className="text-right">
                  <div className="text-lg font-extrabold text-slate-900">
                    ₹{bill.grandTotal.toLocaleString("en-IN")}
                  </div>
                  <button
                    type="button"
                    onClick={() => onToggleStatus(bill.id)}
                    className={`mt-1 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold transition ${
                      bill.status === "Paid"
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-amber-100 text-amber-900"
                    }`}
                  >
                    {bill.status === "Paid" ? (
                      <>
                        <CheckCircle2 className="h-3 w-3" /> Paid
                      </>
                    ) : (
                      <>
                        <Clock className="h-3 w-3" /> Pending
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-1 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => onSelectBill(bill)}
                  className="flex items-center justify-center gap-1 rounded-xl border border-slate-200 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  <FileText className="h-3.5 w-3.5" />
                  Open
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setScopeBill(bill);
                    setScopeText("");
                  }}
                  className="flex items-center justify-center gap-1 rounded-xl border border-amber-200 bg-amber-50/70 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100"
                >
                  <Layers className="h-3.5 w-3.5" />
                  Add Scope
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRemindBill(bill);
                    setTone("Gentle");
                    stopSpeaking();
                    setIsPlayingVoice(false);
                  }}
                  className="flex items-center justify-center gap-1 rounded-xl bg-emerald-600 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                >
                  <BellRing className="h-3.5 w-3.5" />
                  Remind
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Add Scope (Voice) Drawer */}
      {scopeBill && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/60 p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Add Scope Revision"
        >
          <div className="w-full max-w-md rounded-t-2xl sm:rounded-2xl bg-white p-5 shadow-2xl space-y-3.5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Add Scope (Voice) — {scopeBill.customerName}
                </h3>
                <p className="text-xs text-slate-500">
                  Creates Revised v{(scopeBill.version || 1) + 1} with deterministic totals
                </p>
              </div>
              <button
                type="button"
                onClick={() => setScopeBill(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleScopeSubmit} className="space-y-3">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={scopeText}
                  onChange={(e) => setScopeText(e.target.value)}
                  placeholder='e.g. "bathroom waterproofing 3,800 aur extra primer bucket 1,200"'
                  className="flex-1 rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                  required
                />
                <button
                  type="button"
                  onClick={handleVoiceScopeCapture}
                  className={`rounded-xl px-3 py-2 text-white ${
                    isListeningScope
                      ? "bg-rose-600 animate-pulse"
                      : "bg-emerald-600 hover:bg-emerald-700"
                  }`}
                  aria-label="Dictate scope addition"
                >
                  <Mic className="h-4 w-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={() =>
                  setScopeText(
                    "bathroom waterproofing 3,800 aur extra primer bucket 1,200"
                  )
                }
                className="text-xs font-semibold text-emerald-700 hover:underline block"
              >
                Fill sample: &ldquo;bathroom waterproofing 3,800 aur extra primer bucket 1,200&rdquo;
              </button>

              <button
                type="submit"
                className="w-full rounded-xl bg-slate-900 py-2.5 text-sm font-bold text-white hover:bg-slate-800"
              >
                Create Revised v{(scopeBill.version || 1) + 1}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Culturally Calibrated Udhaar Reminder Drawer */}
      {remindBill && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/60 p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Payment Reminder"
        >
          <div className="w-full max-w-md rounded-t-2xl sm:rounded-2xl bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Udhaar Reminder — {remindBill.customerName}
                </h3>
                <p className="text-xs text-slate-500">
                  Pending: ₹{remindBill.grandTotal.toLocaleString("en-IN")} · Bill #
                  {remindBill.billNumber}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  stopSpeaking();
                  setIsPlayingVoice(false);
                  setRemindBill(null);
                }}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* 3 Culturally Calibrated Tones */}
            <div className="grid grid-cols-3 gap-2">
              {(["Gentle", "Firm", "Final"] as ReminderTone[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setTone(t);
                    stopSpeaking();
                    setIsPlayingVoice(false);
                  }}
                  className={`rounded-xl py-2 text-xs font-bold border transition ${
                    tone === t
                      ? t === "Final"
                        ? "border-rose-500 bg-rose-50 text-rose-800"
                        : t === "Firm"
                          ? "border-amber-500 bg-amber-50 text-amber-900"
                          : "border-emerald-600 bg-emerald-50 text-emerald-800"
                      : "border-slate-200 bg-slate-50 text-slate-600"
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            {/* Preview Box */}
            <div className="w-full rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs leading-relaxed text-slate-800 break-all whitespace-pre-wrap overflow-x-hidden">
              {buildReminderText(remindBill, profile, tone).message}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handlePlayReminderVoice}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white py-2.5 text-xs font-bold text-slate-800 hover:bg-slate-50"
              >
                {isPlayingVoice ? (
                  <>
                    <Square className="h-3.5 w-3.5 text-rose-600 fill-current" />
                    Stop Voice
                  </>
                ) : (
                  <>
                    <Volume2 className="h-4 w-4 text-emerald-700" />
                    Voice Preview
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleOpenWhatsAppReminder}
                className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white hover:bg-emerald-700"
              >
                <MessageCircle className="h-4 w-4" />
                Send on WhatsApp
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
