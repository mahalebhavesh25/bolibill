"use client";

import React, { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import BottomSheet from "@/components/ui/BottomSheet";
import { ledgerRowToClientBill } from "@/lib/clientMappers";
import {
  DEFAULT_DEMO_VIDEO_URL,
  toYouTubeEmbedUrl,
} from "@/lib/env";
import { getUiStrings } from "@/lib/i18n";
import type { LedgerBillRow } from "@/lib/ledgerService";
import { fromPaise } from "@/lib/paise";
import {
  clearStoredBillsAndBotCache,
  loadBotMessages,
  mergeBotMessages,
  saveBotMessages,
  upsertBill,
} from "@/lib/storage";
import type { TargetLanguage, WhatsAppMessageRecord } from "@/lib/types";

interface WorkspaceSheetsProps {
  activeSheet: "simulator" | "demo" | "keyterms" | "clear" | null;
  ownerLang?: TargetLanguage;
  demoVideoUrl?: string;
  onClose: () => void;
  onSandboxMutated: () => void;
  onBillsCleared?: () => void;
  onNavigateTab?: (tab: "create" | "khata" | "bot") => void;
  onNotifyToast?: (message: string) => void;
}

export default function WorkspaceSheets({
  activeSheet,
  ownerLang = "en",
  demoVideoUrl,
  onClose,
  onSandboxMutated,
  onBillsCleared,
  onNavigateTab,
  onNotifyToast,
}: WorkspaceSheetsProps) {
  const t = getUiStrings(ownerLang);
  const [simBusy, setSimBusy] = useState<string | null>(null);
  const [clearBusy, setClearBusy] = useState(false);
  const [keyterms, setKeyterms] = useState<string[]>([]);
  const [loadingData, setLoadingData] = useState(false);

  const resolvedVideoUrl =
    demoVideoUrl ||
    process.env.NEXT_PUBLIC_DEMO_VIDEO_URL ||
    DEFAULT_DEMO_VIDEO_URL;
  const embedUrl = toYouTubeEmbedUrl(resolvedVideoUrl);

  useEffect(() => {
    if (activeSheet === "keyterms") {
      setLoadingData(true);
      fetch("/api/voice")
        .then((r) => r.json())
        .then((data: { keyterms?: string[] }) =>
          setKeyterms(data.keyterms || [])
        )
        .catch(() => {})
        .finally(() => setLoadingData(false));
    }
  }, [activeSheet]);

  const runSandboxAction = async (
    action: "whatsapp_voice_note" | "upi_payment_received"
  ) => {
    setSimBusy(action);
    try {
      const res = await fetch("/api/sandbox/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        bill?: LedgerBillRow;
        outboundMessage?: Record<string, unknown>;
        inboundRecord?: WhatsAppMessageRecord;
        outboundRecord?: WhatsAppMessageRecord;
        receiptMessage?: Record<string, unknown>;
        receiptRecord?: WhatsAppMessageRecord | null;
        error?: string;
      };
      if (res.ok) {
        if (data.bill?.id) {
          upsertBill(ledgerRowToClientBill(data.bill));
        }

        const newRecords: WhatsAppMessageRecord[] = [];
        const nowIso = new Date().toISOString();
        if (action === "whatsapp_voice_note" && data.bill) {
          if (data.inboundRecord || data.outboundRecord) {
            if (data.inboundRecord) newRecords.push(data.inboundRecord);
            if (data.outboundRecord) newRecords.push(data.outboundRecord);
          } else if (data.outboundMessage) {
            newRecords.push(
              {
                id: `sim_in_${Date.now()}`,
                wamid: null,
                direction: "inbound",
                phone: "919876543210",
                billId: data.bill.id,
                payload: {
                  type: "audio",
                  text: "Ramesh ji ke 2BHK painting ka estimate banao: Asian Paints Royale 5 bucket 3,200 each, putty aur primer 4,500, labour 14,000, 50% advance",
                  simulated: true,
                },
                deliveryStatus: "sent",
                retryCount: 0,
                nextRetryAt: null,
                createdAt: nowIso,
              },
              {
                id: `sim_out_${Date.now() + 1}`,
                wamid: null,
                direction: "outbound",
                phone: "919876543210",
                billId: data.bill.id,
                payload: data.outboundMessage,
                deliveryStatus: "sent",
                retryCount: 0,
                nextRetryAt: null,
                createdAt: new Date(Date.now() + 1).toISOString(),
              }
            );
          }
        } else if (action === "upi_payment_received") {
          if (data.receiptRecord) {
            newRecords.push(data.receiptRecord);
          } else if (data.receiptMessage) {
            newRecords.push({
              id: `sim_pay_${Date.now()}`,
              wamid: null,
              direction: "outbound",
              phone: data.bill?.customerPhone || "919876543210",
              billId: data.bill?.id || null,
              payload: data.receiptMessage,
              deliveryStatus: "sent",
              retryCount: 0,
              nextRetryAt: null,
              createdAt: nowIso,
            });
          }
        }

        if (newRecords.length > 0) {
          saveBotMessages(mergeBotMessages(loadBotMessages(), newRecords));
        }

        onSandboxMutated();
        onClose();
        onNavigateTab?.("bot");
        if (action === "whatsapp_voice_note" && data.bill) {
          onNotifyToast?.(
            `Simulated WhatsApp Voice → #${data.bill.shortSeal} (₹${fromPaise(data.bill.grandTotalPaise).toLocaleString("en-IN")})`
          );
        } else {
          onNotifyToast?.(
            `⚡ UPI payment reconciled → ${data.bill?.status || "PAID"}!`
          );
        }
      } else {
        onNotifyToast?.(data.error || "Sandbox simulation failed.");
      }
    } catch {
      onNotifyToast?.("Network issue running sandbox simulation.");
    } finally {
      setSimBusy(null);
    }
  };

  const handleClearAllBills = async () => {
    setClearBusy(true);
    try {
      const res = await fetch("/api/bills", { method: "DELETE" });
      if (!res.ok) {
        onNotifyToast?.("Could not clear SQLite ledger.");
        return;
      }
      clearStoredBillsAndBotCache();
      onBillsCleared?.();
      onSandboxMutated();
      onClose();
      onNotifyToast?.("🗑️ Cleared all bills & WhatsApp chat feed.");
    } catch {
      onNotifyToast?.("Network error while clearing bills.");
    } finally {
      setClearBusy(false);
    }
  };

  return (
    <>
      {/* 1. AB0 Sandbox Simulator Sheet */}
      <BottomSheet
        isOpen={activeSheet === "simulator"}
        onClose={onClose}
        title="⚡ AB0 Closed-Loop Sandbox Simulator"
        subtitle="Trigger external webhooks live in Zero-Key Docker or Cloud mode:"
      >
        <div className="space-y-3">
          <button
            type="button"
            disabled={simBusy !== null}
            onClick={() => void runSandboxAction("whatsapp_voice_note")}
            className="w-full min-h-12 p-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-xs text-left flex items-center justify-between disabled:opacity-50"
          >
            <span>
              {simBusy === "whatsapp_voice_note"
                ? "Simulating Inbound Voice Note..."
                : "1. Inbound WhatsApp Voice Note Webhook"}
            </span>
            <span>→</span>
          </button>

          <button
            type="button"
            disabled={simBusy !== null}
            onClick={() => void runSandboxAction("upi_payment_received")}
            className="w-full min-h-12 p-3.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-extrabold text-xs text-left flex items-center justify-between disabled:opacity-50"
          >
            <span>
              {simBusy === "upi_payment_received"
                ? "Reconciling UPI Callback..."
                : "2. Inbound UPI Payment Callback (Auto-Paid)"}
            </span>
            <span>→</span>
          </button>
        </div>
      </BottomSheet>

      {/* 2. Hackathon Demo Video Sheet */}
      <BottomSheet
        isOpen={activeSheet === "demo"}
        onClose={onClose}
        title="🎬 Hackathon Demo Video"
        subtitle="BoliBill — Voice-to-WhatsApp Quotes, Bills & UPI Links | Scaler × Wispr Flow Hackathon"
      >
        <div className="space-y-3">
          {activeSheet === "demo" && embedUrl ? (
            <div className="w-full aspect-video rounded-2xl overflow-hidden bg-slate-950 border border-slate-200 shadow-sm">
              <iframe
                src={embedUrl}
                title="BoliBill — Voice-to-WhatsApp Quotes, Bills & UPI Links | Scaler × Wispr Flow Hackathon"
                className="w-full h-full border-0"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                referrerPolicy="strict-origin-when-cross-origin"
                allowFullScreen
              />
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 text-center">
              Embedded preview unavailable for this URL. Use the button below to
              open directly.
            </div>
          )}

          <a
            href={resolvedVideoUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-12 w-full flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-extrabold text-slate-900"
          >
            <ExternalLink className="h-4 w-4 text-rose-700" />
            Watch on YouTube
          </a>
        </div>
      </BottomSheet>

      {/* 3. Top 50 Trade Keyterms Sheet */}
      <BottomSheet
        isOpen={activeSheet === "keyterms"}
        onClose={onClose}
        title="🎯 Saaras v4 Dynamic Trade Keyterms"
        subtitle="Auto-extracted from SQLite Rate Memory & historical bills"
      >
        {loadingData ? (
          <p className="text-xs font-medium text-slate-500 py-4 text-center">
            Loading trade keyterms...
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5 p-3 rounded-xl bg-slate-50 border border-slate-200">
            {keyterms.map((k) => (
              <span
                key={k}
                className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-mono font-semibold text-slate-800"
              >
                {k}
              </span>
            ))}
          </div>
        )}
      </BottomSheet>

      {/* 4. Clear All Bills Confirmation Sheet */}
      <BottomSheet
        isOpen={activeSheet === "clear"}
        onClose={onClose}
        title={`🗑️ ${t.clearBillsTitle}`}
        subtitle={t.clearBillsSubtitle}
      >
        <div className="space-y-3">
          <button
            type="button"
            disabled={clearBusy}
            onClick={() => void handleClearAllBills()}
            className="w-full min-h-12 px-4 rounded-xl bg-rose-700 hover:bg-rose-800 text-white font-extrabold text-xs flex items-center justify-center gap-2 shadow transition disabled:opacity-50"
          >
            {clearBusy ? t.processingBtn : t.clearBillsConfirmBtn}
          </button>
          <button
            type="button"
            disabled={clearBusy}
            onClick={onClose}
            className="w-full min-h-12 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs"
          >
            {t.cancel}
          </button>
        </div>
      </BottomSheet>
    </>
  );
}
