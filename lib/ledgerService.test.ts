import { describe, expect, it } from "vitest";
import { useIsolatedTestDb } from "@/test/helpers/testDb";
import { getDb } from "./db";
import {
  approveBillWithSeal,
  buildMorningBriefing,
  checkNudgeCooldown,
  computeNextRetryIso,
  createBillInLedger,
  disputeBillInLedger,
  findOrCreateCustomer,
  getBusinessProfileFromLedger,
  getBillRowById,
  getPilotMetrics,
  LedgerConflictError,
  LedgerNotFoundError,
  listCustomers,
  listWhatsAppMessages,
  logPilotEvent,
  logWhatsAppMessage,
  MAX_OUTBOX_RETRIES,
  recordNudgeInLedger,
  recordPaymentForBill,
  updateBillItemsInLedger,
  updateCustomerPreferredLang,
  updateWhatsAppDeliveryStatus,
  upsertBusinessProfileInLedger,
  withImmediateTransaction,
} from "./ledgerService";
import { upsertRateMemory } from "./rateMemory";
import type { BillItem } from "./types";

const SAMPLE_ITEMS: BillItem[] = [
  {
    id: "it_1",
    name: "Asian Paints Royale",
    qty: 2,
    unit: "bucket",
    rate: 3200,
    subtotal: 6400,
    needsReview: false,
    rateSource: "spoken",
  },
];

