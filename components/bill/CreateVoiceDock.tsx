"use client";

import React from "react";
import { AlertCircle, Mic, Sparkles } from "lucide-react";
import WisprFallbackDrawer from "@/components/ui/WisprFallbackDrawer";
import { getUiStrings } from "@/lib/i18n";
import { normalizeTargetLanguage } from "@/lib/translateBridge";
import type { TargetLanguage, VoiceLocaleOption } from "@/lib/types";
import {
  detectTranscriptLanguage,
  getShortLanguageLabel,
} from "@/lib/voiceParser";

export const DEMO_PAINTER_TRANSCRIPT =
  "Ramesh ji ke 2BHK painting ka estimate banao: Asian Paints Royale 4 bucket 3,200 each, putty aur primer 4,500, labour 14,000, 50% advance—nahi, 4 nahi 5 bucket kar do.";

export const DEMO_HARDWARE_TRANSCRIPT =
  "Suresh electrician ka bill banao: Finolex wire 3 coil, Anchor switches 2 peti 1,920 each, 8-way MCB box 1 piece, 50% advance.";

export const DEMO_KANNADA_BRIDGE_TRANSCRIPT =
  "Anand Kulkarni sir ke Bengaluru villa plumbing ka estimate banao: Astral CPVC pipe 12 piece 280 each, Jaquar wall mixer 2 piece 3,400 each, plumbing labour 3,500, 40% advance.";

export const DEMO_SCOPE_REVISION_TRANSCRIPT =
  "bathroom waterproofing 3,800 aur extra primer bucket 1,200";

export const VOICE_LOCALE_CHIPS: Array<{
  id: VoiceLocaleOption;
  label: string;
}> = [
  { id: "auto", label: "Auto" },
  { id: "hi-IN", label: "हिन्दी" },
  { id: "mr-IN", label: "मराठी" },
  { id: "kn-IN", label: "ಕನ್ನಡ" },
  { id: "ta-IN", label: "தமிழ்" },
  { id: "en-IN", label: "English" },
];

export interface RecentCustomerChip {
  id: string;
  label: string;
}

interface CreateVoiceDockProps {
  ownerLang?: TargetLanguage;
  voiceLocale: VoiceLocaleOption;
  onVoiceLocaleChange: (loc: VoiceLocaleOption) => void;
  onTranscriptSubmit: (
    transcript: string,
    detectedLang?: TargetLanguage
  ) => void | Promise<void>;
  onRunScenario: (
    scenario: "painter" | "rateMemory" | "kannadaBridge"
  ) => void | Promise<void>;
  onOpenRecentBill?: (billId: string) => void;
  onStartVoiceCapture: () => void;
  onCancelVoiceCapture: () => void;
  onCompleteVoiceCapture: () => void;
  recentCustomers?: RecentCustomerChip[];
  isListening?: boolean;
  liveTranscript?: string;
  micError?: string | null;
  rmsBars?: number[];
  isParsing?: boolean;
  lastDetectedLang?: TargetLanguage | null;
  compactMode?: boolean;
}

