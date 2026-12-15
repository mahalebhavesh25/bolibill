"use client";

import type {
  Bill,
  BusinessProfile,
  TargetLanguage,
  WhatsAppMessageRecord,
} from "./types";
import { parseVoiceBill } from "./voiceParser";

const BILLS_KEY = "bolibill_bills_v1";
const PROFILE_KEY = "bolibill_profile_v1";
const BOT_MESSAGES_KEY = "bolibill_bot_messages_v1";
const RETURN_CTX_KEY = "bolibill_return_ctx_v1";
const SKIP_SEED_KEY = "bolibill_skip_seed_v1";

export type ContractorTab = "create" | "khata" | "bot";

export interface ReturnNavContext {
  tab: ContractorTab;
  billId?: string | null;
  phase?: 1 | 2;
}

export const DEFAULT_PROFILE: BusinessProfile = {
  businessName: "Mahale Merchants",
  upiId: "mahalemerchants@upi",
  phone: "+91 98200 12345",
  city: "Pune",
  defaultLang: "en",
};

function isBrowser(): boolean {
  return typeof window !== "undefined";
}

function normalizeProfileLang(raw?: string | null): TargetLanguage {
  const clean = String(raw || "en").trim().toLowerCase();
  if (clean.startsWith("hi")) return "hi";
  if (clean.startsWith("mr")) return "mr";
  if (clean.startsWith("kn")) return "kn";
  if (clean.startsWith("ta")) return "ta";
  return "en";
}

function isValidBillLike(value: unknown): value is Bill {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<Bill>;
  return (
    typeof candidate.id === "string" &&
    candidate.id.length > 0 &&
    Array.isArray(candidate.items)
  );
}

function isValidBotMessageLike(value: unknown): value is WhatsAppMessageRecord {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<WhatsAppMessageRecord>;
  return (
    typeof candidate.id === "string" &&
    candidate.id.length > 0 &&
    (candidate.direction === "inbound" || candidate.direction === "outbound") &&
    typeof candidate.createdAt === "string"
  );
}

export function loadProfile(): BusinessProfile {
  if (!isBrowser()) return DEFAULT_PROFILE;
  try {
    const raw = window.localStorage.getItem(PROFILE_KEY);
    if (!raw) return DEFAULT_PROFILE;
    const parsed = JSON.parse(raw) as Partial<BusinessProfile>;

    let businessName =
      parsed.businessName?.trim() || DEFAULT_PROFILE.businessName;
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
      gstin: parsed.gstin?.trim() || "",
      defaultLang: normalizeProfileLang(parsed.defaultLang),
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
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // ignore storage quota errors
  }
}

export function loadBills(): Bill[] {
  if (!isBrowser()) return [];
  try {
    const raw = window.localStorage.getItem(BILLS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isValidBillLike) : [];
  } catch {
    return [];
  }
}

export function saveBills(bills: Bill[]): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(BILLS_KEY, JSON.stringify(bills));
  } catch {
    // ignore storage quota errors
  }
}

export function seedInitialBillsIfEmpty(): Bill[] {
  const existing = loadBills();
  if (existing.length > 0) return existing;
  if (isBrowser()) {
    try {
      if (window.localStorage.getItem(SKIP_SEED_KEY) === "1") {
        return [];
      }
    } catch {
      // ignore storage access errors
    }
  }

  const seeded = parseVoiceBill(
    "Vikram Contractor ka bill banao: Birla Opus Primer 3 bucket 1,450 each, Putty 5 bag 650 each, Roller aur brush 850"
  ).bill;
  seeded.id = "seed_vikram_bill";
  seeded.billNumber = "BB-1042";
  seeded.status = "Pending";
  seeded.createdAt = new Date(
    Date.now() - 4 * 24 * 60 * 60 * 1000
  ).toISOString();

  const initial = [seeded];
  saveBills(initial);
  return initial;
}

