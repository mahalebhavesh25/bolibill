"use client";

import React from "react";
import { Mic, Square } from "lucide-react";
import { getUiStrings } from "@/lib/i18n";
import type { TargetLanguage } from "@/lib/types";

export type AppTab = "create" | "khata" | "bot";

interface BottomNavProps {
  activeTab: AppTab;
  ownerLang?: TargetLanguage;
  onSelectTab: (tab: AppTab) => void;
  onHeroMicClick: () => void;
  isListening?: boolean;
  hasDues?: boolean;
  pendingCount: number;
  botCount?: number;
}

export default function BottomNav({
  activeTab,
  ownerLang = "en",
  onSelectTab,
  onHeroMicClick,
  isListening = false,
  hasDues = false,
  pendingCount,
  botCount = 0,
}: BottomNavProps) {
  const showDuesDot = hasDues || pendingCount > 0;
  const t = getUiStrings(ownerLang);

  return (
    <nav
      aria-label="Primary Navigation"
      className="relative z-20 bg-white border-t border-slate-200 px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] shrink-0"
    >
      <div className="grid grid-cols-3 items-center gap-2">
        {/* Left: Create Tab */}
        <button
          type="button"
          onClick={() => onSelectTab("create")}
          aria-current={activeTab === "create" ? "page" : undefined}
          className={`min-h-12 rounded-2xl flex flex-col items-center justify-center text-xs transition ${
            activeTab === "create"
              ? "bg-emerald-50 text-emerald-900 border border-emerald-300 font-extrabold"
              : "text-slate-700 hover:bg-slate-100 font-bold"
          }`}
        >
          <span aria-hidden="true" className="text-base leading-none">
            🧾
          </span>
          <span className="mt-0.5 truncate max-w-full px-1">{t.tabCreate}</span>
        </button>

        {/* Center: Floating 76px Hero Mic Button */}
        <div className="flex justify-center">
          <button
            type="button"
            onClick={onHeroMicClick}
            aria-label={isListening ? t.micStop : t.micSpeak}
            aria-pressed={isListening}
            className={`-mt-8 w-[76px] h-[76px] rounded-full text-white flex flex-col items-center justify-center border-4 border-white transition active:scale-95 ${
              isListening
                ? "bg-rose-600 hover:bg-rose-700 shadow-lg"
                : "bg-emerald-700 hover:bg-emerald-800 mic-breathing"
            }`}
          >
            {isListening ? (
              <Square className="h-6 w-6 fill-current" aria-hidden="true" />
            ) : (
              <Mic className="h-6 w-6" aria-hidden="true" />
            )}
            <span className="text-[10px] font-extrabold uppercase tracking-wider mt-1">
              {isListening ? t.micStop : t.micSpeak}
            </span>
          </button>
        </div>

        {/* Right: Split Khata & Bot */}
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => onSelectTab("khata")}
            aria-current={activeTab === "khata" ? "page" : undefined}
            className={`min-h-12 rounded-2xl flex flex-col items-center justify-center text-[11px] transition relative ${
              activeTab === "khata"
                ? "bg-emerald-50 text-emerald-900 border border-emerald-300 font-extrabold"
                : "text-slate-700 hover:bg-slate-100 font-bold"
            }`}
          >
            <span aria-hidden="true" className="text-base leading-none">
              📒
            </span>
            <span className="mt-0.5 truncate max-w-full px-0.5">
              {t.tabKhata}
            </span>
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
            aria-current={activeTab === "bot" ? "page" : undefined}
            className={`min-h-12 rounded-2xl flex flex-col items-center justify-center text-[11px] transition relative ${
              activeTab === "bot"
                ? "bg-emerald-50 text-emerald-900 border border-emerald-300 font-extrabold"
                : "text-slate-700 hover:bg-slate-100 font-bold"
            }`}
          >
            <span aria-hidden="true" className="text-base leading-none">
              💬
            </span>
            <span className="mt-0.5 truncate max-w-full px-0.5">
              {t.tabBot}
            </span>
            {botCount > 0 && (
              <span
                aria-label={`${botCount} bot messages`}
                className="absolute top-1.5 right-2 w-2 h-2 rounded-full bg-emerald-500"
              />
            )}
          </button>
        </div>
      </div>
    </nav>
  );
}
