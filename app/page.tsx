"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type {
  Bill,
  BillLanguage,
  ParseResult,
  TargetLanguage,
  VoiceLocaleOption,
} from "@/lib/types";
import { ledgerRowToClientBill } from "@/lib/clientMappers";
import { buildVerifyPath } from "@/lib/exportHelpers";
import {
  speakReadback,
  stopSpeaking,
  targetLangToSpeechLocale,
  type SpeechLocale,
} from "@/lib/speech";
import { saveReturnContext, upsertBill } from "@/lib/storage";
import { useVoiceCapture } from "@/lib/useVoiceCapture";
import {
  applyVoiceFix,
  buildReadbackText,
  detectTranscriptLanguage,
  disambiguateCustomerMatches,
  getShortLanguageLabel,
  parseVoiceBill,
} from "@/lib/voiceParser";
import { useContractorWorkspace } from "@/hooks/useContractorWorkspace";
import { useLedgerVoiceActions } from "@/hooks/useLedgerVoiceActions";
import { useSystemHealth } from "@/hooks/useSystemHealth";
import { useToastUndo } from "@/hooks/useToastUndo";
import BusinessProfileModal from "@/components/BusinessProfileModal";
import CreateVoiceDock, {
  DEMO_HARDWARE_TRANSCRIPT,
  DEMO_KANNADA_BRIDGE_TRANSCRIPT,
  DEMO_PAINTER_TRANSCRIPT,
} from "@/components/bill/CreateVoiceDock";
import VerificationCard from "@/components/bill/VerificationCard";
import WhatsAppBotTab from "@/components/bot/WhatsAppBotTab";
import AppHeader from "@/components/layout/AppHeader";
import BottomNav, { type AppTab } from "@/components/layout/BottomNav";
import DesktopPerspectiveBar from "@/components/layout/DesktopPerspectiveBar";
import WorkspaceSheets from "@/components/layout/WorkspaceSheets";
import CustomerKhataTab from "@/components/ledger/CustomerKhataTab";
import Toast from "@/components/ui/Toast";

