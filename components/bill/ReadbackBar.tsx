"use client";

import React, { useState } from "react";
import { Mic, RotateCcw, VolumeX } from "lucide-react";
import { getUiStrings } from "@/lib/i18n";
import { targetLangToSpeechLocale, type SpeechLocale } from "@/lib/speech";
import type { TargetLanguage } from "@/lib/types";
import { parseConfirmationCommand } from "@/lib/voiceParser";
import { useVoiceCapture } from "@/lib/useVoiceCapture";

interface ReadbackBarProps {
  ownerLang?: TargetLanguage;
  readbackText: string;
  language: SpeechLocale;
  voiceEngine?: "local-zero-key" | "sarvam-cloud";
  isMuted: boolean;
  isSpeaking: boolean;
  onReplay: () => void;
  onToggleMute: () => void;
  onConfirmCommand: () => void;
  onUndoCommand: () => void;
  canUndo?: boolean;
  onVoiceFixCommand: (spoken: string) => void;
}

export default function ReadbackBar({
  ownerLang = "en",
  readbackText,
  language,
  voiceEngine = "local-zero-key",
  isMuted,
  isSpeaking,
  onReplay,
  onToggleMute,
  onConfirmCommand,
  onUndoCommand,
  canUndo = true,
  onVoiceFixCommand,
}: ReadbackBarProps) {
  const [lastCmdLabel, setLastCmdLabel] = useState<string | null>(null);
  const t = getUiStrings(ownerLang);

  const voiceCapture = useVoiceCapture({
    voiceEngine,
    locale: language,
    fallbackLocale: targetLangToSpeechLocale(ownerLang),
    continuous: false,
    withRms: false,
    onTranscript: (spoken) => {
      const cmd = parseConfirmationCommand(spoken);
      if (cmd === "confirm") {
        setLastCmdLabel(`Confirmed: "${spoken}"`);
        onConfirmCommand();
      } else if (cmd === "undo") {
        setLastCmdLabel(`Undo: "${spoken}"`);
        onUndoCommand();
      } else {
        setLastCmdLabel(`Fix: "${spoken}"`);
        onVoiceFixCommand(spoken);
      }
    },
    onError: (msg) => {
      setLastCmdLabel(msg);
    },
  });

  const handleHandsFreeToggle = () => {
    if (voiceCapture.isListening) {
      voiceCapture.stop();
      return;
    }
    setLastCmdLabel(null);
    void voiceCapture.start();
  };

  if (!readbackText.trim()) return null;

  if (isMuted) {
    return (
      <div className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1 text-xs text-slate-700">
        <span className="font-semibold">{t.readbackMuted}</span>
        <button
          type="button"
          onClick={onToggleMute}
          className="min-h-11 px-2.5 inline-flex items-center gap-1 rounded-lg font-extrabold text-emerald-800 hover:bg-emerald-50 transition"
        >
          <span aria-hidden="true">🔊</span>
          <span>{t.unmuteReadback}</span>
        </button>
      </div>
    );
  }

  return (
    <section
      aria-label={t.safetyReadbackTitle}
      className="mt-3 rounded-2xl border border-emerald-700 bg-emerald-950 p-3 text-white shadow-md"
    >
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <div className="flex items-center gap-2 min-w-0">
          <div
            className="flex items-end gap-0.5 h-4 w-5 shrink-0"
            aria-hidden="true"
          >
            <span
              className={`w-1 h-4 bg-emerald-400 rounded-full ${
                isSpeaking ? "rms-bar" : "opacity-60 h-2"
              }`}
            />
            <span
              className={`w-1 h-4 bg-emerald-400 rounded-full ${
                isSpeaking ? "rms-bar" : "opacity-80 h-3"
              }`}
            />
            <span
              className={`w-1 h-4 bg-emerald-400 rounded-full ${
                isSpeaking ? "rms-bar" : "opacity-90 h-4"
              }`}
            />
            <span
              className={`w-1 h-4 bg-emerald-400 rounded-full ${
                isSpeaking ? "rms-bar" : "opacity-80 h-3"
              }`}
            />
            <span
              className={`w-1 h-4 bg-emerald-400 rounded-full ${
                isSpeaking ? "rms-bar" : "opacity-60 h-2"
              }`}
            />
          </div>
          <span className="text-[11px] font-extrabold text-emerald-200 truncate">
            {t.safetyReadbackTitle} ·{" "}
            {voiceEngine === "sarvam-cloud" ? "Bulbul v4" : "Local TTS"}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onReplay}
            className="min-h-11 inline-flex items-center gap-1 rounded-xl bg-emerald-800 hover:bg-emerald-700 px-3 py-1.5 text-[11px] font-bold text-white transition"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.replay}</span>
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={t.mute}
            className="min-h-11 inline-flex items-center gap-1 rounded-xl bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-[11px] font-bold text-slate-100 transition"
          >
            <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.mute}</span>
          </button>
        </div>
      </div>

      <p className="text-xs text-emerald-50 leading-snug mb-2.5">
        &ldquo;{readbackText}&rdquo;
      </p>

      <div className="flex items-center justify-between gap-1.5 pt-2 border-t border-emerald-800/80 flex-wrap">
        <button
          type="button"
          onClick={handleHandsFreeToggle}
          disabled={voiceCapture.isProcessing}
          aria-pressed={voiceCapture.isListening}
          className={`min-h-11 inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-semibold transition ${
            voiceCapture.isListening
              ? "bg-rose-600 text-white animate-pulse"
              : "text-emerald-200 hover:bg-emerald-900/70"
          }`}
        >
          <Mic className="h-3.5 w-3.5" aria-hidden="true" />
          <span>
            {voiceCapture.isProcessing
              ? t.parsing
              : voiceCapture.isListening
                ? t.listeningCmd
                : `${t.voiceReplyBtn}:`}
          </span>
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onConfirmCommand}
            className="min-h-11 px-3 py-1.5 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-extrabold text-[11px] transition"
          >
            <span aria-hidden="true">✓ </span>
            {t.confirmHaanBtn}
          </button>
          <button
            type="button"
            onClick={onUndoCommand}
            disabled={!canUndo}
            title={
              canUndo
                ? "Revert last edit or step"
                : "Make a fix or edit first to undo"
            }
            className={`min-h-11 px-3 py-1.5 rounded-xl font-extrabold text-[11px] transition ${
              canUndo
                ? "bg-amber-400 hover:bg-amber-300 text-slate-950"
                : "bg-amber-400/30 text-amber-100 cursor-not-allowed"
            }`}
          >
            <span aria-hidden="true">↩ </span>
            {t.undoBtn}
          </button>
        </div>
      </div>

      {lastCmdLabel && (
        <p
          role="status"
          aria-live="polite"
          className="mt-1.5 text-[11px] font-bold text-emerald-200"
        >
          {lastCmdLabel}
        </p>
      )}
    </section>
  );
}
