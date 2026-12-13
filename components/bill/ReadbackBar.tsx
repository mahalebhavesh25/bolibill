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
      <div className="mt-2 flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-600">
        <span className="font-semibold">{t.readbackMuted}</span>
        <button
          type="button"
          onClick={onToggleMute}
          className="font-extrabold text-emerald-700 hover:underline"
        >
          🔊 {t.unmuteReadback}
        </button>
      </div>
    );
  }

  return (
    <section
      aria-label="5-second audio safety readback"
      className="mt-3 rounded-2xl border border-emerald-700 bg-emerald-950 p-3 text-white shadow-md"
    >
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex items-end gap-0.5 h-4 w-5 shrink-0" aria-hidden="true">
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
          <span className="text-[11px] font-extrabold text-emerald-300 truncate">
            {t.safetyReadbackTitle} ·{" "}
            {voiceEngine === "sarvam-cloud" ? "Bulbul v4" : "Local TTS"}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onReplay}
            className="min-h-8 inline-flex items-center gap-1 rounded-lg bg-emerald-800 hover:bg-emerald-700 px-2.5 py-1 text-[11px] font-bold text-white transition"
          >
            <RotateCcw className="h-3 w-3" />
            {t.replay}
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            aria-label="Mute readback"
            className="min-h-8 inline-flex items-center gap-1 rounded-lg bg-slate-800 hover:bg-slate-700 px-2.5 py-1 text-[11px] font-bold text-slate-200 transition"
          >
            <VolumeX className="h-3 w-3" />
            {t.mute}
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
          className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-semibold transition ${
            voiceCapture.isListening
              ? "bg-rose-500 text-white animate-pulse"
              : "text-emerald-300 hover:bg-emerald-900/70"
          }`}
        >
          <Mic className="h-3 w-3" />
          {voiceCapture.isProcessing
            ? t.parsing
            : voiceCapture.isListening
              ? t.listeningCmd
              : `${t.voiceReplyBtn}:`}
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onConfirmCommand}
            className="px-3 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-[11px] transition"
          >
            ✓ {t.confirmHaanBtn}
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
            className={`px-2.5 py-1 rounded-lg font-extrabold text-[11px] transition ${
              canUndo
                ? "bg-amber-400 hover:bg-amber-300 text-slate-950"
                : "bg-amber-400/35 text-amber-100/70 cursor-not-allowed"
            }`}
          >
            ↩ {t.undoBtn}
          </button>
        </div>
      </div>

      {lastCmdLabel && (
        <p className="mt-1.5 text-[10px] font-bold text-emerald-300">
          {lastCmdLabel}
        </p>
      )}
    </section>
  );
}
