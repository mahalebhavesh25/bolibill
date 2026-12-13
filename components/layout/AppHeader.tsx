"use client";

import React, { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { getUiStrings, OWNER_LANGUAGE_OPTIONS } from "@/lib/i18n";
import type { SpeechLocale } from "@/lib/speech";
import type { BusinessProfile, TargetLanguage } from "@/lib/types";
import ReadbackBar from "@/components/bill/ReadbackBar";

interface AppHeaderProps {
  profile: BusinessProfile;
  ownerLang: TargetLanguage;
  onChangeOwnerLang: (lang: TargetLanguage) => void;
  engineMode:
    | "local-zero-key"
    | "gemini-cloud"
    | "sarvam-cloud"
    | "sarvam-gemini-cloud";
  voiceEngine: "local-zero-key" | "sarvam-cloud";
  verifyBillId?: string | null;
  verifyHref?: string | null;
  readbackText: string;
  readbackLanguage: SpeechLocale;
  isMuted: boolean;
  isSpeaking: boolean;
  onReplayReadback: () => void;
  onToggleMute: () => void;
  onConfirmCommand: () => void;
  onUndoCommand: () => void;
  canUndo?: boolean;
  onVoiceFixCommand: (spoken: string) => void;
  onOpenSheet: (
    sheet: "simulator" | "demo" | "keyterms" | "profile" | "clear"
  ) => void;
  onSaveVerifyReturnContext?: () => void;
}

export default function AppHeader({
  profile,
  ownerLang,
  onChangeOwnerLang,
  engineMode,
  voiceEngine,
  verifyBillId,
  verifyHref,
  readbackText,
  readbackLanguage,
  isMuted,
  isSpeaking,
  onReplayReadback,
  onToggleMute,
  onConfirmCommand,
  onUndoCommand,
  canUndo = true,
  onVoiceFixCommand,
  onOpenSheet,
  onSaveVerifyReturnContext,
}: AppHeaderProps) {
  const t = getUiStrings(ownerLang);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [menuOpen]);

  const isCloud = engineMode !== "local-zero-key";

  return (
    <header className="bg-white border-b border-slate-200 px-4 py-3 shrink-0 sticky top-0 z-20">
      <div className="flex items-center justify-between gap-2">
        {/* Shop Identity */}
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="text-base font-extrabold text-slate-900 tracking-tight truncate">
              {profile.businessName}
            </h1>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border shrink-0 ${
                isCloud
                  ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                  : "bg-amber-50 text-amber-800 border-amber-200"
              }`}
            >
              {isCloud ? `● ${t.cloudLive}` : `● ${t.localDocker}`}
            </span>
          </div>
          <p className="text-[11px] text-slate-500 font-mono truncate">
            UPI: {profile.upiId}
          </p>
        </div>

        {/* 1-Tap Owner App Language Switcher + Overflow Menu Trigger */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div
            role="group"
            aria-label={t.appLanguageLabel}
            className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-50 p-0.5"
          >
            {OWNER_LANGUAGE_OPTIONS.map((opt) => {
              const active = ownerLang === opt.code;
              return (
                <button
                  key={opt.code}
                  type="button"
                  onClick={() => onChangeOwnerLang(opt.code)}
                  title={`${opt.english} (${opt.native})`}
                  aria-label={`${opt.english} (${opt.native})`}
                  aria-pressed={active}
                  className={`min-h-8 px-1.5 rounded-lg text-[10px] font-extrabold transition ${
                    active
                      ? "bg-emerald-700 text-white shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {opt.short}
                </button>
              );
            })}
          </div>

          <div className="relative shrink-0" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label="Workspace Tools"
              aria-expanded={menuOpen}
              className="w-11 h-11 rounded-2xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 flex items-center justify-center font-extrabold text-lg transition"
            >
              ⋮
            </button>

            {menuOpen && (
              <div className="absolute right-0 mt-2 w-64 bg-white rounded-2xl shadow-xl border border-slate-200 py-1.5 z-50 text-xs overflow-hidden">
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenSheet("simulator");
                  }}
                  className="w-full px-4 py-3 text-left hover:bg-slate-50 flex items-center justify-between font-bold text-slate-900"
                >
                  <span>⚡ {t.menuSimulator}</span>
                  <span className="text-[10px] font-mono text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded">
                    Demo
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenSheet("demo");
                  }}
                  className="w-full px-4 py-3 text-left hover:bg-slate-50 flex items-center justify-between font-bold text-slate-900 border-t border-slate-100"
                >
                  <span>🎬 {t.menuDemoVideo}</span>
                  <span className="text-[10px] font-mono text-rose-700 bg-rose-50 px-1.5 py-0.5 rounded">
                    YouTube
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenSheet("keyterms");
                  }}
                  className="w-full px-4 py-3 text-left hover:bg-slate-50 flex items-center justify-between font-bold text-slate-900 border-t border-slate-100"
                >
                  <span>🎯 {t.menuTradeKeyterms}</span>
                  <span className="text-[10px] font-mono text-slate-500">
                    Saaras v4
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenSheet("profile");
                  }}
                  className="w-full px-4 py-3 text-left hover:bg-slate-50 flex items-center justify-between font-bold text-slate-900 border-t border-slate-100"
                >
                  <span>🏢 {t.menuBusinessProfile}</span>
                  <span className="text-[10px] font-mono text-slate-500">
                    Edit
                  </span>
                </button>

                {verifyBillId && (
                  <Link
                    href={verifyHref || `/verify/${encodeURIComponent(verifyBillId)}`}
                    onClick={() => {
                      onSaveVerifyReturnContext?.();
                      setMenuOpen(false);
                    }}
                    className="w-full px-4 py-3 text-left hover:bg-slate-50 flex items-center justify-between font-bold text-blue-800 border-t border-slate-100"
                  >
                    <span>🔐 {t.menuOpenVerify}</span>
                    <span>→</span>
                  </Link>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenSheet("clear");
                  }}
                  className="w-full px-4 py-3 text-left hover:bg-rose-50 flex items-center justify-between font-bold text-rose-700 border-t border-slate-100"
                >
                  <span>🗑️ {t.menuClearBills}</span>
                  <span className="text-[10px] font-mono text-rose-600 bg-rose-50 px-1.5 py-0.5 rounded">
                    Reset
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <ReadbackBar
        ownerLang={ownerLang}
        readbackText={readbackText}
        language={readbackLanguage}
        voiceEngine={voiceEngine}
        isMuted={isMuted}
        isSpeaking={isSpeaking}
        onReplay={onReplayReadback}
        onToggleMute={onToggleMute}
        onConfirmCommand={onConfirmCommand}
        onUndoCommand={onUndoCommand}
        canUndo={canUndo}
        onVoiceFixCommand={onVoiceFixCommand}
      />
    </header>
  );
}
