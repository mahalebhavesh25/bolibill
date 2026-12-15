"use client";

import React, { useState, useRef, useEffect, useId, useCallback } from "react";
import Link from "next/link";
import { Globe } from "lucide-react";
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
  const menuId = useId();
  const langSelectId = useId();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const menuListRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.lang = ownerLang;
    }
  }, [ownerLang]);

  const closeMenu = useCallback((restoreFocus = false) => {
    setMenuOpen(false);
    if (restoreFocus) {
      window.setTimeout(() => {
        triggerRef.current?.focus();
      }, 0);
    }
  }, []);

  useEffect(() => {
    if (!menuOpen) return;

    const focusTimer = window.setTimeout(() => {
      const firstItem = menuListRef.current?.querySelector<HTMLElement>(
        '[role="menuitem"]'
      );
      firstItem?.focus();
    }, 0);

    const onPointerDown = (e: MouseEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        closeMenu(false);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeMenu(true);
        return;
      }

      if (
        e.key !== "ArrowDown" &&
        e.key !== "ArrowUp" &&
        e.key !== "Home" &&
        e.key !== "End"
      ) {
        return;
      }

      const items = Array.from(
        menuListRef.current?.querySelectorAll<HTMLElement>(
          '[role="menuitem"]'
        ) || []
      );
      if (items.length === 0) return;

      e.preventDefault();
      const currentIdx = items.findIndex((el) => el === document.activeElement);
      if (e.key === "Home") {
        items[0].focus();
      } else if (e.key === "End") {
        items[items.length - 1].focus();
      } else if (e.key === "ArrowDown") {
        items[(currentIdx + 1) % items.length].focus();
      } else if (e.key === "ArrowUp") {
        items[(currentIdx - 1 + items.length) % items.length].focus();
      }
    };

    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen, closeMenu]);

  const isCloud = engineMode !== "local-zero-key";

  return (
    <header
      aria-label="Shop workspace header"
      className="bg-white border-b border-slate-200 px-3.5 py-2.5 shrink-0 sticky top-0 z-20"
    >
      <div className="flex items-center justify-between gap-2">
        {/* Shop Identity */}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <h1 className="text-[15px] font-extrabold text-slate-900 tracking-tight truncate">
              {profile.businessName}
            </h1>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border shrink-0 ${
                isCloud
                  ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                  : "bg-amber-50 text-amber-900 border-amber-200"
              }`}
            >
              {isCloud ? `● ${t.cloudLive}` : `● ${t.localDocker}`}
            </span>
          </div>
          <p className="text-[11px] text-slate-600 font-mono truncate">
            UPI: {profile.upiId}
          </p>
        </div>

        {/* Accessible 44px Owner App Language Picker + Overflow Menu */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="relative flex items-center">
            <label htmlFor={langSelectId} className="sr-only">
              {t.appLanguageLabel}
            </label>
            <Globe
              aria-hidden="true"
              className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-emerald-700"
            />
            <select
              id={langSelectId}
              aria-label={t.appLanguageLabel}
              value={ownerLang}
              onChange={(e) =>
                onChangeOwnerLang(e.target.value as TargetLanguage)
              }
              className="min-h-11 rounded-2xl border border-slate-200 bg-slate-50 hover:bg-slate-100 pl-7 pr-2.5 text-xs font-extrabold text-slate-900 cursor-pointer transition focus:border-emerald-600 focus:bg-white"
            >
              {OWNER_LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.short} · {opt.native}
                </option>
              ))}
            </select>
          </div>

          <div className="relative shrink-0" ref={menuContainerRef}>
            <button
              ref={triggerRef}
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label="Workspace Tools"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-controls={menuId}
              className="w-11 h-11 rounded-2xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-800 flex items-center justify-center font-extrabold text-lg transition"
            >
              <span aria-hidden="true">⋮</span>
            </button>

            {menuOpen && (
              <div
                id={menuId}
                ref={menuListRef}
                role="menu"
                aria-label="Workspace Tools"
                className="absolute right-0 mt-2 w-64 bg-white rounded-2xl shadow-xl border border-slate-200 py-1.5 z-50 text-xs overflow-hidden"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    closeMenu(false);
                    onOpenSheet("simulator");
                  }}
                  className="min-h-11 w-full px-4 py-2.5 text-left hover:bg-slate-50 focus:bg-slate-50 flex items-center justify-between font-bold text-slate-900"
                >
                  <span>
                    <span aria-hidden="true">⚡ </span>
                    {t.menuSimulator}
                  </span>
                  <span className="text-[10px] font-mono text-amber-900 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                    Demo
                  </span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    closeMenu(false);
                    onOpenSheet("demo");
                  }}
                  className="min-h-11 w-full px-4 py-2.5 text-left hover:bg-slate-50 focus:bg-slate-50 flex items-center justify-between font-bold text-slate-900 border-t border-slate-100"
                >
                  <span>
                    <span aria-hidden="true">🎬 </span>
                    {t.menuDemoVideo}
                  </span>
                  <span className="text-[10px] font-mono text-rose-800 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded">
                    YouTube
                  </span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    closeMenu(false);
                    onOpenSheet("keyterms");
                  }}
                  className="min-h-11 w-full px-4 py-2.5 text-left hover:bg-slate-50 focus:bg-slate-50 flex items-center justify-between font-bold text-slate-900 border-t border-slate-100"
                >
                  <span>
                    <span aria-hidden="true">🎯 </span>
                    {t.menuTradeKeyterms}
                  </span>
                  <span className="text-[10px] font-mono text-slate-600">
                    Saaras v4
                  </span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    closeMenu(false);
                    onOpenSheet("profile");
                  }}
                  className="min-h-11 w-full px-4 py-2.5 text-left hover:bg-slate-50 focus:bg-slate-50 flex items-center justify-between font-bold text-slate-900 border-t border-slate-100"
                >
                  <span>
                    <span aria-hidden="true">🏢 </span>
                    {t.menuBusinessProfile}
                  </span>
                  <span className="text-[10px] font-mono text-slate-600">
                    Edit
                  </span>
                </button>

                {verifyBillId && (
                  <Link
                    href={
                      verifyHref || `/verify/${encodeURIComponent(verifyBillId)}`
                    }
                    role="menuitem"
                    onClick={() => {
                      onSaveVerifyReturnContext?.();
                      closeMenu(false);
                    }}
                    className="min-h-11 w-full px-4 py-2.5 text-left hover:bg-slate-50 focus:bg-slate-50 flex items-center justify-between font-bold text-blue-800 border-t border-slate-100"
                  >
                    <span>
                      <span aria-hidden="true">🔐 </span>
                      {t.menuOpenVerify}
                    </span>
                    <span aria-hidden="true">→</span>
                  </Link>
                )}

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    closeMenu(false);
                    onOpenSheet("clear");
                  }}
                  className="min-h-11 w-full px-4 py-2.5 text-left hover:bg-rose-50 focus:bg-rose-50 flex items-center justify-between font-bold text-rose-800 border-t border-slate-100"
                >
                  <span>
                    <span aria-hidden="true">🗑️ </span>
                    {t.menuClearBills}
                  </span>
                  <span className="text-[10px] font-mono text-rose-800 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded">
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
