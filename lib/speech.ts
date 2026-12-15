"use client";

import type { BillLanguage, TargetLanguage } from "./types";

export type SpeechLocale = BillLanguage | "mr-IN" | "kn-IN" | "ta-IN";

export interface SpeakReadbackOptions {
  fallbackText?: string | null;
  onFallbackNotice?: (notice: string) => void;
}

let playbackSeq = 0;
let activeAudio: HTMLAudioElement | null = null;
let activeAudioFinish: (() => void) | null = null;
let activeUtteranceFinish: (() => void) | null = null;
let activeFetchController: AbortController | null = null;
let activeSafetyTimer: number | null = null;

function clearSafetyTimer(): void {
  if (activeSafetyTimer !== null && typeof window !== "undefined") {
    window.clearTimeout(activeSafetyTimer);
    activeSafetyTimer = null;
  }
}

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
  playbackSeq += 1;

  if (activeFetchController) {
    activeFetchController.abort();
    activeFetchController = null;
  }

  clearSafetyTimer();

  const pendingUtteranceFinish = activeUtteranceFinish;
  activeUtteranceFinish = null;
  if (pendingUtteranceFinish) {
    pendingUtteranceFinish();
  }

  const pendingAudioFinish = activeAudioFinish;
  activeAudioFinish = null;

  if (typeof window === "undefined") {
    activeAudio = null;
    if (pendingAudioFinish) pendingAudioFinish();
    return;
  }

  try {
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    if (activeAudio) {
      activeAudio.onended = null;
      activeAudio.onerror = null;
      activeAudio.pause();
      activeAudio = null;
    }
  } catch {
    activeAudio = null;
  }

  if (pendingAudioFinish) {
    pendingAudioFinish();
  }
}

function playAudioBase64WithSeq(
  audioBase64: string,
  mimeType: string,
  mySeq: number,
  onStart?: () => void,
  onEnd?: () => void
): Promise<void> {
  if (typeof window === "undefined" || !audioBase64.trim()) {
    onEnd?.();
    return Promise.resolve();
  }

  if (mySeq !== playbackSeq) {
    onEnd?.();
    return Promise.resolve();
  }

  const clean = audioBase64.trim();
  const src = clean.startsWith("data:")
    ? clean
    : `data:${mimeType};base64,${clean}`;

  return new Promise<void>((resolve) => {
    let settled = false;
    const audio = new Audio(src);

    const finish = () => {
      if (settled) return;
      settled = true;
      audio.onended = null;
      audio.onerror = null;
      if (activeAudio === audio) {
        activeAudio = null;
      }
      if (activeAudioFinish === finish) {
        activeAudioFinish = null;
      }
      onEnd?.();
      resolve();
    };

    activeAudio = audio;
    activeAudioFinish = finish;
    audio.onended = finish;
    audio.onerror = finish;

    onStart?.();
    audio.play().catch(finish);
  });
}

/**
 * Plays base64-encoded audio tracked by BoliBill's monotonic playback token and
 * shared `activeAudio` handle so `stopSpeaking()` cancels active playback cleanly.
 */
export function playAudioBase64(
  audioBase64: string,
  mimeType = "audio/wav"
): Promise<void> {
  if (typeof window === "undefined" || !audioBase64.trim()) {
    return Promise.resolve();
  }
  stopSpeaking();
  const mySeq = playbackSeq;
  return playAudioBase64WithSeq(audioBase64, mimeType, mySeq);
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
  const mySeq = playbackSeq;

  if (engine === "sarvam-cloud") {
    const controller = new AbortController();
    activeFetchController = controller;
    try {
      const res = await fetch("/api/voice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "tts", text, language }),
        signal: controller.signal,
      });

      if (mySeq !== playbackSeq || controller.signal.aborted) {
        onEnd?.();
        return;
      }

      if (res.ok) {
        const data = (await res.json()) as {
          mode?: string;
          audioBase64?: string | null;
        };

        if (mySeq !== playbackSeq || controller.signal.aborted) {
          onEnd?.();
          return;
        }

        if (data.mode === "sarvam-cloud" && data.audioBase64) {
          await playAudioBase64WithSeq(
            data.audioBase64,
            "audio/wav",
            mySeq,
            onStart,
            onEnd
          );
          return;
        }
      }
    } catch {
      if (mySeq !== playbackSeq || controller.signal.aborted) {
        onEnd?.();
        return;
      }
      // Fall through cleanly to local browser speechSynthesis
    } finally {
      if (activeFetchController === controller) {
        activeFetchController = null;
      }
    }
  }

  if (mySeq !== playbackSeq || !("speechSynthesis" in window)) {
    onEnd?.();
    return;
  }

  try {
    const voices = await getVoicesWithWait();
    if (mySeq !== playbackSeq) {
      onEnd?.();
      return;
    }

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
      if (activeUtteranceFinish === safeEnd) {
        activeUtteranceFinish = null;
      }
      if (mySeq === playbackSeq) {
        clearSafetyTimer();
      }
      onEnd?.();
    };

    activeUtteranceFinish = safeEnd;
    utterance.onstart = () => {
      if (mySeq === playbackSeq) {
        onStart?.();
      }
    };
    utterance.onend = safeEnd;
    utterance.onerror = safeEnd;

    onStart?.();
    window.speechSynthesis.speak(utterance);

    // Safety guard for headless environments where speechSynthesis fires neither onend nor onerror
    clearSafetyTimer();
    activeSafetyTimer = window.setTimeout(() => {
      if (mySeq === playbackSeq) {
        activeSafetyTimer = null;
        safeEnd();
      }
    }, 12000);
  } catch {
    onEnd?.();
  }
}
