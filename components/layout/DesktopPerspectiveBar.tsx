"use client";

import React from "react";
import Link from "next/link";

interface DesktopPerspectiveBarProps {
  surface: "contractor" | "customer";
  verifyBillId?: string | null;
  contractorHref?: string;
  engineMode:
    | "local-zero-key"
    | "gemini-cloud"
    | "sarvam-cloud"
    | "sarvam-gemini-cloud";
  engineLabel: string;
  onOpenVerify?: () => void;
}

export default function DesktopPerspectiveBar({
  surface,
  verifyBillId,
  contractorHref = "/",
  engineMode,
  engineLabel,
  onOpenVerify,
}: DesktopPerspectiveBarProps) {
  const isCloud = engineMode !== "local-zero-key";
  const verifyLabel = verifyBillId
    ? `/verify/${verifyBillId.slice(-6).toUpperCase()}`
    : "/verify";

  return (
    <header className="hidden md:block w-full bg-slate-900/95 backdrop-blur border-b border-slate-800 sticky top-0 z-40 px-4 py-2.5">
      <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-2">
        {/* Brand Identity */}
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white font-extrabold text-sm flex items-center justify-center shadow">
            बो
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-white font-extrabold text-sm tracking-tight">
                BoliBill
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                DAYLIGHT PARCHI · ROUND 3
              </span>
            </div>
            <p className="text-[11px] text-slate-400">
              Closed-Loop Mobile Shell · SQLite + Deterministic Paise Math
            </p>
          </div>
        </div>

        {/* Surface Perspective Switcher + Engine Status Pill */}
        <div className="flex items-center gap-2">
          <div
            className="inline-flex bg-slate-800 p-1 rounded-xl border border-slate-700"
            role="tablist"
            aria-label="Surface Perspective"
          >
            {surface === "contractor" ? (
              <span className="px-3 py-1.5 rounded-lg text-xs font-extrabold bg-emerald-600 text-white shadow">
                📱 Contractor App
              </span>
            ) : (
              <Link
                href={contractorHref}
                className="px-3 py-1.5 rounded-lg text-xs font-bold text-slate-300 hover:text-white transition"
              >
                📱 Contractor App
              </Link>
            )}

            {surface === "customer" ? (
              <span className="px-3 py-1.5 rounded-lg text-xs font-extrabold bg-emerald-600 text-white shadow">
                🔐 Buyer {verifyLabel}
              </span>
            ) : onOpenVerify ? (
              <button
                type="button"
                onClick={onOpenVerify}
                className="px-3 py-1.5 rounded-lg text-xs font-bold text-slate-300 hover:text-white transition"
              >
                🔐 Buyer {verifyLabel}
              </button>
            ) : verifyBillId ? (
              <Link
                href={`/verify/${encodeURIComponent(verifyBillId)}`}
                className="px-3 py-1.5 rounded-lg text-xs font-bold text-slate-300 hover:text-white transition"
              >
                🔐 Buyer {verifyLabel}
              </Link>
            ) : (
              <span className="px-3 py-1.5 rounded-lg text-xs font-bold text-slate-500 cursor-not-allowed">
                🔐 Buyer /verify
              </span>
            )}
          </div>

          <div
            className={`px-2.5 py-1.5 rounded-xl text-[11px] font-mono font-semibold border bg-slate-800 flex items-center gap-1.5 ${
              isCloud
                ? "text-emerald-300 border-slate-700"
                : "text-amber-300 border-slate-700"
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                isCloud ? "bg-emerald-400 animate-pulse" : "bg-amber-400"
              }`}
            />
            <span>{isCloud ? engineLabel : "Zero-Key Local"}</span>
          </div>
        </div>
      </div>
    </header>
  );
}
