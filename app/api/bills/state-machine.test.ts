import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { getDb } from "@/lib/db";
import * as ledgerService from "@/lib/ledgerService";
import { listRateMemory } from "@/lib/rateMemory";
import { parseVoiceBill } from "@/lib/voiceParser";
import { useIsolatedTestDb } from "@/test/helpers/testDb";
import {
  DELETE as billsDelete,
  GET as billsGet,
  POST as billsPost,
} from "./route";
import { GET as billDetailGet, PATCH as billPatch } from "./[id]/route";
import { POST as approvePost } from "./[id]/approve/route";
import { POST as disputePost } from "./[id]/dispute/route";
import { POST as paymentPost } from "./[id]/payment/route";
import { POST as syncPost } from "./sync/route";

function jsonReq(url: string, method: string, body?: unknown): NextRequest {
  return new NextRequest(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe("Bills API State Machine & Negative Contract Matrix (/api/bills/**)", () => {
  useIsolatedTestDb({ prefix: "bolibill-bills-sm-" });

  it("validates POST/GET/DELETE /api/bills inputs, filters, and INVALID_PARENT_STATE 409", async () => {
    // Missing both customerName and items/transcript -> 400
    const emptyRes = await billsPost(jsonReq("http://localhost:3000/api/bills", "POST", {}));
    expect(emptyRes.status).toBe(400);
    expect((await emptyRes.json()).ok).toBe(false);

    // Malformed JSON -> 400
    const badJsonRes = await billsPost(
      new NextRequest("http://localhost:3000/api/bills", {
        method: "POST",
        body: "{bad",
      })
    );
    expect(badJsonRes.status).toBe(400);

    // allowDraft: true bypasses RATE_TBD_UNRESOLVED gate
    const draftRes = await billsPost(
      jsonReq("http://localhost:3000/api/bills", "POST", {
        customerName: "Draft Client",
        allowDraft: true,
        items: [
          {
            id: "i-tbd",
            name: "Rare Tile",
            qty: 2,
            unit: "box",
            rate: 0,
            subtotal: 0,
            rateSource: "tbd",
          },
        ],
      })
    );
    expect(draftRes.status).toBe(200);

    // Create v1 -> v2 -> attempting a second v2 from already-SUPERSEDED v1 returns 409 INVALID_PARENT_STATE
    const v1 = (
      await (
        await billsPost(
          jsonReq("http://localhost:3000/api/bills", "POST", {
            customerName: "Ramesh State",
            docType: "Estimate",
            gstEnabled: true,
            advancePct: 33,
            items: [
              {
                id: "i1",
                name: "Birla Putty",
                qty: 5,
                unit: "bag",
                rate: 950,
                subtotal: 4750,
                rateSource: "spoken",
              },
            ],
          })
        )
      ).json()
    ).bill;

    const v2Res = await billsPost(
      jsonReq("http://localhost:3000/api/bills", "POST", {
        customerName: "Ramesh State",
        docType: "Estimate",
        parentBillId: v1.id,
        items: [
          ...v1.items,
          {
            id: "i2",
            name: "Primer",
            qty: 1,
            unit: "bucket",
            rate: 1200,
            subtotal: 1200,
            rateSource: "spoken",
          },
        ],
      })
    );
    expect(v2Res.status).toBe(200);

    const dupChildRes = await billsPost(
      jsonReq("http://localhost:3000/api/bills", "POST", {
        customerName: "Ramesh State",
        parentBillId: v1.id,
        items: v1.items,
      })
    );
    expect(dupChildRes.status).toBe(409);
    const dupChildJson = await dupChildRes.json();
    expect(dupChildJson.ok).toBe(false);
    expect(dupChildJson.code).toBe("INVALID_PARENT_STATE");

    // GET filters by customerId and status
    const filteredRes = await billsGet(
      new NextRequest(
        `http://localhost:3000/api/bills?customerId=${encodeURIComponent(v1.customerId)}&status=SUPERSEDED`
      )
    );
    expect(filteredRes.status).toBe(200);
    const filteredJson = await filteredRes.json();
    expect(filteredJson.bills).toHaveLength(1);
    expect(filteredJson.bills[0].id).toBe(v1.id);

    // DELETE clears cleanly
    const delRes = await billsDelete();
    expect(delRes.status).toBe(200);
    expect((await delRes.json()).cleared).toBe(true);
  });

  it("handles GET/PATCH /api/bills/[id]: 404, language-only PATCH preserving hash & rate_memory, and undo preserving advancePct", async () => {
    const missingGet = await billDetailGet(
      new NextRequest("http://localhost:3000/api/bills/bill_nope"),
      { params: Promise.resolve({ id: "bill_nope" }) }
    );
    expect(missingGet.status).toBe(404);
    expect((await missingGet.json()).code).toBe("NOT_FOUND");

    const missingPatch = await billPatch(
      jsonReq("http://localhost:3000/api/bills/bill_nope", "PATCH", {
        gstEnabled: true,
      }),
      { params: Promise.resolve({ id: "bill_nope" }) }
    );
    expect(missingPatch.status).toBe(404);

    // Create v1 with persisted 33% advance & GST enabled
    const v1 = (
      await (
        await billsPost(
          jsonReq("http://localhost:3000/api/bills", "POST", {
            customerName: "Patch Customer",
            docType: "Estimate",
            gstEnabled: true,
            advancePct: 33,
            items: [
              {
                id: "p1",
                name: "Berger Exterior Coat",
                qty: 3,
                unit: "bucket",
                rate: 2500,
                subtotal: 7500,
                rateSource: "spoken",
              },
            ],
          })
        )
      ).json()
    ).bill;

    const rateBefore = listRateMemory().find(
      (r) => r.normalizedName === "berger exterior coat"
    );
    expect(rateBefore?.usageCount).toBe(1);

    // Language-only PATCH MUST NOT mutate SHA-256 hash or increment rate_memory usage_count
    const langPatch = await billPatch(
      jsonReq(`http://localhost:3000/api/bills/${v1.id}`, "PATCH", {
        preferredLang: "ta",
        langOverridden: true,
      }),
      { params: Promise.resolve({ id: v1.id }) }
    );
    expect(langPatch.status).toBe(200);
    const langJson = await langPatch.json();
    expect(langJson.bill.sha256Hash).toBe(v1.sha256Hash);
    expect(langJson.bill.customerLang).toBe("ta");
    const rateAfter = listRateMemory().find(
      (r) => r.normalizedName === "berger exterior coat"
    );
    expect(rateAfter?.usageCount).toBe(1);

    // Undo on v1 without parent returns undone: false
    const undoV1 = await billPatch(
      jsonReq(`http://localhost:3000/api/bills/${v1.id}`, "PATCH", {
        action: "undo",
      }),
      { params: Promise.resolve({ id: v1.id }) }
    );
    expect(undoV1.status).toBe(200);
    expect((await undoV1.json()).undone).toBe(false);

    // Create v2 and then undo -> restores v1 items AND persisted gstEnabled=true, advancePct=33
    const v2 = (
      await (
        await billsPost(
          jsonReq("http://localhost:3000/api/bills", "POST", {
            customerName: "Patch Customer",
            parentBillId: v1.id,
            gstEnabled: false,
            advancePct: 10,
            items: [
              ...v1.items,
              {
                id: "p2",
                name: "Masking Tape",
                qty: 5,
                unit: "piece",
                rate: 100,
                subtotal: 500,
                rateSource: "spoken",
              },
            ],
          })
        )
      ).json()
    ).bill;

    const undoV2 = await billPatch(
      jsonReq(`http://localhost:3000/api/bills/${v2.id}`, "PATCH", {
        action: "undo",
      }),
      { params: Promise.resolve({ id: v2.id }) }
    );
    expect(undoV2.status).toBe(200);
    const undoV2Json = await undoV2.json();
    expect(undoV2Json.undone).toBe(true);
    expect(undoV2Json.bill.gstEnabled).toBe(true);
    expect(undoV2Json.bill.advancePct).toBe(33);

    // PATCH on SUPERSEDED v1 returns 409 BILL_STATE_CONFLICT
    const patchSuperseded = await billPatch(
      jsonReq(`http://localhost:3000/api/bills/${v1.id}`, "PATCH", {
        gstEnabled: false,
      }),
      { params: Promise.resolve({ id: v1.id }) }
    );
    expect(patchSuperseded.status).toBe(409);
    expect((await patchSuperseded.json()).code).toBe("BILL_STATE_CONFLICT");
  });

  it("enforces 404/409/500 JSON envelopes on /approve and /dispute", async () => {
    // 404 on unknown bill
    const approve404 = await approvePost(
      jsonReq("http://localhost:3000/api/bills/missing/approve", "POST", {}),
      { params: Promise.resolve({ id: "missing" }) }
    );
    expect(approve404.status).toBe(404);
    expect((await approve404.json()).code).toBe("NOT_FOUND");

    const dispute404 = await disputePost(
      jsonReq("http://localhost:3000/api/bills/missing/dispute", "POST", {
        reason: "Not found",
      }),
      { params: Promise.resolve({ id: "missing" }) }
    );
    expect(dispute404.status).toBe(404);
    expect((await dispute404.json()).code).toBe("NOT_FOUND");

    // Create bill, pay fully -> PAID -> disputing PAID bill returns 409 BILL_STATE_CONFLICT
    const bill = (
      await (
        await billsPost(
          jsonReq("http://localhost:3000/api/bills", "POST", {
            transcript: "Meena ka invoice banao: Royale 1 bucket 3200 each",
          })
        )
      ).json()
    ).bill;

    await paymentPost(
      jsonReq(`http://localhost:3000/api/bills/${bill.id}/payment`, "POST", {
        amountPaise: 320000,
        mode: "UPI",
      }),
      { params: Promise.resolve({ id: bill.id }) }
    );

    const disputePaid = await disputePost(
      jsonReq(`http://localhost:3000/api/bills/${bill.id}/dispute`, "POST", {
        reason: "Dispute after paid",
      }),
      { params: Promise.resolve({ id: bill.id }) }
    );
    expect(disputePaid.status).toBe(409);
    expect((await disputePaid.json()).code).toBe("BILL_STATE_CONFLICT");

    // Unexpected error inside /approve returns sanitized JSON 500 (never throws unhandled!)
    vi.spyOn(ledgerService, "approveBillWithSeal").mockImplementationOnce(() => {
      throw new Error("Unexpected internal DB error secret");
    });
    const approve500 = await approvePost(
      jsonReq(`http://localhost:3000/api/bills/${bill.id}/approve`, "POST", {}),
      { params: Promise.resolve({ id: bill.id }) }
    );
    expect(approve500.status).toBe(500);
    const body500 = await approve500.json();
    expect(body500).toEqual({
      ok: false,
      error: "Failed to approve bill.",
      code: "INTERNAL_ERROR",
    });
  });

  it("enforces 400/404/409 validation, overpayment, reference conflict, and integrity guards on /payment", async () => {
    const pay404 = await paymentPost(
      jsonReq("http://localhost:3000/api/bills/missing/payment", "POST", {
        amountPaise: 1000,
      }),
      { params: Promise.resolve({ id: "missing" }) }
    );
    expect(pay404.status).toBe(404);

    const b1 = (
      await (
        await billsPost(
          jsonReq("http://localhost:3000/api/bills", "POST", {
            transcript: "Asha ka bill banao: Royale 1 bucket 3200 each",
          })
        )
      ).json()
    ).bill;
    const b2 = (
      await (
        await billsPost(
          jsonReq("http://localhost:3000/api/bills", "POST", {
            transcript: "Bala ka bill banao: Royale 1 bucket 3200 each",
          })
        )
      ).json()
    ).bill;

    // Zero or missing payment amount -> 400
    const zeroPay = await paymentPost(
      jsonReq(`http://localhost:3000/api/bills/${b1.id}/payment`, "POST", {
        amountPaise: 0,
      }),
      { params: Promise.resolve({ id: b1.id }) }
    );
    expect(zeroPay.status).toBe(400);

    // Valid partial payment with reference
    const okPay = await paymentPost(
      jsonReq(`http://localhost:3000/api/bills/${b1.id}/payment`, "POST", {
        amountRupees: 1200,
        mode: "UPI",
        reference: "UTR-CROSS-BILL-1",
      }),
      { params: Promise.resolve({ id: b1.id }) }
    );
    expect(okPay.status).toBe(200);

    // Overpayment -> 409 OVERPAYMENT_REJECTED
    const overPay = await paymentPost(
      jsonReq(`http://localhost:3000/api/bills/${b1.id}/payment`, "POST", {
        amountPaise: 250000,
      }),
      { params: Promise.resolve({ id: b1.id }) }
    );
    expect(overPay.status).toBe(409);
    expect((await overPay.json()).code).toBe("OVERPAYMENT_REJECTED");

    // Reusing UTR reference on different bill -> 409 PAYMENT_REFERENCE_CONFLICT
    const conflictRef = await paymentPost(
      jsonReq(`http://localhost:3000/api/bills/${b2.id}/payment`, "POST", {
        amountPaise: 100000,
        reference: "UTR-CROSS-BILL-1",
      }),
      { params: Promise.resolve({ id: b2.id }) }
    );
    expect(conflictRef.status).toBe(409);
    expect((await conflictRef.json()).code).toBe("PAYMENT_REFERENCE_CONFLICT");

    // Tampered bill rejects payment with 409 INTEGRITY_FAILED
    getDb()
      .prepare("UPDATE bills SET grand_total_paise = 999999 WHERE id = ?")
      .run(b2.id);
    const tamperedPay = await paymentPost(
      jsonReq(`http://localhost:3000/api/bills/${b2.id}/payment`, "POST", {
        amountPaise: 10000,
      }),
      { params: Promise.resolve({ id: b2.id }) }
    );
    expect(tamperedPay.status).toBe(409);
    expect((await tamperedPay.json()).code).toBe("INTEGRITY_FAILED");
  });

  it("validates POST /api/bills/sync bad payloads (400) and preserves legacy Paid status", async () => {
    const nonArrayRes = await syncPost(
      jsonReq("http://localhost:3000/api/bills/sync", "POST", {
        bills: "not-an-array",
      })
    );
    expect(nonArrayRes.status).toBe(400);

    const missingIdRes = await syncPost(
      jsonReq("http://localhost:3000/api/bills/sync", "POST", {
        bills: [{ id: "", items: [] }],
      })
    );
    expect(missingIdRes.status).toBe(400);

    const paidLegacy = parseVoiceBill(
      "Legacy Paid Customer ka invoice banao: Royale 2 bucket 3200 each"
    ).bill;
    paidLegacy.status = "Paid";

    const syncRes = await syncPost(
      jsonReq("http://localhost:3000/api/bills/sync", "POST", {
        bills: [paidLegacy],
      })
    );
    expect(syncRes.status).toBe(200);
    const syncedDetail = await (
      await billDetailGet(
        new NextRequest(`http://localhost:3000/api/bills/${paidLegacy.id}`),
        { params: Promise.resolve({ id: paidLegacy.id }) }
      )
    ).json();
    expect(syncedDetail.bill.status).toBe("PAID");
    expect(syncedDetail.bill.paidPaise).toBe(640000);
    expect(syncedDetail.bill.balanceDuePaise).toBe(0);
  });
});
