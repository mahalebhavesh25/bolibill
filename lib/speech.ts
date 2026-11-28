"use client";

import type { BillLanguage } from "./types";

let activeAudio: HTMLAudioElement | null = null;

export function stopSpeaking(): void {
  if (typeof window === "undefined") return;
  try {
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    if (activeAudio) {
      activeAudio.pause();
      activeAudio = null;
    }
  } catch {
    // ignore speech cancel errors
  }
}

/**
 * Plays spoken readback either via Sarvam Cloud TTS (if engine === "sarvam-cloud")
 * or browser Web Speech API (speechSynthesis) with zero-key reliability.
 */
export async function speakReadback(
  text: string,
  language: BillLanguage,
  engine: "local-zero-key" | "sarvam-cloud" = "local-zero-key",
  onStart?: () => void,
  onEnd?: () => void
): Promise<void> {
  if (typeof window === "undefined" || !text.trim()) {
    onEnd?.();
    return;
  }

  stopSpeaking();

  if (engine === "sarvam-cloud") {
    try {
      const res = await fetch("/api/voice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "tts", text, language }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          mode?: string;
          audioBase64?: string | null;
        };
        if (data.mode === "sarvam-cloud" && data.audioBase64) {
          const audio = new Audio(`data:audio/wav;base64,${data.audioBase64}`);
          activeAudio = audio;
          onStart?.();
          audio.onended = () => onEnd?.();
          audio.onerror = () => onEnd?.();
          await audio.play();
          return;
        }
      }
    } catch {
      // Fall through cleanly to local browser speechSynthesis
    }
  }

  if (!("speechSynthesis" in window)) {
    onEnd?.();
    return;
  }

  try {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = language === "hi-IN" ? "hi-IN" : "en-IN";
    utterance.rate = 1.0;
    utterance.pitch = 1.0;

    const voices = window.speechSynthesis.getVoices();
    const preferred =
      voices.find((v) => v.lang.toLowerCase() === utterance.lang.toLowerCase()) ||
      voices.find((v) => v.lang.toLowerCase().startsWith(language.slice(0, 2)));
    if (preferred) {
      utterance.voice = preferred;
    }

    utterance.onstart = () => onStart?.();
    utterance.onend = () => onEnd?.();
    utterance.onerror = () => onEnd?.();

    onStart?.();
    window.speechSynthesis.speak(utterance);
  } catch {
    onEnd?.();
  }
}
