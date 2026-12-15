"use client";

import React, {
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
  useId,
} from "react";
import { Mic, Search, Volume2 } from "lucide-react";
import type {
  Bill,
  BusinessProfile,
  CustomerRecord,
  LedgerBillRow,
  ReminderTone,
  RevisionDiff,
  TargetLanguage,
} from "@/lib/types";
import { fromPaise, toPaise } from "@/lib/paise";
import {
  detectLedgerIntent,
  disambiguateCustomerMatches,
} from "@/lib/voiceParser";
import { getUiStrings } from "@/lib/i18n";
import { normalizeTargetLanguage } from "@/lib/translateBridge";
import {
  playAudioBase64,
  speakReadback,
  stopSpeaking,
  targetLangToSpeechLocale,
} from "@/lib/speech";
import {
  isBillOpen,
  isBillPayable,
  ledgerRowToClientBill,
} from "@/lib/clientMappers";
import { useVoiceCapture } from "@/lib/useVoiceCapture";
import { buildReminderText } from "@/lib/exportHelpers";
import { loadBills } from "@/lib/storage";
import SkeletonCard from "@/components/ui/SkeletonCard";
import KhataBillCard from "./KhataBillCard";
import {
  RecordPaymentSheet,
  RemindCustomerSheet,
  ScopeRevisionSheet,
} from "./KhataSheets";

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
  const searchInputId = useId();
  const ownerSpeechLocale = targetLangToSpeechLocale(ownerLang);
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
  const [matchedCustomerIds, setMatchedCustomerIds] = useState<string[] | null>(
    null
  );
  const [disambiguationOptions, setDisambiguationOptions] = useState<
    CustomerRecord[]
  >([]);
  const [pendingVoicePayment, setPendingVoicePayment] = useState<{
    amountPaise: number;
    amountRupees: number;
    mode: string;
  } | null>(null);

  // Record Payment Sheet state
  const [payBill, setPayBill] = useState<LedgerBillRow | null>(null);
  const [payAmountRupees, setPayAmountRupees] = useState("");
  const [payMode, setPayMode] = useState<"UPI" | "Cash">("UPI");
  const [payBusy, setPayBusy] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);

  // Add Scope v2 Sheet state
  const [scopeBill, setScopeBill] = useState<LedgerBillRow | null>(null);
  const [scopeText, setScopeText] = useState("");
  const [scopeBusy, setScopeBusy] = useState(false);
  const [scopeResult, setScopeResult] = useState<{
    bill: LedgerBillRow;
    diff: RevisionDiff | null;
  } | null>(null);

  // Remind Sheet state
  const [remindBill, setRemindBill] = useState<LedgerBillRow | null>(null);
  const [remindTone, setRemindTone] = useState<ReminderTone>("Gentle");
  const [remindLang, setRemindLang] = useState<TargetLanguage>("hi");
  const [remindLangOverridden, setRemindLangOverridden] = useState(false);
  const [nudgePreview, setNudgePreview] = useState<string | null>(null);
  const [nudgeBusy, setNudgeBusy] = useState(false);
  const [nudgeSpeaking, setNudgeSpeaking] = useState(false);
  const [nudgeAudioNotice, setNudgeAudioNotice] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const nudgeSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      nudgeSeqRef.current += 1;
      stopSpeaking();
    };
  }, []);

  const fetchLedger = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await fetch("/api/bills", { signal });
      if (signal?.aborted || !mountedRef.current) return;
      if (res.ok) {
        const data = (await res.json()) as {
          bills?: LedgerBillRow[];
          customers?: CustomerSummaryGroup[];
        };
        if (signal?.aborted || !mountedRef.current) return;
        setBills(data.bills || []);
        setCustomers(data.customers || []);
      }
    } catch {
      // ignore offline or abort
    } finally {
      if (!signal?.aborted && mountedRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const init = async () => {
      try {
        const local = loadBills();
        if (local.length > 0) {
          await fetch("/api/bills/sync", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ bills: local }),
            signal: controller.signal,
          });
        }
      } catch {
        // ignore offline sync error
      }
      if (!controller.signal.aborted) {
        await fetchLedger(controller.signal);
      }
    };
    void init();
    return () => {
      controller.abort();
    };
  }, [fetchLedger, refreshKey]);

  const totalReceivablePaise = useMemo(
    () =>
      bills.reduce(
        (sum, b) => sum + (isBillOpen(b) ? b.balanceDuePaise : 0),
        0
      ),
    [bills]
  );

  const customerRecords = useMemo<CustomerRecord[]>(
    () =>
      customers.map((c) => ({
        id: c.customerId,
        name: c.customerName,
        phone: c.phone,
        preferredLang: c.preferredLang || "en",
        preferredLangExplicit: c.preferredLangExplicit,
        createdAt: "",
      })),
    [customers]
  );

  const billsByCustomer = useMemo(() => {
    const grouped = new Map<string, LedgerBillRow[]>();
    for (const bill of bills) {
      const existing = grouped.get(bill.customerId);
      if (existing) existing.push(bill);
      else grouped.set(bill.customerId, [bill]);
    }
    return grouped;
  }, [bills]);

  const displayCustomers = useMemo(() => {
    if (matchedCustomerIds && matchedCustomerIds.length > 0) {
      const matched = customers.filter((c) =>
        matchedCustomerIds.includes(c.customerId)
      );
      return matched.length > 0 ? matched : customers;
    }

    const trimmed = queryText.trim();
    if (!trimmed) return customers;

    const det = detectLedgerIntent(trimmed);
    const q =
      "customerQuery" in det && det.customerQuery ? det.customerQuery : trimmed;
    const m = disambiguateCustomerMatches(q, customerRecords);
    const matchedSet = new Set(m.matches.map((x) => x.id));
    if (matchedSet.size === 0) return customers;
    const filtered = customers.filter((c) => matchedSet.has(c.customerId));
    return filtered.length > 0 ? filtered : customers;
  }, [customers, customerRecords, matchedCustomerIds, queryText]);

  const dispatchNudgeRequest = useCallback(
    async (
      targetBill: LedgerBillRow,
      tone: ReminderTone,
      lang: TargetLanguage,
      isOverride: boolean,
      playAudio: boolean
    ) => {
      const seq = ++nudgeSeqRef.current;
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
        if (!mountedRef.current || seq !== nudgeSeqRef.current) return;

        if (res.ok) {
          const data = (await res.json()) as {
            message?: string;
            audioBase64?: string | null;
            spokenFallback?: string | null;
          };
          if (!mountedRef.current || seq !== nudgeSeqRef.current) return;

          const msg = data.message || "";
          setNudgePreview(msg);
          if (isOverride) {
            void fetchLedger();
          }

          if (playAudio) {
            if (data.audioBase64 && typeof window !== "undefined") {
              setNudgeSpeaking(true);
              try {
                await playAudioBase64(data.audioBase64, "audio/wav");
              } finally {
                if (mountedRef.current && seq === nudgeSeqRef.current) {
                  setNudgeSpeaking(false);
                }
              }
            } else if (msg) {
              const ttsLocale = targetLangToSpeechLocale(lang);
              void speakReadback(
                msg,
                ttsLocale,
                voiceEngine,
                () => {
                  if (mountedRef.current) setNudgeSpeaking(true);
                },
                () => {
                  if (mountedRef.current) setNudgeSpeaking(false);
                },
                {
                  fallbackText: data.spokenFallback || msg,
                  onFallbackNotice: (notice) => {
                    if (mountedRef.current) setNudgeAudioNotice(notice);
                  },
                }
              );
            }
          }
        }
      } finally {
        if (mountedRef.current && seq === nudgeSeqRef.current) {
          setNudgeBusy(false);
        }
      }
    },
    [fetchLedger, voiceEngine]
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
      if (!mountedRef.current) return;
      if (res.ok) {
        const data = (await res.json()) as { script?: string };
        const script = data.script || "Morning summary unavailable.";
        setBriefingText(script);
        void speakReadback(
          script,
          ownerSpeechLocale,
          voiceEngine,
          () => {
            if (mountedRef.current) setBriefingSpeaking(true);
          },
          () => {
            if (mountedRef.current) setBriefingSpeaking(false);
          }
        );
      }
    } catch {
      if (mountedRef.current) setBriefingText("Briefing unavailable.");
    }
  };

  const recordVoicePaymentForCustomer = async (
    customerId: string,
    customerName: string,
    payment: { amountPaise: number; amountRupees: number; mode: string }
  ) => {
    const target = bills.find(
      (b) => b.customerId === customerId && isBillPayable(b)
    );
    if (!target) {
      const msg = `${customerName} par koi unpaid bill nahi mila.`;
      setQueryAnswer(msg);
      void speakReadback(msg, ownerSpeechLocale, voiceEngine);
      return;
    }

    const payRes = await fetch(`/api/bills/${encodeURIComponent(target.id)}/payment`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        amountPaise: payment.amountPaise,
        mode: payment.mode,
      }),
    });
    if (!mountedRef.current) return;

    if (payRes.ok) {
      const payData = (await payRes.json()) as {
        status: string;
        balanceDuePaise: number;
      };
      const ans = `${target.customerName} ke ₹${payment.amountRupees.toLocaleString("en-IN")} jama hue (${payData.status}). Baaki: ₹${fromPaise(payData.balanceDuePaise).toLocaleString("en-IN")}.`;
      setQueryAnswer(ans);
      void speakReadback(ans, ownerSpeechLocale, voiceEngine);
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

  const openReminderSheet = useCallback(
    (target: LedgerBillRow, playAudio: boolean) => {
      const resolved = normalizeTargetLanguage(
        target.customerLang || ownerLang
      );
      setRemindBill(target);
      setRemindTone("Gentle");
      setRemindLang(resolved);
      setRemindLangOverridden(false);
      setNudgePreview(null);
      setNudgeAudioNotice(null);
      void dispatchNudgeRequest(target, "Gentle", resolved, false, playAudio);
    },
    [dispatchNudgeRequest, ownerLang]
  );

  const runOfflineFallbackQuery = async (q: string) => {
    const intent = detectLedgerIntent(q);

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
      void speakReadback(ans, ownerSpeechLocale, voiceEngine);
      return;
    }

    if (intent.type === "pending_summary") {
      setPendingVoicePayment(null);
      setMatchedCustomerIds(null);
      const ans = `Kul pending udhaar: ₹${fromPaise(totalReceivablePaise).toLocaleString("en-IN")}`;
      setQueryAnswer(ans);
      setDisambiguationOptions([]);
      void speakReadback(ans, ownerSpeechLocale, voiceEngine);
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
      void speakReadback(ans, ownerSpeechLocale, voiceEngine);
      return;
    }

    if (intent.type === "send_reminder") {
      setPendingVoicePayment(null);
      const unpaid = bills.filter(isBillPayable);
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
        void speakReadback(ans, ownerSpeechLocale, voiceEngine);
        return;
      }

      const dueStr = fromPaise(target.balanceDuePaise).toLocaleString("en-IN");
      setMatchedCustomerIds([target.customerId]);
      setQueryAnswer(`Reminder ready for ${target.customerName} (₹${dueStr}).`);
      openReminderSheet(target, true);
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
      setQueryAnswer(`No saved customer found matching "${intent.customerQuery}".`);
      return;
    }

    setPendingVoicePayment(null);
    const searchName =
      intent.type === "customer_balance" ? intent.customerQuery : q;
    const match = disambiguateCustomerMatches(searchName, customerRecords);

    if (match.needsDisambiguation) {
      setMatchedCustomerIds(match.matches.map((m) => m.id));
      setDisambiguationOptions(match.matches);
      setQueryAnswer(`Multiple customers match "${searchName}". Select below:`);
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
        void speakReadback(ans, ownerSpeechLocale, voiceEngine);
        return;
      }
    }

    setMatchedCustomerIds(null);
    setQueryAnswer(`No saved customer found matching "${searchName}".`);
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
        void speakReadback(ans, ownerSpeechLocale, voiceEngine);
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
      if (!mountedRef.current) return;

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
            setQueryAnswer(
              data.answer || `Reminder ready for ${target.customerName}.`
            );
            openReminderSheet(target, true);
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
        const ans = data.answer || `No saved customer found matching "${q}".`;
        setQueryAnswer(ans);
        void speakReadback(ans, ownerSpeechLocale, voiceEngine);
        return;
      }
    } catch {
      // Offline / network fallback below
    } finally {
      if (mountedRef.current) setQueryBusy(false);
    }

    await runOfflineFallbackQuery(q);
  };

  const khataVoice = useVoiceCapture({
    voiceEngine,
    locale: "auto",
    fallbackLocale: ownerSpeechLocale,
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

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payBill) return;
    const rupees = Number(payAmountRupees);
    if (!Number.isFinite(rupees) || rupees <= 0) return;

    setPayBusy(true);
    setPayError(null);
    try {
      const res = await fetch(
        `/api/bills/${encodeURIComponent(payBill.id)}/payment`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            amountPaise: toPaise(rupees),
            mode: payMode,
            billSnapshot: ledgerRowToClientBill(payBill),
          }),
        }
      );
      if (!mountedRef.current) return;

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
      if (mountedRef.current) setPayBusy(false);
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
      if (!parseRes.ok || !mountedRef.current) return;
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
          parentBillSnapshot: clientBill,
        }),
      });
      if (!mountedRef.current) return;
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
        const detailRes = await fetch(
          `/api/bills/${encodeURIComponent(saved.bill.id)}`
        );
        const detail = (await detailRes.json()) as {
          bill: LedgerBillRow;
          revisionDiff: RevisionDiff | null;
        };
        if (!mountedRef.current) return;
        setScopeResult({ bill: detail.bill, diff: detail.revisionDiff });
        await fetchLedger();
        onLedgerChanged?.();
        onNotifyToast?.(
          `Issued SHA-256 sealed Revised v${detail.bill.version}`
        );
      }
    } finally {
      if (mountedRef.current) setScopeBusy(false);
    }
  };

  const handleSendWhatsAppReminder = () => {
    if (!remindBill) return;
    const msg =
      nudgePreview ||
      buildReminderText(ledgerRowToClientBill(remindBill), profile, remindTone)
        .message;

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

  return (
    <div className="space-y-4">
      {/* Dark Hero Total Receivable Card + Morning Briefing */}
      <section
        aria-label={t.totalReceivableLabel}
        className="bg-slate-900 text-white rounded-2xl p-4 shadow-md border border-slate-800 space-y-3 overflow-hidden"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <span className="text-[11px] font-mono uppercase tracking-wider text-emerald-300 font-bold block truncate">
              {t.totalReceivableLabel} · SQLite
            </span>
            <div className="text-2xl sm:text-[30px] leading-tight font-extrabold font-mono tabular-nums mt-0.5 break-all">
              ₹{fromPaise(totalReceivablePaise).toLocaleString("en-IN")}
            </div>
          </div>

          <button
            type="button"
            aria-pressed={briefingSpeaking}
            onClick={() => void handleMorningBriefing()}
            className="min-h-12 max-w-full px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 shadow shrink-0 transition"
          >
            <Volume2
              className={`h-4 w-4 shrink-0 ${briefingSpeaking ? "animate-pulse" : ""}`}
              aria-hidden="true"
            />
            <span className="truncate">
              {briefingSpeaking ? t.stopAudioBtn : t.morningBriefingBtn}
            </span>
          </button>
        </div>

        {briefingText && (
          <div
            role="status"
            aria-live="polite"
            className="p-3 rounded-xl bg-slate-800 border border-slate-700 text-xs text-emerald-100 leading-relaxed"
          >
            <span aria-hidden="true">🔊 </span>
            &ldquo;{briefingText}&rdquo;
          </div>
        )}
      </section>

      {/* Spoken / Text Balance Query Bar */}
      <section
        aria-label="Ledger search and voice query"
        className="parchi-card rounded-2xl p-4 shadow-xs space-y-3"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleRunBalanceQuery();
          }}
          className="flex items-center gap-2"
        >
          <div className="relative flex-1">
            <label htmlFor={searchInputId} className="sr-only">
              {t.askPlaceholder}
            </label>
            <Search
              aria-hidden="true"
              className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500"
            />
            <input
              id={searchInputId}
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
              className="min-h-12 w-full rounded-xl border border-slate-300 bg-slate-50 pl-9 pr-3 text-xs font-medium text-slate-900 placeholder:text-slate-500 focus:border-emerald-600 focus:bg-white focus:outline-none"
            />
          </div>
          <button
            type="button"
            disabled={khataVoice.isProcessing || queryBusy}
            aria-pressed={khataVoice.isListening}
            onClick={() => {
              if (khataVoice.isListening) khataVoice.stop();
              else void khataVoice.start();
            }}
            aria-label={
              khataVoice.isListening
                ? "Stop voice ledger query"
                : "Speak ledger query"
            }
            className={`min-h-12 min-w-12 flex items-center justify-center rounded-xl border transition disabled:opacity-50 ${
              khataVoice.isListening
                ? "border-rose-500 bg-rose-600 text-white animate-pulse"
                : "border-slate-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
            }`}
          >
            <Mic className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="submit"
            disabled={queryBusy}
            className="min-h-12 rounded-xl bg-slate-900 hover:bg-slate-800 px-3.5 text-xs font-extrabold text-white disabled:opacity-50 transition"
          >
            {queryBusy ? "..." : t.askBtn}
          </button>
        </form>

        {queryAnswer && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-xs font-bold text-blue-900 space-y-2"
          >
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
                    className="min-h-11 rounded-xl bg-white border border-blue-300 px-3 text-xs font-bold text-blue-900 hover:bg-blue-100 transition"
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
        <SkeletonCard variant="khata" count={2} label={t.loadingLedger} />
      ) : displayCustomers.length === 0 ? (
        <div className="parchi-card rounded-2xl p-6 text-center text-xs font-semibold text-slate-600">
          {t.noSavedBills}
        </div>
      ) : (
        <div className="space-y-4">
          {displayCustomers.map((group) => {
            const custBills = billsByCustomer.get(group.customerId) || [];
            return (
              <div key={group.customerId} className="space-y-2.5">
                <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-100 border border-slate-200">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-xs font-extrabold text-slate-900 truncate">
                      {group.customerName}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-[10px] font-bold text-slate-700 shrink-0">
                      {group.billCount} {group.billCount === 1 ? "bill" : "bills"}
                    </span>
                  </div>
                  <span
                    className={`text-xs font-extrabold font-mono tabular-nums shrink-0 ${
                      group.runningBalancePaise > 0
                        ? "text-amber-900"
                        : "text-emerald-800"
                    }`}
                  >
                    {group.runningBalancePaise > 0
                      ? `₹${fromPaise(group.runningBalancePaise).toLocaleString("en-IN")} due`
                      : t.settledBadge}
                  </span>
                </div>

                {custBills.map((bill) => (
                  <KhataBillCard
                    key={bill.id}
                    bill={bill}
                    customerName={group.customerName}
                    allBills={bills}
                    ownerLang={ownerLang}
                    onOpenInCreate={onOpenBillInCreate}
                    onStartPayment={(target) => {
                      setPayError(null);
                      setPayBill(target);
                      setPayAmountRupees(
                        String(
                          Math.max(
                            1,
                            Math.round(
                              (target.balanceDuePaise ||
                                target.grandTotalPaise) / 100
                            )
                          )
                        )
                      );
                    }}
                    onStartScope={(target) => {
                      setScopeBill(target);
                      setScopeText("");
                      setScopeResult(null);
                    }}
                    onStartRemind={(target) => openReminderSheet(target, false)}
                  />
                ))}
              </div>
            );
          })}
        </div>
      )}

      {/* Extracted Accessible BottomSheets */}
      <RecordPaymentSheet
        bill={payBill}
        ownerLang={ownerLang}
        amountRupees={payAmountRupees}
        mode={payMode}
        busy={payBusy}
        error={payError}
        onChangeAmount={setPayAmountRupees}
        onChangeMode={setPayMode}
        onSubmit={(e) => void handleRecordPayment(e)}
        onClose={() => setPayBill(null)}
      />

      <ScopeRevisionSheet
        bill={scopeBill}
        ownerLang={ownerLang}
        scopeText={scopeText}
        busy={scopeBusy}
        result={scopeResult}
        onChangeScopeText={setScopeText}
        onSubmit={(e) => void handleCreateScopeV2(e)}
        onClose={() => setScopeBill(null)}
      />

      <RemindCustomerSheet
        bill={remindBill}
        profile={profile}
        ownerLang={ownerLang}
        tone={remindTone}
        lang={remindLang}
        langOverridden={remindLangOverridden}
        preview={nudgePreview}
        busy={nudgeBusy}
        speaking={nudgeSpeaking}
        audioNotice={nudgeAudioNotice}
        onSelectTone={(nextTone) => {
          setRemindTone(nextTone);
          if (remindBill) {
            void dispatchNudgeRequest(
              remindBill,
              nextTone,
              remindLang,
              remindLangOverridden,
              false
            );
          }
        }}
        onSelectLang={(nextLang) => {
          setRemindLang(nextLang);
          setRemindLangOverridden(true);
          if (remindBill) {
            void dispatchNudgeRequest(
              remindBill,
              remindTone,
              nextLang,
              true,
              false
            );
          }
        }}
        onToggleAudioPreview={() => {
          if (!remindBill) return;
          if (nudgeSpeaking) {
            stopSpeaking();
            setNudgeSpeaking(false);
            return;
          }
          void dispatchNudgeRequest(
            remindBill,
            remindTone,
            remindLang,
            remindLangOverridden,
            true
          );
        }}
        onSendWhatsApp={handleSendWhatsAppReminder}
        onClose={() => {
          nudgeSeqRef.current += 1;
          stopSpeaking();
          setNudgeSpeaking(false);
          setNudgeAudioNotice(null);
          setRemindBill(null);
        }}
      />
    </div>
  );
}
