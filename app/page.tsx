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
import { normalizeTargetLanguage } from "@/lib/translateBridge";
import { fromPaise } from "@/lib/paise";
import {
  DEFAULT_PROFILE,
  loadProfile,
  saveProfile,
  seedInitialBillsIfEmpty,
  upsertBill,
} from "@/lib/storage";
import { speakReadback, stopSpeaking } from "@/lib/speech";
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

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [subIndex: number]: { transcript: string };
    };
  };
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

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
  const [voiceLocale, setVoiceLocale] = useState<VoiceLocaleOption>("auto");
  const [lastDetectedLang, setLastDetectedLang] =
    useState<TargetLanguage | null>(null);
  const [profile, setProfile] = useState<BusinessProfile>(DEFAULT_PROFILE);

  // Sheet modals triggered from AppHeader overflow menu
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [workspaceSheet, setWorkspaceSheet] = useState<
    "simulator" | "pilot" | "keyterms" | null
  >(null);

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

  // Floating Toast + 10-second Undo recovery state
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [undoSnapshot, setUndoSnapshot] = useState<Bill | null>(null);
  const [undoSecondsLeft, setUndoSecondsLeft] = useState<number>(0);
  const toastTimerRef = useRef<number | null>(null);

  // Live Hero Mic capture state (accessible from any tab)
  const [isListening, setIsListening] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState("");
  const [micError, setMicError] = useState<string | null>(null);
  const [rmsBars, setRmsBars] = useState<number[]>([26, 48, 72, 46, 28]);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const finalTranscriptRef = useRef("");
  const interimTranscriptRef = useRef("");
  const committedRef = useRef(false);
  const animTimerRef = useRef<number | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);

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

  const cleanupAudio = useCallback(() => {
    if (animTimerRef.current) {
      window.clearInterval(animTimerRef.current);
      animTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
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
          };
          setProfile(merged);
          saveProfile(merged);
        }
      )
      .catch(() => {});

    const seeded = seedInitialBillsIfEmpty();
    setBills(seeded);
    setLedgerPendingCount(seeded.filter((b) => b.status !== "Paid").length);

    fetch("/api/health")
      .then((res) => res.json())
      .then(
        (data: {
          engine?: string;
          voiceEngine?: string;
          label?: string;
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
        }
      )
      .catch(() => {
        setVoiceEngine("local-zero-key");
        setEngineMode("local-zero-key");
        setEngineLabel("Local Voice · Zero-Key");
      });

    void refreshCountsFromApi();

    return () => {
      cleanupAudio();
      stopSpeaking();
    };
  }, [cleanupAudio, refreshCountsFromApi]);

  const triggerReadback = useCallback(
    (text: string, lang: BillLanguage, forcePlay = false) => {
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
      setLedgerVoiceBanner(null);
      setActiveBill(result.bill);
      setReadbackText(result.readbackText);
      setAppliedCorrections(result.appliedCorrections);
      if (result.bill.items[0]) {
        setLastModifiedItemId(result.bill.items[0].id);
      }
      if (toast) {
        showToast(toast, snapshot);
      }
      setBills(upsertBill(result.bill));
      setActiveTab("create");
      triggerReadback(result.readbackText, result.bill.language);
    },
    [showToast, triggerReadback]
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
        body: JSON.stringify({ transcript, mode, existingBill, spokenLang }),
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
        customerLang: localRes.bill.customerLang || detected || "hi",
        langSource: localRes.bill.langSource || "detected",
      },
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
            triggerReadback(msg, "hi-IN", true);
          } else {
            showToast("Could not load today's sale summary.");
          }
          return;
        }

        if (intent.type === "pending_summary") {
          const res = await fetch("/api/ledger/briefing?lang=hi-en");
          if (res.ok) {
            const data = (await res.json()) as { script?: string };
            const msg = data.script || "Kul udhaar check complete.";
            setLedgerVoiceBanner(msg);
            triggerReadback(msg, "hi-IN", true);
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
            triggerReadback(msg, "hi-IN", true);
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
          const res = await fetch(
            `/api/bills?customer=${encodeURIComponent(intent.customerQuery)}`
          );
          if (res.ok) {
            const data = (await res.json()) as {
              customers?: Array<{
                customerName: string;
                runningBalancePaise: number;
              }>;
            };
            const hit = data.customers?.[0];
            const msg = hit
              ? `${hit.customerName} par ₹${fromPaise(hit.runningBalancePaise).toLocaleString("en-IN")} baaki hai.`
              : `${intent.customerQuery} par koi pending bill nahi mila.`;
            setLedgerVoiceBanner(msg);
            triggerReadback(msg, "hi-IN", true);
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
            triggerReadback(msg, "hi-IN", true);
            return;
          }
          const payRes = await fetch(`/api/bills/${target.id}/payment`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              amountPaise: intent.amountPaise,
              mode: intent.mode,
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
            triggerReadback(msg, "hi-IN", true);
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

  // Voice Recording Pipeline (Hero Mic & Create Tab)
  const startRmsWaveform = async () => {
    try {
      if (
        typeof navigator !== "undefined" &&
        navigator.mediaDevices?.getUserMedia
      ) {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { noiseSuppression: true, echoCancellation: true },
        });
        mediaStreamRef.current = stream;

        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;

        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          src.connect(analyser);
          const samples = new Uint8Array(analyser.fftSize);

          animTimerRef.current = window.setInterval(() => {
            analyser.getByteTimeDomainData(samples);
            let sumSquares = 0;
            for (let i = 0; i < samples.length; i++) {
              const centered = (samples[i] - 128) / 128;
              sumSquares += centered * centered;
            }
            const rms = Math.sqrt(sumSquares / samples.length);
            const scaled = Math.min(1, rms * 4.5);
            const weights = [0.65, 0.9, 1.0, 0.88, 0.62];
            setRmsBars(
              weights.map((w, idx) =>
                Math.max(
                  20,
                  Math.min(
                    96,
                    Math.round(20 + scaled * 76 * w + (idx % 2) * 4)
                  )
                )
              )
            );
          }, 85);
          return;
        }
      }
    } catch {
      // fallback waveform
    }

    animTimerRef.current = window.setInterval(() => {
      setRmsBars([
        Math.floor(24 + Math.random() * 44),
        Math.floor(38 + Math.random() * 52),
        Math.floor(48 + Math.random() * 48),
        Math.floor(36 + Math.random() * 52),
        Math.floor(22 + Math.random() * 44),
      ]);
    }, 120);
  };

  const commitSpokenTranscript = () => {
    const spoken = (
      finalTranscriptRef.current || interimTranscriptRef.current
    ).trim();
    if (spoken && !committedRef.current) {
      committedRef.current = true;
      const detected =
        voiceLocale === "auto"
          ? detectTranscriptLanguage(spoken)
          : normalizeTargetLanguage(voiceLocale);
      void handleTranscriptSubmit(spoken, detected);
    }
  };

  const startVoiceCapture = async () => {
    if (typeof navigator !== "undefined" && navigator.vibrate) {
      navigator.vibrate(30);
    }
    setActiveTab("create");
    setMicError(null);
    finalTranscriptRef.current = "";
    interimTranscriptRef.current = "";
    committedRef.current = false;
    setLiveTranscript("");

    if (typeof window === "undefined") return;

    if (engineMode === "sarvam-cloud" && typeof MediaRecorder !== "undefined") {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { noiseSuppression: true, echoCancellation: true },
        });
        mediaStreamRef.current = stream;
        const preferredMime =
          MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
            ? "audio/webm;codecs=opus"
            : MediaRecorder.isTypeSupported("audio/webm")
              ? "audio/webm"
              : "";
        const chunks: BlobPart[] = [];
        const recorder = preferredMime
          ? new MediaRecorder(stream, { mimeType: preferredMime })
          : new MediaRecorder(stream);
        mediaRecorderRef.current = recorder;

        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) chunks.push(e.data);
        };
        recorder.onstop = async () => {
          cleanupAudio();
          setIsListening(false);
          const mime = (recorder.mimeType || preferredMime || "audio/webm")
            .split(";")[0]
            .trim();
          const blob = new Blob(chunks, { type: mime || "audio/webm" });
          if (blob.size < 400) {
            setMicError(
              "Audio too short — speak 1-2 seconds or use Wispr Flow fallback below."
            );
            return;
          }
          const form = new FormData();
          form.append("file", blob, "voice.webm");
          form.append("language", voiceLocale);
          try {
            const res = await fetch("/api/voice", {
              method: "POST",
              body: form,
            });
            const data = (await res.json()) as {
              transcript?: string;
              detectedLang?: TargetLanguage;
              fallbackReason?: string;
              detail?: string;
            };
            if (data.transcript?.trim()) {
              setLiveTranscript(data.transcript);
              const resolvedLang =
                data.detectedLang ||
                (voiceLocale === "auto"
                  ? detectTranscriptLanguage(data.transcript)
                  : normalizeTargetLanguage(voiceLocale));
              void handleTranscriptSubmit(data.transcript, resolvedLang);
            } else {
              setMicError(
                data.fallbackReason
                  ? `${data.fallbackReason}${data.detail ? ` — ${data.detail}` : ""}. Type or use Wispr Flow below.`
                  : "Audio unclear — speak closer or use Wispr Flow below."
              );
            }
          } catch {
            setMicError("Network issue — please use Wispr Flow below.");
          }
        };

        setIsListening(true);
        startRmsWaveform().catch(() => {});
        recorder.start();
        return;
      } catch {
        // fall through to Web SpeechRecognition
      }
    }

    const SpeechRecCtor = (
      window as unknown as {
        SpeechRecognition?: new () => SpeechRecognitionLike;
        webkitSpeechRecognition?: new () => SpeechRecognitionLike;
      }
    ).SpeechRecognition ||
      (
        window as unknown as {
          webkitSpeechRecognition?: new () => SpeechRecognitionLike;
        }
      ).webkitSpeechRecognition;

    if (!SpeechRecCtor) {
      setMicError(
        "Browser mic unavailable here — tap a Quick Voice Scenario or open the Wispr Flow drawer below."
      );
      return;
    }

    try {
      const recognition = new SpeechRecCtor();
      recognition.lang = voiceLocale === "auto" ? "hi-IN" : voiceLocale;
      recognition.continuous = true;
      recognition.interimResults = true;

      recognition.onresult = (event: SpeechRecognitionEventLike) => {
        let finalText = "";
        let interimText = "";
        for (let i = 0; i < event.results.length; i++) {
          const result = event.results[i];
          const text = result[0]?.transcript || "";
          if (result.isFinal) finalText += text + " ";
          else interimText += text + " ";
        }
        finalTranscriptRef.current = finalText.trim();
        interimTranscriptRef.current = `${finalText} ${interimText}`.trim();
        setLiveTranscript(interimTranscriptRef.current);
      };

      recognition.onerror = (event: { error: string }) => {
        cleanupAudio();
        setIsListening(false);
        if (
          event.error === "not-allowed" ||
          event.error === "service-not-allowed"
        ) {
          setMicError(
            "Mic permission blocked — use Quick Scenarios or Wispr Flow below."
          );
        } else if (event.error !== "aborted") {
          setMicError("Speech not caught clearly — try again.");
        }
      };

      recognition.onend = () => {
        cleanupAudio();
        setIsListening(false);
        commitSpokenTranscript();
      };

      recognitionRef.current = recognition;
      setIsListening(true);
      startRmsWaveform().catch(() => {});
      recognition.start();
    } catch {
      cleanupAudio();
      setIsListening(false);
      setMicError("Could not start mic — use Quick Scenarios or Wispr Flow below.");
    }
  };

  const cancelVoiceCapture = () => {
    committedRef.current = true;
    finalTranscriptRef.current = "";
    interimTranscriptRef.current = "";
    if (
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state !== "inactive"
    ) {
      mediaRecorderRef.current.stop();
    } else {
      recognitionRef.current?.stop();
    }
    cleanupAudio();
    setIsListening(false);
    setLiveTranscript("");
  };

  const completeVoiceCapture = () => {
    if (typeof navigator !== "undefined" && navigator.vibrate) {
      navigator.vibrate(30);
    }
    if (
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state !== "inactive"
    ) {
      mediaRecorderRef.current.stop();
    } else if (recognitionRef.current) {
      recognitionRef.current.stop();
    } else {
      cleanupAudio();
      setIsListening(false);
      commitSpokenTranscript();
    }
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
    const mapped: Bill = {
      id: row.id,
      billNumber: row.id.slice(-6).toUpperCase(),
      customerId: row.customerId,
      customerName: row.customerName,
      docType: row.docType,
      language: row.customerLang === "en" ? "en-IN" : "hi-IN",
      customerLang: normalizeTargetLanguage(row.customerLang || "hi"),
      langSource: row.customerLangExplicit ? "saved" : "detected",
      items: row.items,
      gstEnabled: row.gstPaise > 0,
      subtotal: fromPaise(row.subtotalPaise),
      gstAmount: fromPaise(row.gstPaise),
      grandTotal: fromPaise(row.grandTotalPaise),
      advancePct:
        row.grandTotalPaise > 0
          ? Math.round((row.advancePaise * 100) / row.grandTotalPaise)
          : 0,
      advanceAmount: fromPaise(row.advancePaise),
      highValueWarning: fromPaise(row.grandTotalPaise) > 500000,
      status:
        row.status === "PAID"
          ? "Paid"
          : row.status === "PARTIAL"
            ? "Partial"
            : "Pending",
      version: row.version,
      parentBillId: row.parentBillId,
      revisionLabel: row.version > 1 ? `Revised v${row.version}` : undefined,
      rawTranscript: "",
      createdAt: row.createdAt,
      updatedAt: row.createdAt,
      paidPaise: row.paidPaise,
      balanceDuePaise: row.balanceDuePaise,
      sha256Hash: row.sha256Hash,
      shortSeal: row.shortSeal,
      approvedAt: row.approvedAt,
      approvedBy: row.approvedBy,
    };
    setActiveBill(mapped);
    setReadbackText(buildReadbackText(mapped));
    setAppliedCorrections([]);
    setActiveTab("create");
    showToast(`Loaded #${mapped.billNumber} (${mapped.customerName})`);
  };

  const handleUpdateBill = (updated: Bill) => {
    setActiveBill(updated);
    setReadbackText(buildReadbackText(updated));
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
          return {
            ...confirmedBill,
            id: saved.bill.id,
            sha256Hash: saved.bill.sha256Hash,
            shortSeal: saved.bill.shortSeal,
          };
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

  const handleOpenBuyerVerify = async () => {
    if (activeBill) {
      const saved = await handleConfirmAndPersist(activeBill);
      const targetId = saved?.id || activeBill.id;
      router.push(`/verify/${encodeURIComponent(targetId)}`);
      return;
    }
    if (dbBills[0]?.id) {
      router.push(`/verify/${encodeURIComponent(dbBills[0].id)}`);
      return;
    }
    showToast("Create or simulate a bill first to open Buyer /verify page.");
  };

  const handleUndoToast = () => {
    if (!undoSnapshot) return;
    setActiveBill(undoSnapshot);
    setReadbackText(buildReadbackText(undoSnapshot));
    setBills(upsertBill(undoSnapshot));
    setUndoSnapshot(null);
    setUndoSecondsLeft(0);
    showToast("↩ Reverted to previous bill state");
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
      }),
    }).catch(() => {});
    showToast("Saved business profile");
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

  const verifyTargetId = activeBill?.id || dbBills[0]?.id || null;

  return (
    <div
      className={`w-full overflow-x-hidden flex flex-col items-center md:pb-8 bg-[#F8FAFC] md:bg-[#0B1120] ${
        activeTab === "bot"
          ? "h-[100dvh] md:h-auto md:min-h-[100dvh]"
          : "min-h-[100dvh]"
      }`}
    >
      {/* Desktop-only top Judge & System Perspective Bar */}
      <DesktopPerspectiveBar
        surface="contractor"
        verifyBillId={verifyTargetId}
        engineMode={engineMode}
        engineLabel={engineLabel}
        onOpenVerify={() => void handleOpenBuyerVerify()}
      />

      {/* Responsive Shell: Full-bleed on <768px mobile, centered 440px phone frame on md+ desktop */}
      <main
        className={`w-full min-w-0 md:max-w-[440px] md:mx-auto md:pt-3 flex-1 flex flex-col ${
          activeTab === "bot" ? "min-h-0" : ""
        }`}
      >
        <div
          className={`flex-1 flex flex-col min-w-0 w-full bg-[#F8FAFC] text-[#0F172A] md:rounded-[30px] md:border-[3px] md:border-slate-800 md:shadow-2xl md:min-h-[780px] md:max-h-[850px] overflow-hidden relative ${
            activeTab === "bot" ? "min-h-0" : ""
          }`}
        >
          {/* Top Compact Shop Header + Expanding Dark ReadbackBar */}
          <AppHeader
            profile={profile}
            engineMode={engineMode}
            voiceEngine={voiceEngine}
            verifyBillId={verifyTargetId}
            readbackText={activeTab === "create" && activeBill ? readbackText : ""}
            readbackLanguage={activeBill?.language || "hi-IN"}
            isMuted={isMuted}
            isSpeaking={isSpeaking}
            onReplayReadback={() =>
              activeBill &&
              triggerReadback(readbackText, activeBill.language, true)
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
                void handleConfirmAndPersist(activeBill).then((persisted) => {
                  if (persisted === null) return;
                  const finalBill = persisted || activeBill;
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
            onVoiceFixCommand={(spoken) => void handleApplyVoiceFix(spoken)}
            onOpenSheet={(sheet) => {
              if (sheet === "profile") setProfileModalOpen(true);
              else setWorkspaceSheet(sheet);
            }}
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
                  voiceLocale={voiceLocale}
                  onVoiceLocaleChange={setVoiceLocale}
                  onTranscriptSubmit={handleTranscriptSubmit}
                  onRunScenario={handleRunScenario}
                  onOpenRecentBill={handleOpenRecentBill}
                  onStartVoiceCapture={() => void startVoiceCapture()}
                  onCancelVoiceCapture={cancelVoiceCapture}
                  onCompleteVoiceCapture={completeVoiceCapture}
                  recentCustomers={recentCustomers}
                  isListening={isListening}
                  liveTranscript={liveTranscript}
                  micError={micError}
                  rmsBars={rmsBars}
                  isParsing={isParsing}
                  lastDetectedLang={lastDetectedLang}
                  compactMode={Boolean(activeBill)}
                />

                {activeBill && (
                  <VerificationCard
                    bill={activeBill}
                    profile={profile}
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
                    onTriggerUndoToast={(msg, snap) => showToast(msg, snap)}
                    onNotifyToast={(msg) => showToast(msg)}
                    onNewBill={() => {
                      stopSpeaking();
                      setIsSpeaking(false);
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
                refreshKey={refreshTick}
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
            onSelectTab={(tab) => setActiveTab(tab)}
            onHeroMicClick={() => {
              if (isListening) completeVoiceCapture();
              else void startVoiceCapture();
            }}
            isListening={isListening}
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
        onClose={() => setWorkspaceSheet(null)}
        onNavigateTab={(tab) => setActiveTab(tab)}
        onNotifyToast={(msg) => showToast(msg)}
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
