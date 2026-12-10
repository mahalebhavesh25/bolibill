"use client";

import React from "react";
import { Mic, Square } from "lucide-react";

export type AppTab = "create" | "khata" | "bot";

interface BottomNavProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  onHeroMicClick: () => void;
  isListening?: boolean;
  hasDues?: boolean;
  pendingCount: number;
  botCount?: number;
}

export default function BottomNav({
  activeTab,
  onSelectTab,
  onHeroMicClick,
  isListening = false,
  hasDues = false,
  pendingCount,
  botCount = 0,
}: BottomNavProps) {
  const showDuesDot = hasDues || pendingCount > 0;

  return (
    <nav
      aria-label="Primary Navigation"
      className="sticky bottom-0 z-20 bg-white border-t border-slate-200 px-3 pt-2 pb-3 shrink-0"
    >
      <div className="grid grid-cols-3 items-center gap-2">
        {/* Left: Create Tab */}
        <button
          type="button"
          onClick={() => onSelectTab("create")}
          className={`min-h-12 rounded-2xl flex flex-col items-center justify-center text-xs transition ${
            activeTab === "create"
              ? "bg-emerald-50 text-emerald-800 border border-emerald-200 font-extrabold"
              : "text-slate-600 hover:bg-slate-100 font-bold"
          }`}
        >
          <span className="text-base leading-none">🧾</span>
          <span className="mt-0.5">Create</span>
        </button>

        {/* Center: Floating 76px Hero Mic Button */}
        <div className="flex justify-center">
          <button
            type="button"
            onClick={onHeroMicClick}
            aria-label={isListening ? "Stop voice capture" : "Bolkar Bill Banao"}
            className={`-mt-8 w-[76px] h-[76px] rounded-full text-white flex flex-col items-center justify-center border-4 border-white transition active:scale-95 ${
              isListening
                ? "bg-rose-600 hover:bg-rose-700 shadow-lg"
                : "bg-emerald-700 hover:bg-emerald-800 mic-breathing"
            }`}
          >
            {isListening ? (
              <Square className="h-6 w-6 fill-current" />
            ) : (
              <Mic className="h-6 w-6" />
            )}
            <span className="text-[9px] font-extrabold uppercase tracking-wider mt-1">
              {isListening ? "Stop" : "Speak"}
            </span>
          </button>
        </div>

        {/* Right: Split Khata & Bot */}
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => onSelectTab("khata")}
            className={`min-h-12 rounded-2xl flex flex-col items-center justify-center text-[11px] transition relative ${
              activeTab === "khata"
                ? "bg-emerald-50 text-emerald-800 border border-emerald-200 font-extrabold"
                : "text-slate-600 hover:bg-slate-100 font-bold"
            }`}
          >
            <span className="text-base leading-none">📒</span>
            <span className="mt-0.5">Khata</span>
            {showDuesDot && (
              <span
                aria-label={`${pendingCount} unpaid bills`}
                className="absolute top-1.5 right-2 w-2 h-2 rounded-full bg-amber-500"
              />
            )}
          </button>

          <button
            type="button"
            onClick={() => onSelectTab("bot")}
            className={`min-h-12 rounded-2xl flex flex-col items-center justify-center text-[11px] transition relative ${
              activeTab === "bot"
                ? "bg-emerald-50 text-emerald-800 border border-emerald-200 font-extrabold"
                : "text-slate-600 hover:bg-slate-100 font-bold"
            }`}
          >
            <span className="text-base leading-none">💬</span>
            <span className="mt-0.5">Bot</span>
            {botCount > 0 && (
              <span className="absolute top-1.5 right-2 w-2 h-2 rounded-full bg-emerald-500" />
            )}
          </button>
        </div>
      </div>
    </nav>
  );
}
