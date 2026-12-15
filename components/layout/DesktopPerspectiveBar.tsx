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
    <div
      role="region"
      aria-label="Desktop workspace perspective bar"
      className="hidden md:block w-full bg-slate-900/95 backdrop-blur border-b border-slate-800 sticky top-0 z-40 px-4 py-2.5"
    >
      <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-2">
        {/* Brand Identity */}
        <div className="flex items-center gap-2.5">
          <div
            aria-hidden="true"
            className="w-8 h-8 rounded-xl bg-emerald-600 text-white font-extrabold text-sm flex items-center justify-center shadow"
          >
            बो
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-white font-extrabold text-sm tracking-tight">
                BoliBill
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-500/20 text-emerald-200 border border-emerald-500/40">
                DAYLIGHT PARCHI · ROUND 3
              </span>
            </div>
            <p className="text-[11px] text-slate-300">
              Closed-Loop Mobile Shell · SQLite + Deterministic Paise Math
            </p>
          </div>
        </div>

        {/* Surface Perspective Switcher + Engine Status Pill */}
        <div className="flex items-center gap-2">
          <nav
            aria-label="Surface perspective"
            className="inline-flex bg-slate-800 p-1 rounded-xl border border-slate-700"
          >
            {surface === "contractor" ? (
              <span
                aria-current="page"
                className="min-h-9 px-3 py-1.5 rounded-lg text-xs font-extrabold bg-emerald-600 text-white shadow inline-flex items-center"
              >
                <span aria-hidden="true" className="mr-1">
                  📱
                </span>
                Contractor App
              </span>
            ) : (
              <Link
                href={contractorHref}
                className="min-h-9 px-3 py-1.5 rounded-lg text-xs font-bold text-slate-200 hover:text-white transition inline-flex items-center"
              >
                <span aria-hidden="true" className="mr-1">
                  📱
                </span>
                Contractor App
              </Link>
            )}

            {surface === "customer" ? (
              <span
                aria-current="page"
                className="min-h-9 px-3 py-1.5 rounded-lg text-xs font-extrabold bg-emerald-600 text-white shadow inline-flex items-center"
              >
                <span aria-hidden="true" className="mr-1">
                  🔐
                </span>
                Buyer {verifyLabel}
              </span>
            ) : onOpenVerify ? (
              <button
                type="button"
                onClick={onOpenVerify}
                className="min-h-9 px-3 py-1.5 rounded-lg text-xs font-bold text-slate-200 hover:text-white transition inline-flex items-center"
              >
                <span aria-hidden="true" className="mr-1">
                  🔐
                </span>
                Buyer {verifyLabel}
              </button>
            ) : verifyBillId ? (
              <Link
                href={`/verify/${encodeURIComponent(verifyBillId)}`}
                className="min-h-9 px-3 py-1.5 rounded-lg text-xs font-bold text-slate-200 hover:text-white transition inline-flex items-center"
              >
                <span aria-hidden="true" className="mr-1">
                  🔐
                </span>
                Buyer {verifyLabel}
              </Link>
            ) : (
              <span
                aria-disabled="true"
                className="min-h-9 px-3 py-1.5 rounded-lg text-xs font-bold text-slate-300/75 cursor-not-allowed inline-flex items-center"
              >
                <span aria-hidden="true" className="mr-1">
                  🔐
                </span>
                Buyer /verify
              </span>
            )}
          </nav>

          <div
            className={`px-2.5 py-1.5 rounded-xl text-[11px] font-mono font-semibold border bg-slate-800 flex items-center gap-1.5 ${
              isCloud
                ? "text-emerald-200 border-slate-700"
                : "text-amber-200 border-slate-700"
            }`}
          >
            <span
              aria-hidden="true"
              className={`w-2 h-2 rounded-full ${
                isCloud ? "bg-emerald-400 animate-pulse" : "bg-amber-400"
              }`}
            />
            <span>{isCloud ? engineLabel : "Zero-Key Local"}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
