"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import type {
  Bill,
  BillLanguage,
  BusinessProfile,
  CustomerRecord,
  ParseResult,
  TargetLanguage,
  VoiceLocaleOption,
} from "@/lib/types";
import type { LedgerBillRow } from "@/lib/ledgerService";
import {
  applyVoiceFix,
  buildReadbackText,
  detectLedgerIntent,
  detectTranscriptLanguage,
  disambiguateCustomerMatches,
  getShortLanguageLabel,
  parseVoiceBill,
} from "@/lib/voiceParser";
import { ledgerRowToClientBill } from "@/lib/clientMappers";
import { DEFAULT_DEMO_VIDEO_URL } from "@/lib/env";
import { buildVerifyPath } from "@/lib/exportHelpers";
import { useVoiceCapture } from "@/lib/useVoiceCapture";
import { fromPaise } from "@/lib/paise";
import {
  DEFAULT_PROFILE,
  loadProfile,
  loadReturnContext,
  normalizeContractorTab,
  saveProfile,
  saveReturnContext,
  seedInitialBillsIfEmpty,
  upsertBill,
} from "@/lib/storage";
import {
  speakReadback,
  stopSpeaking,
  targetLangToSpeechLocale,
  type SpeechLocale,
} from "@/lib/speech";
import { normalizeTargetLanguage } from "@/lib/translateBridge";
import BusinessProfileModal from "@/components/BusinessProfileModal";
import CreateVoiceDock, {
  DEMO_PAINTER_TRANSCRIPT,
  DEMO_HARDWARE_TRANSCRIPT,
  DEMO_KANNADA_BRIDGE_TRANSCRIPT,
  type RecentCustomerChip,
} from "@/components/bill/CreateVoiceDock";
import VerificationCard from "@/components/bill/VerificationCard";
import CustomerKhataTab from "@/components/ledger/CustomerKhataTab";
import WhatsAppBotTab from "@/components/bot/WhatsAppBotTab";
import BottomNav, { type AppTab } from "@/components/layout/BottomNav";
import AppHeader from "@/components/layout/AppHeader";
import DesktopPerspectiveBar from "@/components/layout/DesktopPerspectiveBar";
import WorkspaceSheets from "@/components/layout/WorkspaceSheets";
import Toast from "@/components/ui/Toast";

