"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, RotateCcw, ArrowLeft } from "lucide-react";

interface VerifyErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function VerifyParchiError({ error, reset }: VerifyErrorProps) {
  useEffect(() => {
    console.error("[BoliBill] /verify route error:", error.digest || error.name);
  }, [error]);

  return (
    <div className="min-h-[100dvh] w-full flex items-center justify-center p-4 bg-[#F8FAFC] md:bg-[#0B1120]">
      <main
        id="main-content"
        role="alert"
        className="w-full max-w-[440px] rounded-3xl border border-slate-200 bg-white p-6 shadow-xl space-y-5 text-center"
      >
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 border border-rose-200 text-rose-700">
          <AlertTriangle className="h-7 w-7" aria-hidden="true" />
        </div>

        <div className="space-y-1.5">
          <p className="text-[11px] font-mono font-bold uppercase tracking-wider text-rose-700">
            Digital Parchi Verification Error
          </p>
          <h1 className="text-lg font-extrabold text-slate-900">
            Could not open this Parchi
          </h1>
          <p className="text-xs font-medium text-slate-600 leading-relaxed">
            There was a temporary issue verifying this bill link. Retry loading
            the cryptographic seal or return to the contractor app.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            onClick={reset}
            className="min-h-12 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm transition"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            Retry Seal
          </button>

          <Link
            href="/"
            className="min-h-12 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 text-xs font-extrabold flex items-center justify-center gap-1.5 transition"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Contractor App
          </Link>
        </div>
      </main>
    </div>
  );
}
