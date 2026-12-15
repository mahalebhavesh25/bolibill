"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { getUiStrings } from "@/lib/i18n";
import type {
  Bill,
  LedgerBillRow,
  TargetLanguage,
  WhatsAppMessageRecord,
} from "@/lib/types";
import {
  clientBillToLedgerRow,
  extractSimulatedBotRecords,
  isBillOpen,
  ledgerRowToClientBill,
  type SimulatedSandboxResponse,
} from "@/lib/clientMappers";
import { buildVerifyPath } from "@/lib/exportHelpers";
import {
  loadBills,
  loadBotMessages,
  mergeBotMessages,
  saveBotMessages,
  saveReturnContext,
  upsertBill,
} from "@/lib/storage";
import { fromPaise } from "@/lib/paise";
import {
  speakReadback,
  stopSpeaking,
  targetLangToSpeechLocale,
} from "@/lib/speech";

interface WhatsAppBotTabProps {
  ownerLang?: TargetLanguage;
  refreshKey?: number;
  voiceEngine?: "local-zero-key" | "sarvam-cloud";
  onSandboxMutated?: () => void;
  onOpenSimulator?: () => void;
  onNotifyToast?: (message: string) => void;
}

const OWNER_VOICE_NOTE_TRANSCRIPT =
  "Ramesh ji ke 2BHK painting ka estimate banao: Asian Paints Royale 4 bucket 3,200 each, putty aur primer 4,500, labour 14,000, 50% advance — nahi, 4 nahi 5 bucket kar do.";

const BUYER_AUDIO_ORDER_TRANSCRIPT =
  "Anand Kulkarni sir ke Bengaluru villa plumbing ka estimate banao: Astral CPVC pipe 12 piece 280 each, Jaquar wall mixer 2 piece 3,400 each, plumbing labour 3,500, 40% advance.";

function formatBotTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function WhatsAppBotTab({
  ownerLang = "en",
  refreshKey = 0,
  voiceEngine = "local-zero-key",
  onSandboxMutated,
  onOpenSimulator,
  onNotifyToast,
}: WhatsAppBotTabProps) {
  const t = getUiStrings(ownerLang);
  const [messages, setMessages] = useState<WhatsAppMessageRecord[]>([]);
  const [openBills, setOpenBills] = useState<LedgerBillRow[]>([]);
  const [billCache, setBillCache] = useState<Record<string, Bill>>({});
  const [selectedBillId, setSelectedBillId] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);

  const feedRef = useRef<HTMLDivElement | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const scrollToLatest = useCallback(() => {
    if (typeof window === "undefined") return;
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
    }
    rafIdRef.current = window.requestAnimationFrame(() => {
      rafIdRef.current = null;
      const el = feedRef.current;
      if (el) {
        el.scrollTop = el.scrollHeight;
      }
    });
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const cached = loadBotMessages();
    if (cached.length > 0) {
      setMessages(cached);
    }
    return () => {
      mountedRef.current = false;
      if (rafIdRef.current !== null && typeof window !== "undefined") {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      stopSpeaking();
    };
  }, []);

  const loadFeedAndBills = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const [msgRes, billsRes] = await Promise.all([
          fetch("/api/whatsapp/messages?limit=40", { signal }),
          fetch("/api/bills", { signal }),
        ]);

        if (signal?.aborted || !mountedRef.current) return;

        if (msgRes.ok) {
          const msgData = (await msgRes.json()) as {
            messages?: WhatsAppMessageRecord[];
          };
          if (signal?.aborted || !mountedRef.current) return;
          // Server returns newest first; reverse into chronological chat order & merge with cache
          const serverChrono = [...(msgData.messages || [])].reverse();
          const stored = loadBotMessages();
          if (serverChrono.length === 0 && stored.length === 0) {
            setMessages([]);
          } else {
            setMessages((prev) => {
              const base = stored.length > 0 ? stored : prev;
              const merged = mergeBotMessages(base, serverChrono);
              saveBotMessages(merged);
              return merged;
            });
          }
          scrollToLatest();
        }

        if (billsRes.ok) {
          const billData = (await billsRes.json()) as {
            bills?: LedgerBillRow[];
          };
          if (signal?.aborted || !mountedRef.current) return;
          const serverRows = billData.bills || [];
          const localFallbackRows =
            serverRows.length > 0
              ? []
              : loadBills().map((b) => clientBillToLedgerRow(b));
          const allRows =
            serverRows.length > 0 ? serverRows : localFallbackRows;

          const nextCache: Record<string, Bill> = {};
          for (const r of allRows) {
            nextCache[r.id] = ledgerRowToClientBill(r);
          }
          setBillCache(nextCache);

          const pendingOrPartial = allRows.filter(isBillOpen);
          // Always overwrite openBills so clearing/settling the last bill empties state cleanly
          setOpenBills(pendingOrPartial);
          setSelectedBillId((curr) =>
            curr && pendingOrPartial.some((b) => b.id === curr)
              ? curr
              : pendingOrPartial[0]?.id || ""
          );
        }
      } catch {
        // Keep existing UI state gracefully on abort/offline
      }
    },
    [scrollToLatest]
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadFeedAndBills(controller.signal);
    return () => {
      controller.abort();
    };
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
        ? OWNER_VOICE_NOTE_TRANSCRIPT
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
      const data = (await res.json().catch(() => ({}))) as
        SimulatedSandboxResponse & { error?: string };

      if (!mountedRef.current) return;

      if (!res.ok) {
        onNotifyToast?.(
          data.error || "Could not simulate WhatsApp voice note."
        );
        return;
      }

      if (data.bill?.id) {
        const createdBill = data.bill;
        const clientBill = ledgerRowToClientBill(createdBill);
        upsertBill(clientBill);
        setBillCache((prev) => ({
          ...prev,
          [createdBill.id]: clientBill,
        }));
        if (isBillOpen(createdBill)) {
          setOpenBills((prev) => [
            createdBill,
            ...prev.filter((b) => b.id !== createdBill.id),
          ]);
        }
        setSelectedBillId(createdBill.id);
        onNotifyToast?.(
          `Bot parsed #${createdBill.shortSeal} (₹${fromPaise(createdBill.grandTotalPaise).toLocaleString("en-IN")})`
        );
      }

      const incomingRecords = extractSimulatedBotRecords(
        "whatsapp_voice_note",
        data,
        transcript
      );
      if (incomingRecords.length > 0) {
        setMessages((prev) => {
          const merged = mergeBotMessages(prev, incomingRecords);
          saveBotMessages(merged);
          return merged;
        });
        scrollToLatest();
      }

      await loadFeedAndBills();
      onSandboxMutated?.();
    } catch {
      if (mountedRef.current) {
        onNotifyToast?.("Network issue simulating voice note.");
      }
    } finally {
      if (mountedRef.current) {
        setBusyAction(null);
      }
    }
  };

  const handleSimulateUpiPayment = async (overrideBillId?: string) => {
    setBusyAction("upi_payment_received");
    try {
      const validSelected = openBills.some((b) => b.id === selectedBillId)
        ? selectedBillId
        : undefined;
      const targetId = overrideBillId || validSelected || openBills[0]?.id;
      const targetRow = openBills.find((b) => b.id === targetId);
      const cachedBill = targetRow
        ? ledgerRowToClientBill(targetRow)
        : targetId
          ? billCache[targetId]
          : undefined;

      const res = await fetch("/api/sandbox/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "upi_payment_received",
          billId: targetId || undefined,
          billSnapshot: cachedBill,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as
        SimulatedSandboxResponse & {
          paymentId?: string;
          error?: string;
        };

      if (!mountedRef.current) return;

      if (!res.ok) {
        onNotifyToast?.(data.error || "Could not simulate UPI payment.");
        return;
      }

      if (data.bill?.id) {
        const updatedBill = data.bill;
        const clientUpdated = ledgerRowToClientBill(updatedBill);
        upsertBill(clientUpdated);
        setBillCache((prev) => ({
          ...prev,
          [updatedBill.id]: clientUpdated,
        }));
        if (!isBillOpen(updatedBill)) {
          setOpenBills((curr) => curr.filter((b) => b.id !== updatedBill.id));
        }
      }

      onNotifyToast?.(
        `⚡ UPI payment reconciled → ${data.bill?.status || "PAID"}!`
      );

      const receiptRecords = extractSimulatedBotRecords(
        "upi_payment_received",
        data
      );
      if (receiptRecords.length > 0) {
        setMessages((prev) => {
          const merged = mergeBotMessages(prev, receiptRecords);
          saveBotMessages(merged);
          return merged;
        });
        scrollToLatest();
      }

      await loadFeedAndBills();
      onSandboxMutated?.();
    } catch {
      if (mountedRef.current) {
        onNotifyToast?.("Network issue simulating UPI payment.");
      }
    } finally {
      if (mountedRef.current) {
        setBusyAction(null);
      }
    }
  };

  return (
    <div className="flex-1 min-h-0 h-full flex flex-col overflow-hidden">
      {/* Official WhatsApp Business Header (#075E54) */}
      <div className="bg-[#075E54] text-white px-4 py-2.5 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            aria-hidden="true"
            className="w-9 h-9 rounded-full bg-emerald-400 text-slate-950 font-extrabold text-xs flex items-center justify-center shrink-0"
          >
            BB
          </div>
          <div className="min-w-0">
            <div className="text-sm font-extrabold flex items-center gap-1.5">
              <h2 className="truncate">{t.botTitle}</h2>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-400/20 text-emerald-100 shrink-0">
                ✓ Official
              </span>
            </div>
            <p className="text-[11px] text-emerald-100 truncate">
              {t.botSubtitle}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenSimulator}
          className="min-h-11 px-3 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-extrabold shrink-0 transition"
        >
          <span aria-hidden="true">⚡ </span>
          {t.simulatorBtn}
        </button>
      </div>

      {/* Dotted WhatsApp Chat Feed (independently scrollable, anchored at newest message) */}
      <div
        ref={feedRef}
        role="log"
        aria-live="polite"
        aria-relevant="additions"
        aria-label={t.botTitle}
        className="flex-1 min-h-0 overflow-y-auto mobile-scroll wa-bg p-4 space-y-3"
      >
        {/* Default Welcome Bot Bubble */}
        <div className="flex justify-start">
          <div className="max-w-[88%] bg-white text-slate-900 rounded-2xl rounded-tl-sm px-3.5 py-3 shadow-sm border border-slate-200 space-y-1">
            <p className="text-xs leading-relaxed">
              <span aria-hidden="true">🙏 </span>
              {t.botWelcome}
            </p>
            <span className="block text-right text-[10px] font-medium text-slate-600">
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
          const timeStr = formatBotTime(msg.createdAt);
          const isAudio =
            msg.payload.type === "audio" ||
            Boolean(msg.payload.simulated && isInbound);
          const isPaidMsg = payloadText.toUpperCase().includes("PAID");
          const verifyHref = msg.billId
            ? buildVerifyPath(billCache[msg.billId] || msg.billId, {
                fromTab: "bot",
              })
            : "#";
          const isSpeakingThis = speakingMsgId === msg.id;

          if (isInbound) {
            return (
              <div key={msg.id} className="flex justify-end">
                <div className="max-w-[85%] bg-[#D9FDD3] text-slate-900 rounded-2xl rounded-tr-sm px-3.5 py-2.5 shadow-sm border border-emerald-200">
                  {isAudio && (
                    <div className="text-[11px] font-mono font-bold text-emerald-950 mb-1">
                      <span aria-hidden="true">🎙️ </span>
                      Voice Note · Simulated
                    </div>
                  )}
                  <p className="text-xs leading-relaxed font-medium break-words">
                    {payloadText}
                  </p>
                  <span className="block text-right text-[10px] font-medium text-slate-600 mt-1">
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
                      <span className="px-2 py-1 rounded bg-red-700 text-white font-extrabold text-[10px] shrink-0">
                        PDF
                      </span>
                      <span className="text-xs font-extrabold text-slate-900 truncate">
                        {isPaidMsg
                          ? `PAID_RECEIPT_${msg.billId.slice(-6).toUpperCase()}.pdf`
                          : `Parchi_${msg.billId.slice(-6).toUpperCase()}.pdf`}
                      </span>
                    </div>
                    <Link
                      href={verifyHref}
                      onClick={() => saveReturnContext({ tab: "bot" })}
                      className="min-h-10 px-2 inline-flex items-center text-xs font-extrabold text-emerald-800 underline shrink-0"
                    >
                      {t.openBtn}
                    </Link>
                  </div>
                )}

                <button
                  type="button"
                  aria-pressed={isSpeakingThis}
                  onClick={() => {
                    if (isSpeakingThis) {
                      stopSpeaking();
                      setSpeakingMsgId(null);
                      return;
                    }
                    const msgLang =
                      (msg.billId && billCache[msg.billId]?.customerLang) ||
                      ownerLang;
                    void speakReadback(
                      payloadText,
                      targetLangToSpeechLocale(msgLang),
                      voiceEngine,
                      () => {
                        if (mountedRef.current) setSpeakingMsgId(msg.id);
                      },
                      () => {
                        if (mountedRef.current) {
                          setSpeakingMsgId((curr) =>
                            curr === msg.id ? null : curr
                          );
                        }
                      }
                    );
                  }}
                  className="min-h-11 w-full bg-emerald-50 border border-emerald-200 rounded-xl px-2.5 py-2 text-left flex items-center gap-2.5 hover:bg-emerald-100/70 transition"
                >
                  <span
                    aria-hidden="true"
                    className={`w-7 h-7 rounded-full text-white flex items-center justify-center text-xs shrink-0 ${
                      isSpeakingThis
                        ? "bg-rose-600 animate-pulse"
                        : "bg-emerald-700"
                    }`}
                  >
                    {isSpeakingThis ? "■" : "🔊"}
                  </span>
                  <span className="text-[11px] font-bold text-emerald-950 leading-snug">
                    {isSpeakingThis
                      ? t.playingAudioSummary
                      : voiceEngine === "sarvam-cloud"
                        ? `${t.playAudioSummary} · Sarvam Bulbul`
                        : t.playAudioSummary}
                  </span>
                </button>

                <p className="text-xs leading-relaxed whitespace-pre-line break-words">
                  {payloadText}
                </p>

                {msg.billId && !isPaidMsg && (
                  <div className="pt-2 border-t border-slate-100 grid grid-cols-2 gap-2">
                    <Link
                      href={verifyHref}
                      onClick={() => saveReturnContext({ tab: "bot" })}
                      className="min-h-11 px-2 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-900 border border-blue-200 font-extrabold text-[11px] flex items-center justify-center transition"
                    >
                      {t.openVerifyLinkBtn}
                    </Link>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => {
                        setSelectedBillId(msg.billId || "");
                        void handleSimulateUpiPayment(msg.billId || undefined);
                      }}
                      className="min-h-11 px-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-[11px] disabled:opacity-50 transition"
                    >
                      <span aria-hidden="true">⚡ </span>
                      {t.simulateUpiPayBtn}
                    </button>
                  </div>
                )}

                <span className="block text-right text-[10px] font-medium text-slate-600">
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
            className="min-h-11 px-2.5 py-2 rounded-xl bg-white border border-slate-300 hover:border-emerald-600 text-[11px] font-extrabold text-slate-900 shadow-sm disabled:opacity-50 truncate transition"
          >
            {busyAction === "ownerVoice" ? (
              t.processingBtn
            ) : (
              <>
                <span aria-hidden="true">🎙️ </span>
                {t.forward15sBtn}
              </>
            )}
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleSimulateVoiceNote("buyerOrder")}
            className="min-h-11 px-2.5 py-2 rounded-xl bg-white border border-slate-300 hover:border-blue-600 text-[11px] font-extrabold text-slate-900 shadow-sm disabled:opacity-50 truncate transition"
          >
            {busyAction === "buyerOrder" ? (
              t.processingBtn
            ) : (
              <>
                <span aria-hidden="true">↪ </span>
                {t.forwardBuyerOrderBtn}
              </>
            )}
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleSimulateUpiPayment()}
            className="col-span-2 min-h-12 px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-xs font-extrabold text-white shadow-sm disabled:opacity-50 transition"
          >
            {busyAction === "upi_payment_received" ? (
              t.processingBtn
            ) : (
              <>
                <span aria-hidden="true">⚡ </span>
                {t.simulateUpiPayBtn}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
