"use client";

import React, { useState, useRef, useEffect } from "react";
import Link from "next/link";
import type { BusinessProfile } from "@/lib/types";
import ReadbackBar from "@/components/bill/ReadbackBar";

interface AppHeaderProps {
  profile: BusinessProfile;
  engineMode:
    | "local-zero-key"
    | "gemini-cloud"
    | "sarvam-cloud"
    | "sarvam-gemini-cloud";
  voiceEngine: "local-zero-key" | "sarvam-cloud";
  verifyBillId?: string | null;
  verifyHref?: string | null;
  readbackText: string;
  readbackLanguage: "hi-IN" | "en-IN";
  isMuted: boolean;
  isSpeaking: boolean;
  onReplayReadback: () => void;
  onToggleMute: () => void;
  onConfirmCommand: () => void;
  onUndoCommand: () => void;
  onVoiceFixCommand: (spoken: string) => void;
  onOpenSheet: (sheet: "simulator" | "pilot" | "keyterms" | "profile") => void;
}

export default function AppHeader({
  profile,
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
  onVoiceFixCommand,
  onOpenSheet,
}: AppHeaderProps) {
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
              {isCloud ? "● Cloud Live" : "● Local Docker"}
            </span>
          </div>
          <p className="text-[11px] text-slate-500 font-mono truncate">
            UPI: {profile.upiId}
          </p>
        </div>

        {/* Overflow Menu Trigger */}
        <div className="relative shrink-0" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="Workspace Tools"
            aria-expanded={menuOpen}
            className="w-12 h-12 rounded-2xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 flex items-center justify-center font-extrabold text-lg transition"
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
                <span>⚡ AB0 Sandbox Simulator</span>
                <span className="text-[10px] font-mono text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded">
                  Demo
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenSheet("pilot");
                }}
                className="w-full px-4 py-3 text-left hover:bg-slate-50 flex items-center justify-between font-bold text-slate-900 border-t border-slate-100"
              >
                <span>📊 Shirpur Pilot Telemetry</span>
                <span className="text-[10px] font-mono text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                  SQLite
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
                <span>🎯 Top 50 Trade Keyterms</span>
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
                <span>🏢 Business Profile</span>
                <span className="text-[10px] font-mono text-slate-500">
                  Edit
                </span>
              </button>

              {verifyBillId && (
                <Link
                  href={verifyHref || `/verify/${encodeURIComponent(verifyBillId)}`}
                  onClick={() => setMenuOpen(false)}
                  className="w-full px-4 py-3 text-left hover:bg-slate-50 flex items-center justify-between font-bold text-blue-800 border-t border-slate-100"
                >
                  <span>🔐 Open Buyer /verify Page</span>
                  <span>→</span>
                </Link>
              )}
            </div>
          )}
        </div>
      </div>

      <ReadbackBar
        readbackText={readbackText}
        language={readbackLanguage}
        voiceEngine={voiceEngine}
        isMuted={isMuted}
        isSpeaking={isSpeaking}
        onReplay={onReplayReadback}
        onToggleMute={onToggleMute}
        onConfirmCommand={onConfirmCommand}
        onUndoCommand={onUndoCommand}
        onVoiceFixCommand={onVoiceFixCommand}
      />
    </header>
  );
}
