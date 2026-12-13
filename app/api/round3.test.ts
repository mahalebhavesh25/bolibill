import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import { NextRequest } from "next/server";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { getDb, resetDbForTests } from "@/lib/db";
import { GET as healthGet } from "./health/route";
import {
  DELETE as billsDelete,
  GET as billsGet,
  POST as billsPost,
} from "./bills/route";
import { GET as billDetailGet, PATCH as billPatch } from "./bills/[id]/route";
import { POST as paymentPost } from "./bills/[id]/payment/route";
import { POST as approvePost } from "./bills/[id]/approve/route";
import { POST as disputePost } from "./bills/[id]/dispute/route";
import { POST as syncPost } from "./bills/sync/route";
import { verifyBillIntegrity, verifyHmacSha256 } from "@/lib/integrity";
import { GET as briefingGet } from "./ledger/briefing/route";
import { POST as ledgerQueryPost } from "./ledger/query/route";
import { GET as metricsGet, POST as metricsPost } from "./metrics/route";
import { GET as profileGet, POST as profilePost } from "./profile/route";
import { POST as voicePost } from "./voice/route";
import {
  GET as waVerifyGet,
  POST as waWebhookPost,
} from "./whatsapp/webhook/route";
import { GET as waMessagesGet } from "./whatsapp/messages/route";
import { POST as payWebhookPost } from "./payments/webhook/route";
import { POST as nudgePost } from "./nudges/dispatch/route";
import { POST as sandboxPost } from "./sandbox/simulate/route";
import { POST as parsePost } from "./parse/route";
import { parseVoiceBill } from "@/lib/voiceParser";