describe("Core Ledger Service & Transaction Invariants (lib/ledgerService.ts)", () => {
  useIsolatedTestDb({ prefix: "bolibill-ledger-" });

  it("rolls back all writes on error inside withImmediateTransaction and supports re-entrant nesting", () => {
    const db = getDb();

    expect(() =>
      withImmediateTransaction(db, () => {
        findOrCreateCustomer("Rollback Customer", "9876500001", "hi", db);
        throw new Error("Simulated mid-transaction crash");
      })
    ).toThrow("Simulated mid-transaction crash");

    expect(listCustomers(db).some((c) => c.name === "Rollback Customer")).toBe(
      false
    );

    // Nested transaction should join the outer transaction without error
    const committed = withImmediateTransaction(db, () => {
      const cust = findOrCreateCustomer("Nested Customer", "9876500002", "mr", db);
      return withImmediateTransaction(db, () => cust.id);
    });
    expect(listCustomers(db).some((c) => c.id === committed)).toBe(true);
  });

  it("constructs typed LedgerNotFoundError (404) and LedgerConflictError (409) cleanly", () => {
    const notFound = new LedgerNotFoundError("Bill missing", { billId: "b_404" });
    expect(notFound).toBeInstanceOf(Error);
    expect(notFound.name).toBe("LedgerNotFoundError");
    expect(notFound.statusCode).toBe(404);
    expect(notFound.code).toBe("NOT_FOUND");
    expect(notFound.meta).toEqual({ billId: "b_404" });

    const conflict = new LedgerConflictError("OVERPAYMENT_REJECTED", "Too much", {
      balanceDuePaise: 5000,
    });
    expect(conflict).toBeInstanceOf(Error);
    expect(conflict.name).toBe("LedgerConflictError");
    expect(conflict.statusCode).toBe(409);
    expect(conflict.code).toBe("OVERPAYMENT_REJECTED");
    expect(conflict.meta).toEqual({ balanceDuePaise: 5000 });
  });

  it("guards createBillInLedger against overwriting SUPERSEDED/VOIDED/INTEGRITY_FAILED bills and preserves paid_paise", () => {
    const db = getDb();
    const v1 = createBillInLedger(
      {
        id: "bill_guard_v1",
        customerName: "Ramesh Guard",
        docType: "Estimate",
        items: SAMPLE_ITEMS,
        advancePct: 25,
      },
      db
    );

    recordPaymentForBill(
      v1.id,
      { amountPaise: 200000, mode: "UPI", reference: "UTR_GUARD_1" },
      db
    );

    // Re-saving active v1 preserves createdAt and existing paidPaise (no INSERT OR REPLACE wipe)
    const updatedActive = createBillInLedger(
      {
        id: v1.id,
        customerName: "Ramesh Guard",
        docType: "Estimate",
        items: SAMPLE_ITEMS,
        paidPaise: 0,
      },
      db
    );
    expect(updatedActive.createdAt).toBe(v1.createdAt);
    expect(updatedActive.paidPaise).toBe(200000);
    expect(updatedActive.status).toBe("PARTIAL");

    // Issue v2 superseding v1
    const v2 = createBillInLedger(
      {
        id: "bill_guard_v2",
        customerName: "Ramesh Guard",
        docType: "Estimate",
        parentBillId: v1.id,
        items: [
          ...SAMPLE_ITEMS,
          {
            id: "it_2",
            name: "Birla Putty",
            qty: 2,
            unit: "bag",
            rate: 950,
            subtotal: 1900,
            needsReview: false,
            rateSource: "spoken",
          },
        ],
      },
      db
    );
    expect(v2.paidPaise).toBe(200000);

    // Attempting to overwrite SUPERSEDED v1 throws BILL_STATE_CONFLICT with supersededByBillId
    let caughtOverwrite: unknown;
    try {
      createBillInLedger(
        { id: v1.id, customerName: "Ramesh Guard", items: SAMPLE_ITEMS },
        db
      );
    } catch (err) {
      caughtOverwrite = err;
    }
    expect(caughtOverwrite).toBeInstanceOf(LedgerConflictError);
    expect((caughtOverwrite as LedgerConflictError).code).toBe("BILL_STATE_CONFLICT");
    expect((caughtOverwrite as LedgerConflictError).meta?.supersededByBillId).toBe(
      v2.id
    );

    // Attempting to spawn a new child from SUPERSEDED v1 throws INVALID_PARENT_STATE
    expect(() =>
      createBillInLedger(
        {
          customerName: "Ramesh Guard",
          parentBillId: v1.id,
          items: SAMPLE_ITEMS,
        },
        db
      )
    ).toThrow(LedgerConflictError);

    // Re-saving existing child v2 (whose parent is superseded BY v2) succeeds cleanly
    const resavedV2 = createBillInLedger(
      {
        id: v2.id,
        customerName: "Ramesh Guard",
        parentBillId: v1.id,
        items: v2.items,
      },
      db
    );
    expect(resavedV2.id).toBe(v2.id);
    expect(resavedV2.paidPaise).toBe(200000);

    // VOIDED and INTEGRITY_FAILED bills are also protected from overwrite
    db.prepare("UPDATE bills SET status = 'VOIDED' WHERE id = ?").run(v2.id);
    expect(() =>
      createBillInLedger(
        { id: v2.id, customerName: "Ramesh Guard", items: SAMPLE_ITEMS },
        db
      )
    ).toThrow(LedgerConflictError);

    db.prepare("UPDATE bills SET status = 'INTEGRITY_FAILED' WHERE id = ?").run(
      v2.id
    );
    expect(() =>
      createBillInLedger(
        { id: v2.id, customerName: "Ramesh Guard", items: SAMPLE_ITEMS },
        db
      )
    ).toThrow(LedgerConflictError);
  });

  it("preserves persisted advancePct and gstEnabled in updateBillItemsInLedger without rounding drift", () => {
    const db = getDb();
    const created = createBillInLedger(
      {
        customerName: "Kulkarni Contractor",
        docType: "Estimate",
        items: [
          {
            id: "i1",
            name: "Custom Primer",
            qty: 1,
            unit: "bucket",
            rate: 333,
            subtotal: 333,
            needsReview: false,
            rateSource: "spoken",
          },
        ],
        gstEnabled: true,
        advancePct: 33,
      },
      db
    );
    expect(created.advancePct).toBe(33);
    expect(created.gstEnabled).toBe(true);

    // Updating items without specifying advancePct or gstEnabled keeps exact persisted 33% and gstEnabled=true
    const updated = updateBillItemsInLedger(
      created.id,
      {
        items: [
          {
            id: "i1",
            name: "Custom Primer",
            qty: 10,
            unit: "bucket",
            rate: 1000,
            subtotal: 10000,
            needsReview: false,
            rateSource: "spoken",
          },
        ],
      },
      db
    );
    expect(updated).not.toBeNull();
    expect(updated?.gstEnabled).toBe(true);
    expect(updated?.advancePct).toBe(33);
    // 10000 + 18% GST = 11800 -> 1180000 paise -> 33% = 389400 paise
    expect(updated?.grandTotalPaise).toBe(1180000);
    expect(updated?.advancePaise).toBe(389400);

    // Unknown bill returns null
    expect(
      updateBillItemsInLedger("bill_missing", { items: SAMPLE_ITEMS }, db)
    ).toBeNull();
  });

  it("enforces PAYMENT_REFERENCE_CONFLICT, non-positive payment guard, and approval/dispute state rules", () => {
    const db = getDb();
    const b1 = createBillInLedger(
      { customerName: "Customer A", items: SAMPLE_ITEMS },
      db
    );
    const b2 = createBillInLedger(
      { customerName: "Customer B", items: SAMPLE_ITEMS },
      db
    );

    recordPaymentForBill(
      b1.id,
      { amountPaise: 100000, mode: "UPI", reference: "UTR_SHARED_001" },
      db
    );

    // Reusing UTR on a different bill throws PAYMENT_REFERENCE_CONFLICT
    let refErr: unknown;
    try {
      recordPaymentForBill(
        b2.id,
        { amountPaise: 100000, mode: "UPI", reference: "UTR_SHARED_001" },
        db
      );
    } catch (err) {
      refErr = err;
    }
    expect(refErr).toBeInstanceOf(LedgerConflictError);
    expect((refErr as LedgerConflictError).code).toBe("PAYMENT_REFERENCE_CONFLICT");

    // Non-positive payment throws Error
    expect(() =>
      recordPaymentForBill(b2.id, { amountPaise: 0, mode: "Cash" }, db)
    ).toThrow("Payment amount must be positive");

    // Unknown bill returns null
    expect(
      recordPaymentForBill("bill_does_not_exist", { amountPaise: 100 }, db)
    ).toBeNull();

    // Approving PARTIAL bill preserves PARTIAL status while stamping approvedAt/approvedBy
    const partialApproval = approveBillWithSeal(b1.id, "Customer A", db);
    expect(partialApproval?.integrityValid).toBe(true);
    expect(partialApproval?.bill.status).toBe("PARTIAL");
    expect(partialApproval?.bill.approvedBy).toBe("Customer A");

    // Settle b1 fully -> PAID; disputing a PAID bill throws BILL_STATE_CONFLICT
    recordPaymentForBill(
      b1.id,
      { amountPaise: 540000, mode: "UPI", reference: "UTR_FINAL_001" },
      db
    );
    expect(getBillRowById(b1.id, db)?.status).toBe("PAID");
    expect(() => disputeBillInLedger(b1.id, "Too late", db)).toThrow(
      LedgerConflictError
    );
  });

  it("executes upsertRateMemory atomically via ON CONFLICT and tracks price changes accurately", () => {
    const db = getDb();

    const first = upsertRateMemory("Berger Silk Glamor", "bucket", 3100, db);
    expect(first.rateChangedFrom).toBeUndefined();
    expect(first.record.ratePaise).toBe(310000);
    expect(first.record.prevRatePaise).toBeNull();
    expect(first.record.usageCount).toBe(1);

    // Same rate -> increments usage_count, does NOT set rateChangedFrom or prevRatePaise
    const same = upsertRateMemory("Berger Silk Glamor", "bucket", 3100, db);
    expect(same.rateChangedFrom).toBeUndefined();
    expect(same.record.prevRatePaise).toBeNull();
    expect(same.record.usageCount).toBe(2);

    // Changed rate -> records prevRatePaise and returns rateChangedFrom
    const raised = upsertRateMemory("Berger Silk Glamor", "bucket", 3450, db);
    expect(raised.rateChangedFrom).toBe(3100);
    expect(raised.record.ratePaise).toBe(345000);
    expect(raised.record.prevRatePaise).toBe(310000);
    expect(raised.record.usageCount).toBe(3);

    // Re-upserting unchanged new rate preserves prevRatePaise = 310000
    const repeatRaised = upsertRateMemory("Berger Silk Glamor", "bucket", 3450, db);
    expect(repeatRaised.rateChangedFrom).toBeUndefined();
    expect(repeatRaised.record.prevRatePaise).toBe(310000);
    expect(repeatRaised.record.usageCount).toBe(4);
  });

  it("deduplicates WhatsApp messages by wamid, clamps invalid list limits, and schedules retries", () => {
    const db = getDb();

    const first = logWhatsAppMessage(
      {
        wamid: "  wamid_race_1  ",
        direction: "inbound",
        phone: "919876543210",
        payload: { text: "hello" },
      },
      db
    );
    expect(first.duplicate).toBe(false);
    expect(first.record.wamid).toBe("wamid_race_1");

    const dup = logWhatsAppMessage(
      {
        wamid: "wamid_race_1",
        direction: "inbound",
        phone: "919876543210",
        payload: { text: "duplicate payload" },
      },
      db
    );
    expect(dup.duplicate).toBe(true);
    expect(dup.record.id).toBe(first.record.id);
    expect(dup.record.payload.text).toBe("hello");

    // Messages without wamid are not deduplicated
    const m2 = logWhatsAppMessage(
      { direction: "outbound", payload: { text: "reply 1" } },
      db
    );
    const m3 = logWhatsAppMessage(
      { direction: "outbound", payload: { text: "reply 2" } },
      db
    );
    expect(m2.record.id).not.toBe(m3.record.id);

    // Delivery status update & exponential retry bounds
    const nextRetry = computeNextRetryIso(1);
    expect(nextRetry).not.toBeNull();
    expect(computeNextRetryIso(MAX_OUTBOX_RETRIES)).toBeNull();

    updateWhatsAppDeliveryStatus(m2.record.id, "failed", 1, nextRetry, db);
    const updatedList = listWhatsAppMessages(50, db);
    const updatedM2 = updatedList.find((m) => m.id === m2.record.id);
    expect(updatedM2?.deliveryStatus).toBe("failed");
    expect(updatedM2?.retryCount).toBe(1);
    expect(updatedM2?.nextRetryAt).toBe(nextRetry);

    // Invalid/NaN/out-of-range limits must never throw or break SQLite LIMIT ?
    expect(listWhatsAppMessages(Number.NaN, db).length).toBe(3);
    expect(listWhatsAppMessages(Number.POSITIVE_INFINITY, db).length).toBe(3);
    expect(listWhatsAppMessages(0, db).length).toBe(1);
    expect(listWhatsAppMessages(-10, db).length).toBe(1);
    expect(listWhatsAppMessages(999, db).length).toBe(3);

    // Nudge cooldown only activates on deliveryStatus === "sent"
    const bill = createBillInLedger(
      { customerName: "Nudge Target", items: SAMPLE_ITEMS },
      db
    );
    recordNudgeInLedger(
      {
        billId: bill.id,
        customerId: bill.customerId,
        tone: "gentle",
        targetLang: "hi",
        deliveryStatus: "failed",
      },
      db
    );
    expect(checkNudgeCooldown(bill.id, "gentle", 60_000, db).cooldownActive).toBe(
      false
    );
    recordNudgeInLedger(
      {
        billId: bill.id,
        customerId: bill.customerId,
        tone: "gentle",
        targetLang: "hi",
        deliveryStatus: "sent",
      },
      db
    );
    const cd = checkNudgeCooldown(bill.id, "gentle", 60_000, db);
    expect(cd.cooldownActive).toBe(true);
    expect(cd.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("preserves billId/customerId in getPilotMetrics and builds 5-language morning briefings", () => {
    const db = getDb();
    const b1 = createBillInLedger(
      { customerName: "Deshmukh", items: SAMPLE_ITEMS },
      db
    );
    const b2 = createBillInLedger(
      {
        customerName: "Patel",
        items: [
          {
            id: "p1",
            name: "Finolex Wire",
            qty: 10,
            unit: "coil",
            rate: 1850,
            subtotal: 18500,
            needsReview: false,
            rateSource: "spoken",
          },
        ],
      },
      db
    );

    logPilotEvent(
      {
        eventType: "bill_created",
        timeToBillMs: 10000,
        language: "mr",
        billId: b1.id,
        customerId: b1.customerId,
      },
      db
    );
    logPilotEvent(
      {
        eventType: "speak_fix",
        timeToBillMs: 20000,
        language: "hi",
        speakFixCount: 1,
        billId: b2.id,
        customerId: b2.customerId,
      },
      db
    );

    const metrics = getPilotMetrics(db);
    expect(metrics.totalBills).toBe(2);
    expect(metrics.medianTimeToBillMs).toBe(15000);
    expect(metrics.speakFixRatePct).toBe(50);
    expect(metrics.languageBreakdown).toEqual({ mr: 1, hi: 1 });
    expect(
      metrics.events.some(
        (e) => e.billId === b1.id && e.customerId === b1.customerId
      )
    ).toBe(true);
    expect(
      metrics.events.some(
        (e) => e.billId === b2.id && e.customerId === b2.customerId
      )
    ).toBe(true);

    // Top overdue sorts Patel (18,500) ahead of Deshmukh (6,400)
    const enBrief = buildMorningBriefing("en", db);
    expect(enBrief.totalPendingPaise).toBe(2490000);
    expect(enBrief.topOverdueCustomers[0]?.customerName).toBe("Patel");
    expect(enBrief.topOverdueCustomers[1]?.customerName).toBe("Deshmukh");
    expect(enBrief.script).toContain("Patel");
    expect(buildMorningBriefing("hi", db).script).toContain("Namaste");
    expect(buildMorningBriefing("mr", db).script).toContain("Namaskar");
    expect(buildMorningBriefing("kn", db).script).toContain("ನಮಸ್ಕಾರ");
    expect(buildMorningBriefing("ta", db).script).toContain("வணக்கம்");
  });

  it("handles customer phone normalization, preferred language updates, and partial business profile upserts", () => {
    const db = getDb();

    const c1 = findOrCreateCustomer("Suresh Painter", "+91 98765-43210", "mr", db);
    const c2 = findOrCreateCustomer("Mahesh Plumber", "09876543210", "kn", db);
    // Distinct named customers sharing the same phone must NOT collapse
    expect(c1.id).not.toBe(c2.id);
    expect(c1.phoneNormalized).toBe("9876543210");
    expect(c2.phoneNormalized).toBe("9876543210");

    const updatedLang = updateCustomerPreferredLang(c1.id, "ta-IN", db);
    expect(updatedLang?.preferredLang).toBe("ta");
    expect(updatedLang?.preferredLangExplicit).toBe(true);
    expect(updateCustomerPreferredLang("missing-id", "en", db)).toBeNull();

    // Partial profile upsert preserves previous shopName/upiVpa
    upsertBusinessProfileInLedger(
      { shopName: "Shree Ganesh Hardware", upiVpa: "ganesh@upi", defaultLang: "mr" },
      db
    );
    const partial = upsertBusinessProfileInLedger(
      { gstin: "27AABCU9603R1ZM" },
      db
    );
    expect(partial.shopName).toBe("Shree Ganesh Hardware");
    expect(partial.upiVpa).toBe("ganesh@upi");
    expect(partial.defaultLang).toBe("mr");
    expect(partial.gstin).toBe("27AABCU9603R1ZM");
    expect(getBusinessProfileFromLedger(db).shopName).toBe(
      "Shree Ganesh Hardware"
    );
  });
});
