"use client";

import React, { useEffect, useState } from "react";
import { Download } from "lucide-react";
import BottomSheet from "@/components/ui/BottomSheet";
import type { LedgerBillRow } from "@/lib/ledgerService";
import { fromPaise } from "@/lib/paise";

interface WorkspaceSheetsProps {
  activeSheet: "simulator" | "pilot" | "keyterms" | null;
  onClose: () => void;
  onSandboxMutated: () => void;
  onNavigateTab?: (tab: "create" | "khata" | "bot") => void;
  onNotifyToast?: (message: string) => void;
}

interface PilotMetricsResponse {
  totalBills: number;
  totalEvents: number;
  medianTimeToBillMs: number;
  speakFixRatePct: number;
  languageBreakdown: Record<string, number>;
}

export default function WorkspaceSheets({
  activeSheet,
  onClose,
  onSandboxMutated,
  onNavigateTab,
  onNotifyToast,
}: WorkspaceSheetsProps) {
  const [simBusy, setSimBusy] = useState<string | null>(null);
  const [metrics, setMetrics] = useState<PilotMetricsResponse | null>(null);
  const [keyterms, setKeyterms] = useState<string[]>([]);
  const [loadingData, setLoadingData] = useState(false);

  useEffect(() => {
    if (activeSheet === "pilot") {
      setLoadingData(true);
      fetch("/api/metrics")
        .then((r) => r.json())
        .then((data: PilotMetricsResponse) => setMetrics(data))
        .catch(() => {})
        .finally(() => setLoadingData(false));
    } else if (activeSheet === "keyterms") {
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
        error?: string;
      };
      if (res.ok) {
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

      {/* 2. Shirpur Field Pilot Telemetry Sheet */}
      <BottomSheet
        isOpen={activeSheet === "pilot"}
        onClose={onClose}
        title="📊 Shirpur Field Pilot Telemetry"
        subtitle="Real-time metrics queried from embedded SQLite ledger"
      >
        {loadingData ? (
          <p className="text-xs font-medium text-slate-500 py-4 text-center">
            Loading telemetry...
          </p>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                <span className="text-[10px] font-bold text-emerald-800 block">
                  Bills in SQLite
                </span>
                <span className="text-lg font-extrabold font-mono text-emerald-950 tabular-nums">
                  {metrics?.totalBills ?? 0}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-[10px] font-bold text-slate-500 block">
                  Median Time-to-Bill
                </span>
                <span className="text-lg font-extrabold font-mono text-slate-900 tabular-nums">
                  {metrics && metrics.medianTimeToBillMs > 0
                    ? `${(metrics.medianTimeToBillMs / 1000).toFixed(1)}s`
                    : "—"}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-[10px] font-bold text-slate-500 block">
                  Pilot Events Logged
                </span>
                <span className="text-lg font-extrabold font-mono text-slate-900 tabular-nums">
                  {metrics?.totalEvents ?? 0}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-[10px] font-bold text-slate-500 block">
                  Speak Fix Rate
                </span>
                <span className="text-lg font-extrabold font-mono text-emerald-700 tabular-nums">
                  {metrics?.speakFixRatePct ?? 0}%
                </span>
              </div>
            </div>

            <a
              href="/api/metrics?format=csv"
              className="min-h-12 w-full flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-extrabold text-slate-900"
            >
              <Download className="h-4 w-4 text-emerald-700" />
              Export Pilot Telemetry CSV
            </a>
          </div>
        )}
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
    </>
  );
}
