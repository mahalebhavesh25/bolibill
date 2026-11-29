"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  Mic,
  ReceiptIndianRupee,
  Building2,
  Cpu,
  Cloud,
  Sparkles,
} from "lucide-react";
import type { Bill, BillLanguage, BusinessProfile, ParseResult } from "@/lib/types";
import {
  parseVoiceBill,
  applyVoiceFix,
  buildReadbackText,
} from "@/lib/voiceParser";
import {
  DEFAULT_PROFILE,
  loadProfile,
  saveProfile,
  seedInitialBillsIfEmpty,
  saveBills,
  upsertBill,
} from "@/lib/storage";
import { speakReadback, stopSpeaking } from "@/lib/speech";
import BusinessProfileModal from "@/components/BusinessProfileModal";
import VoiceRecorder, {
  DEMO_PAINTER_TRANSCRIPT,
  DEMO_HARDWARE_TRANSCRIPT,
  DEMO_SCOPE_REVISION_TRANSCRIPT,
} from "@/components/VoiceRecorder";
import VerificationCard from "@/components/VerificationCard";
import PendingBillsTab from "@/components/PendingBillsTab";

export default function BoliBillHomePage() {
  const [activeTab, setActiveTab] = useState<"create" | "pending">("create");
  const [voiceEngine, setVoiceEngine] = useState<"local-zero-key" | "sarvam-cloud">(
    "local-zero-key"
  );
  const [engineMode, setEngineMode] = useState<
    "local-zero-key" | "gemini-cloud" | "sarvam-cloud" | "sarvam-gemini-cloud"
  >("local-zero-key");
  const [engineLabel, setEngineLabel] = useState("Local Voice · Zero-Key");
  const [language, setLanguage] = useState<BillLanguage>("hi-IN");
  const [profile, setProfile] = useState<BusinessProfile>(DEFAULT_PROFILE);
  const [profileModalOpen, setProfileModalOpen] = useState(false);

  const [bills, setBills] = useState<Bill[]>([]);
  const [activeBill, setActiveBill] = useState<Bill | null>(null);
  const [readbackText, setReadbackText] = useState("");
  const [appliedCorrections, setAppliedCorrections] = useState<string[]>([]);
  const [statusToast, setStatusToast] = useState<string | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [isApplyingFix, setIsApplyingFix] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);

  // Hydrate client-only state from localStorage & health endpoint
  useEffect(() => {
    setProfile(loadProfile());
    setBills(seedInitialBillsIfEmpty());

    fetch("/api/health")
      .then((res) => res.json())
      .then(
        (data: {
          engine?: string;
          voiceEngine?: string;
          label?: string;
        }) => {
          if (data.voiceEngine === "sarvam-cloud" || data.engine === "sarvam-cloud") {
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

    return () => {
      stopSpeaking();
    };
  }, []);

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
    (result: ParseResult, toast?: string | null) => {
      setActiveBill(result.bill);
      setReadbackText(result.readbackText);
      setAppliedCorrections(result.appliedCorrections);
      setStatusToast(toast ?? null);
      setBills(upsertBill(result.bill));
      setActiveTab("create");
      triggerReadback(result.readbackText, result.bill.language);
    },
    [triggerReadback]
  );

  const callParseApi = async (
    transcript: string,
    mode: "create" | "fix" | "scope",
    existingBill?: Bill
  ): Promise<ParseResult & { changeSummary?: string }> => {
    try {
      const res = await fetch("/api/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transcript, mode, existingBill }),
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
    if (mode === "fix" && existingBill) {
      return applyVoiceFix(existingBill, transcript);
    }
    if (mode === "scope" && existingBill) {
      return parseVoiceBill(transcript, existingBill);
    }
    return parseVoiceBill(transcript);
  };

  const handleTranscriptSubmit = async (transcript: string) => {
    setIsParsing(true);
    try {
      const result = await callParseApi(transcript, "create");
      presentParsedResult(
        result,
        `Heard: "${transcript}" → ${result.bill.items.length} items (₹${result.bill.grandTotal.toLocaleString("en-IN")})`
      );
    } finally {
      setIsParsing(false);
    }
  };

  const handleRunDemo = (demoKey: "painter" | "hardware" | "revision") => {
    if (demoKey === "painter") {
      presentParsedResult(parseVoiceBill(DEMO_PAINTER_TRANSCRIPT));
      return;
    }

    if (demoKey === "hardware") {
      presentParsedResult(parseVoiceBill(DEMO_HARDWARE_TRANSCRIPT));
      return;
    }

    // Scope Revision: find existing Ramesh ji bill or generate it first, then revise v2
    const existingRamesh =
      (activeBill?.customerName.toLowerCase().includes("ramesh")
        ? activeBill
        : bills.find((b) => b.customerName.toLowerCase().includes("ramesh"))) ||
      parseVoiceBill(DEMO_PAINTER_TRANSCRIPT).bill;

    const revised = parseVoiceBill(
      DEMO_SCOPE_REVISION_TRANSCRIPT,
      existingRamesh
    );
    presentParsedResult(revised);
  };

  const handleUpdateBill = (updated: Bill) => {
    setActiveBill(updated);
    setReadbackText(buildReadbackText(updated));
    setBills(upsertBill(updated));
  };

  const handleApplyVoiceFix = async (fixTranscript: string) => {
    if (!activeBill) return;
    setIsApplyingFix(true);
    try {
      const result = await callParseApi(fixTranscript, "fix", activeBill);
      const summary =
        result.changeSummary ||
        result.appliedCorrections.join(" • ") ||
        `Total ₹${result.bill.grandTotal.toLocaleString("en-IN")}`;
      presentParsedResult(result, `Heard: "${fixTranscript}" → ${summary}`);
    } finally {
      setIsApplyingFix(false);
    }
  };

  const handleToggleStatus = (billId: string) => {
    const next = bills.map((b) =>
      b.id === billId
        ? {
            ...b,
            status: (b.status === "Paid" ? "Pending" : "Paid") as
              | "Paid"
              | "Pending",
            updatedAt: new Date().toISOString(),
          }
        : b
    );
    setBills(next);
    saveBills(next);
    if (activeBill?.id === billId) {
      setActiveBill(next.find((b) => b.id === billId) || null);
    }
  };

  const handleAddScopeFromPending = async (
    bill: Bill,
    scopeTranscript: string
  ) => {
    const revised = await callParseApi(scopeTranscript, "scope", bill);
    presentParsedResult(
      revised,
      `Scope Added: "${scopeTranscript}" → ${revised.bill.revisionLabel || "Revised"}`
    );
  };

  const handleSaveProfile = (updated: BusinessProfile) => {
    setProfile(updated);
    saveProfile(updated);
  };

  const pendingCount = bills.filter((b) => b.status === "Pending").length;

  return (
    <div className="min-h-screen bg-slate-100 flex justify-center">
      <div className="relative flex min-h-screen w-full max-w-md flex-col bg-slate-50 shadow-xl border-x border-slate-200/80">
        {/* Sticky Mobile Header */}
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-xs border-b border-slate-200 px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-xs">
                <Mic className="h-5 w-5" />
              </div>
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="text-base font-extrabold tracking-tight text-slate-900">
                    BoliBill
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      engineMode === "local-zero-key"
                        ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                        : "bg-indigo-50 text-indigo-700 border border-indigo-200"
                    }`}
                  >
                    {engineMode === "sarvam-gemini-cloud" || engineMode === "gemini-cloud" ? (
                      <>
                        <Sparkles className="h-2.5 w-2.5" />
                        {engineLabel}
                      </>
                    ) : engineMode === "sarvam-cloud" ? (
                      <>
                        <Cloud className="h-2.5 w-2.5" />
                        {engineLabel}
                      </>
                    ) : (
                      <>
                        <Cpu className="h-2.5 w-2.5" />
                        {engineLabel}
                      </>
                    )}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setProfileModalOpen(true)}
                  className="mt-0.5 flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-emerald-700"
                >
                  <Building2 className="h-3 w-3" />
                  <span className="truncate max-w-[200px]">
                    {profile.businessName}
                  </span>
                  <span className="text-emerald-600 underline ml-0.5">Edit</span>
                </button>
              </div>
            </div>
          </div>
        </header>

        {/* Scrollable Content */}
        <main className="flex-1 px-4 pt-4 pb-24">
          {activeTab === "create" ? (
            activeBill ? (
              <VerificationCard
                bill={activeBill}
                profile={profile}
                readbackText={readbackText}
                appliedCorrections={appliedCorrections}
                statusToast={statusToast}
                isApplyingFix={isApplyingFix}
                isMuted={isMuted}
                isSpeaking={isSpeaking}
                onToggleMute={() => {
                  if (!isMuted) stopSpeaking();
                  setIsMuted((m) => !m);
                  setIsSpeaking(false);
                }}
                onReplayReadback={() =>
                  triggerReadback(readbackText, activeBill.language, true)
                }
                onUpdateBill={handleUpdateBill}
                onApplyVoiceFix={handleApplyVoiceFix}
                onNewBill={() => {
                  stopSpeaking();
                  setIsSpeaking(false);
                  setActiveBill(null);
                  setAppliedCorrections([]);
                  setStatusToast(null);
                }}
              />
            ) : (
              <VoiceRecorder
                language={language}
                onLanguageChange={setLanguage}
                onTranscriptSubmit={handleTranscriptSubmit}
                onRunDemo={handleRunDemo}
                engineMode={voiceEngine}
                isParsing={isParsing}
              />
            )
          ) : (
            <PendingBillsTab
              bills={bills}
              profile={profile}
              engineMode={voiceEngine}
              onToggleStatus={handleToggleStatus}
              onSelectBill={(bill) => {
                setActiveBill(bill);
                setReadbackText(buildReadbackText(bill));
                setAppliedCorrections([]);
                setActiveTab("create");
              }}
              onAddScope={handleAddScopeFromPending}
            />
          )}
        </main>

        {/* Thumb-Friendly Bottom Navigation */}
        <nav
          className="fixed bottom-0 z-30 w-full max-w-md border-t border-slate-200 bg-white/95 backdrop-blur-xs px-4 py-2"
          aria-label="Primary navigation"
        >
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setActiveTab("create")}
              className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-bold transition ${
                activeTab === "create"
                  ? "bg-emerald-600 text-white shadow-xs"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <Mic className="h-4 w-4" />
              Create Bill
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("pending")}
              className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-bold transition ${
                activeTab === "pending"
                  ? "bg-emerald-600 text-white shadow-xs"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <ReceiptIndianRupee className="h-4 w-4" />
              Pending Bills
              {pendingCount > 0 && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                    activeTab === "pending"
                      ? "bg-white text-emerald-700"
                      : "bg-amber-100 text-amber-900"
                  }`}
                >
                  {pendingCount}
                </span>
              )}
            </button>
          </div>
        </nav>

        {/* Business Profile Edit Modal */}
        <BusinessProfileModal
          isOpen={profileModalOpen}
          profile={profile}
          onClose={() => setProfileModalOpen(false)}
          onSave={handleSaveProfile}
        />
      </div>
    </div>
  );
}