describe("Round 3 Full Backend API & Webhook Integration (Zero-Key & Mocked Cloud)", () => {
  let tmpDir: string;
  const envBackup: Record<string, string | undefined> = {};
  const KEYS = [
    "BOLIBILL_DB_PATH",
    "GEMINI_API_KEY",
    "SARVAM_API_KEY",
    "WHATSAPP_TOKEN",
    "WHATSAPP_APP_SECRET",
    "WHATSAPP_VERIFY_TOKEN",
    "PAYMENT_WEBHOOK_SECRET",
  ];

  beforeEach(() => {
    resetDbForTests();
    for (const k of KEYS) {
      envBackup[k] = process.env[k];
      delete process.env[k];
    }
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bolibill-api-r3-"));
    process.env.BOLIBILL_DB_PATH = path.join(tmpDir, "ledger.db");
  });

  afterEach(() => {
    resetDbForTests();
    vi.restoreAllMocks();
    for (const k of KEYS) {
      if (envBackup[k] === undefined) delete process.env[k];
      else process.env[k] = envBackup[k];
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("GET /api/health returns Round 3 sqlite & feature metadata in zero-key mode", async () => {
    const res = await healthGet();
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.ok).toBe(true);
    expect(data.status).toBe("ok");
    expect(data.mode).toBe("local-zero-key");
    expect(data.db).toBe("sqlite");
    expect(data.features).toEqual(["F0-F5", "AB0-AB5"]);
  });

  it("POST/GET /api/bills creates sealed Estimate v1, supports Revised v2 diff & Speak Fix/Undo", async () => {
    // 1. Create v1 from transcript
    const createRes = await billsPost(
      new NextRequest("http://localhost:3000/api/bills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transcript:
            "Ramesh ji ke painting ka estimate banao: Asian Paints Royale 5 bucket 3200 each, labour 14000",
          phone: "9876543210",
          timeToBillMs: 12400,
        }),
      })
    );
    expect(createRes.status).toBe(200);
    const v1Data = await createRes.json();
    expect(v1Data.bill.grandTotalPaise).toBe(3000000);
    expect(v1Data.shortSeal).toHaveLength(12);

    // 2. Create Revised v2 linking parentBillId
    const v2Res = await billsPost(
      new NextRequest("http://localhost:3000/api/bills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName: "Ramesh ji",
          docType: "Estimate",
          parentBillId: v1Data.bill.id,
          items: [
            ...v1Data.bill.items,
            {
              id: "scope_wp",
              name: "Bathroom Waterproofing",
              qty: 1,
              unit: "job",
              rate: 3800,
              subtotal: 3800,
              needsReview: false,
            },
          ],
        }),
      })
    );
    const v2Data = await v2Res.json();
    expect(v2Data.bill.version).toBe(2);
    expect(v2Data.bill.grandTotalPaise).toBe(3380000);

    // 3. Detail check includes revisionDiff (v1 -> v2)
    const detailRes = await billDetailGet(
      new NextRequest(`http://localhost:3000/api/bills/${v2Data.bill.id}`),
      { params: Promise.resolve({ id: v2Data.bill.id }) }
    );
    const detail = await detailRes.json();
    expect(detail.revisionDiff.deltaPaise).toBe(380000);
    expect(detail.revisionDiff.changes[0].changeType).toBe("added");

    // 4. PATCH Speak Fix
    const fixRes = await billPatch(
      new NextRequest(`http://localhost:3000/api/bills/${v2Data.bill.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transcript: "Labour 14000 nahi 15000 kar do" }),
      }),
      { params: Promise.resolve({ id: v2Data.bill.id }) }
    );
    const fixData = await fixRes.json();
    expect(fixData.bill.grandTotalPaise).toBe(3480000);

    // 5. PATCH Undo reverts v2 items back to parent v1 items cleanly
    const undoRes = await billPatch(
      new NextRequest(`http://localhost:3000/api/bills/${v2Data.bill.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "undo" }),
      }),
      { params: Promise.resolve({ id: v2Data.bill.id }) }
    );
    const undoData = await undoRes.json();
    expect(undoData.undone).toBe(true);
    expect(undoData.bill.grandTotalPaise).toBe(3000000);

    // 6. List grouped by customer (v1 is SUPERSEDED so only v2 counts in runningBalancePaise)
    const listRes = await billsGet(
      new NextRequest("http://localhost:3000/api/bills?customer=Ramesh")
    );
    const listData = await listRes.json();
    expect(listData.bills.length).toBeGreaterThanOrEqual(2);
    const v1Row = listData.bills.find((b: { id: string }) => b.id === v1Data.bill.id);
    expect(v1Row?.status).toBe("SUPERSEDED");
    expect(v1Row?.supersededByBillId).toBe(v2Data.bill.id);
    expect(listData.customers[0].runningBalancePaise).toBe(3000000);
  });

  it("POST /api/bills/[id]/payment handles partial -> PARTIAL and full -> PAID transitions", async () => {
    const created = await (
      await billsPost(
        new NextRequest("http://localhost:3000/api/bills", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            transcript: "Suresh ka bill banao: Finolex wire 2 coil 1850 each",
          }),
        })
      )
    ).json();

    const billId = created.bill.id;
    expect(created.bill.grandTotalPaise).toBe(370000);

    // Partial repayment
    const partRes = await paymentPost(
      new NextRequest(`http://localhost:3000/api/bills/${billId}/payment`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transcript: "Suresh ne 1500 jama kiya", mode: "Cash" }),
      }),
      { params: Promise.resolve({ id: billId }) }
    );
    const partData = await partRes.json();
    expect(partData.status).toBe("PARTIAL");
    expect(partData.paidPaise).toBe(150000);
    expect(partData.balanceDuePaise).toBe(220000);

    // Final settlement
    const fullRes = await paymentPost(
      new NextRequest(`http://localhost:3000/api/bills/${billId}/payment`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amountPaise: 220000, mode: "UPI", reference: "UTR-99" }),
      }),
      { params: Promise.resolve({ id: billId }) }
    );
    const fullData = await fullRes.json();
    expect(fullData.status).toBe("PAID");
    expect(fullData.balanceDuePaise).toBe(0);
  });

  it("POST /api/bills/[id]/approve validates SHA-256 integrity, stamps approval, and rejects tampered rows", async () => {
    const created = await (
      await billsPost(
        new NextRequest("http://localhost:3000/api/bills", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            transcript: "Ramesh ka estimate banao: Royale 2 bucket 3200 each",
          }),
        })
      )
    ).json();

    const okRes = await approvePost(
      new NextRequest(`http://localhost:3000/api/bills/${created.bill.id}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ approvedBy: "Ramesh Ji", phone: "9876543210" }),
      }),
      { params: Promise.resolve({ id: created.bill.id }) }
    );
    expect(okRes.status).toBe(200);
    const okData = await okRes.json();
    expect(okData.integrityValid).toBe(true);
    expect(okData.approvedBy).toContain("Ramesh Ji");
    expect(okData.shortSeal).toBe(created.shortSeal);

    // Tamper grand_total_paise directly in SQLite and confirm approve detects tampering (409)
    getDb()
      .prepare("UPDATE bills SET grand_total_paise = 9999999 WHERE id = ?")
      .run(created.bill.id);

    const tamperRes = await approvePost(
      new NextRequest(`http://localhost:3000/api/bills/${created.bill.id}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ approvedBy: "Hacker" }),
      }),
      { params: Promise.resolve({ id: created.bill.id }) }
    );
    expect(tamperRes.status).toBe(409);
    const tamperData = await tamperRes.json();
    expect(tamperData.integrityValid).toBe(false);
  });

  it("POST /api/bills/sync idempotently migrates legacy localStorage bills", async () => {
    const legacy = parseVoiceBill(
      "Bhavesh ji ka estimate banao: Royale 3 bucket 3200 each, putty aur primer 4500"
    ).bill;

    const first = await (
      await syncPost(
        new NextRequest("http://localhost:3000/api/bills/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ bills: [legacy] }),
        })
      )
    ).json();
    expect(first.syncedCount).toBe(1);
    expect(first.skippedCount).toBe(0);

    const second = await (
      await syncPost(
        new NextRequest("http://localhost:3000/api/bills/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ bills: [legacy] }),
        })
      )
    ).json();
    expect(second.syncedCount).toBe(0);
    expect(second.skippedCount).toBe(1);
  });

  it("GET /api/ledger/briefing & GET/POST /api/metrics return audio briefing and CSV export", async () => {
    const createdBill = await (
      await billsPost(
        new NextRequest("http://localhost:3000/api/bills", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            transcript: "Patil sir ka bill banao: Royale 4 bucket 3200 each",
            timeToBillMs: 9500,
          }),
        })
      )
    ).json();

    await paymentPost(
      new NextRequest(`http://localhost:3000/api/bills/${createdBill.bill.id}/payment`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amountPaise: 280000,
          mode: "UPI",
          reference: "UTR-METRIC-001",
        }),
      }),
      { params: Promise.resolve({ id: createdBill.bill.id }) }
    );

    const briefRes = await briefingGet(
      new NextRequest("http://localhost:3000/api/ledger/briefing?lang=mr")
    );
    expect(briefRes.status).toBe(200);
    const brief = await briefRes.json();
    expect(brief.totalPendingPaise).toBe(1000000);
    expect(brief.topOverdueCustomers[0].customerName).toBe("Patil Sir");
    expect(brief.script).toContain("Patil Sir");

    await metricsPost(
      new NextRequest("http://localhost:3000/api/metrics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventType: "speak_fix",
          timeToBillMs: 15000,
          language: "hi-IN",
          speakFixCount: 1,
        }),
      })
    );

    const mJson = await (
      await metricsGet(new NextRequest("http://localhost:3000/api/metrics"))
    ).json();
    expect(mJson.totalBills).toBe(1);
    expect(mJson.totalEvents).toBeGreaterThanOrEqual(3);
    expect(
      mJson.events.some((e: { eventType: string }) => e.eventType === "payment_received")
    ).toBe(true);
    expect(mJson.speakFixRatePct).toBeGreaterThan(0);

    // SQLite business_profile GET/POST round-trip with GSTIN
    const pSave = await profilePost(
      new NextRequest("http://localhost:3000/api/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          shopName: "Mahale Paint Depot",
          upiVpa: "mahaledepot@upi",
          phone: "+91 98200 12345",
          gstin: "27AABCU9603R1ZM",
        }),
      })
    );
    expect(pSave.status).toBe(200);
    const pGet = await (await profileGet()).json();
    expect(pGet.profile.shopName).toBe("Mahale Paint Depot");
    expect(pGet.profile.upiVpa).toBe("mahaledepot@upi");
    expect(pGet.profile.gstin).toBe("27AABCU9603R1ZM");

    const mCsvRes = await metricsGet(
      new NextRequest("http://localhost:3000/api/metrics?format=csv")
    );
    expect(mCsvRes.headers.get("content-type")).toContain("text/csv");
    const csvText = await mCsvRes.text();
    expect(csvText).toContain("event_type");
    expect(csvText).toContain("speak_fix");
  });

  it("POST /api/voice returns local-zero-key without key and uses bulbul:v4-flash & saaras:v4 with key", async () => {
    const zeroRes = await voicePost(
      new NextRequest("http://localhost:3000/api/voice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "tts", text: "Namaste", language: "hi-IN" }),
      })
    );
    expect(zeroRes.status).toBe(200);
    expect((await zeroRes.json()).mode).toBe("local-zero-key");

    process.env.SARVAM_API_KEY = "mock-sarvam-secret-1234";
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ audios: ["BASE64_WAV_DATA"] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      );

    const ttsRes = await voicePost(
      new NextRequest("http://localhost:3000/api/voice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "tts", text: "Bill ready", language: "mr-IN" }),
      })
    );
    const ttsJson = await ttsRes.json();
    expect(ttsJson.mode).toBe("sarvam-cloud");
    expect(ttsJson.audioBase64).toBe("BASE64_WAV_DATA");
    const ttsBody = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(ttsBody.model).toBe("bulbul:v4-flash");

    // Verify STT handles empty recording gracefully without hitting upstream
    const emptyForm = new FormData();
    emptyForm.append("file", new File([new Uint8Array(10)], "voice.m4a", { type: "audio/mp4" }));
    emptyForm.append("language", "auto");
    const emptySttRes = await voicePost(
      new NextRequest("http://localhost:3000/api/voice", {
        method: "POST",
        body: emptyForm,
      })
    );
    expect(emptySttRes.status).toBe(200);
    const emptySttJson = await emptySttRes.json();
    expect(emptySttJson.mode).toBe("local-zero-key");
    expect(emptySttJson.fallbackReason).toContain("Empty");

    // Verify STT accepts mobile audio/mp4 & audio/aac uploads with auto language detection
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          transcript: "Ramesh ji 4 bucket Royale",
          language_code: "hi-IN",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    const sttForm = new FormData();
    sttForm.append(
      "file",
      new File([new Uint8Array(512)], "voice.m4a", { type: "audio/mp4" })
    );
    sttForm.append("language", "auto");
    const sttRes = await voicePost(
      new NextRequest("http://localhost:3000/api/voice", {
        method: "POST",
        body: sttForm,
      })
    );
    expect(sttRes.status).toBe(200);
    const sttJson = await sttRes.json();
    expect(sttJson.mode).toBe("sarvam-cloud");
    expect(sttJson.transcript).toBe("Ramesh ji 4 bucket Royale");
    expect(sttJson.detectedLang).toBe("hi");
  });

  it("handles AB1 WhatsApp verify challenge, inbound voice/forwarded order, wamid dedupe & APPROVE_FORWARD", async () => {
    const verifyOk = await waVerifyGet(
      new NextRequest(
        "http://localhost:3000/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=bolibill-verify&hub.challenge=123456"
      )
    );
    expect(verifyOk.status).toBe(200);
    expect(await verifyOk.text()).toBe("123456");

    const inbound = await waWebhookPost(
      new NextRequest("http://localhost:3000/api/whatsapp/webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          wamid: "wamid_unique_1",
          from: "919876543210",
          type: "audio",
          forwarded: true,
          transcript:
            "Ramesh ji ke painting ka estimate banao: Royale 5 bucket 3200 each, labour 14000",
        }),
      })
    );
    expect(inbound.status).toBe(200);
    const inData = await inbound.json();
    expect(inData.duplicate).toBe(false);
    expect(inData.forwardedOrderDetected).toBe(true);
    expect(inData.bill.grandTotalPaise).toBe(3000000);

    // Duplicate wamid should be ignored idempotently
    const dup = await (
      await waWebhookPost(
        new NextRequest("http://localhost:3000/api/whatsapp/webhook", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            wamid: "wamid_unique_1",
            from: "919876543210",
            type: "audio",
            transcript: "ignored",
          }),
        })
      )
    ).json();
    expect(dup.duplicate).toBe(true);

    // Interactive APPROVE_FORWARD
    const approveBtn = await (
      await waWebhookPost(
        new NextRequest("http://localhost:3000/api/whatsapp/webhook", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: "interactive",
            interactiveReplyId: "APPROVE_FORWARD",
            billId: inData.bill.id,
            from: "919876543210",
          }),
        })
      )
    ).json();
    expect(approveBtn.bill.approvedAt).toBeTruthy();

    const feed = await (
      await waMessagesGet(
        new NextRequest("http://localhost:3000/api/whatsapp/messages")
      )
    ).json();
    expect(feed.messages.length).toBeGreaterThanOrEqual(4);
  });

  it("handles AB5 UPI webhook signature verification, idempotent PAID receipt & voice nudge dispatch", async () => {
    const created = await (
      await billsPost(
        new NextRequest("http://localhost:3000/api/bills", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            transcript: "Mehta ka invoice banao: Ultratech cement 10 bag 410 each",
          }),
        })
      )
    ).json();

    // Dispatch regional voice-note nudge in Marathi (zero-key script fallback)
    const nudgeRes = await nudgePost(
      new NextRequest("http://localhost:3000/api/nudges/dispatch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          billId: created.bill.id,
          tone: "firm",
          targetLang: "mr",
        }),
      })
    );
    expect(nudgeRes.status).toBe(200);
    const nudgeData = await nudgeRes.json();
    expect(nudgeData.mode).toBe("local-zero-key");
    expect(nudgeData.message).toContain("Rs. 4,100");

    // Verify HMAC-signed UPI webhook
    process.env.PAYMENT_WEBHOOK_SECRET = "pay_secret_xyz";
    const payload = JSON.stringify({
      billId: created.bill.id,
      amountPaise: 410000,
      reference: "RZP_PAY_1001",
    });
    const validSig = crypto
      .createHmac("sha256", "pay_secret_xyz")
      .update(payload)
      .digest("hex");

    const badPay = await payWebhookPost(
      new NextRequest("http://localhost:3000/api/payments/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-razorpay-signature": "bad_sig",
        },
        body: payload,
      })
    );
    expect(badPay.status).toBe(401);

    const goodPay = await payWebhookPost(
      new NextRequest("http://localhost:3000/api/payments/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-razorpay-signature": validSig,
        },
        body: payload,
      })
    );
    expect(goodPay.status).toBe(200);
    const payData = await goodPay.json();
    expect(payData.bill.status).toBe("PAID");
    expect(payData.receiptMessage.type).toBe("paid_receipt");
  });

  it("POST /api/sandbox/simulate executes whatsapp_voice_note and upi_payment_received with simulated: true", async () => {
    const waSim = await sandboxPost(
      new NextRequest("http://localhost:3000/api/sandbox/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "whatsapp_voice_note",
          transcript: "Ramesh ji ka bill banao: Royale 2 bucket 3200 each",
        }),
      })
    );
    expect(waSim.status).toBe(200);
    const waData = await waSim.json();
    expect(waData.simulated).toBe(true);
    expect(waData.mode).toBe("local-zero-key");
    expect(waData.bill.grandTotalPaise).toBe(640000);

    const paySim = await sandboxPost(
      new NextRequest("http://localhost:3000/api/sandbox/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "upi_payment_received",
          billId: waData.bill.id,
        }),
      })
    );
    expect(paySim.status).toBe(200);
    const payData = await paySim.json();
    expect(payData.simulated).toBe(true);
    expect(payData.bill.status).toBe("PAID");
    expect(payData.bill.balanceDuePaise).toBe(0);
  });

  it("enforces Priority 1->2->3 customer language resolution & 5-language Udhaar nudge memory", async () => {
    // 1. Auto-detect Marathi when customer has no overridden preference (Priority 2)
    const mrParse = await (
      await parsePost(
        new NextRequest("http://localhost:3000/api/parse", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            transcript:
              "Deshmukh bhau yanche estimate banva: Royale 2 badli 3200 pratyeki",
          }),
        })
      )
    ).json();
    expect(mrParse.detectedLang).toBe("mr");
    expect(mrParse.customerLang).toBe("mr");
    expect(mrParse.langSource).toBe("detected");

    // 2. Save bill WITHOUT manual override -> does not lock customer preference
    const created = await (
      await billsPost(
        new NextRequest("http://localhost:3000/api/bills", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            customerName: "Deshmukh Bhau",
            preferredLang: "mr",
            langOverridden: false,
            items: mrParse.bill.items,
          }),
        })
      )
    ).json();
    expect(created.bill, JSON.stringify(created)).toBeDefined();

    // 3. Owner manually overrides to Kannada ('kn') via /api/nudges/dispatch -> persists to SQLite!
    const knNudge = await (
      await nudgePost(
        new NextRequest("http://localhost:3000/api/nudges/dispatch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            billId: created.bill.id,
            tone: "gentle",
            targetLang: "kn",
            langOverridden: true,
          }),
        })
      )
    ).json();
    expect(knNudge.targetLang).toBe("kn");
    expect(knNudge.message).toContain("Deshmukh Bhau");
    expect(knNudge.message).toContain("ನಮಸ್ಕಾರ");

    // Verify Tamil ('ta') template as well
    const taNudge = await (
      await nudgePost(
        new NextRequest("http://localhost:3000/api/nudges/dispatch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            billId: created.bill.id,
            tone: "firm",
            targetLang: "ta",
            langOverridden: false,
          }),
        })
      )
    ).json();
    expect(taNudge.targetLang).toBe("ta");
    expect(taNudge.message).toContain("வணக்கம்");

    // 4. Subsequent Marathi-accent transcript for same customer resolves Priority 1 saved 'kn'!
    const nextParse = await (
      await parsePost(
        new NextRequest("http://localhost:3000/api/parse", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            transcript: "Deshmukh Bhau ka estimate banao: Royale 3 bucket 3200 each",
          }),
        })
      )
    ).json();
    expect(nextParse.detectedLang).toBe("mr");
    expect(nextParse.customerLang).toBe("kn");
    expect(nextParse.langSource).toBe("saved");
  });

  it("enforces P0/P1 invariants: payment idempotency, overpayment 409, v1->v2 carry-forward, integrity fail 409, Rate TBD 409, dispute, HMAC & nudge cooldown", async () => {
    // 1. Server Rate TBD gate rejects sealing unpriced items (HTTP 409)
    const tbdRes = await billsPost(
      new NextRequest("http://localhost:3000/api/bills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName: "Kiran Hardware",
          docType: "Estimate",
          items: [
            {
              id: "i-tbd",
              name: "Special Paint",
              qty: 2,
              unit: "bucket",
              rate: 0,
              subtotal: 0,
              rateSource: "tbd",
            },
          ],
          gstEnabled: false,
          advancePct: 0,
        }),
      })
    );
    expect(tbdRes.status).toBe(409);
    const tbdJson = await tbdRes.json();
    expect(tbdJson.code).toBe("RATE_TBD_UNRESOLVED");

    // 2. Create priced v1 bill (₹10,000 = 1000000 paise)
    const v1Res = await billsPost(
      new NextRequest("http://localhost:3000/api/bills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName: "Kiran Hardware",
          docType: "Bill",
          items: [
            {
              id: "i-1",
              name: "Birla Putty",
              qty: 10,
              unit: "bag",
              rate: 1000,
              subtotal: 10000,
              rateSource: "spoken",
            },
          ],
          gstEnabled: false,
          advancePct: 0,
        }),
      })
    );
    expect(v1Res.status).toBe(200);
    const v1Json = await v1Res.json();

    // 3. Payment idempotency by reference + overpayment guard
    const p1 = await paymentPost(
      new NextRequest(`http://localhost:3000/api/bills/${v1Json.bill.id}/payment`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amountPaise: 400000,
          mode: "UPI",
          reference: "UTR-IDEMPOTENT-001",
        }),
      }),
      { params: Promise.resolve({ id: v1Json.bill.id }) }
    );
    expect(p1.status).toBe(200);
    const p1Json = await p1.json();
    expect(p1Json.bill.paidPaise).toBe(400000);
    expect(p1Json.bill.status).toBe("PARTIAL");

    const pDup = await paymentPost(
      new NextRequest(`http://localhost:3000/api/bills/${v1Json.bill.id}/payment`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amountPaise: 400000,
          mode: "UPI",
          reference: "UTR-IDEMPOTENT-001",
        }),
      }),
      { params: Promise.resolve({ id: v1Json.bill.id }) }
    );
    expect(pDup.status).toBe(200);
    const pDupJson = await pDup.json();
    expect(pDupJson.idempotent).toBe(true);
    expect(pDupJson.bill.paidPaise).toBe(400000);

    const pOver = await paymentPost(
      new NextRequest(`http://localhost:3000/api/bills/${v1Json.bill.id}/payment`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amountPaise: 700000,
          mode: "Cash",
          reference: "UTR-OVER-001",
        }),
      }),
      { params: Promise.resolve({ id: v1Json.bill.id }) }
    );
    expect(pOver.status).toBe(409);
    const pOverJson = await pOver.json();
    expect(pOverJson.code).toBe("OVERPAYMENT_REJECTED");

    // 4. Scope v2 carries forward v1 paid_paise (₹4,000) & marks v1 SUPERSEDED
    const v2Res = await billsPost(
      new NextRequest("http://localhost:3000/api/bills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName: "Kiran Hardware",
          docType: "Bill",
          parentBillId: v1Json.bill.id,
          version: 2,
          items: [
            {
              id: "i-1",
              name: "Birla Putty",
              qty: 10,
              unit: "bag",
              rate: 1000,
              subtotal: 10000,
              rateSource: "spoken",
            },
            {
              id: "i-2",
              name: "Primer Bucket",
              qty: 1,
              unit: "bucket",
              rate: 2000,
              subtotal: 2000,
              rateSource: "spoken",
            },
          ],
          gstEnabled: false,
          advancePct: 0,
        }),
      })
    );
    expect(v2Res.status).toBe(200);
    const v2Json = await v2Res.json();
    expect(v2Json.bill.paidPaise).toBe(400000);
    expect(v2Json.bill.balanceDuePaise).toBe(800000);
    expect(v2Json.bill.status).toBe("PARTIAL");

    // 4b. Subsequent partial payment on v2 MUST preserve carried-forward ₹4,000 additively
    const v2Pay = await paymentPost(
      new NextRequest(`http://localhost:3000/api/bills/${v2Json.bill.id}/payment`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amountPaise: 200000,
          mode: "Cash",
          reference: "UTR-V2-ADDITIVE-001",
        }),
      }),
      { params: Promise.resolve({ id: v2Json.bill.id }) }
    );
    expect(v2Pay.status).toBe(200);
    const v2PayJson = await v2Pay.json();
    expect(v2PayJson.bill.paidPaise).toBe(600000);
    expect(v2PayJson.bill.balanceDuePaise).toBe(600000);
    expect(v2PayJson.bill.status).toBe("PARTIAL");

    // 5. Buyer disputes v2 -> status becomes DISPUTED and subsequent /approve is rejected 409
    const dispRes = await disputePost(
      new NextRequest(`http://localhost:3000/api/bills/${v2Json.bill.id}/dispute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reason: "Primer bucket was only 10L",
          disputedBy: "Kiran Seth",
        }),
      }),
      { params: Promise.resolve({ id: v2Json.bill.id }) }
    );
    expect(dispRes.status).toBe(200);
    const dispJson = await dispRes.json();
    expect(dispJson.bill.status).toBe("DISPUTED");

    const approveDisputed = await approvePost(
      new NextRequest(`http://localhost:3000/api/bills/${v2Json.bill.id}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ approvedBy: "Kiran Seth" }),
      }),
      { params: Promise.resolve({ id: v2Json.bill.id }) }
    );
    expect(approveDisputed.status).toBe(409);

    // 6. Nudge cooldown (same bill + tone within 5 min -> 429; force: true -> 200)
    const n1 = await nudgePost(
      new NextRequest("http://localhost:3000/api/nudges/dispatch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ billId: v2Json.bill.id, tone: "gentle", preview: false }),
      })
    );
    expect(n1.status).toBe(200);
    const n2 = await nudgePost(
      new NextRequest("http://localhost:3000/api/nudges/dispatch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ billId: v2Json.bill.id, tone: "gentle", preview: false }),
      })
    );
    expect(n2.status).toBe(429);
    const n2Json = await n2.json();
    expect(n2Json.code).toBe("NUDGE_COOLDOWN_ACTIVE");

    const nForced = await nudgePost(
      new NextRequest("http://localhost:3000/api/nudges/dispatch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          billId: v2Json.bill.id,
          tone: "gentle",
          preview: false,
          force: true,
        }),
      })
    );
    expect(nForced.status).toBe(200);

    // 7. Cryptographic tamper detection -> GET and /approve return 409 INTEGRITY_FAILED
    const db = getDb();
    db.prepare("UPDATE bills SET grand_total_paise = 9999900 WHERE id = ?").run(
      v2Json.bill.id
    );
    expect(
      verifyBillIntegrity({
        billId: v2Json.bill.id,
        version: v2Json.bill.version,
        customerName: "Kiran Hardware",
        items: v2Json.bill.items,
        grandTotalPaise: 9999900,
        createdAt: v2Json.bill.createdAt,
        sha256Hash: v2Json.bill.sha256Hash,
      }).valid
    ).toBe(false);

    const tamperedGet = await billDetailGet(
      new NextRequest(`http://localhost:3000/api/bills/${v2Json.bill.id}`),
      { params: Promise.resolve({ id: v2Json.bill.id }) }
    );
    expect(tamperedGet.status).toBe(409);
    const tamperedJson = await tamperedGet.json();
    expect(tamperedJson.status).toBe("INTEGRITY_FAILED");

    // 8. Constant-time HMAC-SHA256 verification
    const payload = JSON.stringify({ event: "payment.captured" });
    const sig = crypto
      .createHmac("sha256", "test-secret")
      .update(payload)
      .digest("hex");
    expect(verifyHmacSha256(payload, `sha256=${sig}`, "test-secret")).toBe(true);
    expect(verifyHmacSha256(payload, `sha256=${sig}ff`, "test-secret")).toBe(false);
    expect(verifyHmacSha256(payload, null, "test-secret")).toBe(false);
  });

  it("hydrates an isolated empty SQLite ledger from billSnapshot across /approve, /payment, and /sandbox/simulate", async () => {
    const createdRes = await billsPost(
      new NextRequest("http://localhost:3000/api/bills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: "bill_serverless_snap1",
          transcript:
            "Suresh Patwari ka estimate banao: Royale 2 bucket 3200 each",
        }),
      })
    );
    expect(createdRes.status).toBe(200);
    const { bill: createdBill } = await createdRes.json();

    const snapshotPayload = {
      id: createdBill.id,
      billNumber: createdBill.billNumber,
      customerId: createdBill.customerId,
      customerName: createdBill.customerName,
      docType: createdBill.docType,
      language: "hi-IN",
      sourceLang: createdBill.sourceLang,
      items: createdBill.items,
      gstEnabled: createdBill.gstEnabled,
      subtotal: createdBill.subtotalPaise / 100,
      gstAmount: createdBill.gstPaise / 100,
      grandTotal: createdBill.grandTotalPaise / 100,
      advancePct: createdBill.advancePct,
      advanceAmount: createdBill.advancePaise / 100,
      subtotalPaise: createdBill.subtotalPaise,
      gstPaise: createdBill.gstPaise,
      grandTotalPaise: createdBill.grandTotalPaise,
      advancePaise: createdBill.advancePaise,
      highValueWarning: false,
      status: "Pending",
      version: createdBill.version,
      rawTranscript: "",
      createdAt: createdBill.createdAt,
      updatedAt: createdBill.createdAt,
      sha256Hash: createdBill.sha256Hash,
      shortSeal: createdBill.shortSeal,
      hashVersion: createdBill.hashVersion,
    };

    // Simulate hitting a fresh isolated serverless SQLite container with zero prior rows
    resetDbForTests();
    process.env.BOLIBILL_DB_PATH = path.join(tmpDir, "cold-lambda-a.db");

    const approveRes = await approvePost(
      new NextRequest(
        `http://localhost:3000/api/bills/${createdBill.id}/approve`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            approvedBy: "Suresh Patwari",
            billSnapshot: snapshotPayload,
          }),
        }
      ),
      { params: Promise.resolve({ id: createdBill.id }) }
    );
    expect(approveRes.status).toBe(200);
    const approvedData = await approveRes.json();
    expect(approvedData.bill.status).toBe("SCOPE_APPROVED");
    expect(approvedData.bill.approvedBy).toContain("Suresh Patwari");

    // Simulate hitting a second cold serverless container for partial payment & sandbox payment
    resetDbForTests();
    process.env.BOLIBILL_DB_PATH = path.join(tmpDir, "cold-lambda-b.db");

    const payRes = await paymentPost(
      new NextRequest(
        `http://localhost:3000/api/bills/${createdBill.id}/payment`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            amountPaise: 300000,
            mode: "UPI",
            reference: "UTR_COLD_1",
            billSnapshot: snapshotPayload,
          }),
        }
      ),
      { params: Promise.resolve({ id: createdBill.id }) }
    );
    expect(payRes.status).toBe(200);
    const payData = await payRes.json();
    expect(payData.bill.status).toBe("PARTIAL");
    expect(payData.bill.balanceDuePaise).toBe(340000);

    resetDbForTests();
    process.env.BOLIBILL_DB_PATH = path.join(tmpDir, "cold-lambda-c.db");

    const simRes = await sandboxPost(
      new NextRequest("http://localhost:3000/api/sandbox/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "upi_payment_received",
          billId: createdBill.id,
          amountPaise: 640000,
          billSnapshot: snapshotPayload,
        }),
      })
    );
    expect(simRes.status).toBe(200);

    // Cold container D: PATCH /api/bills/[id] hydrates from billSnapshot
    resetDbForTests();
    process.env.BOLIBILL_DB_PATH = path.join(tmpDir, "cold-lambda-d.db");

    const patchRes = await billPatch(
      new NextRequest(`http://localhost:3000/api/bills/${createdBill.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          preferredLang: "kn",
          langOverridden: true,
          billSnapshot: snapshotPayload,
        }),
      }),
      { params: Promise.resolve({ id: createdBill.id }) }
    );
    expect(patchRes.status).toBe(200);
    const patchData = await patchRes.json();
    expect(patchData.bill.id).toBe(createdBill.id);

    // Cold container E: POST /api/nudges/dispatch hydrates from billSnapshot
    resetDbForTests();
    process.env.BOLIBILL_DB_PATH = path.join(tmpDir, "cold-lambda-e.db");

    const nudgeColdRes = await nudgePost(
      new NextRequest("http://localhost:3000/api/nudges/dispatch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          billId: createdBill.id,
          tone: "gentle",
          targetLang: "mr",
          preview: true,
          billSnapshot: snapshotPayload,
        }),
      })
    );
    expect(nudgeColdRes.status).toBe(200);
    const nudgeColdData = await nudgeColdRes.json();
    expect(nudgeColdData.billId).toBe(createdBill.id);
    expect(nudgeColdData.targetLang).toBe("mr");

    // Cold container F: POST /api/bills Scope v2 hydrates parentBillSnapshot & carries forward paidPaise
    resetDbForTests();
    process.env.BOLIBILL_DB_PATH = path.join(tmpDir, "cold-lambda-f.db");

    const paidParentSnapshot = {
      ...snapshotPayload,
      paidPaise: 200000,
      balanceDuePaise: 440000,
      status: "Partial" as const,
    };
    const v2ColdRes = await billsPost(
      new NextRequest("http://localhost:3000/api/bills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName: createdBill.customerName,
          docType: "Estimate",
          parentBillId: createdBill.id,
          parentBillSnapshot: paidParentSnapshot,
          items: [
            ...createdBill.items,
            {
              id: "item_cold_v2",
              name: "Birla Putty",
              qty: 2,
              unit: "bag",
              rate: 950,
              subtotal: 1900,
              needsReview: false,
            },
          ],
        }),
      })
    );
    expect(v2ColdRes.status).toBe(200);
    const v2ColdData = await v2ColdRes.json();
    expect(v2ColdData.bill.version).toBe(2);
    expect(v2ColdData.bill.paidPaise).toBe(200000);
    expect(v2ColdData.bill.balanceDuePaise).toBe(630000);

    const v2Detail = await (
      await billDetailGet(
        new NextRequest(`http://localhost:3000/api/bills/${v2ColdData.bill.id}`),
        { params: Promise.resolve({ id: v2ColdData.bill.id }) }
      )
    ).json();
    expect(v2Detail.revisionDiff?.previousVersion).toBe(1);
    expect(v2Detail.revisionDiff?.deltaPaise).toBe(190000);

    // Cold container G: tampered billSnapshot rejected with 409 INTEGRITY_FAILED
    resetDbForTests();
    process.env.BOLIBILL_DB_PATH = path.join(tmpDir, "cold-lambda-g.db");

    const tamperedSnapshot = {
      ...snapshotPayload,
      items: [
        {
          ...snapshotPayload.items[0],
          rate: 9999,
          ratePaise: 999900,
          subtotal: 19998,
          subtotalPaise: 1999800,
        },
      ],
    };
    const tamperedApprove = await approvePost(
      new NextRequest(
        `http://localhost:3000/api/bills/${createdBill.id}/approve`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            approvedBy: "Tamper Tester",
            billSnapshot: tamperedSnapshot,
          }),
        }
      ),
      { params: Promise.resolve({ id: createdBill.id }) }
    );
    expect(tamperedApprove.status).toBe(409);
    const tamperedBody = await tamperedApprove.json();
    expect(tamperedBody.code).toBe("INTEGRITY_FAILED");
  });

  it("POST /api/ledger/query resolves Devanagari & AI Khata queries with 0% LLM arithmetic", async () => {
    await billsPost(
      new NextRequest("http://localhost:3000/api/bills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transcript: "Ramesh ji ka estimate banao: Royale 2 bucket 3200 each",
        }),
      })
    );
    const amitCreated = await (
      await billsPost(
        new NextRequest("http://localhost:3000/api/bills", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            transcript: "Amit Verma ka invoice banao: Finolex Wire 5 coil 1850 each",
          }),
        })
      )
    ).json();

    // 1. Zero-key Devanagari query for Ramesh ji
    const devRes = await ledgerQueryPost(
      new NextRequest("http://localhost:3000/api/ledger/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: "रमेश जी का कितना बाकी है?",
        }),
      })
    );
    expect(devRes.status).toBe(200);
    const devData = await devRes.json();
    expect(devData.mode).toBe("local-zero-key");
    expect(devData.intent).toBe("customer_balance");
    expect(devData.matchedCustomerIds).toHaveLength(1);
    expect(devData.answer).toContain("6,400");

    // 2. Zero-key unlisted Indic customer query ("अमित का कितना बाकी है?")
    const amitRes = await ledgerQueryPost(
      new NextRequest("http://localhost:3000/api/ledger/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: "अमित का कितना बाकी है?",
        }),
      })
    );
    const amitData = await amitRes.json();
    expect(amitData.matchedCustomerIds).toContain(amitCreated.bill.customerId);
    expect(amitData.answer).toContain("9,250");

    // 3. Mocked Gemini AI search ("Who owes the most?" -> top_debtors computed in TS)
    process.env.GEMINI_API_KEY = "mock-gemini-khata-key";
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      intent: "top_debtors",
                      matchedCustomerIds: [],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const aiRes = await ledgerQueryPost(
      new NextRequest("http://localhost:3000/api/ledger/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: "Sabse zyada udhaar kis par hai?",
        }),
      })
    );
    const aiData = await aiRes.json();
    expect(aiData.mode).toBe("gemini-cloud");
    expect(aiData.intent).toBe("top_debtors");
    expect(aiData.answer).toContain("Amit Verma");
    expect(aiData.answer).toContain("9,250");
  });

  it("DELETE /api/bills clears bills, payments, and bot logs while preserving profile and rate memory", async () => {
    await profilePost(
      new NextRequest("http://localhost:3000/api/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          shopName: "Kalpesh Paint Depot",
          defaultLang: "mr",
        }),
      })
    );

    await sandboxPost(
      new NextRequest("http://localhost:3000/api/sandbox/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "whatsapp_voice_note" }),
      })
    );

    const beforeBills = await (
      await billsGet(new NextRequest("http://localhost:3000/api/bills"))
    ).json();
    expect(beforeBills.bills.length).toBeGreaterThanOrEqual(1);

    const delRes = await billsDelete();
    expect(delRes.status).toBe(200);
    const delJson = await delRes.json();
    expect(delJson.cleared).toBe(true);

    const afterBills = await (
      await billsGet(new NextRequest("http://localhost:3000/api/bills"))
    ).json();
    expect(afterBills.bills).toHaveLength(0);
    expect(afterBills.customers).toHaveLength(0);

    const afterMsg = await (
      await waMessagesGet(
        new NextRequest("http://localhost:3000/api/whatsapp/messages")
      )
    ).json();
    expect(afterMsg.messages).toHaveLength(0);

    const afterProfile = await (await profileGet()).json();
    expect(afterProfile.profile.shopName).toBe("Kalpesh Paint Depot");
    expect(afterProfile.profile.defaultLang).toBe("mr");
  });
});
