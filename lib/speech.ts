"use client";

import type { BillLanguage, TargetLanguage } from "./types";

export type SpeechLocale = BillLanguage | "mr-IN" | "kn-IN" | "ta-IN";

export interface SpeakReadbackOptions {
  fallbackText?: string | null;
  onFallbackNotice?: (notice: string) => void;
}

let activeAudio: HTMLAudioElement | null = null;

export function targetLangToSpeechLocale(lang: TargetLanguage): SpeechLocale {
  switch (lang) {
    case "en":
      return "en-IN";
    case "mr":
      return "mr-IN";
    case "kn":
      return "kn-IN";
    case "ta":
      return "ta-IN";
    case "hi":
    default:
      return "hi-IN";
  }
}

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

function getVoicesWithWait(): Promise<SpeechSynthesisVoice[]> {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return Promise.resolve([]);
  }
  const existing = window.speechSynthesis.getVoices();
  if (existing.length > 0) return Promise.resolve(existing);

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve(window.speechSynthesis.getVoices());
    };
    window.speechSynthesis.addEventListener("voiceschanged", finish, {
      once: true,
    });
    window.setTimeout(finish, 200);
  });
}

/**
 * Plays spoken readback either via Sarvam Cloud TTS (if engine === "sarvam-cloud")
 * or browser Web Speech API (speechSynthesis) with full 5-language locale support
 * and phonetic fallback when an OS/browser lacks native Kannada/Tamil voices.
 */
export async function speakReadback(
  text: string,
  language: SpeechLocale,
  engine: "local-zero-key" | "sarvam-cloud" = "local-zero-key",
  onStart?: () => void,
  onEnd?: () => void,
  options?: SpeakReadbackOptions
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
    const voices = await getVoicesWithWait();
    const langPrefix = language.slice(0, 2).toLowerCase();

    const exactOrPrefixVoice =
      voices.find((v) => v.lang.toLowerCase() === language.toLowerCase()) ||
      voices.find((v) => v.lang.toLowerCase().startsWith(langPrefix));

    // Marathi Devanagari is also pronounced cleanly by hi-IN voices when mr-IN isn't installed
    const marathiHindiFallback =
      !exactOrPrefixVoice && langPrefix === "mr"
        ? voices.find((v) => v.lang.toLowerCase().startsWith("hi"))
        : undefined;

    const chosenNativeVoice = exactOrPrefixVoice || marathiHindiFallback;
    const needsPhoneticFallback =
      (langPrefix === "kn" || langPrefix === "ta") &&
      !exactOrPrefixVoice &&
      Boolean(options?.fallbackText?.trim());

    const spokenText = needsPhoneticFallback
      ? options!.fallbackText!.trim()
      : text;
    const spokenLang = needsPhoneticFallback ? "en-IN" : language;

    const utterance = new SpeechSynthesisUtterance(spokenText);
    utterance.lang = spokenLang;
    utterance.rate = 0.98;
    utterance.pitch = 1.0;

    if (chosenNativeVoice && !needsPhoneticFallback) {
      utterance.voice = chosenNativeVoice;
    } else if (needsPhoneticFallback) {
      const enInVoice =
        voices.find((v) => v.lang.toLowerCase() === "en-in") ||
        voices.find((v) => v.lang.toLowerCase().startsWith("hi")) ||
        voices.find((v) => v.lang.toLowerCase().startsWith("en"));
      if (enInVoice) utterance.voice = enInVoice;
      const langLabel = langPrefix === "kn" ? "Kannada" : "Tamil";
      options?.onFallbackNotice?.(
        `Browser lacks native ${langLabel} TTS voice pack — playing phonetic ${langLabel} audio preview (configure SARVAM_API_KEY for native Bulbul voice).`
      );
    }

    let ended = false;
    const safeEnd = () => {
      if (ended) return;
      ended = true;
      onEnd?.();
    };

    utterance.onstart = () => onStart?.();
    utterance.onend = safeEnd;
    utterance.onerror = safeEnd;

    onStart?.();
    window.speechSynthesis.speak(utterance);

    // Safety guard for headless environments where speechSynthesis fires neither onend nor onerror
    window.setTimeout(safeEnd, 12000);
  } catch {
    onEnd?.();
  }
}
