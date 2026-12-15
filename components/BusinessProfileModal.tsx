"use client";

import React, { useState, useEffect, useId } from "react";
import { Check } from "lucide-react";
import { getUiStrings, OWNER_LANGUAGE_OPTIONS } from "@/lib/i18n";
import type { BusinessProfile, TargetLanguage } from "@/lib/types";
import BottomSheet from "@/components/ui/BottomSheet";

interface BusinessProfileModalProps {
  isOpen: boolean;
  profile: BusinessProfile;
  onClose: () => void;
  onSave: (updated: BusinessProfile) => void;
}

const UPI_VPA_PATTERN = /^[a-zA-Z0-9._-]{2,}@[a-zA-Z0-9.-]{2,}$/;
const GSTIN_PATTERN = /^[0-9A-Z]{15}$/;

export default function BusinessProfileModal({
  isOpen,
  profile,
  onClose,
  onSave,
}: BusinessProfileModalProps) {
  const [form, setForm] = useState<BusinessProfile>(profile);
  const [upiError, setUpiError] = useState<string | null>(null);
  const [gstinError, setGstinError] = useState<string | null>(null);

  const shopId = useId();
  const langId = useId();
  const upiId = useId();
  const upiErrId = useId();
  const phoneId = useId();
  const cityId = useId();
  const gstinId = useId();
  const gstinErrId = useId();

  const t = getUiStrings(form.defaultLang || profile.defaultLang || "en");

  useEffect(() => {
    setForm(profile);
    setUpiError(null);
    setGstinError(null);
  }, [profile, isOpen]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedUpi = form.upiId.trim();
    const cleanedGstin = form.gstin?.trim().toUpperCase() || "";

    let hasError = false;
    if (!UPI_VPA_PATTERN.test(cleanedUpi)) {
      setUpiError(t.upiInvalidHint);
      hasError = true;
    } else {
      setUpiError(null);
    }

    if (cleanedGstin && !GSTIN_PATTERN.test(cleanedGstin)) {
      setGstinError(t.gstinInvalidHint);
      hasError = true;
    } else {
      setGstinError(null);
    }

    if (hasError) return;

    onSave({
      businessName: form.businessName.trim() || "Mahale Merchants",
      upiId: cleanedUpi || "mahalemerchants@upi",
      phone: form.phone?.trim() || "",
      city: form.city?.trim() || "",
      gstin: cleanedGstin,
      defaultLang: form.defaultLang || "en",
    });
    onClose();
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      closeLabel={t.closeSheetLabel}
      title={`🏢 ${t.profileTitle}`}
      subtitle={t.profileSubtitle}
    >
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div>
          <label
            htmlFor={shopId}
            className="block text-xs font-bold text-slate-800 mb-1"
          >
            {t.shopNameLabel}
          </label>
          <input
            id={shopId}
            type="text"
            autoComplete="organization"
            value={form.businessName}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, businessName: e.target.value }))
            }
            placeholder="Mahale Merchants"
            className="min-h-12 w-full rounded-xl border border-slate-300 px-3.5 text-sm font-semibold text-slate-900 placeholder:text-slate-500 focus:border-emerald-600 focus:outline-none"
            required
          />
        </div>

        <div>
          <label
            htmlFor={langId}
            className="block text-xs font-bold text-slate-800 mb-1"
          >
            {t.ownerLangFieldLabel}
          </label>
          <select
            id={langId}
            value={form.defaultLang || "en"}
            onChange={(e) =>
              setForm((prev) => ({
                ...prev,
                defaultLang: e.target.value as TargetLanguage,
              }))
            }
            className="min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-bold text-slate-900 focus:border-emerald-600 focus:outline-none"
          >
            {OWNER_LANGUAGE_OPTIONS.map((opt) => (
              <option key={opt.code} value={opt.code}>
                {opt.native} ({opt.english})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor={upiId}
            className="block text-xs font-bold text-slate-800 mb-1"
          >
            {t.upiIdLabel}
          </label>
          <input
            id={upiId}
            type="text"
            inputMode="email"
            autoCapitalize="none"
            autoCorrect="off"
            value={form.upiId}
            aria-invalid={Boolean(upiError)}
            aria-describedby={upiError ? upiErrId : undefined}
            onChange={(e) => {
              setForm((prev) => ({ ...prev, upiId: e.target.value }));
              if (upiError) setUpiError(null);
            }}
            placeholder="mahalemerchants@upi"
            className={`min-h-12 w-full rounded-xl border px-3.5 text-sm font-mono font-semibold text-slate-900 placeholder:text-slate-500 focus:outline-none ${
              upiError
                ? "border-rose-500 bg-rose-50/40 focus:border-rose-600"
                : "border-slate-300 focus:border-emerald-600"
            }`}
            required
          />
          {upiError && (
            <p
              id={upiErrId}
              role="alert"
              className="mt-1 text-[11px] font-bold text-rose-700"
            >
              {upiError}
            </p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label
              htmlFor={phoneId}
              className="block text-xs font-bold text-slate-800 mb-1"
            >
              {t.phoneLabel}
            </label>
            <input
              id={phoneId}
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              value={form.phone || ""}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, phone: e.target.value }))
              }
              placeholder="+91 98200 12345"
              className="min-h-12 w-full rounded-xl border border-slate-300 px-3 text-sm font-medium text-slate-900 placeholder:text-slate-500 focus:border-emerald-600 focus:outline-none"
            />
          </div>
          <div>
            <label
              htmlFor={cityId}
              className="block text-xs font-bold text-slate-800 mb-1"
            >
              {t.cityLabel}
            </label>
            <input
              id={cityId}
              type="text"
              autoComplete="address-level2"
              value={form.city || ""}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, city: e.target.value }))
              }
              placeholder="Pune"
              className="min-h-12 w-full rounded-xl border border-slate-300 px-3 text-sm font-medium text-slate-900 placeholder:text-slate-500 focus:border-emerald-600 focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor={gstinId}
            className="block text-xs font-bold text-slate-800 mb-1"
          >
            {t.gstinLabel}
          </label>
          <input
            id={gstinId}
            type="text"
            maxLength={15}
            autoCapitalize="characters"
            value={form.gstin || ""}
            aria-invalid={Boolean(gstinError)}
            aria-describedby={gstinError ? gstinErrId : undefined}
            onChange={(e) => {
              setForm((prev) => ({
                ...prev,
                gstin: e.target.value.toUpperCase(),
              }));
              if (gstinError) setGstinError(null);
            }}
            placeholder="27AAAAA0000A1Z5"
            className={`min-h-12 w-full rounded-xl border px-3.5 text-sm font-mono font-semibold text-slate-900 uppercase placeholder:text-slate-500 focus:outline-none ${
              gstinError
                ? "border-rose-500 bg-rose-50/40 focus:border-rose-600"
                : "border-slate-300 focus:border-emerald-600"
            }`}
          />
          {gstinError && (
            <p
              id={gstinErrId}
              role="alert"
              className="mt-1 text-[11px] font-bold text-rose-700"
            >
              {gstinError}
            </p>
          )}
        </div>

        <div className="pt-2 flex gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-12 flex-1 rounded-xl border border-slate-300 text-xs font-bold text-slate-800 hover:bg-slate-50 transition"
          >
            {t.cancel}
          </button>
          <button
            type="submit"
            className="min-h-12 flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-xs font-extrabold text-white shadow-sm transition"
          >
            <Check className="h-4 w-4" aria-hidden="true" />
            {t.saveProfileBtn}
          </button>
        </div>
      </form>
    </BottomSheet>
  );
}