export function upsertBill(bill: Bill): Bill[] {
  if (isBrowser()) {
    try {
      window.localStorage.removeItem(SKIP_SEED_KEY);
    } catch {
      // ignore storage restriction
    }
  }
  const bills = loadBills();
  const idx = bills.findIndex((b) => b.id === bill.id);
  const next =
    idx >= 0
      ? bills.map((b, i) => (i === idx ? bill : b))
      : [bill, ...bills];
  saveBills(next);
  return next;
}

export function clearStoredBillsAndBotCache(): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.removeItem(BILLS_KEY);
    window.localStorage.removeItem(BOT_MESSAGES_KEY);
    window.localStorage.setItem(SKIP_SEED_KEY, "1");
    window.sessionStorage.removeItem(RETURN_CTX_KEY);
  } catch {
    // ignore storage errors
  }
}

function getBotMessageDedupeKey(msg: WhatsAppMessageRecord): string {
  if (msg.wamid) return `wamid:${msg.wamid}`;
  const pType = typeof msg.payload?.type === "string" ? msg.payload.type : "";
  const pRef =
    typeof msg.payload?.reference === "string" ? msg.payload.reference : "";
  const pAction =
    typeof msg.payload?.action === "string" ? msg.payload.action : "";
  if (msg.billId && pType) {
    return `${msg.direction}:${msg.billId}:${pType}:${pRef || pAction}`;
  }
  return `id:${msg.id}`;
}

export function mergeBotMessages(
  existing: WhatsAppMessageRecord[],
  incoming: WhatsAppMessageRecord[]
): WhatsAppMessageRecord[] {
  const byKey = new Map<string, WhatsAppMessageRecord>();
  for (const msg of [...existing, ...incoming]) {
    if (!msg || !msg.id) continue;
    const key = getBotMessageDedupeKey(msg);
    const prev = byKey.get(key);
    // Prefer persistent server record IDs (wa_...) over temporary client sim_... stubs
    if (!prev || (prev.id.startsWith("sim_") && !msg.id.startsWith("sim_"))) {
      byKey.set(key, msg);
    }
  }
  return Array.from(byKey.values())
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .slice(-60);
}

export function loadBotMessages(): WhatsAppMessageRecord[] {
  if (!isBrowser()) return [];
  try {
    const raw = window.localStorage.getItem(BOT_MESSAGES_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isValidBotMessageLike) : [];
  } catch {
    return [];
  }
}

export function saveBotMessages(messages: WhatsAppMessageRecord[]): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(
      BOT_MESSAGES_KEY,
      JSON.stringify(messages.slice(-60))
    );
  } catch {
    // ignore storage quota errors
  }
}

export function normalizeContractorTab(
  raw?: string | null
): ContractorTab | null {
  if (raw === "create" || raw === "khata" || raw === "bot") return raw;
  return null;
}

export function saveReturnContext(ctx: ReturnNavContext): void {
  if (!isBrowser()) return;
  try {
    window.sessionStorage.setItem(RETURN_CTX_KEY, JSON.stringify(ctx));
  } catch {
    // ignore storage restriction
  }
}

export function loadReturnContext(): ReturnNavContext | null {
  if (!isBrowser()) return null;
  try {
    const raw = window.sessionStorage.getItem(RETURN_CTX_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ReturnNavContext>;
    const tab = normalizeContractorTab(parsed.tab);
    if (!tab) return null;
    return {
      tab,
      billId: typeof parsed.billId === "string" ? parsed.billId : null,
      phase: parsed.phase === 2 ? 2 : 1,
    };
  } catch {
    return null;
  }
}

export function buildContractorReturnHref(
  ctx?: ReturnNavContext | null
): string {
  if (!ctx) return "/";
  const params = new URLSearchParams();
  params.set("tab", ctx.tab);
  if (ctx.tab === "create" && ctx.billId) {
    params.set("billId", ctx.billId);
  }
  return `/?${params.toString()}`;
}
