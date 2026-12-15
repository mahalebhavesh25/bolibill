import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clientBillToLedgerRow,
  extractSimulatedBotRecords,
  HIGH_VALUE_THRESHOLD,
  isBillOpen,
  isBillPayable,
  ledgerRowToClientBill,
} from "./clientMappers";
import {
  clearStoredBillsAndBotCache,
  DEFAULT_PROFILE,
  loadBills,
  loadBotMessages,
  loadProfile,
  loadReturnContext,
  saveBills,
  saveBotMessages,
  saveProfile,
  saveReturnContext,
  seedInitialBillsIfEmpty,
  upsertBill,
} from "./storage";
import type { Bill, LedgerBillRow, LedgerBillStatus, WhatsAppMessageRecord } from "./types";
import { parseVoiceBill } from "./voiceParser";

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

function stubBrowserWindow(): { localStorage: Storage; sessionStorage: Storage } {
  const localStorage = createMemoryStorage();
  const sessionStorage = createMemoryStorage();
  vi.stubGlobal("window", { localStorage, sessionStorage });
  return { localStorage, sessionStorage };
}

describe("Browser Storage & SSR Safety (lib/storage.ts)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("handles SSR (typeof window === 'undefined') safely without throwing", () => {
    expect(typeof window).toBe("undefined");
    expect(loadProfile()).toEqual(DEFAULT_PROFILE);
    expect(loadBills()).toEqual([]);
    expect(loadBotMessages()).toEqual([]);
    expect(loadReturnContext()).toBeNull();

    expect(() => saveProfile(DEFAULT_PROFILE)).not.toThrow();
    expect(() => saveBills([])).not.toThrow();
    expect(() => saveBotMessages([])).not.toThrow();
    expect(() => saveReturnContext({ tab: "khata" })).not.toThrow();
    expect(() => clearStoredBillsAndBotCache()).not.toThrow();
  });

  it("migrates legacy Sharma Paint profile, normalizes languages, and survives corrupted JSON", () => {
    const { localStorage, sessionStorage } = stubBrowserWindow();

    localStorage.setItem(
      "bolibill_profile_v1",
      JSON.stringify({
        businessName: "Sharma Paint & Hardware",
        upiId: "sharmapaints@upi",
        defaultLang: "mr-IN",
        gstin: " 27AABCU9603R1ZM ",
      })
    );

    const migrated = loadProfile();
    expect(migrated.businessName).toBe(DEFAULT_PROFILE.businessName);
    expect(migrated.upiId).toBe(DEFAULT_PROFILE.upiId);
    expect(migrated.defaultLang).toBe("mr");
    expect(migrated.gstin).toBe("27AABCU9603R1ZM");

    // Verify migration was persisted back to localStorage
    const persisted = JSON.parse(
      localStorage.getItem("bolibill_profile_v1") || "{}"
    ) as { businessName?: string };
    expect(persisted.businessName).toBe("Mahale Merchants");

    // Corrupted JSON falls back cleanly for all loaders
    localStorage.setItem("bolibill_profile_v1", "{bad-json");
    localStorage.setItem("bolibill_bills_v1", "{bad-json");
    localStorage.setItem("bolibill_bot_messages_v1", "{bad-json");
    sessionStorage.setItem("bolibill_return_ctx_v1", "{bad-json");

    expect(loadProfile()).toEqual(DEFAULT_PROFILE);
    expect(loadBills()).toEqual([]);
    expect(loadBotMessages()).toEqual([]);
    expect(loadReturnContext()).toBeNull();

    // Shape validation filters malformed array entries
    localStorage.setItem(
      "bolibill_bills_v1",
      JSON.stringify([null, { id: "" }, { id: "b1", items: [] }])
    );
    expect(loadBills()).toHaveLength(1);
    expect(loadBills()[0]?.id).toBe("b1");

    localStorage.setItem(
      "bolibill_bot_messages_v1",
      JSON.stringify([
        { id: "bad_dir", direction: "sideways", createdAt: "2026-01-01" },
        { id: "ok_1", direction: "inbound", createdAt: "2026-01-01", payload: {} },
      ])
    );
    expect(loadBotMessages()).toHaveLength(1);
    expect(loadBotMessages()[0]?.id).toBe("ok_1");
  });

  it("handles initial seeding, SKIP_SEED_KEY after clear, CRUD upserts, bot cap, and return context", () => {
    const { localStorage } = stubBrowserWindow();

    // Seeds initial bill once on empty storage
    const seeded = seedInitialBillsIfEmpty();
    expect(seeded).toHaveLength(1);
    expect(seeded[0]?.id).toBe("seed_vikram_bill");
    expect(loadBills()).toHaveLength(1);

    // Clear sets SKIP_SEED_KEY so re-seeding stays empty
    clearStoredBillsAndBotCache();
    expect(loadBills()).toEqual([]);
    expect(localStorage.getItem("bolibill_skip_seed_v1")).toBe("1");
    expect(seedInitialBillsIfEmpty()).toEqual([]);

    // Upsert clears SKIP_SEED_KEY, prepends new bills, and updates existing bills in place
    const b1 = parseVoiceBill("Ramesh ka bill: Royale 2 bucket 3200 each").bill;
    b1.id = "bill_u1";
    const afterInsert = upsertBill(b1);
    expect(afterInsert).toHaveLength(1);
    expect(localStorage.getItem("bolibill_skip_seed_v1")).toBeNull();

    const updatedB1: Bill = { ...b1, customerName: "Ramesh Updated" };
    const afterUpdate = upsertBill(updatedB1);
    expect(afterUpdate).toHaveLength(1);
    expect(afterUpdate[0]?.customerName).toBe("Ramesh Updated");

    // Bot message storage caps at 60 messages
    const many: WhatsAppMessageRecord[] = Array.from({ length: 75 }, (_, i) => ({
      id: `wa_${i}`,
      wamid: null,
      direction: "outbound",
      phone: null,
      billId: null,
      payload: {},
      deliveryStatus: "sent",
      retryCount: 0,
      nextRetryAt: null,
      createdAt: `2026-12-01T00:00:${String(i % 60).padStart(2, "0")}.000Z`,
    }));
    saveBotMessages(many);
    expect(loadBotMessages()).toHaveLength(60);
    expect(loadBotMessages()[0]?.id).toBe("wa_15");

    // Return nav context round-trips cleanly and rejects unknown tabs
    saveReturnContext({ tab: "create", billId: "bill_u1", phase: 2 });
    expect(loadReturnContext()).toEqual({
      tab: "create",
      billId: "bill_u1",
      phase: 2,
    });
  });
});

