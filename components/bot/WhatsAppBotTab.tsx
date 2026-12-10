"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import type { WhatsAppMessageRecord } from "@/lib/types";
import type { LedgerBillRow } from "@/lib/ledgerService";
import { fromPaise } from "@/lib/paise";
import { speakReadback } from "@/lib/speech";

interface WhatsAppBotTabProps {
  refreshKey?: number;
  onSandboxMutated?: () => void;
  onOpenSimulator?: () => void;
  onNotifyToast?: (message: string) => void;
}

const BUYER_AUDIO_ORDER_TRANSCRIPT =
  "Anand Kulkarni sir ke Bengaluru villa plumbing ka estimate banao: Astral CPVC pipe 12 piece 280 each, Jaquar wall mixer 2 piece 3,400 each, plumbing labour 3,500, 40% advance.";

export default function WhatsAppBotTab({
  refreshKey = 0,
  onSandboxMutated,
  onOpenSimulator,
  onNotifyToast,
}: WhatsAppBotTabProps) {
  const [messages, setMessages] = useState<WhatsAppMessageRecord[]>([]);
  const [openBills, setOpenBills] = useState<LedgerBillRow[]>([]);
  const [selectedBillId, setSelectedBillId] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const feedRef = useRef<HTMLDivElement | null>(null);

  const scrollToLatest = useCallback(() => {
    const el = feedRef.current;
    if (!el) return;
    requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight;
    });
  }, []);

  const loadFeedAndBills = useCallback(async () => {
    try {
      const [msgRes, billsRes] = await Promise.all([
        fetch("/api/whatsapp/messages?limit=40"),
        fetch("/api/bills"),
      ]);
      if (msgRes.ok) {
        const msgData = (await msgRes.json()) as {
          messages?: WhatsAppMessageRecord[];
        };
        // Display oldest -> newest top-to-bottom like WhatsApp chat
        setMessages([...(msgData.messages || [])].reverse());
        scrollToLatest();
      }
      if (billsRes.ok) {
        const billData = (await billsRes.json()) as { bills?: LedgerBillRow[] };
        const pendingOrPartial = (billData.bills || []).filter(
          (b) =>
            b.status !== "PAID" &&
            b.status !== "SUPERSEDED" &&
            b.status !== "VOIDED" &&
            b.status !== "INTEGRITY_FAILED"
        );
        setOpenBills(pendingOrPartial);
        if (pendingOrPartial.length > 0 && !selectedBillId) {
          setSelectedBillId(pendingOrPartial[0].id);
        }
      }
    } catch {
      // keep existing UI state gracefully
    }
  }, [selectedBillId]);

  useEffect(() => {
    void loadFeedAndBills();
  }, [loadFeedAndBills, refreshKey]);

  useEffect(() => {
    scrollToLatest();
  }, [messages.length, scrollToLatest]);

  const handleSimulateVoiceNote = async (
    kind: "ownerVoice" | "buyerOrder"
  ) => {
    setBusyAction(kind);
    const transcript =
      kind === "ownerVoice"
        ? "Ramesh ji ke 2BHK painting ka estimate banao: Asian Paints Royale 4 bucket 3,200 each, putty aur primer 4,500, labour 14,000, 50% advance — nahi, 4 nahi 5 bucket kar do."
        : BUYER_AUDIO_ORDER_TRANSCRIPT;

    try {
      const res = await fetch("/api/sandbox/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "whatsapp_voice_note",
          transcript,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { bill?: LedgerBillRow };
        if (data.bill?.id) {
          setSelectedBillId(data.bill.id);
          onNotifyToast?.(
            `Bot parsed #${data.bill.shortSeal} (₹${fromPaise(data.bill.grandTotalPaise).toLocaleString("en-IN")})`
          );
        }
        await loadFeedAndBills();
        onSandboxMutated?.();
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleSimulateUpiPayment = async (overrideBillId?: string) => {
    setBusyAction("upi_payment_received");
    try {
      const targetId = overrideBillId || selectedBillId || openBills[0]?.id;
      const res = await fetch("/api/sandbox/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "upi_payment_received",
          billId: targetId || undefined,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          bill?: LedgerBillRow;
        };
        onNotifyToast?.(
          `⚡ UPI payment reconciled → ${data.bill?.status || "PAID"}!`
        );
        await loadFeedAndBills();
        onSandboxMutated?.();
      }
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="flex-1 min-h-0 h-full flex flex-col overflow-hidden">
      {/* Official WhatsApp Business Header (#075E54) */}
      <div className="bg-[#075E54] text-white px-4 py-3 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-full bg-emerald-500 text-slate-950 font-extrabold text-xs flex items-center justify-center shrink-0">
            BB
          </div>
          <div className="min-w-0">
            <div className="text-sm font-extrabold flex items-center gap-1.5">
              <span className="truncate">BoliBill WhatsApp Bot</span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-400/20 text-emerald-200 shrink-0">
                ✓ Official
              </span>
            </div>
            <p className="text-[11px] text-emerald-100 truncate">
              Forward voice note → Bilingual PDF + UPI QR
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenSimulator}
          className="px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-[11px] font-extrabold shrink-0 transition"
        >
          ⚡ Simulator
        </button>
      </div>

      {/* Dotted WhatsApp Chat Feed (independently scrollable, anchored at newest message) */}
      <div
        ref={feedRef}
        className="flex-1 min-h-0 overflow-y-auto mobile-scroll wa-bg p-4 space-y-3"
      >
        {/* Default Welcome Bot Bubble */}
        <div className="flex justify-start">
          <div className="max-w-[88%] bg-white text-slate-900 rounded-2xl rounded-tl-sm px-3.5 py-3 shadow-sm border border-slate-200 space-y-1">
            <p className="text-xs leading-relaxed">
              🙏 Namaste Mahale Merchants! Forward any 15-sec Hinglish/regional
              job-site voice note here to get a bilingual PDF, UPI QR, and
              5-sec voice confirmation.
            </p>
            <span className="block text-right text-[10px] text-slate-400">
              Ready
            </span>
          </div>
        </div>

        {messages.map((msg) => {
          const isInbound = msg.direction === "inbound";
          const payloadText =
            typeof msg.payload.text === "string"
              ? msg.payload.text
              : typeof msg.payload.message === "string"
                ? msg.payload.message
                : JSON.stringify(msg.payload);
          const timeStr = new Date(msg.createdAt).toLocaleTimeString("en-IN", {
            hour: "2-digit",
            minute: "2-digit",
          });
          const isAudio =
            msg.payload.type === "audio" ||
            Boolean(msg.payload.simulated && isInbound);
          const isPaidMsg = payloadText.toUpperCase().includes("PAID");

          if (isInbound) {
            return (
              <div key={msg.id} className="flex justify-end">
                <div className="max-w-[85%] bg-[#D9FDD3] text-slate-900 rounded-2xl rounded-tr-sm px-3.5 py-2.5 shadow-sm border border-emerald-200">
                  {isAudio && (
                    <div className="text-[11px] font-mono font-bold text-emerald-900 mb-1">
                      🎙️ Voice Note · Simulated
                    </div>
                  )}
                  <p className="text-xs leading-relaxed font-medium break-words">
                    {payloadText}
                  </p>
                  <span className="block text-right text-[10px] text-slate-500 mt-1">
                    {timeStr} ✓✓
                  </span>
                </div>
              </div>
            );
          }

          return (
            <div key={msg.id} className="flex justify-start">
              <div className="max-w-[88%] bg-white text-slate-900 rounded-2xl rounded-tl-sm px-3.5 py-3 shadow-sm border border-slate-200 space-y-2">
                {msg.billId && (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="px-2 py-1 rounded bg-red-600 text-white font-extrabold text-[10px] shrink-0">
                        PDF
                      </span>
                      <span className="text-xs font-extrabold text-slate-900 truncate">
                        {isPaidMsg
                          ? `PAID_RECEIPT_${msg.billId.slice(-6).toUpperCase()}.pdf`
                          : `Parchi_${msg.billId.slice(-6).toUpperCase()}.pdf`}
                      </span>
                    </div>
                    <Link
                      href={`/verify/${encodeURIComponent(msg.billId)}`}
                      className="text-xs font-extrabold text-emerald-700 underline shrink-0"
                    >
                      Open
                    </Link>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() =>
                    speakReadback(payloadText, "hi-IN", "local-zero-key")
                  }
                  className="w-full bg-emerald-50 border border-emerald-200 rounded-xl p-2 text-left flex items-center gap-2.5 hover:bg-emerald-100/70 transition"
                >
                  <span className="w-7 h-7 rounded-full bg-emerald-700 text-white flex items-center justify-center text-xs shrink-0">
                    🔊
                  </span>
                  <span className="text-[11px] font-bold text-emerald-950 leading-snug">
                    Play Audio Summary
                  </span>
                </button>

                <p className="text-xs leading-relaxed whitespace-pre-line break-words">
                  {payloadText}
                </p>

                {msg.billId && !isPaidMsg && (
                  <div className="pt-2 border-t border-slate-100 grid grid-cols-2 gap-2">
                    <Link
                      href={`/verify/${encodeURIComponent(msg.billId)}`}
                      className="min-h-10 px-2 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-900 border border-blue-200 font-extrabold text-[11px] flex items-center justify-center"
                    >
                      Open /verify Link
                    </Link>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => {
                        setSelectedBillId(msg.billId || "");
                        void handleSimulateUpiPayment(msg.billId || undefined);
                      }}
                      className="min-h-10 px-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-[11px] disabled:opacity-50"
                    >
                      ⚡ Simulate UPI Pay
                    </button>
                  </div>
                )}

                <span className="block text-right text-[10px] text-slate-400">
                  {timeStr}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Bottom Quick Bot Triggers (2+1 Grid — pinned cleanly above BottomNav) */}
      <div className="bg-[#F0F2F5] border-t border-slate-300 p-3 pb-7 md:pb-6 shrink-0">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleSimulateVoiceNote("ownerVoice")}
            className="min-h-11 px-2.5 py-2 rounded-xl bg-white border border-slate-300 hover:border-emerald-600 text-[11px] font-extrabold text-slate-800 shadow-sm disabled:opacity-50 truncate"
          >
            {busyAction === "ownerVoice"
              ? "Processing..."
              : "🎙️ Forward 15s Voice Note"}
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleSimulateVoiceNote("buyerOrder")}
            className="min-h-11 px-2.5 py-2 rounded-xl bg-white border border-slate-300 hover:border-blue-600 text-[11px] font-extrabold text-slate-800 shadow-sm disabled:opacity-50 truncate"
          >
            {busyAction === "buyerOrder"
              ? "Processing..."
              : "↪ Forward Buyer Audio Order"}
          </button>

          <button
            type="button"
            disabled={busyAction !== null || openBills.length === 0}
            onClick={() => void handleSimulateUpiPayment()}
            className="col-span-2 min-h-11 px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-xs font-extrabold text-white shadow-sm disabled:opacity-50"
          >
            {busyAction === "upi_payment_received"
              ? "Reconciling..."
              : "⚡ Simulate UPI Pay"}
          </button>
        </div>
      </div>
    </div>
  );
}
