"use client";

import React, { useEffect } from "react";
import { X } from "lucide-react";

interface BottomSheetProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
}

export default function BottomSheet({
  isOpen,
  onClose,
  title,
  subtitle,
  children,
}: BottomSheetProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center"
      role="dialog"
      aria-modal="true"
      aria-label={title || "Action Sheet"}
    >
      <div
        onClick={onClose}
        className="absolute inset-0 bg-slate-950/60 backdrop-blur-[1px]"
      />

      <div className="relative z-10 w-full max-w-[440px] rounded-t-3xl border-t border-slate-200 bg-white p-5 shadow-2xl max-h-[85dvh] overflow-y-auto mobile-scroll">
        {/* Drag Handle */}
        <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-slate-300" />

        {(title || subtitle) && (
          <div className="mb-4 flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="min-w-0">
              {title && (
                <h3 className="text-base font-extrabold text-slate-900">
                  {title}
                </h3>
              )}
              {subtitle && (
                <p className="mt-0.5 text-xs font-medium text-slate-500">
                  {subtitle}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close sheet"
              className="min-h-12 min-w-12 -mr-2 -mt-2 flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        )}

        {children}
      </div>
    </div>
  );
}