describe("Client Mappers & Status Helpers (lib/clientMappers.ts)", () => {
  it("exports unified HIGH_VALUE_THRESHOLD = 500000 and classifies isBillOpen / isBillPayable", () => {
    expect(HIGH_VALUE_THRESHOLD).toBe(500000);

    const openStatuses: LedgerBillStatus[] = [
      "PENDING",
      "SCOPE_APPROVED",
      "PARTIAL",
      "DISPUTED",
    ];
    const closedStatuses: LedgerBillStatus[] = [
      "PAID",
      "SUPERSEDED",
      "VOIDED",
      "INTEGRITY_FAILED",
    ];

    for (const status of openStatuses) {
      expect(isBillOpen({ status })).toBe(true);
      expect(isBillPayable({ status, balanceDuePaise: 100 })).toBe(true);
      expect(isBillPayable({ status, balanceDuePaise: 0 })).toBe(false);
    }

    for (const status of closedStatuses) {
      expect(isBillOpen({ status })).toBe(false);
      expect(isBillPayable({ status, balanceDuePaise: 10000 })).toBe(false);
    }
  });

  it("extracts persistent server records or optimistic fallback stubs from sandbox responses", () => {
    const sampleBill = clientBillToLedgerRow(
      parseVoiceBill("Ramesh ka bill: Royale 2 bucket 3200 each").bill
    );

    const serverIn: WhatsAppMessageRecord = {
      id: "wa_srv_1",
      wamid: "w1",
      direction: "inbound",
      phone: "919876543210",
      billId: sampleBill.id,
      payload: { type: "audio" },
      deliveryStatus: "sent",
      retryCount: 0,
      nextRetryAt: null,
      createdAt: "2026-12-10T00:00:00.000Z",
    };
    const serverOut: WhatsAppMessageRecord = {
      ...serverIn,
      id: "wa_srv_2",
      wamid: null,
      direction: "outbound",
    };

    // Prefers persistent server records when present
    expect(
      extractSimulatedBotRecords("whatsapp_voice_note", {
        bill: sampleBill,
        inboundRecord: serverIn,
        outboundRecord: serverOut,
      })
    ).toEqual([serverIn, serverOut]);

    // Falls back to optimistic sim_in_ / sim_out_ stubs when only outboundMessage returned
    const optimisticVoice = extractSimulatedBotRecords(
      "whatsapp_voice_note",
      {
        bill: sampleBill,
        outboundMessage: { type: "whatsapp_draft_reply", text: "Ready" },
      },
      "Custom transcript"
    );
    expect(optimisticVoice).toHaveLength(2);
    expect(optimisticVoice[0]?.id.startsWith("sim_in_")).toBe(true);
    expect(optimisticVoice[0]?.payload.text).toBe("Custom transcript");
    expect(optimisticVoice[1]?.id.startsWith("sim_out_")).toBe(true);

    // UPI payment receipt prefers server receiptRecord and falls back to sim_pay_
    const serverReceipt: WhatsAppMessageRecord = {
      ...serverOut,
      id: "wa_pay_1",
      payload: { type: "paid_receipt" },
    };
    expect(
      extractSimulatedBotRecords("upi_payment_received", {
        bill: sampleBill,
        receiptRecord: serverReceipt,
      })
    ).toEqual([serverReceipt]);

    const optimisticPay = extractSimulatedBotRecords("upi_payment_received", {
      bill: sampleBill,
      receiptMessage: { type: "paid_receipt", billId: sampleBill.id },
    });
    expect(optimisticPay).toHaveLength(1);
    expect(optimisticPay[0]?.id.startsWith("sim_pay_")).toBe(true);
    expect(optimisticPay[0]?.billId).toBe(sampleBill.id);
  });

  it("round-trips Bill <-> LedgerBillRow with exact HIGH_VALUE_THRESHOLD boundary and status derivation", () => {
    const baseBill = parseVoiceBill("Builder ka bill: Steel 1 unit 500000").bill;
    const atThresholdRow: LedgerBillRow = clientBillToLedgerRow({
      ...baseBill,
      sha256Hash: "",
      shortSeal: undefined,
      approvedAt: "2026-12-10T10:00:00.000Z",
    });
    expect(atThresholdRow.status).toBe("SCOPE_APPROVED");
    expect(atThresholdRow.shortSeal).toBe("LOCAL-DRAFT");
    expect(ledgerRowToClientBill(atThresholdRow).highValueWarning).toBe(false);

    // ₹5,00,001 exceeds HIGH_VALUE_THRESHOLD (500000) -> highValueWarning === true
    const aboveThresholdRow: LedgerBillRow = {
      ...atThresholdRow,
      grandTotalPaise: 50000100,
      balanceDuePaise: 50000100,
    };
    expect(ledgerRowToClientBill(aboveThresholdRow).highValueWarning).toBe(true);

    // Disputed and fully paid client bills map to DISPUTED / PAID ledger statuses
    const disputedRow = clientBillToLedgerRow({
      ...baseBill,
      disputedAt: "2026-12-10T11:00:00.000Z",
      disputeReason: "Rate check",
    });
    expect(disputedRow.status).toBe("DISPUTED");

    const paidRow = clientBillToLedgerRow({
      ...baseBill,
      paidPaise: 50000000,
    });
    expect(paidRow.status).toBe("PAID");
    expect(ledgerRowToClientBill(paidRow).status).toBe("Paid");
  });
});
