"use client";

import React, { useState, useEffect } from "react";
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

export default function BusinessProfileModal({
  isOpen,
  profile,
  onClose,
  onSave,
}: BusinessProfileModalProps) {
  const [form, setForm] = useState<BusinessProfile>(profile);
  const t = getUiStrings(form.defaultLang || profile.defaultLang || "en");

  useEffect(() => {
    setForm(profile);
  }, [profile, isOpen]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      businessName: form.businessName.trim() || "Mahale Merchants",
      upiId: form.upiId.trim() || "mahalemerchants@upi",
      phone: form.phone?.trim() || "",
      city: form.city?.trim() || "",
      gstin: form.gstin?.trim().toUpperCase() || "",
      defaultLang: form.defaultLang || "en",
    });
    onClose();
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={`🏢 ${t.profileTitle}`}
      subtitle={t.profileSubtitle}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">
            {t.shopNameLabel}
          </label>
          <input
            type="text"
            value={form.businessName}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, businessName: e.target.value }))
            }
            placeholder="Mahale Merchants"
            className="min-h-12 w-full rounded-xl border border-slate-300 px-3.5 text-sm font-semibold text-slate-900 focus:border-emerald-600 focus:outline-none"
            required
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">
            {t.ownerLangFieldLabel}
          </label>
          <select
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
          <label className="block text-xs font-bold text-slate-700 mb-1">
            {t.upiIdLabel}
          </label>
          <input
            type="text"
            value={form.upiId}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, upiId: e.target.value }))
            }
            placeholder="mahalemerchants@upi"
            className="min-h-12 w-full rounded-xl border border-slate-300 px-3.5 text-sm font-mono font-semibold text-slate-900 focus:border-emerald-600 focus:outline-none"
            required
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              {t.phoneLabel}
            </label>
            <input
              type="text"
              value={form.phone || ""}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, phone: e.target.value }))
              }
              placeholder="+91 98200 12345"
              className="min-h-12 w-full rounded-xl border border-slate-300 px-3 text-sm font-medium text-slate-900 focus:border-emerald-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              {t.cityLabel}
            </label>
            <input
              type="text"
              value={form.city || ""}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, city: e.target.value }))
              }
              placeholder="Pune"
              className="min-h-12 w-full rounded-xl border border-slate-300 px-3 text-sm font-medium text-slate-900 focus:border-emerald-600 focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">
            {t.gstinLabel}
          </label>
          <input
            type="text"
            maxLength={15}
            value={form.gstin || ""}
            onChange={(e) =>
              setForm((prev) => ({
                ...prev,
                gstin: e.target.value.toUpperCase(),
              }))
            }
            placeholder="27AAAAA0000A1Z5"
            className="min-h-12 w-full rounded-xl border border-slate-300 px-3.5 text-sm font-mono font-semibold text-slate-900 uppercase focus:border-emerald-600 focus:outline-none"
          />
        </div>

        <div className="pt-2 flex gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-12 flex-1 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            {t.cancel}
          </button>
          <button
            type="submit"
            className="min-h-12 flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-xs font-extrabold text-white shadow-sm"
          >
            <Check className="h-4 w-4" />
            {t.saveProfileBtn}
          </button>
        </div>
      </form>
    </BottomSheet>
  );
}
