import crypto from "crypto";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { getDb } from "@/lib/db";
import { createBillInLedger } from "@/lib/ledgerService";
import { useIsolatedTestDb } from "@/test/helpers/testDb";
import { POST as payWebhookPost } from "./route";

function signBody(rawBody: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
}

describe("POST /api/payments/webhook — Razorpay & UPI Reconciliation Contract", () => {
  useIsolatedTestDb({ prefix: "bolibill-pay-wh-" });

  it("reconciles nested Razorpay payload.payment.entity and handles duplicate webhook idempotently", async () => {
    const bill = createBillInLedger({
      customerName: "Razorpay Client",
      docType: "Invoice",
      items: [
        {
          id: "i1",
          name: "Ultratech Cement",
          qty: 10,
          unit: "bag",
          rate: 410,
          subtotal: 4100,
          needsReview: false,
          rateSource: "spoken",
        },
      ],
    });

    const razorpayPayload = JSON.stringify({
      event: "payment.captured",
      payload: {
        payment: {
          entity: {
            id: "pay_RzpNested001",
            amount: 410000,
            notes: { billId: bill.id },
          },
        },
      },
    });

    const firstRes = await payWebhookPost(
      new NextRequest("http://localhost:3000/api/payments/webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: razorpayPayload,
      })
    );
    expect(firstRes.status).toBe(200);
    const firstJson = await firstRes.json();
    expect(firstJson.ok).toBe(true);
    expect(firstJson.duplicate).toBe(false);
    expect(firstJson.bill.status).toBe("PAID");
    expect(firstJson.bill.balanceDuePaise).toBe(0);

    // Duplicate delivery with same Razorpay payment ID returns 200 idempotently
    const dupRes = await payWebhookPost(
      new NextRequest("http://localhost:3000/api/payments/webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: razorpayPayload,
      })
    );
    expect(dupRes.status).toBe(200);
    const dupJson = await dupRes.json();
    expect(dupJson.duplicate).toBe(true);
    expect(dupJson.bill.paidPaise).toBe(410000);
  });

  it("verifies HMAC via x-webhook-signature header (401 on invalid/missing, 200 on valid)", async () => {
    process.env.PAYMENT_WEBHOOK_SECRET = "upi_wh_secret_99";
    const bill = createBillInLedger({
      customerName: "Signed Client",
      items: [
        {
          id: "i1",
          name: "Birla Putty",
          qty: 2,
          unit: "bag",
          rate: 950,
          subtotal: 1900,
          needsReview: false,
          rateSource: "spoken",
        },
      ],
    });

    const rawBody = JSON.stringify({
      billId: bill.id,
      amountPaise: 190000,
      reference: "UTR-SIGNED-1",
    });

    // Missing signature -> 401
    const missingSig = await payWebhookPost(
      new NextRequest("http://localhost:3000/api/payments/webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: rawBody,
      })
    );
    expect(missingSig.status).toBe(401);
    expect((await missingSig.json()).code).toBe("INVALID_SIGNATURE");

    // Non-hex / invalid signature -> 401
    const badSig = await payWebhookPost(
      new NextRequest("http://localhost:3000/api/payments/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-webhook-signature": "z".repeat(64),
        },
        body: rawBody,
      })
    );
    expect(badSig.status).toBe(401);

    // Valid x-webhook-signature with sha256= prefix -> 200
    const goodSig = signBody(rawBody, "upi_wh_secret_99");
    const okRes = await payWebhookPost(
      new NextRequest("http://localhost:3000/api/payments/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-webhook-signature": `sha256=${goodSig}`,
        },
        body: rawBody,
      })
    );
    expect(okRes.status).toBe(200);
    expect((await okRes.json()).bill.status).toBe("PAID");
  });

  it("returns 400 on malformed JSON or missing billId and 404 via LedgerNotFoundError on unknown bill", async () => {
    const badJson = await payWebhookPost(
      new NextRequest("http://localhost:3000/api/payments/webhook", {
        method: "POST",
        body: "{invalid-json",
      })
    );
    expect(badJson.status).toBe(400);
    expect((await badJson.json()).code).toBe("VALIDATION_ERROR");

    const noBillId = await payWebhookPost(
      new NextRequest("http://localhost:3000/api/payments/webhook", {
        method: "POST",
        body: JSON.stringify({ amountPaise: 5000 }),
      })
    );
    expect(noBillId.status).toBe(400);

    const unknownBill = await payWebhookPost(
      new NextRequest("http://localhost:3000/api/payments/webhook", {
        method: "POST",
        body: JSON.stringify({ billId: "bill_nonexistent", amountPaise: 5000 }),
      })
    );
    expect(unknownBill.status).toBe(404);
    expect((await unknownBill.json()).code).toBe("NOT_FOUND");
  });

  it("returns 409 on PAYMENT_REFERENCE_CONFLICT, OVERPAYMENT_REJECTED, and SUPERSEDED/VOIDED bills", async () => {
    const b1 = createBillInLedger({
      customerName: "Conflict A",
      items: [
        {
          id: "i1",
          name: "Royale",
          qty: 1,
          unit: "bucket",
          rate: 3200,
          subtotal: 3200,
          needsReview: false,
          rateSource: "spoken",
        },
      ],
    });
    const b2 = createBillInLedger({
      customerName: "Conflict B",
      items: [
        {
          id: "i1",
          name: "Royale",
          qty: 1,
          unit: "bucket",
          rate: 3200,
          subtotal: 3200,
          needsReview: false,
          rateSource: "spoken",
        },
      ],
    });

    // Claim reference on b1
    const first = await payWebhookPost(
      new NextRequest("http://localhost:3000/api/payments/webhook", {
        method: "POST",
        body: JSON.stringify({
          billId: b1.id,
          amountPaise: 100000,
          reference: "UTR_CLAIMED_1",
        }),
      })
    );
    expect(first.status).toBe(200);

    // Reusing same reference on b2 -> 409 PAYMENT_REFERENCE_CONFLICT
    const refConflict = await payWebhookPost(
      new NextRequest("http://localhost:3000/api/payments/webhook", {
        method: "POST",
        body: JSON.stringify({
          billId: b2.id,
          amountPaise: 100000,
          reference: "UTR_CLAIMED_1",
        }),
      })
    );
    expect(refConflict.status).toBe(409);
    expect((await refConflict.json()).code).toBe("PAYMENT_REFERENCE_CONFLICT");

    // Overpayment on b1 -> 409 OVERPAYMENT_REJECTED
    const overpayment = await payWebhookPost(
      new NextRequest("http://localhost:3000/api/payments/webhook", {
        method: "POST",
        body: JSON.stringify({
          billId: b1.id,
          amountPaise: 300000,
          reference: "UTR_OVER_1",
        }),
      })
    );
    expect(overpayment.status).toBe(409);
    expect((await overpayment.json()).code).toBe("OVERPAYMENT_REJECTED");

    // SUPERSEDED bill -> 409 BILL_STATE_CONFLICT
    createBillInLedger({
      customerName: "Conflict A",
      parentBillId: b1.id,
      items: b1.items,
    });
    const supersededPay = await payWebhookPost(
      new NextRequest("http://localhost:3000/api/payments/webhook", {
        method: "POST",
        body: JSON.stringify({
          billId: b1.id,
          amountPaise: 100000,
          reference: "UTR_SUP_1",
        }),
      })
    );
    expect(supersededPay.status).toBe(409);
    expect((await supersededPay.json()).code).toBe("BILL_STATE_CONFLICT");

    // VOIDED bill -> 409 BILL_STATE_CONFLICT
    getDb().prepare("UPDATE bills SET status = 'VOIDED' WHERE id = ?").run(b2.id);
    const voidedPay = await payWebhookPost(
      new NextRequest("http://localhost:3000/api/payments/webhook", {
        method: "POST",
        body: JSON.stringify({
          billId: b2.id,
          amountPaise: 100000,
          reference: "UTR_VOID_1",
        }),
      })
    );
    expect(voidedPay.status).toBe(409);
    expect((await voidedPay.json()).code).toBe("BILL_STATE_CONFLICT");
  });
});