export default function BoliBillHomePage() {
  const router = useRouter();

  const [activeTab, setActiveTab] = useState<AppTab>("create");
  const [voiceEngine, setVoiceEngine] = useState<
    "local-zero-key" | "sarvam-cloud"
  >("local-zero-key");
  const [engineMode, setEngineMode] = useState<
    | "local-zero-key"
    | "gemini-cloud"
    | "sarvam-cloud"
    | "sarvam-gemini-cloud"
  >("local-zero-key");
  const [engineLabel, setEngineLabel] = useState("Local Voice · Zero-Key");
  const [demoVideoUrl, setDemoVideoUrl] = useState(
    process.env.NEXT_PUBLIC_DEMO_VIDEO_URL || DEFAULT_DEMO_VIDEO_URL
  );
  const [voiceLocale, setVoiceLocale] = useState<VoiceLocaleOption>("auto");
  const [lastDetectedLang, setLastDetectedLang] =
    useState<TargetLanguage | null>(null);
  const [profile, setProfile] = useState<BusinessProfile>(DEFAULT_PROFILE);

  // Sheet modals triggered from AppHeader overflow menu
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [workspaceSheet, setWorkspaceSheet] = useState<
    "simulator" | "demo" | "keyterms" | "clear" | null
  >(null);
  const hydratedRouteRef = useRef(false);

  // SQLite & local bill state
  const [bills, setBills] = useState<Bill[]>([]);
  const [dbBills, setDbBills] = useState<LedgerBillRow[]>([]);
  const [dbCustomers, setDbCustomers] = useState<CustomerRecord[]>([]);
  const [ledgerPendingCount, setLedgerPendingCount] = useState<number>(0);
  const [totalReceivablePaise, setTotalReceivablePaise] = useState<number>(0);
  const [botMessageCount, setBotMessageCount] = useState<number>(0);
  const [refreshTick, setRefreshTick] = useState<number>(0);
  const [confirmedPhaseSignal, setConfirmedPhaseSignal] = useState<{
    billId: string;
    phase: 1 | 2;
    tick: number;
  } | null>(null);

  // Active Bill & Readback state
  const [activeBill, setActiveBill] = useState<Bill | null>(null);
  const [readbackText, setReadbackText] = useState("");
  const [appliedCorrections, setAppliedCorrections] = useState<string[]>([]);
  const [lastModifiedItemId, setLastModifiedItemId] = useState<string | null>(
    null
  );
  const [ledgerVoiceBanner, setLedgerVoiceBanner] = useState<string | null>(
    null
  );
  const [isParsing, setIsParsing] = useState(false);
  const [isApplyingFix, setIsApplyingFix] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);

  // Floating Toast + persistent Undo history stack
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [undoSnapshot, setUndoSnapshot] = useState<Bill | null>(null);
  const [billHistory, setBillHistory] = useState<
    Array<{ bill: Bill; phase: 1 | 2; ts: number }>
  >([]);
  const [undoSecondsLeft, setUndoSecondsLeft] = useState<number>(0);
  const toastTimerRef = useRef<number | null>(null);

  const pushBillHistory = useCallback(
    (snapshot?: Bill | null, phase: 1 | 2 = 1, coalesceBurst = false) => {
      if (!snapshot) return;
      const now = Date.now();
      setBillHistory((prev) => {
        const last = prev[prev.length - 1];
        if (
          last &&
          last.bill.id === snapshot.id &&
          last.phase === phase &&
          last.bill.grandTotal === snapshot.grandTotal &&
          last.bill.items.length === snapshot.items.length &&
          last.bill.gstEnabled === snapshot.gstEnabled &&
          last.bill.advancePct === snapshot.advancePct &&
          last.bill.docType === snapshot.docType &&
          last.bill.customerName === snapshot.customerName
        ) {
          return prev;
        }
        if (
          coalesceBurst &&
          last &&
          last.bill.id === snapshot.id &&
          last.phase === phase &&
          now - last.ts < 600
        ) {
          // Keep the initial pre-burst snapshot so 1 Undo reverts the whole field edit
          return prev;
        }
        return [...prev.slice(-14), { bill: snapshot, phase, ts: now }];
      });
    },
    []
  );

  const ownerLang: TargetLanguage = profile.defaultLang || "en";

  const showToast = useCallback(
    (msg: string, snapshot?: Bill | null) => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
      setToastMessage(msg);
      if (snapshot) {
        setUndoSnapshot(snapshot);
        setUndoSecondsLeft(10);
      } else {
        setUndoSnapshot(null);
        setUndoSecondsLeft(0);
        toastTimerRef.current = window.setTimeout(() => {
          setToastMessage(null);
        }, 3800);
      }
    },
    []
  );

  // 10-second countdown for Undo Toast
  useEffect(() => {
    if (undoSecondsLeft <= 0) {
      if (undoSnapshot) {
        setUndoSnapshot(null);
        setToastMessage(null);
      }
      return;
    }
    const timer = window.setTimeout(() => {
      setUndoSecondsLeft((s) => Math.max(0, s - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [undoSecondsLeft, undoSnapshot]);

  const refreshCountsFromApi = useCallback(async () => {
    try {
      const [billsRes, waRes] = await Promise.all([
        fetch("/api/bills"),
        fetch("/api/whatsapp/messages?limit=40"),
      ]);
      if (billsRes.ok) {
        const bData = (await billsRes.json()) as {
          bills?: LedgerBillRow[];
          customers?: Array<{
            customerId: string;
            customerName: string;
            phone: string | null;
            preferredLang?: TargetLanguage;
            preferredLangExplicit?: boolean;
          }>;
        };
        const rows = bData.bills || [];
        setDbBills(rows);
        setDbCustomers(
          (bData.customers || []).map((c) => ({
            id: c.customerId,
            name: c.customerName,
            phone: c.phone,
            preferredLang: c.preferredLang || "en",
            preferredLangExplicit: c.preferredLangExplicit,
            createdAt: "",
          }))
        );
        const openRows = rows.filter(
          (b) =>
            b.status !== "PAID" &&
            b.status !== "SUPERSEDED" &&
            b.status !== "VOIDED" &&
            b.status !== "INTEGRITY_FAILED"
        );
        setLedgerPendingCount(openRows.length);
        setTotalReceivablePaise(
          openRows.reduce((sum, b) => sum + b.balanceDuePaise, 0)
        );
      }
      if (waRes.ok) {
        const wData = (await waRes.json()) as { messages?: unknown[] };
        setBotMessageCount((wData.messages || []).length);
      }
    } catch {
      // ignore offline
    }
  }, []);

  useEffect(() => {
    const localProf = loadProfile();
    setProfile(localProf);
    fetch("/api/profile")
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            profile?: {
              shopName?: string;
              upiVpa?: string;
              phone?: string | null;
              gstin?: string | null;
              defaultLang?: string;
            };
          } | null
        ) => {
          if (!data?.profile) return;
          const merged: BusinessProfile = {
            businessName: data.profile.shopName || localProf.businessName,
            upiId: data.profile.upiVpa || localProf.upiId,
            phone: data.profile.phone ?? localProf.phone ?? "",
            city: localProf.city || "Pune",
            gstin: data.profile.gstin ?? localProf.gstin ?? "",
            defaultLang:
              localProf.defaultLang && localProf.defaultLang !== "en"
                ? localProf.defaultLang
                : normalizeTargetLanguage(data.profile.defaultLang || "en"),
          };
          setProfile(merged);
          saveProfile(merged);
        }
      )
      .catch(() => {});

    const seeded = seedInitialBillsIfEmpty();
    setBills(seeded);
    setLedgerPendingCount(seeded.filter((b) => b.status !== "Paid").length);

    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      const paramTab = normalizeContractorTab(sp.get("tab"));
      const paramBillId = sp.get("billId");
      const storedCtx = loadReturnContext();
      const targetTab = paramTab || storedCtx?.tab;
      const targetBillId =
        paramBillId || (targetTab === "create" ? storedCtx?.billId || null : null);

      if (targetTab) {
        setActiveTab(targetTab);
      }
      if (targetTab === "create" && targetBillId) {
        const localMatch = seeded.find((b) => b.id === targetBillId);
        if (localMatch) {
          setActiveBill(localMatch);
          setReadbackText(buildReadbackText(localMatch));
          if (storedCtx?.billId === targetBillId && storedCtx.phase === 2) {
            setConfirmedPhaseSignal({
              billId: localMatch.id,
              phase: 2,
              tick: Date.now(),
            });
          }
        } else {
          fetch(`/api/bills/${encodeURIComponent(targetBillId)}`)
            .then((r) => (r.ok ? r.json() : null))
            .then((data: { bill?: LedgerBillRow } | null) => {
              if (!data?.bill) return;
              const restored = ledgerRowToClientBill(data.bill);
              setBills(upsertBill(restored));
              setActiveBill(restored);
              setReadbackText(buildReadbackText(restored));
            })
            .catch(() => {});
        }
      }
      hydratedRouteRef.current = true;
    }

    if (seeded.length > 0) {
      fetch("/api/bills/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bills: seeded }),
      })
        .catch(() => {})
        .finally(() => {
          void refreshCountsFromApi();
        });
    } else {
      void refreshCountsFromApi();
    }

    fetch("/api/health")
      .then((res) => res.json())
      .then(
        (data: {
          engine?: string;
          voiceEngine?: string;
          label?: string;
          demoVideoUrl?: string;
        }) => {
          if (
            data.voiceEngine === "sarvam-cloud" ||
            data.engine === "sarvam-cloud"
          ) {
            setVoiceEngine("sarvam-cloud");
          } else {
            setVoiceEngine("local-zero-key");
          }

          if (
            data.engine === "sarvam-gemini-cloud" ||
            data.engine === "sarvam-cloud" ||
            data.engine === "gemini-cloud"
          ) {
            setEngineMode(data.engine);
          } else {
            setEngineMode("local-zero-key");
          }

          if (data.label) {
            setEngineLabel(data.label);
          }
          if (data.demoVideoUrl) {
            setDemoVideoUrl(data.demoVideoUrl);
          }
        }
      )
      .catch(() => {
        setVoiceEngine("local-zero-key");
        setEngineMode("local-zero-key");
        setEngineLabel("Local Voice · Zero-Key");
      });

    return () => {
      stopSpeaking();
    };
  }, [refreshCountsFromApi]);

  const triggerReadback = useCallback(
    (text: string, lang: SpeechLocale | BillLanguage, forcePlay = false) => {
      if ((isMuted && !forcePlay) || !text.trim()) return;
      speakReadback(
        text,
        lang,
        voiceEngine,
        () => setIsSpeaking(true),
        () => setIsSpeaking(false)
      );
    },
    [isMuted, voiceEngine]
  );

  const presentParsedResult = useCallback(
    (result: ParseResult, toast?: string | null, snapshot?: Bill | null) => {
      if (snapshot && snapshot.id === result.bill.id) {
        pushBillHistory(snapshot, 1);
      } else {
        setBillHistory([]);
        setConfirmedPhaseSignal(null);
      }
      setLedgerVoiceBanner(null);
      setActiveBill(result.bill);
      setReadbackText(buildReadbackText(result.bill, ownerLang));
      setAppliedCorrections(result.appliedCorrections);
      if (result.bill.items[0]) {
        setLastModifiedItemId(result.bill.items[0].id);
      }
      if (toast) {
        showToast(toast, snapshot);
      }
      setBills(upsertBill(result.bill));
      setActiveTab("create");
      triggerReadback(
        result.readbackText,
        targetLangToSpeechLocale(ownerLang)
      );
    },
    [ownerLang, pushBillHistory, showToast, triggerReadback]
  );

  const callParseApi = async (
    transcript: string,
    mode: "create" | "fix" | "scope",
    existingBill?: Bill,
    spokenLang?: TargetLanguage
  ): Promise<ParseResult & { changeSummary?: string }> => {
    try {
      const res = await fetch("/api/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transcript,
          mode,
          existingBill,
          spokenLang,
          ownerLang,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as ParseResult & {
          changeSummary?: string;
        };
        if (data?.bill) return data;
      }
    } catch {
      // fall through cleanly to deterministic local parser
    }
    const detected = spokenLang || detectTranscriptLanguage(transcript);
    const localRes =
      mode === "fix" && existingBill
        ? applyVoiceFix(existingBill, transcript)
        : mode === "scope" && existingBill
          ? parseVoiceBill(transcript, existingBill)
          : parseVoiceBill(transcript);
    return {
      ...localRes,
      bill: {
        ...localRes.bill,
        detectedLang: detected,
        customerLang: localRes.bill.customerLang || detected || ownerLang,
        langSource: localRes.bill.langSource || "detected",
      },
      readbackText: buildReadbackText(localRes.bill, ownerLang),
    };
  };

  const handleTranscriptSubmit = useCallback(
    async (transcript: string, spokenLangHint?: TargetLanguage) => {
      setIsParsing(true);
      setLedgerVoiceBanner(null);
      const detected = spokenLangHint || detectTranscriptLanguage(transcript);
      setLastDetectedLang(detected);

      try {
        const intent = detectLedgerIntent(transcript);

        if (intent.type === "daily_sale") {
          const res = await fetch("/api/bills");
          if (res.ok) {
            const data = (await res.json()) as { bills?: LedgerBillRow[] };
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
            setLedgerVoiceBanner(msg);
            triggerReadback(msg, targetLangToSpeechLocale(ownerLang), true);
          } else {
            showToast("Could not load today's sale summary.");
          }
          return;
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
          });
          if (res.ok) {
            const data = (await res.json()) as { answer?: string };
            const msg = data.answer || "Kul udhaar check complete.";
            setLedgerVoiceBanner(msg);
            triggerReadback(msg, targetLangToSpeechLocale(ownerLang), true);
          } else {
            showToast("Could not load top debtors summary.");
          }
          return;
        }

        if (intent.type === "pending_summary") {
          const res = await fetch(
            `/api/ledger/briefing?lang=${encodeURIComponent(ownerLang)}`
          );
          if (res.ok) {
            const data = (await res.json()) as { script?: string };
            const msg = data.script || "Kul udhaar check complete.";
            setLedgerVoiceBanner(msg);
            triggerReadback(msg, targetLangToSpeechLocale(ownerLang), true);
          } else {
            showToast("Could not load pending udhaar summary.");
          }
          return;
        }

        if (intent.type === "send_reminder") {
          const res = await fetch("/api/bills");
          if (!res.ok) {
            showToast("Could not load bills for reminder.");
            return;
          }
          const data = (await res.json()) as { bills?: LedgerBillRow[] };
          const unpaid = (data.bills || []).filter(
            (b) =>
              b.status !== "PAID" &&
              b.status !== "SUPERSEDED" &&
              b.status !== "VOIDED" &&
              b.status !== "INTEGRITY_FAILED" &&
              b.balanceDuePaise > 0
          );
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
            setLedgerVoiceBanner(msg);
            triggerReadback(msg, targetLangToSpeechLocale(ownerLang), true);
            return;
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
          });
          if (nudgeRes.ok) {
            const nudgeData = (await nudgeRes.json()) as {
              message?: string;
              amountPaise?: number;
            };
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
            setLedgerVoiceBanner(
              `${spoken}${nudgeData.message ? ` ("${nudgeData.message}")` : ""}`
            );
            showToast(`🔔 Reminder sent to ${target.customerName} (₹${dueStr})`);
            triggerReadback(spoken, "hi-IN", true);
            setRefreshTick((t) => t + 1);
            void refreshCountsFromApi();
          } else {
            const errData = (await nudgeRes.json().catch(() => ({}))) as {
              error?: string;
            };
            const errMsg = errData.error || "Could not dispatch reminder.";
            setLedgerVoiceBanner(errMsg);
            showToast(errMsg);
          }
          return;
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
          });
          if (res.ok) {
            const data = (await res.json()) as { answer?: string };
            const msg =
              data.answer ||
              `${intent.customerQuery} par koi pending bill nahi mila.`;
            setLedgerVoiceBanner(msg);
            triggerReadback(msg, targetLangToSpeechLocale(ownerLang), true);
          } else {
            showToast("Could not query customer balance.");
          }
          return;
        }

        if (intent.type === "record_payment") {
          const res = await fetch(
            `/api/bills?customer=${encodeURIComponent(intent.customerQuery)}`
          );
          if (!res.ok) {
            showToast("Could not load customer bills for payment.");
            return;
          }
          const data = (await res.json()) as { bills?: LedgerBillRow[] };
          const target = (data.bills || []).find(
            (b) =>
              b.status !== "PAID" &&
              b.status !== "SUPERSEDED" &&
              b.status !== "VOIDED" &&
              b.status !== "INTEGRITY_FAILED" &&
              b.balanceDuePaise > 0
          );
          if (!target) {
            const msg = `${intent.customerQuery} par koi unpaid bill nahi mila.`;
            setLedgerVoiceBanner(msg);
            showToast(msg);
            triggerReadback(msg, targetLangToSpeechLocale(ownerLang), true);
            return;
          }
          const payRes = await fetch(`/api/bills/${target.id}/payment`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              amountPaise: intent.amountPaise,
              mode: intent.mode,
              billSnapshot: ledgerRowToClientBill(target),
            }),
          });
          if (payRes.ok) {
            const payData = (await payRes.json()) as {
              status: string;
              balanceDuePaise: number;
            };
            const msg = `${target.customerName} ke ₹${intent.amountRupees.toLocaleString("en-IN")} jama hue (${payData.status}). Baaki: ₹${fromPaise(payData.balanceDuePaise).toLocaleString("en-IN")}.`;
            setLedgerVoiceBanner(msg);
            showToast(
              `✓ Recorded ₹${intent.amountRupees.toLocaleString("en-IN")} payment`
            );
            triggerReadback(msg, targetLangToSpeechLocale(ownerLang), true);
            setRefreshTick((t) => t + 1);
            void refreshCountsFromApi();
          } else {
            const errData = (await payRes.json().catch(() => ({}))) as {
              error?: string;
            };
            const errMsg =
              errData.error ||
              `Payment rejected (${payRes.status}) for ${target.customerName}.`;
            setLedgerVoiceBanner(errMsg);
            showToast(errMsg);
            triggerReadback(errMsg, "hi-IN", true);
          }
          return;
        }

        const previous = activeBill;
        const result = await callParseApi(
          transcript,
          "create",
          undefined,
          detected
        );
        const resolvedLabel = getShortLanguageLabel(
          result.bill.detectedLang || detected
        );
        presentParsedResult(
          result,
          `Detected: ${resolvedLabel} · ${result.bill.items.length} items (₹${result.bill.grandTotal.toLocaleString("en-IN")})`,
          previous
        );
      } finally {
        setIsParsing(false);
      }
    },
    [activeBill, presentParsedResult, refreshCountsFromApi, triggerReadback]
  );

  const heroMic = useVoiceCapture({
    voiceEngine,
    locale: voiceLocale,
    fallbackLocale: targetLangToSpeechLocale(ownerLang),
    continuous: true,
    withRms: true,
    onTranscript: (spoken, detected) => {
      void handleTranscriptSubmit(spoken, detected);
    },
  });

  const startVoiceCapture = async () => {
    setActiveTab("create");
    await heroMic.start();
  };

  const cancelVoiceCapture = () => {
    heroMic.cancel();
  };

  const completeVoiceCapture = () => {
    heroMic.stop();
  };

  const handleRunScenario = async (
    scenario: "painter" | "rateMemory" | "kannadaBridge"
  ) => {
    setIsParsing(true);
    try {
      const previous = activeBill;
      if (scenario === "painter") {
        const res = await callParseApi(DEMO_PAINTER_TRANSCRIPT, "create", undefined, "hi");
        setLastDetectedLang("hi");
        presentParsedResult(
          res,
          "Updated Asian Paints Royale: 4 → 5 buckets",
          previous
        );
        return;
      }

      if (scenario === "rateMemory") {
        const res = await callParseApi(DEMO_HARDWARE_TRANSCRIPT, "create", undefined, "hi");
        setLastDetectedLang("hi");
        presentParsedResult(
          res,
          "Recalled Finolex Rate Memory + flagged MCB Rate TBD",
          previous
        );
        return;
      }

      const res = await callParseApi(DEMO_KANNADA_BRIDGE_TRANSCRIPT, "create", undefined, "en");
      res.bill.customerLang = "kn";
      res.bill.langSource = "manual";
      setLastDetectedLang("en");
      presentParsedResult(
        res,
        "Kannada Buyer Bridge active · Rupee digits locked",
        previous
      );
    } finally {
      setIsParsing(false);
    }
  };

  const handleOpenRecentBill = (billId: string) => {
    const row = dbBills.find((b) => b.id === billId);
    if (!row) return;
    const mapped = ledgerRowToClientBill(row);
    setBillHistory([]);
    setConfirmedPhaseSignal(null);
    setActiveBill(mapped);
    setReadbackText(buildReadbackText(mapped, ownerLang));
    setAppliedCorrections([]);
    setActiveTab("create");
    showToast(`Loaded #${mapped.billNumber} (${mapped.customerName})`);
  };

  const handleUpdateBill = (updated: Bill) => {
    if (activeBill && activeBill !== updated) {
      const currentPhase: 1 | 2 =
        confirmedPhaseSignal?.billId === activeBill.id &&
        confirmedPhaseSignal.phase === 2
          ? 2
          : 1;
      pushBillHistory(activeBill, currentPhase, true);
    }
    setActiveBill(updated);
    setReadbackText(buildReadbackText(updated, ownerLang));
    setBills(upsertBill(updated));
  };

  const handleApplyVoiceFix = async (fixTranscript: string) => {
    if (!activeBill) return;
    const prevBill = activeBill;
    setIsApplyingFix(true);
    try {
      const result = await callParseApi(fixTranscript, "fix", activeBill);
      const changed =
        result.bill.items.find((it, idx) => {
          const old = prevBill.items[idx];
          return (
            !old ||
            old.rate !== it.rate ||
            old.qty !== it.qty ||
            old.subtotal !== it.subtotal
          );
        }) || result.bill.items[0];
      if (changed) setLastModifiedItemId(changed.id);

      const summary =
        result.changeSummary ||
        result.appliedCorrections.join(" • ") ||
        `Total ₹${result.bill.grandTotal.toLocaleString("en-IN")}`;
      presentParsedResult(
        result,
        `Heard: "${fixTranscript}" → ${summary}`,
        prevBill
      );
    } finally {
      setIsApplyingFix(false);
    }
  };

  const handleConfirmAndPersist = async (
    confirmedBill: Bill,
    langOverridden = false
  ): Promise<Bill | null | void> => {
    try {
      const res = await fetch("/api/bills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: confirmedBill.id,
          customerName: confirmedBill.customerName,
          preferredLang:
            confirmedBill.customerLang ||
            confirmedBill.detectedLang ||
            (confirmedBill.language === "hi-IN" ? "hi" : "en"),
          langOverridden:
            langOverridden || confirmedBill.langSource === "manual",
          docType: confirmedBill.docType,
          items: confirmedBill.items,
          gstEnabled: confirmedBill.gstEnabled,
          advancePct: confirmedBill.advancePct,
          paidPaise: confirmedBill.paidPaise || 0,
          version: confirmedBill.version,
          parentBillId: confirmedBill.parentBillId || null,
        }),
      });
      if (res.ok) {
        const saved = (await res.json()) as {
          bill?: LedgerBillRow;
          shortSeal?: string;
        };
        setRefreshTick((t) => t + 1);
        void refreshCountsFromApi();
        if (saved.bill) {
          const updatedBill: Bill = {
            ...confirmedBill,
            id: saved.bill.id,
            billNumber: saved.bill.billNumber || confirmedBill.billNumber,
            customerId: saved.bill.customerId || confirmedBill.customerId,
            customerName: saved.bill.customerName || confirmedBill.customerName,
            items: saved.bill.items,
            version: saved.bill.version,
            subtotalPaise: saved.bill.subtotalPaise,
            gstPaise: saved.bill.gstPaise,
            grandTotalPaise: saved.bill.grandTotalPaise,
            advancePaise: saved.bill.advancePaise,
            sha256Hash: saved.bill.sha256Hash,
            shortSeal: saved.bill.shortSeal,
            hashVersion: saved.bill.hashVersion,
            createdAt: saved.bill.createdAt,
            paidPaise: saved.bill.paidPaise,
            balanceDuePaise: saved.bill.balanceDuePaise,
            approvedAt: saved.bill.approvedAt,
            approvedBy: saved.bill.approvedBy,
            disputedAt: saved.bill.disputedAt,
            disputeReason: saved.bill.disputeReason,
            supersededByBillId: saved.bill.supersededByBillId,
            status:
              saved.bill.status === "PAID"
                ? "Paid"
                : saved.bill.status === "PARTIAL"
                  ? "Partial"
                  : "Pending",
          };
          setBills(upsertBill(updatedBill));
          setActiveBill((curr) =>
            curr && curr.id === confirmedBill.id ? updatedBill : curr
          );
          return updatedBill;
        }
      } else {
        const errData = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        showToast(errData.error || "Could not seal bill. Check Rate TBD items.");
        return null;
      }
    } catch {
      // Allow local offline confirmation gracefully
    }
  };

  useEffect(() => {
    if (!hydratedRouteRef.current || typeof window === "undefined") return;
    const phaseNow: 1 | 2 =
      activeBill &&
      confirmedPhaseSignal?.billId === activeBill.id &&
      confirmedPhaseSignal.phase === 2
        ? 2
        : 1;
    saveReturnContext({
      tab: activeTab,
      billId: activeTab === "create" ? activeBill?.id || null : null,
      phase: phaseNow,
    });
    const params = new URLSearchParams();
    params.set("tab", activeTab);
    if (activeTab === "create" && activeBill?.id) {
      params.set("billId", activeBill.id);
    }
    const nextRelativeUrl = `/?${params.toString()}`;
    const currentRelativeUrl = `${window.location.pathname}${window.location.search}`;
    if (currentRelativeUrl !== nextRelativeUrl) {
      window.history.replaceState(null, "", nextRelativeUrl);
    }
  }, [activeTab, activeBill, confirmedPhaseSignal]);

  const handleOpenBuyerVerify = async () => {
    if (activeBill) {
      const saved = await handleConfirmAndPersist(activeBill);
      if (saved === null) return;
      const targetBill = saved || activeBill;
      saveReturnContext({
        tab: activeTab,
        billId: activeTab === "create" ? targetBill.id : null,
        phase:
          confirmedPhaseSignal?.billId === targetBill.id &&
          confirmedPhaseSignal.phase === 2
            ? 2
            : 1,
      });
      router.push(
        buildVerifyPath(targetBill, {
          fromTab: activeTab,
          activeBillId: activeTab === "create" ? targetBill.id : null,
        })
      );
      return;
    }
    if (dbBills[0]?.id) {
      const cachedBill = ledgerRowToClientBill(dbBills[0]);
      setBills(upsertBill(cachedBill));
      saveReturnContext({ tab: activeTab, billId: null });
      router.push(buildVerifyPath(cachedBill, { fromTab: activeTab }));
      return;
    }
    showToast("Create or simulate a bill first to open Buyer /verify page.");
  };

  const canUndoActiveBill = Boolean(
    undoSnapshot || (activeBill && billHistory.some((h) => h.bill.id === activeBill.id))
  );

  const handleUndoToast = () => {
    stopSpeaking();
    setIsSpeaking(false);

    const activeHistoryEntry =
      activeBill && billHistory.length > 0
        ? [...billHistory].reverse().find((h) => h.bill.id === activeBill.id) || null
        : null;

    const targetBill = activeHistoryEntry?.bill || undoSnapshot;
    const targetPhase: 1 | 2 = activeHistoryEntry?.phase || 1;

    if (targetBill) {
      if (activeHistoryEntry) {
        setBillHistory((prev) => {
          const idx = prev.lastIndexOf(activeHistoryEntry);
          return idx >= 0 ? [...prev.slice(0, idx), ...prev.slice(idx + 1)] : prev;
        });
      }
      if (activeBill) {
        const changed = targetBill.items.find((it, idx) => {
          const cur = activeBill.items[idx];
          return (
            !cur ||
            cur.rate !== it.rate ||
            cur.qty !== it.qty ||
            cur.subtotal !== it.subtotal
          );
        });
        if (changed) setLastModifiedItemId(changed.id);
      }
      setActiveBill(targetBill);
      setReadbackText(buildReadbackText(targetBill, ownerLang));
      setBills(upsertBill(targetBill));
      setConfirmedPhaseSignal({
        billId: targetBill.id,
        phase: targetPhase,
        tick: Date.now(),
      });
      setAppliedCorrections([]);
      setUndoSnapshot(null);
      setUndoSecondsLeft(0);
      showToast(
        `↩ Reverted last change (₹${targetBill.grandTotal.toLocaleString("en-IN")})`
      );
      return;
    }

    showToast(
      "Nothing to undo yet — make a fix or edit an item first."
    );
  };

  const handleSaveProfile = (updated: BusinessProfile) => {
    setProfile(updated);
    saveProfile(updated);
    fetch("/api/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        shopName: updated.businessName,
        upiVpa: updated.upiId,
        phone: updated.phone || null,
        gstin: updated.gstin || null,
        defaultLang: updated.defaultLang || "en",
      }),
    }).catch(() => {});
    showToast("Saved business profile");
  };

  const handleChangeOwnerLang = (nextLang: TargetLanguage) => {
    const updated: BusinessProfile = { ...profile, defaultLang: nextLang };
    setProfile(updated);
    saveProfile(updated);
    fetch("/api/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ defaultLang: nextLang }),
    }).catch(() => {});
    if (activeBill) {
      setReadbackText(buildReadbackText(activeBill, nextLang));
    }
  };

  const seenCustomerNames = new Set<string>();
  const recentCustomers: RecentCustomerChip[] = [];
  for (const b of dbBills) {
    const key = b.customerName.trim().toLowerCase();
    if (!key || seenCustomerNames.has(key)) continue;
    seenCustomerNames.add(key);
    recentCustomers.push({ id: b.id, label: b.customerName });
    if (recentCustomers.length >= 4) break;
  }

  const customerMatches = activeBill
    ? disambiguateCustomerMatches(activeBill.customerName, dbCustomers).matches
    : [];

  const verifyTargetBill =
    activeBill || (dbBills[0] ? ledgerRowToClientBill(dbBills[0]) : null);
  const verifyTargetId = verifyTargetBill?.id || null;
  const verifyTargetHref = verifyTargetBill
    ? buildVerifyPath(verifyTargetBill, {
        fromTab: activeTab,
        activeBillId: activeTab === "create" && activeBill ? activeBill.id : null,
      })
    : null;

  return (
    <div className="w-full h-[100dvh] overflow-hidden flex flex-col items-center md:pb-4 bg-[#F8FAFC] md:bg-[#0B1120]">
      {/* Desktop-only top Judge & System Perspective Bar */}
      <DesktopPerspectiveBar
        surface="contractor"
        verifyBillId={verifyTargetId}
        engineMode={engineMode}
        engineLabel={engineLabel}
        onOpenVerify={() => void handleOpenBuyerVerify()}
      />

      {/* Responsive Shell: Full-bleed viewport lock on <768px mobile, centered 440px phone frame on md+ desktop */}
      <main className="w-full min-w-0 md:max-w-[440px] md:mx-auto md:pt-3 flex-1 min-h-0 flex flex-col">
        <div className="flex-1 min-h-0 flex flex-col min-w-0 w-full bg-[#F8FAFC] text-[#0F172A] md:rounded-[30px] md:border-[3px] md:border-slate-800 md:shadow-2xl md:max-h-[840px] overflow-hidden relative">
          {/* Top Compact Shop Header + Expanding Dark ReadbackBar */}
          <AppHeader
            profile={profile}
            ownerLang={ownerLang}
            onChangeOwnerLang={handleChangeOwnerLang}
            engineMode={engineMode}
            voiceEngine={voiceEngine}
            verifyBillId={verifyTargetId}
            verifyHref={verifyTargetHref}
            readbackText={activeTab === "create" && activeBill ? readbackText : ""}
            readbackLanguage={targetLangToSpeechLocale(ownerLang)}
            isMuted={isMuted}
            isSpeaking={isSpeaking}
            onReplayReadback={() =>
              activeBill &&
              triggerReadback(
                readbackText,
                targetLangToSpeechLocale(ownerLang),
                true
              )
            }
            onToggleMute={() => {
              if (!isMuted) stopSpeaking();
              setIsMuted((m) => !m);
              setIsSpeaking(false);
            }}
            onConfirmCommand={() => {
              stopSpeaking();
              setIsSpeaking(false);
              if (activeBill) {
                const preConfirm = activeBill;
                void handleConfirmAndPersist(activeBill).then((persisted) => {
                  if (persisted === null) return;
                  const finalBill = persisted || preConfirm;
                  pushBillHistory(preConfirm, 1);
                  if (persisted) setActiveBill(persisted);
                  setConfirmedPhaseSignal({
                    billId: finalBill.id,
                    phase: 2,
                    tick: Date.now(),
                  });
                  showToast('✓ "Haan, bhej do" confirmed & sealed!');
                });
              }
            }}
            onUndoCommand={handleUndoToast}
            canUndo={canUndoActiveBill}
            onVoiceFixCommand={(spoken) => void handleApplyVoiceFix(spoken)}
            onOpenSheet={(sheet) => {
              if (sheet === "profile") setProfileModalOpen(true);
              else setWorkspaceSheet(sheet);
            }}
            onSaveVerifyReturnContext={() =>
              saveReturnContext({
                tab: activeTab,
                billId: activeTab === "create" ? activeBill?.id || null : null,
                phase:
                  activeBill &&
                  confirmedPhaseSignal?.billId === activeBill.id &&
                  confirmedPhaseSignal.phase === 2
                    ? 2
                    : 1,
              })
            }
          />

          {/* Scrollable Tab Workspace */}
          <div
            className={
              activeTab === "bot"
                ? "flex-1 min-h-0 flex flex-col overflow-hidden"
                : "flex-1 overflow-y-auto overflow-x-hidden mobile-scroll p-4 pb-14 space-y-4 min-w-0"
            }
          >
            {ledgerVoiceBanner && activeTab === "create" && (
              <div className="rounded-2xl border border-blue-200 bg-blue-50 p-4 text-xs font-bold text-blue-800">
                {ledgerVoiceBanner}
              </div>
            )}

            {activeTab === "create" && (
              <>
                <CreateVoiceDock
                  ownerLang={ownerLang}
                  voiceLocale={voiceLocale}
                  onVoiceLocaleChange={setVoiceLocale}
                  onTranscriptSubmit={handleTranscriptSubmit}
                  onRunScenario={handleRunScenario}
                  onOpenRecentBill={handleOpenRecentBill}
                  onStartVoiceCapture={() => void startVoiceCapture()}
                  onCancelVoiceCapture={cancelVoiceCapture}
                  onCompleteVoiceCapture={completeVoiceCapture}
                  recentCustomers={recentCustomers}
                  isListening={heroMic.isListening}
                  liveTranscript={heroMic.liveTranscript}
                  micError={heroMic.error}
                  rmsBars={heroMic.rmsBars}
                  isParsing={isParsing || heroMic.isProcessing}
                  lastDetectedLang={lastDetectedLang}
                  compactMode={Boolean(activeBill)}
                />

                {activeBill && (
                  <VerificationCard
                    bill={activeBill}
                    profile={profile}
                    ownerLang={ownerLang}
                    voiceEngine={voiceEngine}
                    appliedCorrections={appliedCorrections}
                    customerMatches={customerMatches}
                    lastModifiedItemId={lastModifiedItemId}
                    isApplyingFix={isApplyingFix}
                    phaseOverride={confirmedPhaseSignal}
                    onUpdateBill={handleUpdateBill}
                    onApplyVoiceFix={handleApplyVoiceFix}
                    onConfirmAndPersist={handleConfirmAndPersist}
                    onParseWisprTranscript={(txt) =>
                      handleTranscriptSubmit(txt)
                    }
                    onPhaseChange={(nextPhase, confirmed, preConfirm) => {
                      if (nextPhase === 2) {
                        pushBillHistory(preConfirm || activeBill, 1);
                      }
                      setConfirmedPhaseSignal({
                        billId: confirmed.id,
                        phase: nextPhase,
                        tick: Date.now(),
                      });
                    }}
                    onTriggerUndoToast={(msg, snap) => {
                      pushBillHistory(snap, 1);
                      showToast(msg, snap);
                    }}
                    onNotifyToast={(msg) => showToast(msg)}
                    onNewBill={() => {
                      stopSpeaking();
                      setIsSpeaking(false);
                      setBillHistory([]);
                      setUndoSnapshot(null);
                      setUndoSecondsLeft(0);
                      setConfirmedPhaseSignal(null);
                      setActiveBill(null);
                      setReadbackText("");
                      setAppliedCorrections([]);
                    }}
                  />
                )}
              </>
            )}

            {activeTab === "khata" && (
              <CustomerKhataTab
                profile={profile}
                ownerLang={ownerLang}
                engineMode={voiceEngine}
                refreshKey={refreshTick}
                onLedgerChanged={() => {
                  setRefreshTick((t) => t + 1);
                  void refreshCountsFromApi();
                }}
                onNotifyToast={(msg) => showToast(msg)}
                onOpenBillInCreate={(selected) => {
                  setActiveBill(selected);
                  setReadbackText(buildReadbackText(selected));
                  setAppliedCorrections([]);
                  setActiveTab("create");
                }}
              />
            )}

            {activeTab === "bot" && (
              <WhatsAppBotTab
                ownerLang={ownerLang}
                refreshKey={refreshTick}
                voiceEngine={voiceEngine}
                onOpenSimulator={() => setWorkspaceSheet("simulator")}
                onNotifyToast={(msg) => showToast(msg)}
                onSandboxMutated={() => {
                  setRefreshTick((t) => t + 1);
                  void refreshCountsFromApi();
                }}
              />
            )}
          </div>

          {/* Sticky Bottom Nav with Floating 76px Hero Mic */}
          <BottomNav
            activeTab={activeTab}
            ownerLang={ownerLang}
            onSelectTab={(tab) => setActiveTab(tab)}
            onHeroMicClick={() => {
              if (heroMic.isListening) completeVoiceCapture();
              else void startVoiceCapture();
            }}
            isListening={heroMic.isListening}
            hasDues={totalReceivablePaise > 0}
            pendingCount={ledgerPendingCount}
            botCount={botMessageCount}
          />
        </div>
      </main>

      {/* Top Floating Toast with 10-second Undo */}
      <Toast
        message={toastMessage}
        undoSecondsLeft={undoSecondsLeft}
        onUndo={undoSnapshot ? handleUndoToast : undefined}
        onDismiss={() => {
          setToastMessage(null);
          setUndoSnapshot(null);
          setUndoSecondsLeft(0);
        }}
      />

      {/* Unified Overflow Menu BottomSheets */}
      <WorkspaceSheets
        activeSheet={workspaceSheet}
        ownerLang={ownerLang}
        demoVideoUrl={demoVideoUrl}
        onClose={() => setWorkspaceSheet(null)}
        onNavigateTab={(tab) => setActiveTab(tab)}
        onNotifyToast={(msg) => showToast(msg)}
        onBillsCleared={() => {
          stopSpeaking();
          setIsSpeaking(false);
          setActiveBill(null);
          setReadbackText("");
          setAppliedCorrections([]);
          setBills([]);
          setDbBills([]);
          setDbCustomers([]);
          setLedgerPendingCount(0);
          setTotalReceivablePaise(0);
          setBotMessageCount(0);
          setBillHistory([]);
          setUndoSnapshot(null);
          setUndoSecondsLeft(0);
        }}
        onSandboxMutated={() => {
          setRefreshTick((t) => t + 1);
          void refreshCountsFromApi();
        }}
      />

      {/* Business Profile BottomSheet */}
      <BusinessProfileModal
        isOpen={profileModalOpen}
        profile={profile}
        onClose={() => setProfileModalOpen(false)}
        onSave={handleSaveProfile}
      />
    </div>
  );
}
