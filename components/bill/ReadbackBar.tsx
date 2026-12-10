"use client";

import React, { useState, useRef, useEffect } from "react";
import { Mic, RotateCcw, VolumeX } from "lucide-react";
import { parseConfirmationCommand } from "@/lib/voiceParser";

interface SpeechRecLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: {
    results: {
      length: number;
      [k: number]: { isFinal: boolean; [s: number]: { transcript: string } };
    };
  }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface ReadbackBarProps {
  readbackText: string;
  language: "hi-IN" | "en-IN";
  voiceEngine?: "local-zero-key" | "sarvam-cloud";
  isMuted: boolean;
  isSpeaking: boolean;
  onReplay: () => void;
  onToggleMute: () => void;
  onConfirmCommand: () => void;
  onUndoCommand: () => void;
  onVoiceFixCommand: (spoken: string) => void;
}

export default function ReadbackBar({
  readbackText,
  language,
  voiceEngine = "local-zero-key",
  isMuted,
  isSpeaking,
  onReplay,
  onToggleMute,
  onConfirmCommand,
  onUndoCommand,
  onVoiceFixCommand,
}: ReadbackBarProps) {
  const [isListeningConfirm, setIsListeningConfirm] = useState(false);
  const [lastCmdLabel, setLastCmdLabel] = useState<string | null>(null);
  const recRef = useRef<SpeechRecLike | null>(null);
  const transcriptRef = useRef("");

  useEffect(() => {
    return () => {
      recRef.current?.stop();
    };
  }, []);

  const handleHandsFreeToggle = () => {
    if (isListeningConfirm) {
      recRef.current?.stop();
      setIsListeningConfirm(false);
      return;
    }

    if (typeof window === "undefined") return;
    const SpeechRecCtor = (
      window as unknown as {
        SpeechRecognition?: new () => SpeechRecLike;
        webkitSpeechRecognition?: new () => SpeechRecLike;
      }
    ).SpeechRecognition ||
      (
        window as unknown as {
          webkitSpeechRecognition?: new () => SpeechRecLike;
        }
      ).webkitSpeechRecognition;

    if (!SpeechRecCtor) {
      setLastCmdLabel("Mic unavailable — tap Haan or Confirm Bill →");
      return;
    }

    try {
      const rec = new SpeechRecCtor();
      rec.lang = language;
      rec.continuous = false;
      rec.interimResults = true;
      transcriptRef.current = "";

      rec.onresult = (e) => {
        let txt = "";
        for (let i = 0; i < e.results.length; i++) {
          txt += (e.results[i]?.[0]?.transcript || "") + " ";
        }
        transcriptRef.current = txt.trim();
      };

      rec.onerror = () => {
        setIsListeningConfirm(false);
      };

      rec.onend = () => {
        setIsListeningConfirm(false);
        const spoken = transcriptRef.current.trim();
        if (!spoken) return;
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
      };

      recRef.current = rec;
      setIsListeningConfirm(true);
      setLastCmdLabel(null);
      rec.start();
    } catch {
      setIsListeningConfirm(false);
    }
  };

  if (!readbackText.trim()) return null;

  if (isMuted) {
    return (
      <div className="mt-2 flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-600">
        <span className="font-semibold">5s safety readback muted</span>
        <button
          type="button"
          onClick={onToggleMute}
          className="font-extrabold text-emerald-700 hover:underline"
        >
          🔊 Unmute Readback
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
            5s Safety Readback ·{" "}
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
            Replay
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            aria-label="Mute readback"
            className="min-h-8 inline-flex items-center gap-1 rounded-lg bg-slate-800 hover:bg-slate-700 px-2.5 py-1 text-[11px] font-bold text-slate-200 transition"
          >
            <VolumeX className="h-3 w-3" />
            Mute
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
          className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-semibold transition ${
            isListeningConfirm
              ? "bg-rose-500 text-white animate-pulse"
              : "text-emerald-300 hover:bg-emerald-900/70"
          }`}
        >
          <Mic className="h-3 w-3" />
          {isListeningConfirm
            ? 'Listening ("Haan"/"Undo")...'
            : "Eyes-free approval:"}
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onConfirmCommand}
            className="px-3 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-[11px] transition"
          >
            ✓ &ldquo;Haan, bhej do&rdquo;
          </button>
          <button
            type="button"
            onClick={onUndoCommand}
            className="px-2.5 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-[11px] transition"
          >
            ↩ Undo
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
