"use client";

import React, { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import BottomSheet from "@/components/ui/BottomSheet";
import {
  extractSimulatedBotRecords,
  ledgerRowToClientBill,
  type SimulatedSandboxResponse,
} from "@/lib/clientMappers";
import { getUiStrings } from "@/lib/i18n";
import { fromPaise } from "@/lib/paise";
import {
  DEFAULT_DEMO_VIDEO_URL,
  normalizeDemoVideoUrl,
  toYouTubeEmbedUrl,
} from "@/lib/publicConfig";
import {
  clearStoredBillsAndBotCache,
  loadBotMessages,
  mergeBotMessages,
  saveBotMessages,
  upsertBill,
} from "@/lib/storage";
import type { TargetLanguage } from "@/lib/types";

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
    normalizeDemoVideoUrl(demoVideoUrl) ||
    normalizeDemoVideoUrl(process.env.NEXT_PUBLIC_DEMO_VIDEO_URL) ||
    DEFAULT_DEMO_VIDEO_URL;
  const embedUrl = toYouTubeEmbedUrl(resolvedVideoUrl);

  useEffect(() => {
    if (activeSheet !== "keyterms") return;
    const controller = new AbortController();
    setLoadingData(true);

    fetch("/api/voice", { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { keyterms?: string[] } | null) => {
        if (!controller.signal.aborted && data) {
          setKeyterms(data.keyterms || []);
        }
      })
      .catch(() => {
        // ignore abort or offline error
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingData(false);
        }
      });

    return () => {
      controller.abort();
    };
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
      const data = (await res.json().catch(() => ({}))) as
        SimulatedSandboxResponse & { error?: string };

      if (res.ok) {
        if (data.bill?.id) {
          upsertBill(ledgerRowToClientBill(data.bill));
        }

        const newRecords = extractSimulatedBotRecords(action, data);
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
        closeLabel={t.closeSheetLabel}
        title={`⚡ ${t.simulatorSheetTitle}`}
        subtitle={t.simulatorSheetSubtitle}
      >
        <div className="space-y-3">
          <button
            type="button"
            disabled={simBusy !== null}
            onClick={() => void runSandboxAction("whatsapp_voice_note")}
            className="w-full min-h-12 p-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-xs text-left flex items-center justify-between gap-2 disabled:opacity-50 transition"
          >
            <span>
              {simBusy === "whatsapp_voice_note"
                ? t.processingBtn
                : t.simVoiceWebhookBtn}
            </span>
            <span aria-hidden="true">→</span>
          </button>

          <button
            type="button"
            disabled={simBusy !== null}
            onClick={() => void runSandboxAction("upi_payment_received")}
            className="w-full min-h-12 p-3.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-extrabold text-xs text-left flex items-center justify-between gap-2 disabled:opacity-50 transition"
          >
            <span>
              {simBusy === "upi_payment_received"
                ? t.processingBtn
                : t.simUpiWebhookBtn}
            </span>
            <span aria-hidden="true">→</span>
          </button>
        </div>
      </BottomSheet>

      {/* 2. Hackathon Demo Video Sheet */}
      <BottomSheet
        isOpen={activeSheet === "demo"}
        onClose={onClose}
        closeLabel={t.closeSheetLabel}
        title={`🎬 ${t.menuDemoVideo}`}
        subtitle={t.demoVideoSheetSubtitle}
      >
        <div className="space-y-3">
          {activeSheet === "demo" && embedUrl ? (
            <div className="w-full aspect-video rounded-2xl overflow-hidden bg-slate-950 border border-slate-200 shadow-sm">
              <iframe
                src={embedUrl}
                title={t.demoVideoSheetSubtitle}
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
            className="min-h-12 w-full flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-extrabold text-slate-900 transition"
          >
            <ExternalLink
              className="h-4 w-4 text-rose-700"
              aria-hidden="true"
            />
            {t.watchOnYoutubeBtn}
          </a>
        </div>
      </BottomSheet>

      {/* 3. Top 50 Trade Keyterms Sheet */}
      <BottomSheet
        isOpen={activeSheet === "keyterms"}
        onClose={onClose}
        closeLabel={t.closeSheetLabel}
        title={`🎯 ${t.menuTradeKeyterms}`}
        subtitle={t.keytermsSheetSubtitle}
      >
        {loadingData ? (
          <p
            role="status"
            aria-live="polite"
            className="text-xs font-medium text-slate-600 py-4 text-center"
          >
            {t.loadingKeyterms}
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
        closeLabel={t.closeSheetLabel}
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
            className="w-full min-h-12 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-bold text-xs transition"
          >
            {t.cancel}
          </button>
        </div>
      </BottomSheet>
    </>
  );
}
