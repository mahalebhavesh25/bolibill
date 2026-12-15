"use client";

import React, { useId, useState } from "react";
import { ChevronDown, Keyboard } from "lucide-react";
import { getUiStrings } from "@/lib/i18n";
import type { TargetLanguage } from "@/lib/types";

export interface WisprFallbackDrawerProps {
  ownerLang?: TargetLanguage;
  onSubmitTranscript: (transcript: string) => void | Promise<void>;
  isBusy?: boolean;
  placeholder?: string;
  submitLabel?: string;
  defaultOpen?: boolean;
}

export default function WisprFallbackDrawer({
  ownerLang = "en",
  onSubmitTranscript,
  isBusy = false,
  placeholder,
  submitLabel,
  defaultOpen = false,
}: WisprFallbackDrawerProps) {
  const t = getUiStrings(ownerLang);
  const inputId = useId();
  const [text, setText] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const busy = isBusy || submitting;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = text.trim();
    if (!cleaned || busy) return;
    setSubmitting(true);
    try {
      await onSubmitTranscript(cleaned);
      setText("");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <details
      open={defaultOpen || undefined}
      className="group bg-white rounded-2xl border border-slate-200 p-4 shadow-xs"
    >
      <summary className="min-h-10 text-xs font-extrabold text-slate-800 cursor-pointer select-none flex items-center justify-between gap-2 list-none">
        <span className="inline-flex items-center gap-2">
          <Keyboard className="h-4 w-4 text-emerald-700 shrink-0" aria-hidden="true" />
          <span>{t.wisprDrawerTitle}</span>
        </span>
        <ChevronDown
          className="h-4 w-4 text-slate-600 transition-transform group-open:rotate-180 shrink-0"
          aria-hidden="true"
        />
      </summary>

      <form onSubmit={(e) => void handleSubmit(e)} className="mt-3 space-y-2.5">
        <label htmlFor={inputId} className="sr-only">
          {t.typeOrPasteLabel}
        </label>
        <textarea
          id={inputId}
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={placeholder || t.typeOrPastePlaceholder}
          className="w-full p-3 rounded-xl border border-slate-300 text-xs font-medium text-slate-900 placeholder:text-slate-500 focus:border-emerald-600 focus:outline-none"
        />
        <button
          type="submit"
          disabled={busy || !text.trim()}
          className="w-full min-h-12 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs transition disabled:opacity-50"
        >
          {busy ? t.parsing : submitLabel || t.createBillBtn}
        </button>
      </form>
    </details>
  );
}
