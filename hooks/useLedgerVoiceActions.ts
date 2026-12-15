"use client";

import { useCallback, useEffect, useRef } from "react";
import type { LedgerBillRow, TargetLanguage } from "@/lib/types";
import { isBillPayable, ledgerRowToClientBill } from "@/lib/clientMappers";
import { fromPaise } from "@/lib/paise";
import { targetLangToSpeechLocale, type SpeechLocale } from "@/lib/speech";
import { detectLedgerIntent } from "@/lib/voiceParser";

export interface UseLedgerVoiceActionsOptions {
  ownerLang: TargetLanguage;
  dbBills: LedgerBillRow[];
  onBanner: (message: string | null) => void;
  onNotifyToast: (message: string) => void;
  onReadback: (text: string, lang: SpeechLocale, forcePlay?: boolean) => void;
  onLedgerMutated: () => void;
}

export interface UseLedgerVoiceActionsResult {
  executeLedgerVoiceIntent: (transcript: string) => Promise<boolean>;
}

/**
 * Unified executor for spoken ledger intents (`daily_sale`, `top_debtors`,
 * `pending_summary`, `send_reminder`, `customer_balance`, `record_payment`).
 * Routes all spoken responses through `targetLangToSpeechLocale(ownerLang)` and
 * cancels in-flight requests cleanly on unmount.
 */
