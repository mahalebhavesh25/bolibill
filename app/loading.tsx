import React from "react";

export default function AppLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="w-full h-[100dvh] overflow-hidden flex flex-col items-center md:pb-4 bg-[#F8FAFC] md:bg-[#0B1120]"
    >
      <div className="hidden md:block w-full h-14 bg-slate-900/95 border-b border-slate-800 shrink-0" />
      <main
        id="main-content"
        className="w-full min-w-0 md:max-w-[440px] md:mx-auto md:pt-3 flex-1 min-h-0 flex flex-col"
      >
        <div className="flex-1 min-h-0 flex flex-col min-w-0 w-full bg-[#F8FAFC] md:rounded-[30px] md:border-[3px] md:border-slate-800 md:shadow-2xl md:max-h-[840px] overflow-hidden">
          <div className="bg-white border-b border-slate-200 px-4 py-3.5 space-y-2">
            <div className="h-5 w-40 rounded-lg bg-slate-200 animate-pulse" />
            <div className="h-3.5 w-32 rounded bg-slate-100 animate-pulse" />
          </div>

          <div className="flex-1 p-4 space-y-4">
            <div className="flex gap-2">
              <div className="h-10 w-16 rounded-xl bg-slate-200 animate-pulse" />
              <div className="h-10 w-16 rounded-xl bg-slate-200 animate-pulse" />
              <div className="h-10 w-16 rounded-xl bg-slate-200 animate-pulse" />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="h-14 rounded-2xl bg-white border border-slate-200 animate-pulse" />
              <div className="h-14 rounded-2xl bg-white border border-slate-200 animate-pulse" />
              <div className="col-span-2 h-14 rounded-2xl bg-white border border-slate-200 animate-pulse" />
            </div>

            <div className="h-44 rounded-2xl bg-white border border-slate-200 animate-pulse" />
          </div>

          <div className="bg-white border-t border-slate-200 px-4 py-3 flex items-center justify-between">
            <div className="h-10 w-24 rounded-2xl bg-slate-100 animate-pulse" />
            <div className="h-14 w-14 rounded-full bg-emerald-100 animate-pulse" />
            <div className="h-10 w-24 rounded-2xl bg-slate-100 animate-pulse" />
          </div>
        </div>
        <span className="sr-only">Loading BoliBill workspace…</span>
      </main>
    </div>
  );
}