export default function BoliBillHomePage() {
  const router = useRouter();
  const health = useSystemHealth();
  const { voiceEngine, engineMode, engineLabel, demoVideoUrl } = health;

  const [activeTab, setActiveTab] = useState<AppTab>("create");
  const [voiceLocale, setVoiceLocale] = useState<VoiceLocaleOption>("auto");
  const [lastDetectedLang, setLastDetectedLang] =
    useState<TargetLanguage | null>(null);

  // Sheet modals triggered from AppHeader overflow menu
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [workspaceSheet, setWorkspaceSheet] = useState<
    "simulator" | "demo" | "keyterms" | "clear" | null
  >(null);

  // Active Bill, Phase & Readback state
  const [activeBill, setActiveBill] = useState<Bill | null>(null);
  const [confirmedPhaseSignal, setConfirmedPhaseSignal] = useState<{
    billId: string;
    phase: 1 | 2;
    tick: number;
  } | null>(null);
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

  const {
    toastMessage,
    undoSnapshot,
    undoSecondsLeft,
    showToast,
    dismissToast,
    pushBillHistory,
    clearHistory,
    canUndoForBill,
    popUndoEntry,
  } = useToastUndo();

  const activePhase: 1 | 2 =
    activeBill &&
    confirmedPhaseSignal?.billId === activeBill.id &&
    confirmedPhaseSignal.phase === 2
      ? 2
      : 1;

  const workspace = useContractorWorkspace({
    activeTab,
    activeBill,
    activePhase,
    onNotifyToast: showToast,
    onHydrateRoute: ({ tab, bill, phase, ownerLang: hydratedLang }) => {
      if (tab) setActiveTab(tab);
      if (bill) {
        setActiveBill(bill);
        setReadbackText(buildReadbackText(bill, hydratedLang));
        if (phase === 2) {
          setConfirmedPhaseSignal({
            billId: bill.id,
            phase: 2,
            tick: Date.now(),
          });
        }
      }
    },
    onPersistedBill: (updatedBill, originalId) => {
      setActiveBill((curr) =>
        curr && curr.id === originalId ? updatedBill : curr
      );
    },
  });

  const {
    profile,
    ownerLang,
    dbBills,
    dbCustomers,
    recentCustomers,
    ledgerPendingCount,
    totalReceivablePaise,
    botMessageCount,
    refreshTick,
    bumpRefresh,
    persistBill,
    saveBusinessProfile,
    changeOwnerLang,
    resetWorkspaceData,
  } = workspace;

  // Ensure active audio stops cleanly when leaving the page
  useEffect(() => {
    return () => {
      stopSpeaking();
    };
  }, []);

  const triggerReadback = useCallback(
    (text: string, lang: SpeechLocale | BillLanguage, forcePlay = false) => {
      if ((isMuted && !forcePlay) || !text.trim()) return;
      void speakReadback(
        text,
        lang,
        voiceEngine,
        () => setIsSpeaking(true),
        () => setIsSpeaking(false)
      );
    },
    [isMuted, voiceEngine]
  );

  const { executeLedgerVoiceIntent } = useLedgerVoiceActions({
    ownerLang,
    dbBills,
    onBanner: setLedgerVoiceBanner,
    onNotifyToast: showToast,
    onReadback: triggerReadback,
    onLedgerMutated: bumpRefresh,
  });

  const presentParsedResult = useCallback(
    (result: ParseResult, toast?: string | null, snapshot?: Bill | null) => {
      if (snapshot && snapshot.id === result.bill.id) {
        pushBillHistory(snapshot, 1);
      } else {
        clearHistory();
        setConfirmedPhaseSignal(null);
      }
      setLedgerVoiceBanner(null);
      setActiveBill(result.bill);
      const localizedReadback = buildReadbackText(result.bill, ownerLang);
      setReadbackText(localizedReadback);
      setAppliedCorrections(result.appliedCorrections);
      if (result.bill.items[0]) {
        setLastModifiedItemId(result.bill.items[0].id);
      }
      if (toast) {
        showToast(toast, snapshot);
      }
      upsertBill(result.bill);
      setActiveTab("create");
      triggerReadback(
        result.readbackText || localizedReadback,
        targetLangToSpeechLocale(ownerLang)
      );
    },
    [clearHistory, ownerLang, pushBillHistory, showToast, triggerReadback]
  );

  const callParseApi = useCallback(
    async (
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
        // Fall through cleanly to deterministic local parser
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
    },
    [ownerLang]
  );

  const handleTranscriptSubmit = useCallback(
    async (transcript: string, spokenLangHint?: TargetLanguage) => {
      setIsParsing(true);
      setLedgerVoiceBanner(null);
      const detected = spokenLangHint || detectTranscriptLanguage(transcript);
      setLastDetectedLang(detected);

      try {
        const handledByLedger = await executeLedgerVoiceIntent(transcript);
        if (handledByLedger) return;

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
    [activeBill, callParseApi, executeLedgerVoiceIntent, presentParsedResult]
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

  const handleRunScenario = async (
    scenario: "painter" | "rateMemory" | "kannadaBridge"
  ) => {
    setIsParsing(true);
    try {
      const previous = activeBill;
      if (scenario === "painter") {
        const res = await callParseApi(
          DEMO_PAINTER_TRANSCRIPT,
          "create",
          undefined,
          "hi"
        );
        setLastDetectedLang("hi");
        presentParsedResult(
          res,
          "Updated Asian Paints Royale: 4 → 5 buckets",
          previous
        );
        return;
      }

      if (scenario === "rateMemory") {
        const res = await callParseApi(
          DEMO_HARDWARE_TRANSCRIPT,
          "create",
          undefined,
          "hi"
        );
        setLastDetectedLang("hi");
        presentParsedResult(
          res,
          "Recalled Finolex Rate Memory + flagged MCB Rate TBD",
          previous
        );
        return;
      }

      const res = await callParseApi(
        DEMO_KANNADA_BRIDGE_TRANSCRIPT,
        "create",
        undefined,
        "en"
      );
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
    clearHistory();
    setConfirmedPhaseSignal(null);
    setActiveBill(mapped);
    setReadbackText(buildReadbackText(mapped, ownerLang));
    setAppliedCorrections([]);
    setActiveTab("create");
    showToast(`Loaded #${mapped.billNumber} (${mapped.customerName})`);
  };

  const handleUpdateBill = (updated: Bill) => {
    if (activeBill && activeBill !== updated) {
      pushBillHistory(activeBill, activePhase, true);
    }
    setActiveBill(updated);
    setReadbackText(buildReadbackText(updated, ownerLang));
    upsertBill(updated);
  };

  const handleApplyVoiceFix = async (fixTranscript: string) => {
    if (!activeBill) return;
    const prevBill = activeBill;
    setIsApplyingFix(true);
    try {
      const result = await callParseApi(fixTranscript, "fix", activeBill);
      const changed =
        result.bill.items.find((it) => {
          const old = prevBill.items.find((prev) => prev.id === it.id);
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

  const handleOpenBuyerVerify = async () => {
    if (activeBill) {
      const saved = await persistBill(activeBill);
      if (saved === null) return;
      const targetBill = saved || activeBill;
      saveReturnContext({
        tab: activeTab,
        billId: activeTab === "create" ? targetBill.id : null,
        phase: activePhase,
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
      upsertBill(cachedBill);
      saveReturnContext({ tab: activeTab, billId: null });
      router.push(buildVerifyPath(cachedBill, { fromTab: activeTab }));
      return;
    }
    showToast("Create or simulate a bill first to open Buyer /verify page.");
  };

  const canUndoActiveBill = canUndoForBill(activeBill);

  const handleUndoToast = () => {
    stopSpeaking();
    setIsSpeaking(false);

    const entry = popUndoEntry(activeBill);
    if (!entry) {
      showToast("Nothing to undo yet — make a fix or edit an item first.");
      return;
    }

    const { bill: targetBill, phase: targetPhase } = entry;
    if (activeBill) {
      const changed = targetBill.items.find((it) => {
        const cur = activeBill.items.find((c) => c.id === it.id);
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
    upsertBill(targetBill);
    setConfirmedPhaseSignal({
      billId: targetBill.id,
      phase: targetPhase,
      tick: Date.now(),
    });
    setAppliedCorrections([]);
    showToast(
      `↩ Reverted last change (₹${targetBill.grandTotal.toLocaleString("en-IN")})`
    );
  };

  const handleChangeOwnerLang = (nextLang: TargetLanguage) => {
    changeOwnerLang(nextLang);
    if (activeBill) {
      setReadbackText(buildReadbackText(activeBill, nextLang));
    }
  };

  const customerMatches = useMemo(
    () =>
      activeBill
        ? disambiguateCustomerMatches(activeBill.customerName, dbCustomers)
            .matches
        : [],
    [activeBill, dbCustomers]
  );

  const verifyTargetBill = useMemo(
    () => activeBill || (dbBills[0] ? ledgerRowToClientBill(dbBills[0]) : null),
    [activeBill, dbBills]
  );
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
      <main
        id="main-content"
        className="w-full min-w-0 md:max-w-[440px] md:mx-auto md:pt-3 flex-1 min-h-0 flex flex-col"
      >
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
            readbackText={
              activeTab === "create" && activeBill && activePhase === 1
                ? readbackText
                : ""
            }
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
                void persistBill(activeBill).then((persisted) => {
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
                phase: activePhase,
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
              <div
                role="status"
                aria-live="polite"
                className="rounded-2xl border border-blue-200 bg-blue-50 p-4 text-xs font-bold text-blue-900"
              >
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
                  onCancelVoiceCapture={heroMic.cancel}
                  onCompleteVoiceCapture={heroMic.stop}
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
                    onConfirmAndPersist={persistBill}
                    onParseWisprTranscript={(txt) =>
                      handleTranscriptSubmit(txt)
                    }
                    onPhaseChange={(nextPhase, confirmed, preConfirm) => {
                      if (nextPhase === 2) {
                        stopSpeaking();
                        setIsSpeaking(false);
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
                      clearHistory();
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
                onLedgerChanged={bumpRefresh}
                onNotifyToast={(msg) => showToast(msg)}
                onOpenBillInCreate={(selected) => {
                  setActiveBill(selected);
                  setReadbackText(buildReadbackText(selected, ownerLang));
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
                onSandboxMutated={bumpRefresh}
              />
            )}
          </div>

          {/* Sticky Bottom Nav with Floating 76px Hero Mic */}
          <BottomNav
            activeTab={activeTab}
            ownerLang={ownerLang}
            onSelectTab={(tab) => setActiveTab(tab)}
            onHeroMicClick={() => {
              if (heroMic.isListening) heroMic.stop();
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
        onDismiss={dismissToast}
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
          setConfirmedPhaseSignal(null);
          clearHistory();
          resetWorkspaceData();
        }}
        onSandboxMutated={bumpRefresh}
      />

      {/* Business Profile BottomSheet */}
      <BusinessProfileModal
        isOpen={profileModalOpen}
        profile={profile}
        onClose={() => setProfileModalOpen(false)}
        onSave={saveBusinessProfile}
      />
    </div>
  );
}
