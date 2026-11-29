"use client";

import React, { useState, useRef, useEffect } from "react";
import {
  Mic,
  Square,
  Keyboard,
  Sparkles,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  Send,
  Layers,
  Paintbrush,
  Wrench,
} from "lucide-react";
import type { BillLanguage } from "@/lib/types";

export const DEMO_PAINTER_TRANSCRIPT =
  "Ramesh ji ke 2BHK painting ka estimate banao: Asian Paints Royale 4 bucket 3,200 each, putty aur primer 4,500, labour 14,000, 50% advance—nahi, 4 nahi 5 bucket kar do.";

export const DEMO_HARDWARE_TRANSCRIPT =
  "Suresh electrician ka bill banao: Finolex wire 3 coil 1,850 each, Anchor switches 2 dabba 900 each, PVC pipe 12 piece 150 each, GST lagao.";

export const DEMO_SCOPE_REVISION_TRANSCRIPT =
  "bathroom waterproofing 3,800 aur extra primer bucket 1,200";

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [subIndex: number]: { transcript: string };
    };
  };
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface VoiceRecorderProps {
  language: BillLanguage;
  onLanguageChange: (lang: BillLanguage) => void;
  onTranscriptSubmit: (transcript: string) => void | Promise<void>;
  onRunDemo: (demoKey: "painter" | "hardware" | "revision") => void;
  engineMode: "local-zero-key" | "gemini-cloud" | "sarvam-cloud";
  isParsing?: boolean;
}

