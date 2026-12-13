"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  ExternalLink,
  MessageCircle,
  Mic,
  Search,
  ShieldCheck,
  Volume2,
} from "lucide-react";
import type {
  Bill,
  BusinessProfile,
  CustomerRecord,
  ReminderTone,
  TargetLanguage,
} from "@/lib/types";
import type { LedgerBillRow, RevisionDiff } from "@/lib/ledgerService";
import { fromPaise, toPaise } from "@/lib/paise";
import {
  detectLedgerIntent,
  disambiguateCustomerMatches,
  getLanguageChipLabel,
  getShortLanguageLabel,
} from "@/lib/voiceParser";
import { getUiStrings } from "@/lib/i18n";
import { normalizeTargetLanguage } from "@/lib/translateBridge";
import { speakReadback, stopSpeaking, targetLangToSpeechLocale } from "@/lib/speech";
import { ledgerRowToClientBill } from "@/lib/clientMappers";
import { useVoiceCapture } from "@/lib/useVoiceCapture";
import {
  buildReminderText,
  buildVerifyPath,
} from "@/lib/exportHelpers";
import { loadBills, saveReturnContext } from "@/lib/storage";
import BottomSheet from "@/components/ui/BottomSheet";

interface CustomerSummaryGroup {
  customerId: string;
  customerName: string;
  phone: string | null;
  preferredLang?: TargetLanguage;
  preferredLangExplicit?: boolean;
  billCount: number;
  totalBilledPaise: number;
  totalPaidPaise: number;
  runningBalancePaise: number;
}

interface CustomerKhataTabProps {
  profile: BusinessProfile;
  ownerLang?: TargetLanguage;
  engineMode: "local-zero-key" | "gemini-cloud" | "sarvam-cloud";
  refreshKey?: number;
  onLedgerChanged?: () => void;
  onOpenBillInCreate?: (bill: Bill) => void;
  onNotifyToast?: (message: string) => void;
}

