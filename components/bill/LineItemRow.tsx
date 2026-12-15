"use client";

import React, { useId, useState } from "react";
import { Pencil, Trash2, Check, ArrowRightLeft } from "lucide-react";
import { getUiStrings } from "@/lib/i18n";
import type { BillItem, TargetLanguage } from "@/lib/types";

interface LineItemRowProps {
  item: BillItem;
  ownerLang?: TargetLanguage;
  translatedOwner?: { name: string; unit: string };
  viewMode: "owner" | "customer";
  isHighlighted?: boolean;
  correctionBadge?: string | null;
  isRevisedAddition?: boolean;
  revisionNumber?: number;
  canDelete?: boolean;
  onChange: (updated: BillItem) => void;
  onDelete: () => void;
  onOpenAddRate: () => void;
}

export default function LineItemRow({
  item,
  ownerLang = "en",
  translatedOwner,
  viewMode,
  isHighlighted = false,
  correctionBadge,
  isRevisedAddition = false,
  revisionNumber = 2,
  canDelete = true,
  onChange,
  onDelete,
  onOpenAddRate,
}: LineItemRowProps) {
  const t = getUiStrings(ownerLang);
  const nameInputId = useId();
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
      : viewMode === "owner" && translatedOwner?.name
        ? translatedOwner.name
        : item.name;
  const secondaryLabel =
    viewMode === "customer" &&
    item.translatedName &&
    item.translatedName !== item.name
      ? item.name
      : viewMode === "owner" &&
          translatedOwner?.name &&
          translatedOwner.name !== item.name
        ? item.name
        : "";
  const displayUnit =
    viewMode === "customer" && item.translatedUnit
      ? item.translatedUnit
      : viewMode === "owner" && translatedOwner?.unit
        ? translatedOwner.unit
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
          <div className="flex items-center gap-1">
            <span className="text-[15px] font-bold text-slate-900 leading-snug break-words">
              {primaryLabel}
            </span>
            {viewMode === "owner" && !isTbd && (
              <button
                type="button"
                onClick={() => setEditing((v) => !v)}
                aria-label={`Edit ${item.name}`}
                aria-expanded={editing}
                className="min-h-11 min-w-11 -my-2 flex items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 hover:text-slate-900 shrink-0 transition"
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          {secondaryLabel && (
            <div className="text-[11px] text-slate-600 mt-0.5">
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
                <span className="correction-animate inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-900 border border-emerald-200 text-[11px] font-bold">
                  <span aria-hidden="true">✓ </span>
                  {t.selfCorrectedBadge} ({correctionBadge})
                </span>
              )}

              {isMemory &&
                (viewMode === "owner" ? (
                  <button
                    type="button"
                    onClick={handleConfirmMemoryRate}
                    className="min-h-11 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-bold transition"
                  >
                    <span>
                      {t.lastRatePrefix} · ₹{item.rate.toLocaleString("en-IN")}
                    </span>
                    <Check
                      className="h-3.5 w-3.5 text-emerald-700"
                      aria-hidden="true"
                    />
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 text-amber-900 border border-amber-200 text-[11px] font-bold">
                    {t.lastRatePrefix} · ₹{item.rate.toLocaleString("en-IN")}
                  </span>
                ))}

              {hasPriceChange && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 text-blue-900 border border-blue-200 text-[11px] font-bold">
                  <ArrowRightLeft className="h-3 w-3" aria-hidden="true" />
                  {t.updatedRateBadge}: ₹
                  {item.rateChangedFrom?.toLocaleString("en-IN")} → ₹
                  {item.rate.toLocaleString("en-IN")}
                </span>
              )}

              {isTbd && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-amber-100 text-amber-950 border border-amber-300 text-[11px] font-extrabold">
                  {t.rateTbdBadge}
                </span>
              )}

              {isRevisedAddition && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-blue-50 text-blue-900 border border-blue-200 text-[11px] font-bold">
                  v{revisionNumber} · {t.revisedAdditionBadge}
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
            className="min-h-11 px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-extrabold text-xs shadow-sm shrink-0 transition"
          >
            {t.addRateBtn}
          </button>
        ) : (
          <div className="text-right shrink-0">
            <div className="text-[15px] font-extrabold font-mono text-slate-900 tabular-nums">
              {isTbd ? "TBD" : `₹${item.subtotal.toLocaleString("en-IN")}`}
            </div>
            <div className="text-[11px] font-mono text-slate-600 tabular-nums">
              {item.qty} {displayUnit} ×{" "}
              {isTbd ? "TBD" : `₹${item.rate.toLocaleString("en-IN")}`}
            </div>
          </div>
        )}
      </div>

      {/* Expandable Inline Owner Editor */}
      {editing && viewMode === "owner" && (
        <div className="mt-2.5 rounded-xl border border-slate-200 bg-slate-50 p-2.5 space-y-2.5">
          <div className="flex items-center gap-2">
            <label htmlFor={nameInputId} className="sr-only">
              {t.itemsLabel}
            </label>
            <input
              id={nameInputId}
              type="text"
              value={item.name}
              onChange={(e) => onChange({ ...item, name: e.target.value })}
              className="min-h-11 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-900 focus:border-emerald-600 focus:outline-none"
            />
            <button
              type="button"
              disabled={!canDelete}
              onClick={onDelete}
              aria-label={
                canDelete
                  ? `Remove ${item.name}`
                  : "Cannot remove the only item in a bill"
              }
              title={
                canDelete
                  ? `Remove ${item.name}`
                  : "A bill must keep at least 1 item"
              }
              className="min-h-11 min-w-11 flex items-center justify-center rounded-lg border border-rose-200 bg-white text-rose-700 hover:bg-rose-50 disabled:opacity-40 disabled:cursor-not-allowed transition"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <label className="block">
              <span className="block text-[11px] font-bold uppercase text-slate-600 mb-0.5">
                {t.qtyLabel}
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
                className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs font-bold text-slate-900 tabular-nums focus:border-emerald-600 focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="block text-[11px] font-bold uppercase text-slate-600 mb-0.5">
                {t.unitLabel}
              </span>
              <input
                type="text"
                value={item.unit}
                onChange={(e) => onChange({ ...item, unit: e.target.value })}
                className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs font-semibold text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="block text-[11px] font-bold uppercase text-slate-600 mb-0.5">
                {t.rateLabel}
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
                className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs font-bold text-slate-900 tabular-nums focus:border-emerald-600 focus:outline-none"
              />
            </label>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="min-h-11 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition"
            >
              {t.done}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
