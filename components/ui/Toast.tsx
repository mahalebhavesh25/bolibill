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
    <div
      role="status"
      aria-live="polite"
      className="fixed top-2.5 left-1/2 z-50 w-[calc(100%-2rem)] max-w-[408px] -translate-x-1/2 rounded-2xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs font-bold text-white shadow-xl flex items-center justify-between gap-3"
    >
      <span className="leading-snug flex-1 min-w-0 break-words">
        {message || `Updated (${undoSecondsLeft}s)`}
      </span>

      <div className="flex items-center gap-2 shrink-0">
        {onUndo && undoSecondsLeft > 0 && (
          <button
            type="button"
            onClick={onUndo}
            className="min-h-9 inline-flex items-center gap-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 px-2.5 py-1 text-[11px] font-extrabold text-slate-950 transition"
          >
            <RotateCcw className="h-3 w-3" />
            Undo Fix ({undoSecondsLeft}s)
          </button>
        )}
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