export default function CustomerKhataTab({
  profile,
  ownerLang = "en",
  engineMode,
  refreshKey = 0,
  onLedgerChanged,
  onOpenBillInCreate,
  onNotifyToast,
}: CustomerKhataTabProps) {
  const t = getUiStrings(ownerLang);
  const voiceEngine: "local-zero-key" | "sarvam-cloud" =
    engineMode === "sarvam-cloud" ? "sarvam-cloud" : "local-zero-key";
  const [bills, setBills] = useState<LedgerBillRow[]>([]);
  const [customers, setCustomers] = useState<CustomerSummaryGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [briefingText, setBriefingText] = useState<string | null>(null);
  const [briefingSpeaking, setBriefingSpeaking] = useState(false);

  // Spoken / text balance query state
  const [queryText, setQueryText] = useState("");
  const [queryBusy, setQueryBusy] = useState(false);
  const [queryAnswer, setQueryAnswer] = useState<string | null>(null);
  const [matchedCustomerIds, setMatchedCustomerIds] = useState<
    string[] | null
  >(null);
  const [disambiguationOptions, setDisambiguationOptions] = useState<
    CustomerRecord[]
  >([]);
  const [pendingVoicePayment, setPendingVoicePayment] = useState<{
    amountPaise: number;
    amountRupees: number;
    mode: string;
  } | null>(null);

  // Record Payment Sheet
  const [payBill, setPayBill] = useState<LedgerBillRow | null>(null);
  const [payAmountRupees, setPayAmountRupees] = useState("");
  const [payMode, setPayMode] = useState<"UPI" | "Cash">("UPI");
  const [payBusy, setPayBusy] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);

  // Add Scope v2 Sheet
  const [scopeBill, setScopeBill] = useState<LedgerBillRow | null>(null);
  const [scopeText, setScopeText] = useState("");
  const [scopeBusy, setScopeBusy] = useState(false);
  const [scopeResult, setScopeResult] = useState<{
    bill: LedgerBillRow;
    diff: RevisionDiff | null;
  } | null>(null);

  // Remind Sheet
  const [remindBill, setRemindBill] = useState<LedgerBillRow | null>(null);
  const [remindTone, setRemindTone] = useState<ReminderTone>("Gentle");
  const [remindLang, setRemindLang] = useState<TargetLanguage>("hi");
  const [remindLangOverridden, setRemindLangOverridden] = useState(false);
  const [nudgePreview, setNudgePreview] = useState<string | null>(null);
  const [nudgeBusy, setNudgeBusy] = useState(false);
  const [nudgeSpeaking, setNudgeSpeaking] = useState(false);
  const [nudgeAudioNotice, setNudgeAudioNotice] = useState<string | null>(null);

  const fetchLedger = useCallback(async () => {
    try {
      const res = await fetch("/api/bills");
      if (res.ok) {
        const data = (await res.json()) as {
          bills?: LedgerBillRow[];
          customers?: CustomerSummaryGroup[];
        };
        setBills(data.bills || []);
        setCustomers(data.customers || []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const local = loadBills();
        if (local.length > 0) {
          await fetch("/api/bills/sync", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ bills: local }),
          });
        }
      } catch {
        // ignore offline sync error
      }
      if (active) {
        await fetchLedger();
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [fetchLedger, refreshKey]);

  const totalReceivablePaise = bills.reduce(
    (sum, b) =>
      sum +
      (b.status !== "PAID" &&
      b.status !== "SUPERSEDED" &&
      b.status !== "VOIDED" &&
      b.status !== "INTEGRITY_FAILED"
        ? b.balanceDuePaise
        : 0),
    0
  );

  const handleMorningBriefing = async () => {
    if (briefingSpeaking) {
      stopSpeaking();
      setBriefingSpeaking(false);
      return;
    }
    try {
      const res = await fetch(
        `/api/ledger/briefing?lang=${encodeURIComponent(ownerLang)}`
      );
      if (res.ok) {
        const data = (await res.json()) as { script?: string };
        const script =
          data.script || "Morning summary unavailable.";
        setBriefingText(script);
        speakReadback(
          script,
          targetLangToSpeechLocale(ownerLang),
          voiceEngine,
          () => setBriefingSpeaking(true),
          () => setBriefingSpeaking(false)
        );
      }
    } catch {
      setBriefingText("Briefing unavailable.");
    }
  };

  const recordVoicePaymentForCustomer = async (
    customerId: string,
    customerName: string,
    payment: { amountPaise: number; amountRupees: number; mode: string }
  ) => {
    const target = bills.find(
      (b) =>
        b.customerId === customerId &&
        b.status !== "PAID" &&
        b.status !== "SUPERSEDED" &&
        b.status !== "VOIDED" &&
        b.status !== "INTEGRITY_FAILED" &&
        b.balanceDuePaise > 0
    );
    if (!target) {
      const msg = `${customerName} par koi unpaid bill nahi mila.`;
      setQueryAnswer(msg);
      speakReadback(msg, "hi-IN", voiceEngine);
      return;
    }

    const payRes = await fetch(`/api/bills/${target.id}/payment`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        amountPaise: payment.amountPaise,
        mode: payment.mode,
      }),
    });
    if (payRes.ok) {
      const payData = (await payRes.json()) as {
        status: string;
        balanceDuePaise: number;
      };
      const ans = `${target.customerName} ke ₹${payment.amountRupees.toLocaleString("en-IN")} jama hue (${payData.status}). Baaki: ₹${fromPaise(payData.balanceDuePaise).toLocaleString("en-IN")}.`;
      setQueryAnswer(ans);
      speakReadback(ans, "hi-IN", voiceEngine);
      await fetchLedger();
      onLedgerChanged?.();
      onNotifyToast?.(
        `Recorded ₹${payment.amountRupees.toLocaleString("en-IN")} payment from ${target.customerName}`
      );
    } else {
      const errData = (await payRes.json().catch(() => ({}))) as {
        error?: string;
      };
      const errMsg =
        errData.error ||
        `Payment rejected (${payRes.status}) for ${target.customerName}.`;
      setQueryAnswer(errMsg);
      onNotifyToast?.(errMsg);
    }
  };

  const handleRunBalanceQuery = async (
    overrideText?: string,
    exactCustomerId?: string
  ) => {
    const q = (overrideText ?? queryText).trim();
    if (!q && !exactCustomerId) {
      setQueryAnswer(null);
      setMatchedCustomerIds(null);
      setDisambiguationOptions([]);
      setPendingVoicePayment(null);
      return;
    }

    if (exactCustomerId) {
      const group = customers.find((c) => c.customerId === exactCustomerId);
      setDisambiguationOptions([]);
      setMatchedCustomerIds([exactCustomerId]);
      if (group) {
        if (pendingVoicePayment) {
          const payment = pendingVoicePayment;
          setPendingVoicePayment(null);
          await recordVoicePaymentForCustomer(
            group.customerId,
            group.customerName,
            payment
          );
          return;
        }
        const billWord = group.billCount === 1 ? "bill" : "bills";
        const ans = `${group.customerName}: ₹${fromPaise(group.runningBalancePaise).toLocaleString("en-IN")} baaki (${group.billCount} ${billWord})`;
        setQueryAnswer(ans);
        speakReadback(ans, "hi-IN", voiceEngine);
        return;
      }
    }

    setQueryBusy(true);
    try {
      const apiRes = await fetch("/api/ledger/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: q,
          customers,
          bills,
          responseLang: ownerLang,
        }),
      });
      if (apiRes.ok) {
        const data = (await apiRes.json()) as {
          intent?: string;
          answer?: string;
          matchedCustomerIds?: string[];
          needsDisambiguation?: boolean;
          disambiguationOptions?: CustomerRecord[];
          reminderBillId?: string;
          paymentIntent?: {
            amountPaise: number;
            amountRupees: number;
            mode: string;
          } | null;
        };

        const ids = data.matchedCustomerIds || [];
        setMatchedCustomerIds(ids.length > 0 ? ids : null);

        if (data.needsDisambiguation && data.disambiguationOptions?.length) {
          setPendingVoicePayment(
            data.intent === "record_payment" ? data.paymentIntent || null : null
          );
          setDisambiguationOptions(data.disambiguationOptions);
          setQueryAnswer(
            data.answer || `Multiple customers match "${q}". Select below:`
          );
          return;
        }

        setDisambiguationOptions([]);

        if (data.intent === "send_reminder" && data.reminderBillId) {
          setPendingVoicePayment(null);
          const target = bills.find((b) => b.id === data.reminderBillId);
          if (target) {
            const resolved = normalizeTargetLanguage(
              target.customerLang || ownerLang
            );
            setQueryAnswer(
              data.answer || `Reminder ready for ${target.customerName}.`
            );
            setRemindBill(target);
            setRemindTone("Gentle");
            setRemindLang(resolved);
            setRemindLangOverridden(false);
            setNudgePreview(null);
            setNudgeAudioNotice(null);
            void dispatchNudgeRequest(target, "Gentle", resolved, false, true);
            return;
          }
        }

        if (
          data.intent === "record_payment" &&
          ids.length === 1 &&
          data.paymentIntent
        ) {
          setPendingVoicePayment(null);
          const group = customers.find((c) => c.customerId === ids[0]);
          if (group) {
            await recordVoicePaymentForCustomer(
              group.customerId,
              group.customerName,
              data.paymentIntent
            );
            return;
          }
        }

        setPendingVoicePayment(null);
        const ans =
          data.answer || `No saved customer found matching "${q}".`;
        setQueryAnswer(ans);
        speakReadback(ans, "hi-IN", voiceEngine);
        return;
      }
    } catch {
      // Offline / network fallback below using deterministic parser
    } finally {
      setQueryBusy(false);
    }

    const intent = detectLedgerIntent(q);
    const customerRecords: CustomerRecord[] = customers.map((c) => ({
      id: c.customerId,
      name: c.customerName,
      phone: c.phone,
      preferredLang: c.preferredLang || "en",
      preferredLangExplicit: c.preferredLangExplicit,
      createdAt: "",
    }));

    if (intent.type === "daily_sale") {
      setPendingVoicePayment(null);
      setMatchedCustomerIds(null);
      const todayIso = new Date().toISOString().slice(0, 10);
      const todaysTotal = bills
        .filter(
          (b) =>
            b.createdAt.startsWith(todayIso) &&
            b.status !== "SUPERSEDED" &&
            b.status !== "VOIDED" &&
            b.status !== "INTEGRITY_FAILED"
        )
        .reduce((sum, b) => sum + b.grandTotalPaise, 0);
      const ans = `Aaj ki kul sale: ₹${fromPaise(todaysTotal).toLocaleString("en-IN")}`;
      setQueryAnswer(ans);
      setDisambiguationOptions([]);
      speakReadback(ans, "hi-IN", voiceEngine);
      return;
    }

    if (intent.type === "pending_summary") {
      setPendingVoicePayment(null);
      setMatchedCustomerIds(null);
      const ans = `Kul pending udhaar: ₹${fromPaise(totalReceivablePaise).toLocaleString("en-IN")}`;
      setQueryAnswer(ans);
      setDisambiguationOptions([]);
      speakReadback(ans, "hi-IN", voiceEngine);
      return;
    }

    if (intent.type === "top_debtors") {
      setPendingVoicePayment(null);
      const debtors = [...customers]
        .filter((c) => c.runningBalancePaise > 0)
        .sort((a, b) => b.runningBalancePaise - a.runningBalancePaise)
        .slice(0, 3);
      setMatchedCustomerIds(
        debtors.length > 0 ? debtors.map((d) => d.customerId) : null
      );
      const ans =
        debtors.length > 0
          ? `Sabse zyada baaki: ${debtors
              .map(
                (d) =>
                  `${d.customerName} (₹${fromPaise(d.runningBalancePaise).toLocaleString("en-IN")})`
              )
              .join(", ")}`
          : "Koi pending udhaar nahi hai — sab clear hai.";
      setQueryAnswer(ans);
      setDisambiguationOptions([]);
      speakReadback(ans, "hi-IN", voiceEngine);
      return;
    }

    if (intent.type === "send_reminder") {
      setPendingVoicePayment(null);
      const unpaid = bills.filter(
        (b) =>
          b.status !== "PAID" &&
          b.status !== "SUPERSEDED" &&
          b.status !== "VOIDED" &&
          b.status !== "INTEGRITY_FAILED" &&
          b.balanceDuePaise > 0
      );
      const custQ = intent.customerQuery?.trim().toLowerCase();
      const target = custQ
        ? unpaid.find((b) =>
            b.customerName
              .toLowerCase()
              .includes(custQ.replace(/\s+ji$/i, "").trim())
          )
        : [...unpaid].sort((a, b) => b.balanceDuePaise - a.balanceDuePaise)[0];

      setDisambiguationOptions([]);
      if (!target) {
        const ans = custQ
          ? `${intent.customerQuery} par koi pending udhaar nahi mila.`
          : "Koi pending udhaar nahi hai — sab clear hai.";
        setQueryAnswer(ans);
        speakReadback(ans, "hi-IN", voiceEngine);
        return;
      }

      const resolved = normalizeTargetLanguage(target.customerLang || "hi");
      const dueStr = fromPaise(target.balanceDuePaise).toLocaleString("en-IN");
      const ans = `Reminder ready for ${target.customerName} (₹${dueStr}).`;
      setMatchedCustomerIds([target.customerId]);
      setQueryAnswer(ans);
      setRemindBill(target);
      setRemindTone("Gentle");
      setRemindLang(resolved);
      setRemindLangOverridden(false);
      setNudgePreview(null);
      setNudgeAudioNotice(null);
      void dispatchNudgeRequest(target, "Gentle", resolved, false, true);
      return;
    }

    if (intent.type === "record_payment") {
      const match = disambiguateCustomerMatches(
        intent.customerQuery,
        customerRecords
      );
      if (match.needsDisambiguation) {
        setPendingVoicePayment({
          amountPaise: intent.amountPaise,
          amountRupees: intent.amountRupees,
          mode: intent.mode,
        });
        setMatchedCustomerIds(match.matches.map((m) => m.id));
        setDisambiguationOptions(match.matches);
        setQueryAnswer(
          `Multiple customers match "${intent.customerQuery}". Select below to record ₹${intent.amountRupees.toLocaleString("en-IN")} (${intent.mode}):`
        );
        return;
      }

      setPendingVoicePayment(null);
      setDisambiguationOptions([]);
      if (match.exact) {
        setMatchedCustomerIds([match.exact.id]);
        await recordVoicePaymentForCustomer(
          match.exact.id,
          match.exact.name,
          intent
        );
        return;
      }

      setMatchedCustomerIds(null);
      const ans = `No saved customer found matching "${intent.customerQuery}".`;
      setQueryAnswer(ans);
      return;
    }

    setPendingVoicePayment(null);
    const searchName =
      intent.type === "customer_balance" ? intent.customerQuery : q;

    const match = disambiguateCustomerMatches(searchName, customerRecords);
    if (match.needsDisambiguation) {
      setMatchedCustomerIds(match.matches.map((m) => m.id));
      setDisambiguationOptions(match.matches);
      setQueryAnswer(
        `Multiple customers match "${searchName}". Select below:`
      );
      return;
    }

    setDisambiguationOptions([]);
    if (match.exact) {
      const group = customers.find((c) => c.customerId === match.exact?.id);
      if (group) {
        setMatchedCustomerIds([group.customerId]);
        const billWord = group.billCount === 1 ? "bill" : "bills";
        const ans = `${group.customerName}: ₹${fromPaise(group.runningBalancePaise).toLocaleString("en-IN")} baaki (${group.billCount} ${billWord})`;
        setQueryAnswer(ans);
        speakReadback(ans, "hi-IN", voiceEngine);
        return;
      }
    }

    setMatchedCustomerIds(null);
    setQueryAnswer(`No saved customer found matching "${searchName}".`);
  };

  const khataVoice = useVoiceCapture({
    voiceEngine,
    locale: "auto",
    continuous: false,
    withRms: false,
    onTranscript: (spoken) => {
      setQueryText(spoken);
      void handleRunBalanceQuery(spoken);
    },
    onError: (msg) => {
      onNotifyToast?.(msg);
    },
  });

  const handleVoiceBalanceQuery = () => {
    if (khataVoice.isListening) {
      khataVoice.stop();
      return;
    }
    void khataVoice.start();
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payBill) return;
    const rupees = Number(payAmountRupees);
    if (!Number.isFinite(rupees) || rupees <= 0) return;

    setPayBusy(true);
    setPayError(null);
    try {
      const res = await fetch(`/api/bills/${payBill.id}/payment`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amountPaise: toPaise(rupees),
          mode: payMode,
          billSnapshot: ledgerRowToClientBill(payBill),
        }),
      });
      if (res.ok) {
        const name = payBill.customerName;
        setPayBill(null);
        setPayAmountRupees("");
        await fetchLedger();
        onLedgerChanged?.();
        onNotifyToast?.(
          `Recorded ₹${rupees.toLocaleString("en-IN")} payment from ${name}`
        );
      } else {
        const errData = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        setPayError(errData.error || "Payment could not be recorded.");
      }
    } finally {
      setPayBusy(false);
    }
  };

  const handleCreateScopeV2 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scopeBill || !scopeText.trim()) return;
    setScopeBusy(true);
    try {
      const clientBill = ledgerRowToClientBill(scopeBill);
      const parseRes = await fetch("/api/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transcript: scopeText.trim(),
          mode: "scope",
          existingBill: clientBill,
        }),
      });
      if (!parseRes.ok) return;
      const parsed = (await parseRes.json()) as { bill?: Bill };
      if (!parsed.bill) return;

      const saveRes = await fetch("/api/bills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName: scopeBill.customerName,
          phone: scopeBill.customerPhone,
          preferredLang: scopeBill.customerLang,
          docType: scopeBill.docType,
          items: parsed.bill.items,
          gstEnabled: parsed.bill.gstEnabled,
          advancePct: parsed.bill.advancePct,
          parentBillId: scopeBill.id,
          parentBillSnapshot: ledgerRowToClientBill(scopeBill),
        }),
      });
      if (!saveRes.ok) {
        const errData = (await saveRes.json().catch(() => ({}))) as {
          error?: string;
        };
        onNotifyToast?.(
          errData.error || "Could not create Scope v2 revision."
        );
        return;
      }
      const saved = (await saveRes.json()) as { bill?: LedgerBillRow };
      if (saved.bill?.id) {
        const detailRes = await fetch(`/api/bills/${saved.bill.id}`);
        const detail = (await detailRes.json()) as {
          bill: LedgerBillRow;
          revisionDiff: RevisionDiff | null;
        };
        setScopeResult({ bill: detail.bill, diff: detail.revisionDiff });
        await fetchLedger();
        onLedgerChanged?.();
        onNotifyToast?.(
          `Issued SHA-256 sealed Revised v${detail.bill.version}`
        );
      }
    } finally {
      setScopeBusy(false);
    }
  };

  const dispatchNudgeRequest = async (
    targetBill: LedgerBillRow,
    tone: ReminderTone,
    lang: TargetLanguage,
    isOverride: boolean,
    playAudio: boolean
  ) => {
    setNudgeBusy(true);
    setNudgeAudioNotice(null);
    try {
      const res = await fetch("/api/nudges/dispatch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          billId: targetBill.id,
          tone: tone.toLowerCase(),
          targetLang: lang,
          langOverridden: isOverride,
          preview: true,
          synthesizeAudio: playAudio,
          billSnapshot: ledgerRowToClientBill(targetBill),
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          message?: string;
          audioBase64?: string | null;
          spokenFallback?: string | null;
        };
        const msg = data.message || "";
        setNudgePreview(msg);
        if (isOverride) {
          void fetchLedger();
        }
        if (playAudio) {
          if (data.audioBase64 && typeof window !== "undefined") {
            const audio = new Audio(`data:audio/wav;base64,${data.audioBase64}`);
            setNudgeSpeaking(true);
            audio.onended = () => setNudgeSpeaking(false);
            audio.onerror = () => setNudgeSpeaking(false);
            await audio.play().catch(() => setNudgeSpeaking(false));
          } else if (msg) {
            const ttsLocale = targetLangToSpeechLocale(lang);
            void speakReadback(
              msg,
              ttsLocale,
              voiceEngine,
              () => setNudgeSpeaking(true),
              () => setNudgeSpeaking(false),
              {
                fallbackText: data.spokenFallback || msg,
                onFallbackNotice: (notice) => setNudgeAudioNotice(notice),
              }
            );
          }
        }
      }
    } finally {
      setNudgeBusy(false);
    }
  };

  const handleDispatchPreviewAudio = () => {
    if (!remindBill) return;
    if (nudgeSpeaking) {
      stopSpeaking();
      setNudgeSpeaking(false);
      return;
    }
    return dispatchNudgeRequest(
      remindBill,
      remindTone,
      remindLang,
      remindLangOverridden,
      true
    );
  };

  const handleSendWhatsAppReminder = () => {
    if (!remindBill) return;
    const msg =
      nudgePreview ||
      buildReminderText(ledgerRowToClientBill(remindBill), profile, remindTone)
        .message;
    // Persist the dispatched nudge in WhatsApp Bot log when actually sent
    fetch("/api/nudges/dispatch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        billId: remindBill.id,
        tone: remindTone.toLowerCase(),
        targetLang: remindLang,
        langOverridden: remindLangOverridden,
        preview: false,
        force: true,
      }),
    })
      .then(() => onLedgerChanged?.())
      .catch(() => {});

    const digits = remindBill.customerPhone?.replace(/\D/g, "");
    const base =
      digits && digits.length === 10
        ? `https://wa.me/91${digits}`
        : "https://wa.me/";
    window.open(
      `${base}?text=${encodeURIComponent(msg)}`,
      "_blank",
      "noopener,noreferrer"
    );
  };

  const filteredCustomers =
    matchedCustomerIds && matchedCustomerIds.length > 0
      ? customers.filter((c) => matchedCustomerIds.includes(c.customerId))
      : queryText.trim()
        ? (() => {
            const det = detectLedgerIntent(queryText.trim());
            const q =
              "customerQuery" in det && det.customerQuery
                ? det.customerQuery
                : queryText.trim();
            const records: CustomerRecord[] = customers.map((c) => ({
              id: c.customerId,
              name: c.customerName,
              phone: c.phone,
              preferredLang: c.preferredLang || "en",
              preferredLangExplicit: c.preferredLangExplicit,
              createdAt: "",
            }));
            const m = disambiguateCustomerMatches(q, records);
            const matchedSet = new Set(m.matches.map((x) => x.id));
            return matchedSet.size > 0
              ? customers.filter((c) => matchedSet.has(c.customerId))
              : customers;
          })()
        : customers;

  const displayCustomers =
    filteredCustomers.length > 0 ? filteredCustomers : customers;

  return (
    <div className="space-y-4">
      {/* Dark Hero Total Receivable Card + Morning Briefing */}
      <section className="bg-slate-900 text-white rounded-2xl p-4 shadow-md border border-slate-800 space-y-3 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <span className="text-[11px] font-mono uppercase tracking-wider text-emerald-400 font-bold block truncate">
              {t.totalReceivableLabel} · SQLite
            </span>
            <div className="text-2xl sm:text-[30px] leading-tight font-extrabold font-mono tabular-nums mt-0.5 break-all">
              ₹{fromPaise(totalReceivablePaise).toLocaleString("en-IN")}
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleMorningBriefing()}
            className="min-h-11 max-w-full px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 shadow shrink-0 transition"
          >
            <Volume2
              className={`h-4 w-4 shrink-0 ${briefingSpeaking ? "animate-pulse" : ""}`}
            />
            <span className="truncate">
              {briefingSpeaking ? t.stopAudioBtn : t.morningBriefingBtn}
            </span>
          </button>
        </div>

        {briefingText && (
          <div className="p-3 rounded-xl bg-slate-800 border border-slate-700 text-xs text-emerald-200 leading-relaxed">
            🔊 &ldquo;{briefingText}&rdquo;
          </div>
        )}
      </section>

      {/* Spoken / Text Balance Query Bar (Preserved) */}
      <section className="parchi-card rounded-2xl p-4 shadow-xs space-y-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleRunBalanceQuery();
          }}
          className="flex items-center gap-2"
        >
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={queryText}
              onChange={(e) => {
                const nextVal = e.target.value;
                setQueryText(nextVal);
                if (!nextVal.trim()) {
                  setMatchedCustomerIds(null);
                  setQueryAnswer(null);
                  setDisambiguationOptions([]);
                }
              }}
              placeholder={t.askPlaceholder}
              className="min-h-12 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs font-medium text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
            />
          </div>
          <button
            type="button"
            disabled={khataVoice.isProcessing || queryBusy}
            onClick={handleVoiceBalanceQuery}
            aria-label={
              khataVoice.isListening
                ? "Stop voice ledger query"
                : "Speak ledger query"
            }
            className={`min-h-12 min-w-12 flex items-center justify-center rounded-xl border transition disabled:opacity-50 ${
              khataVoice.isListening
                ? "border-rose-500 bg-rose-600 text-white animate-pulse"
                : "border-slate-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
            }`}
          >
            <Mic className="h-4 w-4" />
          </button>
          <button
            type="submit"
            disabled={queryBusy}
            className="min-h-12 rounded-xl bg-slate-900 hover:bg-slate-800 px-3.5 text-xs font-extrabold text-white disabled:opacity-50"
          >
            {queryBusy ? "..." : t.askBtn}
          </button>
        </form>

        {queryAnswer && (
          <div className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-xs font-bold text-blue-800 space-y-2">
            <p>{queryAnswer}</p>
            {disambiguationOptions.length > 1 && (
              <div className="flex flex-wrap gap-2">
                {disambiguationOptions.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setQueryText(c.name);
                      void handleRunBalanceQuery(c.name, c.id);
                    }}
                    className="min-h-10 rounded-xl bg-white border border-blue-300 px-3 text-xs font-bold text-blue-800"
                  >
                    {c.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Customer-Grouped Ledger Cards */}
      {loading ? (
        <div className="parchi-card rounded-2xl p-6 text-center text-xs font-medium text-slate-500">
          Loading SQLite khata...
        </div>
      ) : displayCustomers.length === 0 ? (
        <div className="parchi-card rounded-2xl p-6 text-center text-xs font-medium text-slate-500">
          No bills saved yet. Create a voice bill or simulate WhatsApp in the
          Bot tab.
        </div>
      ) : (
        <div className="space-y-4">
          {displayCustomers.map((group) => {
            const custBills = bills.filter(
              (b) => b.customerId === group.customerId
            );
            return (
              <div key={group.customerId} className="space-y-2.5">
                <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-100 border border-slate-200">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-xs font-extrabold text-slate-900 truncate">
                      {group.customerName}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-[10px] font-bold text-slate-600 shrink-0">
                      {group.billCount} {group.billCount === 1 ? "bill" : "bills"}
                    </span>
                  </div>
                  <span
                    className={`text-xs font-extrabold font-mono tabular-nums shrink-0 ${
                      group.runningBalancePaise > 0
                        ? "text-amber-800"
                        : "text-emerald-700"
                    }`}
                  >
                    {group.runningBalancePaise > 0
                      ? `₹${fromPaise(group.runningBalancePaise).toLocaleString("en-IN")} due`
                      : "Settled ✓"}
                  </span>
                </div>
                {custBills.map((bill) => {
                  const isSuperseded = bill.status === "SUPERSEDED";
                  const isVoided = bill.status === "VOIDED";
                  const isIntegrityFailed = bill.status === "INTEGRITY_FAILED";
                  const isDisputed = bill.status === "DISPUTED";
                  const isPaid =
                    !isSuperseded &&
                    !isVoided &&
                    !isIntegrityFailed &&
                    (bill.status === "PAID" || bill.balanceDuePaise === 0);
                  const isClosed =
                    isPaid || isSuperseded || isVoided || isIntegrityFailed;
                  const isSigned =
                    (Boolean(bill.approvedAt) ||
                      bill.status === "SCOPE_APPROVED") &&
                    !isClosed &&
                    !isDisputed;
                  return (
                    <article
                      key={bill.id}
                      className={`bg-white rounded-2xl p-4 border shadow-sm space-y-3 ${
                        isIntegrityFailed
                          ? "border-rose-300 bg-rose-50/30"
                          : isSuperseded
                            ? "border-slate-200 opacity-75"
                            : "border-slate-200"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-[15px] font-extrabold text-slate-900">
                              {group.customerName}
                            </h3>
                            {isIntegrityFailed ? (
                              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-600 text-white">
                                SEAL MISMATCH
                              </span>
                            ) : isSuperseded ? (
                              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-slate-200 text-slate-700">
                                SUPERSEDED
                              </span>
                            ) : isDisputed ? (
                              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-100 text-rose-800 border border-rose-200">
                                DISPUTED
                              </span>
                            ) : isPaid ? (
                              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-800">
                                PAID ✓
                              </span>
                            ) : isSigned ? (
                              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-blue-100 text-blue-800">
                                SIGNED v{bill.version}
                              </span>
                            ) : (
                              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-50 text-amber-800 border border-amber-200">
                                {bill.status}
                              </span>
                            )}
                          </div>
                          {isDisputed && bill.disputeReason && (
                            <p className="text-[11px] font-semibold text-rose-700 mt-1">
                              🚩 {bill.disputeReason}
                            </p>
                          )}
                          {isSuperseded && bill.supersededByBillId && (() => {
                            const latestRow = bills.find(
                              (b) => b.id === bill.supersededByBillId
                            );
                            const latestHref = latestRow
                              ? buildVerifyPath(
                                  ledgerRowToClientBill(latestRow),
                                  { fromTab: "khata" }
                                )
                              : buildVerifyPath(bill.supersededByBillId, {
                                  fromTab: "khata",
                                });
                            return (
                              <p className="text-[11px] font-semibold text-slate-500 mt-1">
                                Replaced by newer revision{" "}
                                <Link
                                  href={latestHref}
                                  onClick={() =>
                                    saveReturnContext({ tab: "khata" })
                                  }
                                  className="text-blue-700 hover:underline font-bold"
                                >
                                  View latest →
                                </Link>
                              </p>
                            );
                          })()}
                          <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                            <p className="text-xs text-slate-500">
                              {bill.docType} v{bill.version} · #{bill.shortSeal}
                            </p>
                            {onOpenBillInCreate && (
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenBillInCreate(ledgerRowToClientBill(bill))
                                }
                                className="text-[11px] font-bold text-emerald-700 hover:underline"
                              >
                                Open
                              </button>
                            )}
                            <Link
                              href={buildVerifyPath(
                                ledgerRowToClientBill(bill),
                                { fromTab: "khata" }
                              )}
                              onClick={() =>
                                saveReturnContext({ tab: "khata" })
                              }
                              className="inline-flex items-center gap-0.5 text-[11px] font-bold text-blue-700 hover:underline"
                            >
                              Sign-Off <ExternalLink className="h-3 w-3" />
                            </Link>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <span className="text-[10px] font-bold uppercase text-slate-400 block">
                            Balance
                          </span>
                          <span
                            className={`text-lg font-extrabold font-mono tabular-nums ${
                              bill.balanceDuePaise === 0
                                ? "text-emerald-700"
                                : "text-slate-900"
                            }`}
                          >
                            ₹
                            {fromPaise(bill.balanceDuePaise).toLocaleString(
                              "en-IN"
                            )}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-xs bg-slate-50 px-3 py-2 rounded-xl border border-slate-100 font-mono">
                        <span>
                          Billed:{" "}
                          <strong>
                            ₹
                            {fromPaise(bill.grandTotalPaise).toLocaleString(
                              "en-IN"
                            )}
                          </strong>
                        </span>
                        <span>
                          Paid:{" "}
                          <strong className="text-emerald-700">
                            ₹{fromPaise(bill.paidPaise).toLocaleString("en-IN")}
                          </strong>
                        </span>
                      </div>

                      {/* Uniform 3-Button Action Triggers */}
                      <div className="grid grid-cols-3 gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setPayError(null);
                            setPayBill(bill);
                            setPayAmountRupees(
                              String(
                                Math.max(
                                  1,
                                  Math.round(
                                    (bill.balanceDuePaise ||
                                      bill.grandTotalPaise) / 100
                                  )
                                )
                              )
                            );
                          }}
                          disabled={isClosed}
                          className="min-h-12 px-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-200 text-xs font-extrabold disabled:opacity-45 transition truncate"
                        >
                          {t.paymentBtn}
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setScopeBill(bill);
                            setScopeText("");
                            setScopeResult(null);
                          }}
                          disabled={isSuperseded || isVoided || isIntegrityFailed}
                          className="min-h-12 px-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-900 border border-blue-200 text-xs font-extrabold disabled:opacity-45 transition truncate"
                        >
                          {t.addScopeV2Btn} (v{bill.version + 1})
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            const resolved = normalizeTargetLanguage(
                              bill.customerLang || "hi"
                            );
                            setRemindBill(bill);
                            setRemindLang(resolved);
                            setRemindLangOverridden(false);
                            setNudgePreview(null);
                            void dispatchNudgeRequest(
                              bill,
                              remindTone,
                              resolved,
                              false,
                              false
                            );
                          }}
                          disabled={isClosed}
                          className="min-h-12 px-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-xs font-extrabold disabled:opacity-45 transition"
                        >
                          🔔 Remind
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}

      {/* 1. Record Payment BottomSheet */}
      <BottomSheet
        isOpen={Boolean(payBill)}
        onClose={() => setPayBill(null)}
        title={payBill ? `+ Record Payment · ${payBill.customerName}` : undefined}
        subtitle={
          payBill
            ? `Current Balance Due: ₹${fromPaise(payBill.balanceDuePaise).toLocaleString("en-IN")}`
            : undefined
        }
      >
        {payBill && (
          <form onSubmit={handleRecordPayment} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Amount Received (₹)
              </label>
              <input
                type="number"
                min={1}
                step="any"
                required
                value={payAmountRupees}
                onChange={(e) => setPayAmountRupees(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-lg font-extrabold text-slate-900 font-mono tabular-nums focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(["UPI", "Cash"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPayMode(m)}
                  className={`min-h-12 rounded-xl text-xs font-extrabold border transition ${
                    payMode === m
                      ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                      : "border-slate-200 bg-white text-slate-600"
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>

            <button
              type="submit"
              disabled={payBusy}
              className="min-h-12 w-full rounded-xl bg-emerald-700 hover:bg-emerald-800 text-sm font-extrabold text-white shadow disabled:opacity-50"
            >
              {payBusy ? "Recording..." : "Save Payment"}
            </button>
            {payError && (
              <div className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs font-bold text-rose-700">
                {payError}
              </div>
            )}
          </form>
        )}
      </BottomSheet>

      {/* 2. Add Scope v2 BottomSheet */}
      <BottomSheet
        isOpen={Boolean(scopeBill)}
        onClose={() => setScopeBill(null)}
        title={
          scopeBill
            ? `🔒 Add Scope v${scopeBill.version + 1} · ${scopeBill.customerName}`
            : undefined
        }
        subtitle={
          scopeBill
            ? `Base ₹${fromPaise(scopeBill.grandTotalPaise).toLocaleString("en-IN")} · Generates SHA-256 sealed Revised v${scopeBill.version + 1} diff`
            : undefined
        }
      >
        {scopeBill &&
          (!scopeResult ? (
            <form onSubmit={handleCreateScopeV2} className="space-y-3.5">
              <textarea
                rows={3}
                required
                value={scopeText}
                onChange={(e) => setScopeText(e.target.value)}
                placeholder='e.g. "bathroom waterproofing 3,800 aur extra primer bucket 1,200"'
                className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3 text-sm text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
              <button
                type="submit"
                disabled={scopeBusy || !scopeText.trim()}
                className="min-h-12 w-full rounded-xl bg-blue-700 hover:bg-blue-800 text-sm font-extrabold text-white shadow disabled:opacity-50"
              >
                {scopeBusy
                  ? "Issuing Revised Version..."
                  : `Issue Scope v${scopeBill.version + 1}`}
              </button>
            </form>
          ) : (
            <div className="space-y-3.5">
              <div className="rounded-xl border border-blue-200 bg-blue-50 p-3.5 space-y-2">
                <div className="flex items-center justify-between text-xs font-extrabold text-blue-800">
                  <span>
                    v
                    {scopeResult.diff?.previousVersion || scopeBill.version} →
                    Revised v{scopeResult.bill.version} Diff
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                    <ShieldCheck className="h-3.5 w-3.5" />#
                    {scopeResult.bill.shortSeal}
                  </span>
                </div>

                {scopeResult.diff?.changes.map((chg, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between text-xs font-semibold text-slate-900"
                  >
                    <span>
                      + {chg.name} ({chg.changeType})
                    </span>
                    <span className="font-mono font-bold text-blue-800 tabular-nums">
                      +₹
                      {fromPaise(chg.currentSubtotalPaise || 0).toLocaleString(
                        "en-IN"
                      )}
                    </span>
                  </div>
                ))}

                <div className="border-t border-blue-200 pt-2 flex justify-between text-xs font-extrabold text-slate-900">
                  <span>New Locked Total</span>
                  <span className="font-mono text-emerald-700 tabular-nums">
                    ₹
                    {fromPaise(scopeResult.bill.grandTotalPaise).toLocaleString(
                      "en-IN"
                    )}
                  </span>
                </div>
              </div>

              <Link
                href={buildVerifyPath(
                  ledgerRowToClientBill(scopeResult.bill),
                  { fromTab: "khata" }
                )}
                onClick={() => saveReturnContext({ tab: "khata" })}
                className="min-h-12 w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-sm font-extrabold text-white shadow"
              >
                <CheckCircle2 className="h-4 w-4" />
                Open Buyer Scope Sign-Off
              </Link>
            </div>
          ))}
      </BottomSheet>

      {/* 3. Remind BottomSheet (Gentle / Firm / Final + 5-Language Memory) */}
      <BottomSheet
        isOpen={Boolean(remindBill)}
        onClose={() => {
          stopSpeaking();
          setNudgeSpeaking(false);
          setNudgeAudioNotice(null);
          setRemindBill(null);
        }}
        title={
          remindBill
            ? `🔔 Udhaar Reminder · ${remindBill.customerName}`
            : undefined
        }
        subtitle={
          remindBill
            ? `Due ₹${fromPaise(remindBill.balanceDuePaise).toLocaleString("en-IN")} · WhatsApp text + regional voice note`
            : undefined
        }
      >
        {remindBill && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2">
              {(["Gentle", "Firm", "Final"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setRemindTone(t);
                    void dispatchNudgeRequest(
                      remindBill,
                      t,
                      remindLang,
                      remindLangOverridden,
                      false
                    );
                  }}
                  className={`min-h-12 rounded-xl text-xs font-extrabold border transition ${
                    remindTone === t
                      ? "border-amber-600 bg-amber-50 text-amber-900"
                      : "border-slate-200 bg-white text-slate-600"
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] font-extrabold text-emerald-700">
                {remindBill.customerLangExplicit || remindLangOverridden
                  ? `Saved for ${remindBill.customerName}: ${getLanguageChipLabel(remindLang)}`
                  : `Customer Language: Auto (${getShortLanguageLabel(remindLang)})`}
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {(
                  [
                    { id: "hi", label: "हिन्दी" },
                    { id: "mr", label: "मराठी" },
                    { id: "kn", label: "ಕನ್ನಡ" },
                    { id: "ta", label: "தமிழ்" },
                    { id: "en", label: "EN" },
                  ] as const
                ).map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => {
                      setRemindLang(l.id);
                      setRemindLangOverridden(true);
                      void dispatchNudgeRequest(
                        remindBill,
                        remindTone,
                        l.id,
                        true,
                        false
                      );
                    }}
                    className={`min-h-12 rounded-xl text-xs font-bold border transition ${
                      remindLang === l.id
                        ? "border-emerald-700 bg-emerald-50 text-emerald-800"
                        : "border-slate-200 bg-white text-slate-600"
                    }`}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs font-medium text-slate-900 leading-relaxed">
              {nudgePreview ||
                (nudgeBusy && remindLang !== "hi" && remindLang !== "en"
                  ? `Translating reminder to ${getShortLanguageLabel(remindLang)}...`
                  : buildReminderText(
                      ledgerRowToClientBill(remindBill),
                      profile,
                      remindTone
                    ).message)}
            </div>

            {nudgeAudioNotice && (
              <div className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-[11px] font-semibold text-blue-800">
                🔊 {nudgeAudioNotice}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => void handleDispatchPreviewAudio()}
                disabled={nudgeBusy}
                className={`min-h-12 flex items-center justify-center gap-2 rounded-xl border text-xs font-extrabold transition ${
                  nudgeSpeaking
                    ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                    : "border-slate-300 bg-white text-slate-900 hover:bg-slate-50"
                }`}
              >
                <Volume2
                  className={`h-4 w-4 text-emerald-700 ${
                    nudgeSpeaking ? "animate-pulse" : ""
                  }`}
                />
                {nudgeBusy
                  ? "Synthesizing..."
                  : nudgeSpeaking
                    ? "Playing Audio..."
                    : "Audio Preview"}
              </button>

              <button
                type="button"
                onClick={handleSendWhatsAppReminder}
                className="min-h-12 flex items-center justify-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-xs font-extrabold text-white shadow"
              >
                <MessageCircle className="h-4 w-4" />
                Send WhatsApp
              </button>
            </div>
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
