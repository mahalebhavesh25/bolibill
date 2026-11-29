"use client";

import type { Bill, BusinessProfile } from "./types";
import { parseVoiceBill } from "./voiceParser";

const BILLS_KEY = "bolibill_bills_v1";
const PROFILE_KEY = "bolibill_profile_v1";

export const DEFAULT_PROFILE: BusinessProfile = {
  businessName: "Mahale Merchants",
  upiId: "mahalemerchants@upi",
  phone: "+91 98200 12345",
  city: "Pune",
};

export function loadProfile(): BusinessProfile {
  if (typeof window === "undefined") return DEFAULT_PROFILE;
  try {
    const raw = window.localStorage.getItem(PROFILE_KEY);
    if (!raw) return DEFAULT_PROFILE;
    const parsed = JSON.parse(raw) as Partial<BusinessProfile>;

    let businessName = parsed.businessName?.trim() || DEFAULT_PROFILE.businessName;
    let upiId = parsed.upiId?.trim() || DEFAULT_PROFILE.upiId;
    let migrated = false;

    if (businessName === "Sharma Paint & Hardware") {
      businessName = DEFAULT_PROFILE.businessName;
      migrated = true;
    }
    if (upiId === "sharmapaints@upi") {
      upiId = DEFAULT_PROFILE.upiId;
      migrated = true;
    }

    const profile: BusinessProfile = {
      businessName,
      upiId,
      phone: parsed.phone?.trim() || DEFAULT_PROFILE.phone,
      city: parsed.city?.trim() || DEFAULT_PROFILE.city,
    };

    if (migrated) {
      saveProfile(profile);
    }

    return profile;
  } catch {
    return DEFAULT_PROFILE;
  }
}

export function saveProfile(profile: BusinessProfile): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // ignore storage quota errors
  }
}

export function loadBills(): Bill[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(BILLS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Bill[]) : [];
  } catch {
    return [];
  }
}

export function saveBills(bills: Bill[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(BILLS_KEY, JSON.stringify(bills));
  } catch {
    // ignore storage quota errors
  }
}

export function seedInitialBillsIfEmpty(): Bill[] {
  const existing = loadBills();
  if (existing.length > 0) return existing;

  const seeded = parseVoiceBill(
    "Vikram Contractor ka bill banao: Birla Opus Primer 3 bucket 1,450 each, Putty 5 bag 650 each, Roller aur brush 850"
  ).bill;
  seeded.id = "seed_vikram_bill";
  seeded.billNumber = "BB-1042";
  seeded.status = "Pending";
  seeded.createdAt = new Date(Date.now() - 4 * 24 * 60 * 60 * 1000).toISOString();

  const initial = [seeded];
  saveBills(initial);
  return initial;
}

export function upsertBill(bill: Bill): Bill[] {
  const bills = loadBills();
  const idx = bills.findIndex((b) => b.id === bill.id);
  const next =
    idx >= 0
      ? bills.map((b, i) => (i === idx ? bill : b))
      : [bill, ...bills];
  saveBills(next);
  return next;
}