export function useLedgerVoiceActions({
  ownerLang,
  dbBills,
  onBanner,
  onNotifyToast,
  onReadback,
  onLedgerMutated,
}: UseLedgerVoiceActionsOptions): UseLedgerVoiceActionsResult {
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  const executeLedgerVoiceIntent = useCallback(
    async (transcript: string): Promise<boolean> => {
      const intent = detectLedgerIntent(transcript);
      if (intent.type === "bill_parse") {
        return false;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const speechLocale = targetLangToSpeechLocale(ownerLang);

      try {
        if (intent.type === "daily_sale") {
          const res = await fetch("/api/bills", { signal: controller.signal });
          if (controller.signal.aborted || !mountedRef.current) return true;

          if (res.ok) {
            const data = (await res.json()) as { bills?: LedgerBillRow[] };
            if (controller.signal.aborted || !mountedRef.current) return true;

            const todayIso = new Date().toISOString().slice(0, 10);
            const todayTotalPaise = (data.bills || [])
              .filter(
                (b) =>
                  b.createdAt.startsWith(todayIso) &&
                  b.status !== "SUPERSEDED" &&
                  b.status !== "VOIDED" &&
                  b.status !== "INTEGRITY_FAILED"
              )
              .reduce((sum, b) => sum + b.grandTotalPaise, 0);
            const msg = `Aaj ki kul sale: ₹${fromPaise(todayTotalPaise).toLocaleString("en-IN")}`;
            onBanner(msg);
            onReadback(msg, speechLocale, true);
          } else {
            onNotifyToast("Could not load today's sale summary.");
          }
          return true;
        }

        if (intent.type === "top_debtors") {
          const res = await fetch("/api/ledger/query", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              query: transcript,
              bills: dbBills,
              responseLang: ownerLang,
            }),
            signal: controller.signal,
          });
          if (controller.signal.aborted || !mountedRef.current) return true;

          if (res.ok) {
            const data = (await res.json()) as { answer?: string };
            if (controller.signal.aborted || !mountedRef.current) return true;

            const msg = data.answer || "Kul udhaar check complete.";
            onBanner(msg);
            onReadback(msg, speechLocale, true);
          } else {
            onNotifyToast("Could not load top debtors summary.");
          }
          return true;
        }

        if (intent.type === "pending_summary") {
          const res = await fetch(
            `/api/ledger/briefing?lang=${encodeURIComponent(ownerLang)}`,
            { signal: controller.signal }
          );
          if (controller.signal.aborted || !mountedRef.current) return true;

          if (res.ok) {
            const data = (await res.json()) as { script?: string };
            if (controller.signal.aborted || !mountedRef.current) return true;

            const msg = data.script || "Kul udhaar check complete.";
            onBanner(msg);
            onReadback(msg, speechLocale, true);
          } else {
            onNotifyToast("Could not load pending udhaar summary.");
          }
          return true;
        }

        if (intent.type === "send_reminder") {
          const res = await fetch("/api/bills", { signal: controller.signal });
          if (controller.signal.aborted || !mountedRef.current) return true;

          if (!res.ok) {
            onNotifyToast("Could not load bills for reminder.");
            return true;
          }
          const data = (await res.json()) as { bills?: LedgerBillRow[] };
          if (controller.signal.aborted || !mountedRef.current) return true;

          const unpaid = (data.bills || []).filter(isBillPayable);
          const q = intent.customerQuery?.trim().toLowerCase();
          const target = q
            ? unpaid.find((b) =>
                b.customerName
                  .toLowerCase()
                  .includes(q.replace(/\s+ji$/i, "").trim())
              )
            : [...unpaid].sort(
                (a, b) => b.balanceDuePaise - a.balanceDuePaise
              )[0];

          if (!target) {
            const msg = q
              ? `${intent.customerQuery} par koi pending udhaar nahi mila.`
              : "Koi pending udhaar nahi hai — sab clear hai.";
            onBanner(msg);
            onReadback(msg, speechLocale, true);
            return true;
          }

          const nudgeRes = await fetch("/api/nudges/dispatch", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              billId: target.id,
              tone: "gentle",
              preview: false,
              force: true,
              billSnapshot: ledgerRowToClientBill(target),
            }),
            signal: controller.signal,
          });
          if (controller.signal.aborted || !mountedRef.current) return true;

          if (nudgeRes.ok) {
            const nudgeData = (await nudgeRes.json()) as {
              message?: string;
              amountPaise?: number;
            };
            if (controller.signal.aborted || !mountedRef.current) return true;

            const dueStr = fromPaise(
              nudgeData.amountPaise ?? target.balanceDuePaise
            ).toLocaleString("en-IN");
            const cleanName = target.customerName.trim();
            const addressedName = /\b(ji|sir|bhau|saheb|bhai|madam)\b/i.test(
              cleanName
            )
              ? cleanName
              : `${cleanName} ji`;
            const spoken = `${addressedName} ko ₹${dueStr} ka reminder bhej diya gaya hai.`;
            onBanner(
              `${spoken}${nudgeData.message ? ` ("${nudgeData.message}")` : ""}`
            );
            onNotifyToast(
              `🔔 Reminder sent to ${target.customerName} (₹${dueStr})`
            );
            onReadback(spoken, speechLocale, true);
            onLedgerMutated();
          } else {
            const errData = (await nudgeRes.json().catch(() => ({}))) as {
              error?: string;
            };
            const errMsg = errData.error || "Could not dispatch reminder.";
            onBanner(errMsg);
            onNotifyToast(errMsg);
          }
          return true;
        }

        if (intent.type === "customer_balance") {
          const res = await fetch("/api/ledger/query", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              query: transcript,
              bills: dbBills,
              responseLang: ownerLang,
            }),
            signal: controller.signal,
          });
          if (controller.signal.aborted || !mountedRef.current) return true;

          if (res.ok) {
            const data = (await res.json()) as { answer?: string };
            if (controller.signal.aborted || !mountedRef.current) return true;

            const msg =
              data.answer ||
              `${intent.customerQuery} par koi pending bill nahi mila.`;
            onBanner(msg);
            onReadback(msg, speechLocale, true);
          } else {
            onNotifyToast("Could not query customer balance.");
          }
          return true;
        }

        if (intent.type === "record_payment") {
          const res = await fetch(
            `/api/bills?customer=${encodeURIComponent(intent.customerQuery)}`,
            { signal: controller.signal }
          );
          if (controller.signal.aborted || !mountedRef.current) return true;

          if (!res.ok) {
            onNotifyToast("Could not load customer bills for payment.");
            return true;
          }
          const data = (await res.json()) as { bills?: LedgerBillRow[] };
          if (controller.signal.aborted || !mountedRef.current) return true;

          const target = (data.bills || []).find(isBillPayable);
          if (!target) {
            const msg = `${intent.customerQuery} par koi unpaid bill nahi mila.`;
            onBanner(msg);
            onNotifyToast(msg);
            onReadback(msg, speechLocale, true);
            return true;
          }

          const payRes = await fetch(
            `/api/bills/${encodeURIComponent(target.id)}/payment`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                amountPaise: intent.amountPaise,
                mode: intent.mode,
                billSnapshot: ledgerRowToClientBill(target),
              }),
              signal: controller.signal,
            }
          );
          if (controller.signal.aborted || !mountedRef.current) return true;

          if (payRes.ok) {
            const payData = (await payRes.json()) as {
              status: string;
              balanceDuePaise: number;
            };
            if (controller.signal.aborted || !mountedRef.current) return true;

            const msg = `${target.customerName} ke ₹${intent.amountRupees.toLocaleString("en-IN")} jama hue (${payData.status}). Baaki: ₹${fromPaise(payData.balanceDuePaise).toLocaleString("en-IN")}.`;
            onBanner(msg);
            onNotifyToast(
              `✓ Recorded ₹${intent.amountRupees.toLocaleString("en-IN")} payment`
            );
            onReadback(msg, speechLocale, true);
            onLedgerMutated();
          } else {
            const errData = (await payRes.json().catch(() => ({}))) as {
              error?: string;
            };
            const errMsg =
              errData.error ||
              `Payment rejected (${payRes.status}) for ${target.customerName}.`;
            onBanner(errMsg);
            onNotifyToast(errMsg);
            onReadback(errMsg, speechLocale, true);
          }
          return true;
        }
      } catch {
        if (controller.signal.aborted || !mountedRef.current) return true;
        onNotifyToast("Network issue processing voice ledger command.");
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
      }

      return true;
    },
    [dbBills, onBanner, onLedgerMutated, onNotifyToast, onReadback, ownerLang]
  );

  return { executeLedgerVoiceIntent };
}