export default function VoiceRecorder({
  language,
  onLanguageChange,
  onTranscriptSubmit,
  onRunDemo,
  engineMode,
  isParsing = false,
}: VoiceRecorderProps) {
  const [isListening, setIsListening] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState("");
  const [manualText, setManualText] = useState("");
  const [showManual, setShowManual] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [bars, setBars] = useState<number[]>([22, 42, 30, 56, 38, 64, 34, 48, 28, 40]);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const finalTranscriptRef = useRef("");
  const interimTranscriptRef = useRef("");
  const committedRef = useRef(false);
  const animTimerRef = useRef<number | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);

  useEffect(() => {
    return () => {
      cleanupAudio();
    };
  }, []);

  const cleanupAudio = () => {
    if (animTimerRef.current) {
      window.clearInterval(animTimerRef.current);
      animTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
  };

  const startVisualizer = async () => {
    try {
      if (typeof navigator !== "undefined" && navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { noiseSuppression: true, echoCancellation: true },
        });
        mediaStreamRef.current = stream;

        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;

        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 32;
          src.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);

          animTimerRef.current = window.setInterval(() => {
            analyser.getByteFrequencyData(data);
            const nextBars = Array.from({ length: 10 }, (_, i) => {
              const raw = data[i % data.length] || 0;
              return Math.max(16, Math.min(96, Math.round((raw / 255) * 100)));
            });
            setBars(nextBars);
          }, 90);
          return;
        }
      }
    } catch {
      // Fallback animated waveform if AudioContext/getUserMedia is blocked
    }

    animTimerRef.current = window.setInterval(() => {
      setBars((prev) =>
        prev.map(() => Math.floor(20 + Math.random() * 70))
      );
    }, 130);
  };

  const startCloudRecording = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Microphone unavailable");
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { noiseSuppression: true, echoCancellation: true },
    });
    mediaStreamRef.current = stream;
    const preferredMime =
      typeof MediaRecorder !== "undefined" &&
      MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : typeof MediaRecorder !== "undefined" &&
            MediaRecorder.isTypeSupported("audio/webm")
          ? "audio/webm"
          : "";

    const chunks: BlobPart[] = [];
    const recorder = preferredMime
      ? new MediaRecorder(stream, { mimeType: preferredMime })
      : new MediaRecorder(stream);
    mediaRecorderRef.current = recorder;

    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };

    recorder.onstop = async () => {
      cleanupAudio();
      setIsListening(false);
      const mime = (recorder.mimeType || preferredMime || "audio/webm")
        .split(";")[0]
        .trim();
      const blob = new Blob(chunks, { type: mime || "audio/webm" });
      if (blob.size < 400) {
        setMicError(
          "Audio too short — hold/speak for at least 1-2 seconds or use Type / Wispr Flow below."
        );
        setShowManual(true);
        return;
      }

      const form = new FormData();
      form.append("file", blob, "voice.webm");
      form.append("language", language);

      try {
        const res = await fetch("/api/voice", { method: "POST", body: form });
        const data = (await res.json()) as {
          mode?: string;
          transcript?: string;
          fallbackReason?: string;
          detail?: string;
        };
        if (data.transcript?.trim()) {
          setLiveTranscript(data.transcript);
          onTranscriptSubmit(data.transcript);
        } else {
          setMicError(
            data.fallbackReason
              ? `${data.fallbackReason}${data.detail ? ` — ${data.detail}` : ""}. Type or use Wispr Flow below.`
              : "Bahut shor hai ya audio clear nahi tha — Type / Wispr Flow box use kijiye."
          );
          setShowManual(true);
        }
      } catch {
        setMicError("Network issue — please type or dictate with Wispr Flow below.");
        setShowManual(true);
      }
    };

    setIsListening(true);
    setMicError(null);
    setLiveTranscript("");
    startVisualizer().catch(() => {});
    recorder.start();
  };

  const commitSpokenTranscript = () => {
    const spoken = (finalTranscriptRef.current || interimTranscriptRef.current).trim();
    if (spoken && !committedRef.current) {
      committedRef.current = true;
      onTranscriptSubmit(spoken);
    }
  };

  const handleToggleMic = async () => {
    if (isListening) {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        mediaRecorderRef.current.stop();
      } else if (recognitionRef.current) {
        recognitionRef.current.stop();
      } else {
        cleanupAudio();
        setIsListening(false);
        commitSpokenTranscript();
      }
      return;
    }

    setMicError(null);
    finalTranscriptRef.current = "";
    interimTranscriptRef.current = "";
    committedRef.current = false;
    setLiveTranscript("");

    if (typeof window === "undefined") return;

    if (engineMode === "sarvam-cloud" && typeof MediaRecorder !== "undefined") {
      try {
        await startCloudRecording();
        return;
      } catch {
        // Fall through cleanly to browser SpeechRecognition if MediaRecorder fails
      }
    }

    const SpeechRecCtor = (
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
      setMicError(
        "Browser mic SpeechRecognition is unavailable here. Use Wispr Flow dictation or type below!"
      );
      setShowManual(true);
      return;
    }

    try {
      const recognition = new SpeechRecCtor();
      recognition.lang = language;
      recognition.continuous = true;
      recognition.interimResults = true;

      recognition.onresult = (event: SpeechRecognitionEventLike) => {
        let finalText = "";
        let interimText = "";
        for (let i = 0; i < event.results.length; i++) {
          const result = event.results[i];
          const text = result[0]?.transcript || "";
          if (result.isFinal) {
            finalText += text + " ";
          } else {
            interimText += text + " ";
          }
        }
        finalTranscriptRef.current = finalText.trim();
        interimTranscriptRef.current = `${finalText} ${interimText}`.trim();
        setLiveTranscript(interimTranscriptRef.current);
      };

      recognition.onerror = (event: { error: string }) => {
        cleanupAudio();
        setIsListening(false);
        if (event.error === "not-allowed" || event.error === "service-not-allowed") {
          setMicError(
            "Mic permission blocked. Allow mic in browser settings or use Type / Wispr Flow Dictate below."
          );
        } else if (event.error === "no-speech") {
          setMicError(
            "Bahut shor hai ya aawaz nahi aayi — thoda paas bolke phir try kijiye."
          );
        } else {
          setMicError(`Mic error (${event.error}). Try Type / Wispr Flow Dictate below.`);
        }
        setShowManual(true);
      };

      recognition.onend = () => {
        cleanupAudio();
        setIsListening(false);
        commitSpokenTranscript();
      };

      recognitionRef.current = recognition;
      setIsListening(true);
      startVisualizer().catch(() => {});
      recognition.start();
    } catch {
      cleanupAudio();
      setIsListening(false);
      setMicError("Could not start mic. Use Type / Wispr Flow Dictate below.");
      setShowManual(true);
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualText.trim()) return;
    onTranscriptSubmit(manualText.trim());
    setManualText("");
  };

  return (
    <div className="space-y-4">
      {/* Main Voice Capture Card */}
      <section className="rounded-2xl bg-white p-5 shadow-sm border border-slate-200/80">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h1 className="text-lg font-extrabold tracking-tight text-slate-900">
              Bolkar Bill Banao
            </h1>
            <p className="text-xs text-slate-500">
              15-sec Hinglish / English voice → WhatsApp PDF + UPI QR
            </p>
          </div>

          {/* Language Toggle */}
          <div
            className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-semibold"
            role="group"
            aria-label="Speech language"
          >
            <button
              type="button"
              onClick={() => onLanguageChange("hi-IN")}
              className={`rounded-lg px-2.5 py-1.5 transition ${
                language === "hi-IN"
                  ? "bg-white text-emerald-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Hinglish
            </button>
            <button
              type="button"
              onClick={() => onLanguageChange("en-IN")}
              className={`rounded-lg px-2.5 py-1.5 transition ${
                language === "en-IN"
                  ? "bg-white text-emerald-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              EN-IN
            </button>
          </div>
        </div>

        {/* Pulsing Mic Button */}
        <div className="flex flex-col items-center py-4">
          <div className="relative flex items-center justify-center">
            {isListening && (
              <span className="mic-pulse-ring absolute h-28 w-28 rounded-full bg-emerald-400/35" />
            )}
            <button
              type="button"
              onClick={handleToggleMic}
              aria-label={isListening ? "Stop recording" : "Tap and speak bill"}
              className={`relative z-10 flex h-24 w-24 flex-col items-center justify-center rounded-full shadow-lg transition-transform active:scale-95 ${
                isListening
                  ? "bg-rose-600 text-white ring-4 ring-rose-200"
                  : "bg-emerald-600 text-white hover:bg-emerald-700 ring-4 ring-emerald-100"
              }`}
            >
              {isListening ? (
                <>
                  <Square className="h-7 w-7 fill-current" />
                  <span className="mt-1 text-[10px] font-bold uppercase tracking-wider">
                    Stop
                  </span>
                </>
              ) : (
                <>
                  <Mic className="h-8 w-8" />
                  <span className="mt-1 text-[10px] font-bold uppercase tracking-wider">
                    Speak
                  </span>
                </>
              )}
            </button>
          </div>

          <p className="mt-3 text-sm font-semibold text-slate-700">
            {isParsing
              ? "Parsing bill & calculating totals..."
              : isListening
                ? engineMode === "sarvam-cloud" && !recognitionRef.current
                  ? "Recording for Sarvam AI STT... Tap Stop when done"
                  : language === "hi-IN"
                    ? "Sun raha hoon... boliye"
                    : "Listening... speak items & rates"
                : "Tap mic & speak customer + items + rates"}
          </p>

          {/* Live Audio Visualizer */}
          <div
            className="mt-3 flex h-8 items-end justify-center gap-1.5"
            aria-hidden="true"
          >
            {bars.map((height, idx) => (
              <span
                key={idx}
                style={{ height: isListening ? `${height}%` : "22%" }}
                className={`w-1.5 rounded-full transition-all duration-150 ${
                  isListening ? "bg-emerald-500" : "bg-slate-200"
                }`}
              />
            ))}
          </div>

          {/* Live Transcript Preview */}
          {liveTranscript && (
            <div className="mt-3 w-full rounded-xl bg-emerald-50/70 border border-emerald-200 p-3 text-sm text-slate-800">
              <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 block mb-1">
                Live Transcript
              </span>
              {liveTranscript}
            </div>
          )}

          {/* Mic Error Banner */}
          {micError && (
            <div className="mt-3 w-full flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900">
              <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
              <span>{micError}</span>
            </div>
          )}
        </div>

        {/* Collapsible Type / Wispr Flow Fallback */}
        <div className="border-t border-slate-100 pt-3">
          <button
            type="button"
            onClick={() => setShowManual((v) => !v)}
            className="flex w-full items-center justify-between text-xs font-semibold text-slate-600 hover:text-emerald-700 py-1"
          >
            <span className="flex items-center gap-1.5">
              <Keyboard className="h-4 w-4" />
              Type / Wispr Flow Dictate Fallback
            </span>
            {showManual ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </button>

          {showManual && (
            <form onSubmit={handleManualSubmit} className="mt-2.5 space-y-2">
              <textarea
                rows={3}
                value={manualText}
                onChange={(e) => setManualText(e.target.value)}
                placeholder='e.g. "Ramesh ji ke painting ka estimate banao: Royale 5 bucket 3,200 each, labour 14,000, 50% advance"'
                className="w-full rounded-xl border border-slate-300 p-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-100"
              />
              <button
                type="submit"
                disabled={!manualText.trim()}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-slate-900 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
              >
                <Send className="h-4 w-4" />
                Generate Bill from Text
              </button>
            </form>
          )}
        </div>
      </section>

      {/* Instant 3-Scenario Demo Strip */}
      <section className="rounded-2xl bg-white p-4 shadow-sm border border-slate-200/80">
        <div className="flex items-center gap-1.5 mb-2.5">
          <Sparkles className="h-4 w-4 text-emerald-600" />
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700">
            Instant Demo Strip (1-Tap Parser + Voice Readback)
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-2">
          <button
            type="button"
            onClick={() => onRunDemo("painter")}
            className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50/60 px-3.5 py-2.5 text-left transition hover:bg-emerald-100/70 active:scale-[0.99]"
          >
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white">
                <Paintbrush className="h-4 w-4" />
              </div>
              <div>
                <div className="text-sm font-bold text-slate-900">
                  1. Painter Estimate (Self-Correction)
                </div>
                <div className="text-[11px] text-slate-600">
                  &ldquo;...4 nahi 5 bucket kar do&rdquo; → ₹34,500 · 50% advance
                </div>
              </div>
            </div>
            <span className="text-xs font-bold text-emerald-700 shrink-0 ml-2">
              Run →
            </span>
          </button>

          <button
            type="button"
            onClick={() => onRunDemo("hardware")}
            className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-left transition hover:bg-slate-100 active:scale-[0.99]"
          >
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-800 text-white">
                <Wrench className="h-4 w-4" />
              </div>
              <div>
                <div className="text-sm font-bold text-slate-900">
                  2. Hardware Bill (18% GST)
                </div>
                <div className="text-[11px] text-slate-600">
                  Wire coil, switches dabba, PVC pipe + GST lagao
                </div>
              </div>
            </div>
            <span className="text-xs font-bold text-slate-700 shrink-0 ml-2">
              Run →
            </span>
          </button>

          <button
            type="button"
            onClick={() => onRunDemo("revision")}
            className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-left transition hover:bg-amber-100/70 active:scale-[0.99]"
          >
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-600 text-white">
                <Layers className="h-4 w-4" />
              </div>
              <div>
                <div className="text-sm font-bold text-slate-900">
                  3. Scope Revision (Revised v2)
                </div>
                <div className="text-[11px] text-slate-600">
                  Adds waterproofing ₹3,800 + primer ₹1,200 to Ramesh ji
                </div>
              </div>
            </div>
            <span className="text-xs font-bold text-amber-800 shrink-0 ml-2">
              Run →
            </span>
          </button>
        </div>
      </section>
    </div>
  );
}
