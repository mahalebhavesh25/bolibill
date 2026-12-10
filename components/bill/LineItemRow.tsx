"use client";

import React, { useState } from "react";
import { Pencil, Trash2, Check, ArrowRightLeft } from "lucide-react";
import type { BillItem } from "@/lib/types";

interface LineItemRowProps {
  item: BillItem;
  viewMode: "owner" | "customer";
  isHighlighted?: boolean;
  correctionBadge?: string | null;
  isRevisedAddition?: boolean;
  revisionNumber?: number;
  onChange: (updated: BillItem) => void;
  onDelete: () => void;
  onOpenAddRate: () => void;
}

export default function LineItemRow({
  item,
  viewMode,
  isHighlighted = false,
  correctionBadge,
  isRevisedAddition = false,
  revisionNumber = 2,
  onChange,
  onDelete,
  onOpenAddRate,
}: LineItemRowProps) {
  const [editing, setEditing] = useState(false);

  const isTbd = item.rateSource === "tbd" || (item.rate <= 0 && item.needsReview);
  const isMemory = item.rateSource === "memory";
  const hasPriceChange =
    typeof item.rateChangedFrom === "number" &&
    item.rateChangedFrom > 0 &&
    item.rateChangedFrom !== item.rate;

  const primaryLabel =
    viewMode === "customer" && item.translatedName
      ? item.translatedName
      : item.name;
  const secondaryLabel =
    viewMode === "customer" &&
    item.translatedName &&
    item.translatedName !== item.name
      ? item.name
      : "";
  const displayUnit =
    viewMode === "customer" && item.translatedUnit
      ? item.translatedUnit
      : item.unit;

  const handleConfirmMemoryRate = () => {
    onChange({
      ...item,
      rateSource: "spoken",
      needsReview: false,
      warning: undefined,
    });
  };

  return (
    <div
      className={`py-3 transition ${
        isHighlighted ? "row-flash rounded-xl px-2 -mx-2" : ""
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        {/* Left: Item Title + Provenance Badges */}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="text-[15px] font-bold text-slate-900 leading-snug break-words">
              {primaryLabel}
            </span>
            {viewMode === "owner" && !isTbd && (
              <button
                type="button"
                onClick={() => setEditing((v) => !v)}
                aria-label={`Edit ${item.name}`}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 shrink-0"
              >
                <Pencil className="h-3 w-3" />
              </button>
            )}
          </div>

          {secondaryLabel && (
            <div className="text-[11px] text-slate-500 mt-0.5">
              {secondaryLabel}
            </div>
          )}

          {/* Semantic Provenance Badges */}
          {(correctionBadge ||
            isMemory ||
            hasPriceChange ||
            isTbd ||
            isRevisedAddition) && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {correctionBadge && (
                <span className="correction-animate inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-bold">
                  ✓ Self-corrected ({correctionBadge})
                </span>
              )}

              {isMemory && (
                <button
                  type="button"
                  onClick={viewMode === "owner" ? handleConfirmMemoryRate : undefined}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-bold transition"
                >
                  <span>Last rate · ₹{item.rate.toLocaleString("en-IN")}</span>
                  {viewMode === "owner" && <Check className="h-2.5 w-2.5 text-emerald-700" />}
                </button>
              )}

              {hasPriceChange && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 text-blue-800 border border-blue-200 text-[10px] font-bold">
                  <ArrowRightLeft className="h-2.5 w-2.5" />
                  Updated: ₹{item.rateChangedFrom?.toLocaleString("en-IN")} → ₹
                  {item.rate.toLocaleString("en-IN")}
                </span>
              )}

              {isTbd && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-extrabold">
                  Rate TBD
                </span>
              )}

              {isRevisedAddition && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-blue-50 text-blue-800 border border-blue-200 text-[10px] font-bold">
                  Revised v{revisionNumber} Addition
                </span>
              )}
            </div>
          )}
        </div>

        {/* Right: + Add Rate Pill OR Right-aligned Tabular Figures */}
        {isTbd && viewMode === "owner" ? (
          <button
            type="button"
            onClick={onOpenAddRate}
            className="min-h-10 px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-extrabold text-xs shadow-sm shrink-0 transition"
          >
            + Add Rate
          </button>
        ) : (
          <div className="text-right shrink-0">
            <div className="text-[15px] font-extrabold font-mono text-slate-900 tabular-nums">
              {isTbd ? "TBD" : `₹${item.subtotal.toLocaleString("en-IN")}`}
            </div>
            <div className="text-[11px] font-mono text-slate-500 tabular-nums">
              {item.qty} {displayUnit} ×{" "}
              {isTbd ? "TBD" : `₹${item.rate.toLocaleString("en-IN")}`}
            </div>
          </div>
        )}
      </div>

      {/* Expandable Inline Owner Editor */}
      {editing && viewMode === "owner" && (
        <div className="mt-2.5 rounded-xl border border-slate-200 bg-slate-50 p-2.5 space-y-2">
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={item.name}
              aria-label="Item name"
              onChange={(e) => onChange({ ...item, name: e.target.value })}
              className="min-h-10 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-900 focus:border-emerald-600 focus:outline-none"
            />
            <button
              type="button"
              onClick={onDelete}
              aria-label={`Remove ${item.name}`}
              className="min-h-10 min-w-10 flex items-center justify-center rounded-lg border border-rose-200 bg-white text-rose-600 hover:bg-rose-50"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <label className="block">
              <span className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                Qty
              </span>
              <input
                type="number"
                min={0}
                step="any"
                value={item.qty}
                onChange={(e) =>
                  onChange({
                    ...item,
                    qty: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs font-bold tabular-nums focus:border-emerald-600 focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                Unit
              </span>
              <input
                type="text"
                value={item.unit}
                onChange={(e) => onChange({ ...item, unit: e.target.value })}
                className="min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs font-semibold focus:border-emerald-600 focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                Rate (₹)
              </span>
              <input
                type="number"
                min={0}
                step="any"
                value={item.rate}
                onChange={(e) => {
                  const nextRate = Math.max(0, Number(e.target.value) || 0);
                  onChange({
                    ...item,
                    rate: nextRate,
                    rateSource: nextRate > 0 ? "spoken" : item.rateSource,
                  });
                }}
                className="min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs font-bold tabular-nums focus:border-emerald-600 focus:outline-none"
              />
            </label>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="px-3 py-1 rounded-lg bg-slate-900 text-white text-[11px] font-bold"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
