import React from "react";
import Link from "next/link";
import { FileQuestion, ArrowLeft } from "lucide-react";

export default function NotFound() {
  return (
    <div className="min-h-[100dvh] w-full flex items-center justify-center p-4 bg-[#F8FAFC] md:bg-[#0B1120]">
      <main
        id="main-content"
        className="w-full max-w-[440px] rounded-3xl border border-slate-200 bg-white p-6 shadow-xl space-y-5 text-center"
      >
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 border border-amber-200 text-amber-800">
          <FileQuestion className="h-7 w-7" aria-hidden="true" />
        </div>

        <div className="space-y-1.5">
          <p className="text-[11px] font-mono font-bold uppercase tracking-wider text-emerald-700">
            404 · Page Not Found
          </p>
          <h1 className="text-lg font-extrabold text-slate-900">
            This Parchi link was not found
          </h1>
          <p className="text-xs font-medium text-slate-600 leading-relaxed">
            The page or bill verification route you opened does not exist.
            Return to the BoliBill workspace to create or view bills.
          </p>
        </div>

        <Link
          href="/"
          className="min-h-12 w-full px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold flex items-center justify-center gap-2 shadow-sm transition"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to BoliBill
        </Link>
      </main>
    </div>
  );
}
