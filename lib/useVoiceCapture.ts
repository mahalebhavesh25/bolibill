"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  BillLanguage,
  TargetLanguage,
  VoiceLocaleOption,
} from "./types";
import { normalizeTargetLanguage } from "./translateBridge";
import { detectTranscriptLanguage } from "./voiceParser";

export type SupportedAudioExt = "webm" | "m4a" | "aac" | "ogg";

export interface PreferredAudioFormat {
  mimeType: string;
  extension: SupportedAudioExt;
}

const DEFAULT_IDLE_BARS = [26, 48, 72, 46, 28];

const AUDIO_MIME_CANDIDATES: PreferredAudioFormat[] = [
  { mimeType: "audio/webm;codecs=opus", extension: "webm" },
  { mimeType: "audio/webm", extension: "webm" },
  { mimeType: "audio/mp4", extension: "m4a" },
  { mimeType: "audio/aac", extension: "aac" },
  { mimeType: "audio/ogg;codecs=opus", extension: "ogg" },
];

export function extensionFromMimeType(mimeType?: string): SupportedAudioExt {
  const clean = (mimeType || "").toLowerCase();
  if (clean.includes("mp4") || clean.includes("m4a")) return "m4a";
  if (clean.includes("aac")) return "aac";
  if (clean.includes("ogg")) return "ogg";
  return "webm";
}

export function selectPreferredAudioMime(
  isTypeSupportedFn?: (mime: string) => boolean
): PreferredAudioFormat {
  const checker =
    isTypeSupportedFn ||
    (typeof MediaRecorder !== "undefined" &&
    typeof MediaRecorder.isTypeSupported === "function"
      ? (mime: string) => MediaRecorder.isTypeSupported(mime)
      : undefined);

  if (checker) {
    for (const candidate of AUDIO_MIME_CANDIDATES) {
      try {
        if (checker(candidate.mimeType)) {
          return candidate;
        }
      } catch {
        // ignore unsupported probe errors
      }
    }
  }

  return { mimeType: "", extension: "webm" };
}

export function isMobileBrowser(userAgent?: string): boolean {
  const ua =
    userAgent ??
    (typeof navigator !== "undefined" ? navigator.userAgent : "");
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [sub: number]: { transcript: string };
    };
  };
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export interface UseVoiceCaptureOptions {
  voiceEngine: "local-zero-key" | "sarvam-cloud";
  locale?: VoiceLocaleOption | BillLanguage | "hi-IN";
  fallbackLocale?: BillLanguage | "mr-IN" | "kn-IN" | "ta-IN";
  continuous?: boolean;
  withRms?: boolean;
  silenceTimeoutMs?: number;
  noSpeechTimeoutMs?: number;
  onTranscript: (transcript: string, detectedLang?: TargetLanguage) => void;
  onInterim?: (transcript: string) => void;
  onError?: (message: string) => void;
}

export interface UseVoiceCaptureResult {
  isListening: boolean;
  isProcessing: boolean;
  liveTranscript: string;
  error: string | null;
  rmsBars: number[];
  start: () => Promise<void>;
  stop: () => void;
  cancel: () => void;
  clearError: () => void;
}

