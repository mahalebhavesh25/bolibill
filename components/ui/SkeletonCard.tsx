"use client";

import React from "react";

export interface SkeletonCardProps {
  variant?: "parchi" | "khata" | "list";
  count?: number;
  label?: string;
}

export default function SkeletonCard({
  variant = "parchi",
  count = 2,
  label = "Loading content...",
}: SkeletonCardProps) {
  if (variant === "parchi") {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-4"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="space-y-2 flex-1">
            <div className="h-3 w-28 rounded bg-slate-200 animate-pulse" />
            <div className="h-5 w-44 rounded bg-slate-200 animate-pulse" />
            <div className="h-3 w-36 rounded bg-slate-100 animate-pulse" />
          </div>
          <div className="h-7 w-24 rounded-lg bg-slate-200 animate-pulse shrink-0" />
        </div>

        <div className="space-y-3">
          {Array.from({ length: 3 }, (_, idx) => (
            <div key={idx} className="flex items-center justify-between gap-3">
              <div className="space-y-1.5 flex-1">
                <div className="h-4 w-3/4 rounded bg-slate-200 animate-pulse" />
                <div className="h-3 w-1/3 rounded bg-slate-100 animate-pulse" />
              </div>
              <div className="h-5 w-16 rounded bg-slate-200 animate-pulse shrink-0" />
            </div>
          ))}
        </div>

        <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-2">
          <div className="h-3.5 w-1/2 rounded bg-slate-200 animate-pulse" />
          <div className="h-7 w-2/3 rounded bg-slate-200 animate-pulse" />
        </div>
        <span className="sr-only">{label}</span>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="space-y-3"
    >
      {Array.from({ length: Math.max(1, count) }, (_, idx) => (
        <div
          key={idx}
          className="parchi-card rounded-2xl p-4 shadow-xs space-y-3"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-2 flex-1">
              <div className="h-4 w-36 rounded bg-slate-200 animate-pulse" />
              <div className="h-3 w-48 rounded bg-slate-100 animate-pulse" />
            </div>
            <div className="h-6 w-20 rounded bg-slate-200 animate-pulse shrink-0" />
          </div>
          {variant === "khata" && (
            <div className="grid grid-cols-3 gap-2 pt-1">
              <div className="h-11 rounded-xl bg-slate-100 animate-pulse" />
              <div className="h-11 rounded-xl bg-slate-100 animate-pulse" />
              <div className="h-11 rounded-xl bg-slate-100 animate-pulse" />
            </div>
          )}
        </div>
      ))}
      <span className="sr-only">{label}</span>
    </div>
  );
}