export default function CreateVoiceDock({
  ownerLang = "en",
  voiceLocale,
  onVoiceLocaleChange,
  onTranscriptSubmit,
  onRunScenario,
  onOpenRecentBill,
  onStartVoiceCapture,
  onCancelVoiceCapture,
  onCompleteVoiceCapture,
  recentCustomers = [],
  isListening = false,
  liveTranscript = "",
  micError = null,
  rmsBars = [26, 48, 72, 46, 28],
  isParsing = false,
  lastDetectedLang = null,
  compactMode = false,
}: CreateVoiceDockProps) {
  const t = getUiStrings(ownerLang);

  const handleFallbackTranscript = (txt: string) => {
    const detected =
      voiceLocale === "auto"
        ? detectTranscriptLanguage(txt)
        : normalizeTargetLanguage(voiceLocale);
    return onTranscriptSubmit(txt, detected);
  };

  return (
    <div className="space-y-4 min-w-0 w-full">
      {/* Voice Input Language Horizontal Chip Strip + Detected Pill */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
            {t.voiceInputLanguage}
          </span>
          {lastDetectedLang && (
            <span
              role="status"
              aria-live="polite"
              className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-900"
            >
              {t.detectedPrefix}: {getShortLanguageLabel(lastDetectedLang)}
            </span>
          )}
        </div>
        <div
          role="radiogroup"
          aria-label={t.voiceInputLanguage}
          className="flex flex-wrap items-center gap-1.5"
        >
          {VOICE_LOCALE_CHIPS.map((chip) => {
            const selected = voiceLocale === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => onVoiceLocaleChange(chip.id)}
                className={`min-h-11 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                  selected
                    ? "bg-emerald-700 text-white shadow-sm"
                    : "border border-slate-200 bg-white text-slate-700 hover:border-emerald-600 hover:text-slate-900"
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Quick Voice Scenarios (2+1 Grid — 100% visible on mobile & desktop without horizontal clipping) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
            {t.quickVoiceScenarios}
          </span>
          <span className="text-[11px] text-slate-600 font-medium">
            {t.tapToParseLive}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => void onRunScenario("painter")}
            disabled={isParsing}
            className="min-h-12 px-3 py-2 rounded-2xl bg-white hover:bg-emerald-50 border border-slate-200 hover:border-emerald-600 text-left transition shadow-sm disabled:opacity-60 min-w-0"
          >
            <div className="text-xs font-extrabold text-slate-900 truncate">
              1. Painter + Self-Fix
            </div>
            <div className="text-[11px] text-slate-600 truncate">
              &ldquo;4 nahi 5...&rdquo; · ₹34,500
            </div>
          </button>

          <button
            type="button"
            onClick={() => void onRunScenario("rateMemory")}
            disabled={isParsing}
            className="min-h-12 px-3 py-2 rounded-2xl bg-white hover:bg-amber-50 border border-slate-200 hover:border-amber-500 text-left transition shadow-sm disabled:opacity-60 min-w-0"
          >
            <div className="text-xs font-extrabold text-slate-900 truncate">
              2. Rate Memory + TBD
            </div>
            <div className="text-[11px] text-slate-600 truncate">
              ₹1,850 + MCB TBD
            </div>
          </button>

          <button
            type="button"
            onClick={() => void onRunScenario("kannadaBridge")}
            disabled={isParsing}
            className="col-span-2 min-h-12 px-3.5 py-2 rounded-2xl bg-white hover:bg-blue-50 border border-slate-200 hover:border-blue-500 text-left transition shadow-sm disabled:opacity-60 flex items-center justify-between gap-2 min-w-0"
          >
            <div className="text-xs font-extrabold text-slate-900 truncate">
              3. Kannada Buyer Bridge
            </div>
            <div className="text-[11px] text-slate-600 shrink-0">
              Hinglish → ಕನ್ನಡ Dual PDF
            </div>
          </button>
        </div>
      </div>

      {/* Recent Customer Quick-Chips from SQLite */}
      {recentCustomers.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold text-slate-600 mr-0.5">
            {t.recentCustomers}:
          </span>
          {recentCustomers.map((rc) => (
            <button
              key={rc.id}
              type="button"
              onClick={() => onOpenRecentBill?.(rc.id)}
              className="min-h-11 px-3 py-1.5 rounded-full bg-white border border-slate-200 hover:border-emerald-600 text-xs font-bold text-slate-800 transition max-w-full truncate"
            >
              {rc.label}
            </button>
          ))}
        </div>
      )}

      {/* Live Listening Panel */}
      {(isListening || isParsing) && (
        <div className="bg-white rounded-2xl p-4 border-2 border-emerald-600 shadow-md space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="w-2.5 h-2.5 rounded-full bg-red-600 animate-ping"
              />
              <span className="text-xs font-extrabold text-slate-900">
                {isParsing ? t.parsing : t.listeningNow}
              </span>
            </div>
            <div className="flex items-end gap-0.5 h-4" aria-hidden="true">
              {rmsBars.map((h, i) => (
                <span
                  key={i}
                  style={{ height: `${Math.max(25, Math.min(100, h))}%` }}
                  className="w-1 bg-emerald-600 rounded-full transition-all duration-75"
                />
              ))}
            </div>
          </div>

          <p
            role="status"
            aria-live="polite"
            className="text-sm text-slate-800 font-medium bg-slate-50 p-3 rounded-xl border border-slate-200 min-h-[56px]"
          >
            {liveTranscript ||
              (isParsing
                ? "Running deterministic paise parser..."
                : "Speak items naturally, self-correct mid-sentence, or ask a khata balance...")}
          </p>

          {isListening && (
            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={onCancelVoiceCapture}
                className="min-h-12 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs transition"
              >
                {t.cancel}
              </button>
              <button
                type="button"
                onClick={onCompleteVoiceCapture}
                className="min-h-12 px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-xs shadow transition"
              >
                {t.done} <span aria-hidden="true">✓</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Inline Error Recovery */}
      {micError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-semibold text-amber-900"
        >
          <AlertCircle
            className="h-4 w-4 shrink-0 mt-0.5 text-amber-800"
            aria-hidden="true"
          />
          <span>{micError}</span>
        </div>
      )}

      {/* Empty-State Parchi Prompt Card (Shown only when no bill is open yet) */}
      {!compactMode && !isListening && !isParsing && (
        <section className="parchi-card rounded-2xl p-5 text-center space-y-3 shadow-xs">
          <button
            type="button"
            onClick={onStartVoiceCapture}
            className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-700 hover:bg-emerald-100 transition"
            aria-label={t.micSpeak}
          >
            <Mic className="h-6 w-6" aria-hidden="true" />
          </button>
          <div>
            <h2 className="text-base font-extrabold text-slate-900">
              {t.tapMicInstruction}
            </h2>
            <p className="mt-1 text-xs font-medium text-slate-600 max-w-[290px] mx-auto">
              0% LLM arithmetic · SQLite &amp; SHA-256 verified
            </p>
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-slate-50 border border-slate-200 px-3 py-1 text-[11px] font-semibold text-slate-700">
            <Sparkles
              className="h-3.5 w-3.5 text-amber-700 shrink-0"
              aria-hidden="true"
            />
            <span>5 Languages · EN · हि · म · ಕ · த</span>
          </div>
        </section>
      )}

      {/* Collapsible Wispr Flow / Text Dictation Fallback Drawer */}
      {!compactMode && (
        <WisprFallbackDrawer
          ownerLang={ownerLang}
          isBusy={isParsing}
          onSubmitTranscript={handleFallbackTranscript}
        />
      )}
    </div>
  );
}