export function useVoiceCapture(
  options: UseVoiceCaptureOptions
): UseVoiceCaptureResult {
  const [isListening, setIsListening] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [rmsBars, setRmsBars] = useState<number[]>(DEFAULT_IDLE_BARS);

  const voiceEngineRef = useRef(options.voiceEngine);
  const localeRef = useRef(options.locale ?? "auto");
  const fallbackLocaleRef = useRef(options.fallbackLocale ?? "hi-IN");
  const onTranscriptRef = useRef(options.onTranscript);
  const onInterimRef = useRef(options.onInterim);
  const onErrorRef = useRef(options.onError);

  useEffect(() => {
    voiceEngineRef.current = options.voiceEngine;
    localeRef.current = options.locale ?? "auto";
    fallbackLocaleRef.current = options.fallbackLocale ?? "hi-IN";
    onTranscriptRef.current = options.onTranscript;
    onInterimRef.current = options.onInterim;
    onErrorRef.current = options.onError;
  });

  const mountedRef = useRef(true);
  const captureSeqRef = useRef(0);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const animTimerRef = useRef<number | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const finalTranscriptRef = useRef("");
  const interimTranscriptRef = useRef("");
  const committedRef = useRef(false);
  const cancelledRef = useRef(false);
  const erroredRef = useRef(false);
  const hasSpokenRef = useRef(false);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const noSpeechTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimers = useCallback(() => {
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (noSpeechTimerRef.current) {
      clearTimeout(noSpeechTimerRef.current);
      noSpeechTimerRef.current = null;
    }
  }, []);

  const cleanupAudio = useCallback(() => {
    clearTimers();
    if (animTimerRef.current !== null && typeof window !== "undefined") {
      window.clearInterval(animTimerRef.current);
      animTimerRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (mountedRef.current) {
      setRmsBars(DEFAULT_IDLE_BARS);
    }
  }, [clearTimers]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelledRef.current = true;
      captureSeqRef.current += 1;
      uploadAbortRef.current?.abort();
      uploadAbortRef.current = null;
      try {
        if (
          mediaRecorderRef.current &&
          mediaRecorderRef.current.state !== "inactive"
        ) {
          mediaRecorderRef.current.stop();
        }
      } catch {
        // ignore stop error on unmount
      }
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore recognition stop error on unmount
      }
      cleanupAudio();
    };
  }, [cleanupAudio]);

  const reportError = useCallback((msg: string) => {
    if (!mountedRef.current) return;
    setError(msg);
    onErrorRef.current?.(msg);
  }, []);

  const startVisualizerFromStream = useCallback(
    (stream?: MediaStream) => {
      if (!options.withRms || typeof window === "undefined") return;

      if (stream) {
        try {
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
              if (!mountedRef.current) return;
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
        } catch {
          // Fall through to animated placeholder bars
        }
      }

      // Safe visual cadence without opening a second competing getUserMedia stream
      animTimerRef.current = window.setInterval(() => {
        if (!mountedRef.current) return;
        setRmsBars([
          Math.floor(24 + Math.random() * 44),
          Math.floor(38 + Math.random() * 52),
          Math.floor(48 + Math.random() * 48),
          Math.floor(36 + Math.random() * 52),
          Math.floor(22 + Math.random() * 44),
        ]);
      }, 120);
    },
    [options.withRms]
  );

  const resolveLangHint = useCallback((spoken: string): TargetLanguage => {
    const loc = localeRef.current;
    return !loc || loc === "auto"
      ? detectTranscriptLanguage(spoken)
      : normalizeTargetLanguage(loc);
  }, []);

  const commitSpeechRecognition = useCallback(() => {
    if (!mountedRef.current || cancelledRef.current || committedRef.current) {
      return;
    }
    const spoken = (
      finalTranscriptRef.current || interimTranscriptRef.current
    ).trim();
    if (spoken) {
      committedRef.current = true;
      onTranscriptRef.current(spoken, resolveLangHint(spoken));
    } else if (!erroredRef.current) {
      reportError("No speech captured — speak closer or type below.");
    }
  }, [reportError, resolveLangHint]);

  const startWebSpeechFallback = useCallback(() => {
    if (typeof window === "undefined" || !mountedRef.current) return;

    const SpeechRecCtor =
      (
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
      reportError(
        "Browser mic unavailable here — use Quick Scenarios or type below."
      );
      return;
    }

    try {
      const recognition = new SpeechRecCtor();
      const loc = localeRef.current;
      recognition.lang = !loc || loc === "auto" ? fallbackLocaleRef.current : loc;
      // Avoid Android Chrome silent continuous-mode hangs
      recognition.continuous = isMobileBrowser()
        ? false
        : (options.continuous ?? true);
      recognition.interimResults = true;

      recognition.onresult = (event: SpeechRecognitionEventLike) => {
        if (!mountedRef.current || cancelledRef.current) return;
        let finalText = "";
        let interimText = "";
        for (let i = 0; i < event.results.length; i++) {
          const result = event.results[i];
          const text = result?.[0]?.transcript || "";
          if (result?.isFinal) finalText += text + " ";
          else interimText += text + " ";
        }
        finalTranscriptRef.current = finalText.trim();
        interimTranscriptRef.current = `${finalText} ${interimText}`.trim();
        const combined = interimTranscriptRef.current;
        setLiveTranscript(combined);
        onInterimRef.current?.(combined);

        if (combined) {
          if (!hasSpokenRef.current) {
            hasSpokenRef.current = true;
            if (noSpeechTimerRef.current) {
              clearTimeout(noSpeechTimerRef.current);
              noSpeechTimerRef.current = null;
            }
          }
          if (options.silenceTimeoutMs && options.silenceTimeoutMs > 0) {
            if (silenceTimerRef.current) {
              clearTimeout(silenceTimerRef.current);
            }
            silenceTimerRef.current = setTimeout(() => {
              recognition.stop();
            }, options.silenceTimeoutMs);
          }
        }
      };

      recognition.onerror = (event: { error?: string }) => {
        erroredRef.current = true;
        cleanupAudio();
        if (mountedRef.current) setIsListening(false);
        const code = event?.error || "blocked";
        if (code === "not-allowed" || code === "service-not-allowed") {
          reportError(
            "Mic permission blocked — allow microphone access or type below."
          );
        } else if (code === "no-speech") {
          reportError("Kuch sunai nahi diya — phir bolein ya neeche type karein.");
        } else if (code !== "aborted") {
          reportError(`Mic issue (${code}) — try again or type below.`);
        }
      };

      recognition.onend = () => {
        cleanupAudio();
        if (mountedRef.current) setIsListening(false);
        commitSpeechRecognition();
      };

      recognitionRef.current = recognition;
      setIsListening(true);
      startVisualizerFromStream(undefined);
      recognition.start();

      if (options.noSpeechTimeoutMs && options.noSpeechTimeoutMs > 0) {
        noSpeechTimerRef.current = setTimeout(() => {
          if (!hasSpokenRef.current) {
            recognition.stop();
          }
        }, options.noSpeechTimeoutMs);
      }
    } catch {
      cleanupAudio();
      if (mountedRef.current) setIsListening(false);
      reportError(
        "Could not start mic — use Quick Scenarios or type below."
      );
    }
  }, [
    cleanupAudio,
    commitSpeechRecognition,
    options.continuous,
    options.noSpeechTimeoutMs,
    options.silenceTimeoutMs,
    reportError,
    startVisualizerFromStream,
  ]);

  const start = useCallback(async () => {
    if (typeof window === "undefined" || !mountedRef.current) return;
    if (typeof navigator !== "undefined" && navigator.vibrate) {
      navigator.vibrate(30);
    }

    const myCaptureSeq = ++captureSeqRef.current;
    uploadAbortRef.current?.abort();
    uploadAbortRef.current = null;

    clearTimers();
    setError(null);
    setLiveTranscript("");
    finalTranscriptRef.current = "";
    interimTranscriptRef.current = "";
    committedRef.current = false;
    cancelledRef.current = false;
    erroredRef.current = false;
    hasSpokenRef.current = false;

    const useSarvamCloud =
      voiceEngineRef.current === "sarvam-cloud" &&
      typeof MediaRecorder !== "undefined" &&
      Boolean(navigator.mediaDevices?.getUserMedia);

    if (useSarvamCloud) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { noiseSuppression: true, echoCancellation: true },
        });

        // Stop newly-acquired tracks immediately if cancelled, unmounted, or superseded while awaiting permission
        if (
          cancelledRef.current ||
          !mountedRef.current ||
          myCaptureSeq !== captureSeqRef.current
        ) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        mediaStreamRef.current = stream;

        const { mimeType, extension } = selectPreferredAudioMime();
        const chunks: BlobPart[] = [];
        const recorder = mimeType
          ? new MediaRecorder(stream, { mimeType })
          : new MediaRecorder(stream);
        mediaRecorderRef.current = recorder;

        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) chunks.push(e.data);
        };

        recorder.onstop = async () => {
          const wasCancelled =
            cancelledRef.current ||
            !mountedRef.current ||
            myCaptureSeq !== captureSeqRef.current;
          cleanupAudio();
          if (mountedRef.current) setIsListening(false);
          if (wasCancelled) return;

          const actualMime = (recorder.mimeType || mimeType || "audio/webm")
            .split(";")[0]
            .trim();
          const actualExt = actualMime
            ? extensionFromMimeType(actualMime)
            : extension;
          const blob = new Blob(chunks, { type: actualMime || "audio/webm" });

          if (blob.size < 400) {
            reportError(
              "Audio too short — speak 1-2 seconds or type in the fallback below."
            );
            return;
          }

          const controller = new AbortController();
          uploadAbortRef.current?.abort();
          uploadAbortRef.current = controller;

          setIsProcessing(true);
          try {
            const form = new FormData();
            form.append("file", blob, `voice.${actualExt}`);
            form.append("language", localeRef.current || "auto");

            const res = await fetch("/api/voice", {
              method: "POST",
              body: form,
              signal: controller.signal,
            });

            if (
              cancelledRef.current ||
              !mountedRef.current ||
              controller.signal.aborted
            ) {
              return;
            }

            const data = (await res.json().catch(() => ({}))) as {
              transcript?: string;
              detectedLang?: TargetLanguage;
              fallbackReason?: string;
              detail?: string;
              error?: string;
            };

            if (
              cancelledRef.current ||
              !mountedRef.current ||
              controller.signal.aborted
            ) {
              return;
            }

            if (!res.ok) {
              reportError(
                data.error ||
                  `Voice transcription error (HTTP ${res.status}). Type below.`
              );
              return;
            }

            if (data.transcript?.trim()) {
              const spoken = data.transcript.trim();
              setLiveTranscript(spoken);
              const detected = data.detectedLang || resolveLangHint(spoken);
              committedRef.current = true;
              onTranscriptRef.current(spoken, detected);
            } else {
              reportError(
                data.fallbackReason
                  ? `${data.fallbackReason}${data.detail ? ` — ${data.detail}` : ""}. Type or use fallback below.`
                  : "Audio unclear — speak closer or type below."
              );
            }
          } catch {
            if (
              cancelledRef.current ||
              !mountedRef.current ||
              controller.signal.aborted
            ) {
              return;
            }
            reportError("Network issue uploading voice — type below.");
          } finally {
            if (uploadAbortRef.current === controller) {
              uploadAbortRef.current = null;
            }
            if (mountedRef.current) {
              setIsProcessing(false);
            }
          }
        };

        setIsListening(true);
        startVisualizerFromStream(stream);
        // 250ms timeslice ensures mobile Safari & Chrome flush chunks reliably
        recorder.start(250);
        return;
      } catch (err) {
        cleanupAudio();
        if (
          cancelledRef.current ||
          !mountedRef.current ||
          myCaptureSeq !== captureSeqRef.current
        ) {
          return;
        }
        const errName =
          err && typeof err === "object" && "name" in err
            ? String((err as { name?: string }).name)
            : "";
        if (
          errName === "NotAllowedError" ||
          errName === "PermissionDeniedError" ||
          errName === "SecurityError"
        ) {
          reportError(
            "Mic permission blocked — allow microphone access in browser settings or type below."
          );
          return;
        }
        // Only fall back to SpeechRecognition when MediaRecorder/device capture isn't supported
      }
    }

    if (
      cancelledRef.current ||
      !mountedRef.current ||
      myCaptureSeq !== captureSeqRef.current
    ) {
      return;
    }
    startWebSpeechFallback();
  }, [
    cleanupAudio,
    clearTimers,
    reportError,
    resolveLangHint,
    startVisualizerFromStream,
    startWebSpeechFallback,
  ]);

  const stop = useCallback(() => {
    if (typeof navigator !== "undefined" && navigator.vibrate) {
      navigator.vibrate(25);
    }
    cancelledRef.current = false;
    if (
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state !== "inactive"
    ) {
      mediaRecorderRef.current.stop();
      return;
    }
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      return;
    }
    cleanupAudio();
    setIsListening(false);
    commitSpeechRecognition();
  }, [cleanupAudio, commitSpeechRecognition]);

  const cancel = useCallback(() => {
    cancelledRef.current = true;
    committedRef.current = true;
    captureSeqRef.current += 1;
    uploadAbortRef.current?.abort();
    uploadAbortRef.current = null;
    finalTranscriptRef.current = "";
    interimTranscriptRef.current = "";
    if (
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state !== "inactive"
    ) {
      mediaRecorderRef.current.stop();
    } else {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore stop error
      }
    }
    cleanupAudio();
    setIsListening(false);
    setIsProcessing(false);
    setLiveTranscript("");
  }, [cleanupAudio]);

  const clearError = useCallback(() => setError(null), []);

  return {
    isListening,
    isProcessing,
    liveTranscript,
    error,
    rmsBars,
    start,
    stop,
    cancel,
    clearError,
  };
}
