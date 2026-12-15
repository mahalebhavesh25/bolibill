"use client";

import React from "react";
import { RotateCcw, X } from "lucide-react";

interface ToastProps {
  message: string | null;
  undoSecondsLeft?: number;
  onUndo?: () => void;
  onDismiss: () => void;
}

export default function Toast({
  message,
  undoSecondsLeft = 0,
  onUndo,
  onDismiss,
}: ToastProps) {
  if (!message && undoSecondsLeft <= 0) return null;

  return (
    <div className="fixed top-2.5 md:top-[72px] left-1/2 z-50 w-[calc(100%-2rem)] max-w-[408px] -translate-x-1/2 rounded-2xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-bold text-white shadow-xl flex items-center justify-between gap-2.5">
      <span
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="leading-snug flex-1 min-w-0 break-words py-1"
      >
        {message || "Updated"}
      </span>

      <div className="flex items-center gap-1.5 shrink-0" aria-live="off">
        {onUndo && undoSecondsLeft > 0 && (
          <button
            type="button"
            onClick={onUndo}
            aria-label={`Undo last change (${undoSecondsLeft} seconds remaining)`}
            className="min-h-11 inline-flex items-center gap-1 rounded-xl bg-emerald-400 hover:bg-emerald-300 px-3 py-1.5 text-xs font-extrabold text-slate-950 transition"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Undo ({undoSecondsLeft}s)</span>
          </button>
        )}
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="min-h-11 min-w-11 flex items-center justify-center rounded-xl text-slate-300 hover:bg-slate-800 hover:text-white transition"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
