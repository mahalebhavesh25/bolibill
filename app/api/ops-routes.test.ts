import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import * as dbModule from "@/lib/db";
import { logWhatsAppMessage } from "@/lib/ledgerService";
import { useIsolatedTestDb } from "@/test/helpers/testDb";
import { GET as healthGet } from "./health/route";
import { GET as briefingGet } from "./ledger/briefing/route";
import { GET as metricsGet, POST as metricsPost } from "./metrics/route";
import { GET as profileGet, POST as profilePost } from "./profile/route";
import { POST as sandboxPost } from "./sandbox/simulate/route";
import { GET as waMessagesGet } from "./whatsapp/messages/route";

describe("Operations, Metrics, Profile, Briefing, Messages & Sandbox API Routes", () => {
  useIsolatedTestDb({ prefix: "bolibill-ops-routes-" });

  it("GET /api/health reports zero-key mode, cloud engine permutations, and degraded DB status", async () => {
    const zeroRes = await healthGet();
    expect(zeroRes.status).toBe(200);
    expect(await zeroRes.json()).toMatchObject({
      ok: true,
      status: "ok",
      mode: "local-zero-key",
      db: "sqlite",
      engine: "local-zero-key",
      voiceEngine: "local-zero-key",
      parseEngine: "local-zero-key",
    });

    process.env.GEMINI_API_KEY = "valid_gemini_key_1234";
    process.env.SARVAM_API_KEY = "valid_sarvam_key_1234";
    const bothRes = await (await healthGet()).json();
    expect(bothRes.mode).toBe("cloud");
    expect(bothRes.engine).toBe("sarvam-gemini-cloud");

    // DB probe failure degrades gracefully to db: "unavailable"
    vi.spyOn(dbModule, "getDb").mockImplementationOnce(() => {
      throw new Error("disk error");
    });
    const degraded = await (await healthGet()).json();
    expect(degraded.ok).toBe(true);
    expect(degraded.db).toBe("unavailable");
  });

  it("GET/POST /api/metrics validates POST input and neutralizes CSV formula injection with nosniff header", async () => {
    const badPost = await metricsPost(
      new NextRequest("http://localhost:3000/api/metrics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eventType: "   " }),
      })
    );
    expect(badPost.status).toBe(400);

    // Log formula-injection payloads in eventType and language
    const injectRes = await metricsPost(
      new NextRequest("http://localhost:3000/api/metrics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventType: "=CMD|' /C calc'!A0",
          language: "+hi-IN",
          timeToBillMs: 12000,
          speakFixCount: 1,
        }),
      })
    );
    expect(injectRes.status).toBe(200);

    const csvRes = await metricsGet(
      new NextRequest("http://localhost:3000/api/metrics?format=csv")
    );
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get("content-type")).toContain("text/csv");
    expect(csvRes.headers.get("x-content-type-options")).toBe("nosniff");
    const csv = await csvRes.text();
    expect(csv).toContain(`"'=CMD|' /C calc'!A0"`);
    expect(csv).toContain(`"'+hi-IN"`);
  });

  it("GET/POST /api/profile supports aliases, uppercases GSTIN, preserves partial fields, and rejects bad JSON", async () => {
    const initial = await (await profileGet()).json();
    expect(initial.ok).toBe(true);
    expect(initial.profile.shopName).toBe("Mahale Merchants");

    const badJson = await profilePost(
      new NextRequest("http://localhost:3000/api/profile", {
        method: "POST",
        body: "{bad",
      })
    );
    expect(badJson.status).toBe(400);

    // Save using businessName/upiId aliases and lowercase GSTIN
    const savedRes = await profilePost(
      new NextRequest("http://localhost:3000/api/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessName: "Kulkarni Paints",
          upiId: "kulkarni@upi",
          gstin: "27aabcu9603r1zm",
          defaultLang: "kn",
        }),
      })
    );
    expect(savedRes.status).toBe(200);
    const savedJson = await savedRes.json();
    expect(savedJson.profile.shopName).toBe("Kulkarni Paints");
    expect(savedJson.profile.upiVpa).toBe("kulkarni@upi");
    expect(savedJson.profile.gstin).toBe("27AABCU9603R1ZM");
    expect(savedJson.profile.defaultLang).toBe("kn");

    // Partial update preserves shopName and upiVpa
    const partialRes = await profilePost(
      new NextRequest("http://localhost:3000/api/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: "+91 98000 11111" }),
      })
    );
    expect(partialRes.status).toBe(200);
    const partialJson = await partialRes.json();
    expect(partialJson.profile.shopName).toBe("Kulkarni Paints");
    expect(partialJson.profile.phone).toBe("+91 98000 11111");
  });

  it("GET /api/ledger/briefing returns zero-key localized script across languages", async () => {
    for (const [lang, expected] of [
      ["en", "Good morning"],
      ["mr", "Namaskar"],
      ["kn", "ನಮಸ್ಕಾರ"],
      ["ta", "வணக்கம்"],
      ["hi", "Namaste"],
    ] as const) {
      const res = await briefingGet(
        new NextRequest(`http://localhost:3000/api/ledger/briefing?lang=${lang}`)
      );
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.ok).toBe(true);
      expect(data.mode).toBe("local-zero-key");
      expect(data.script).toContain(expected);
    }
  });

  it("GET /api/whatsapp/messages clamps limit=abc, limit=0, and limit=999 safely without NaN SQL failure", async () => {
    logWhatsAppMessage({ direction: "inbound", payload: { text: "m1" } });
    logWhatsAppMessage({ direction: "outbound", payload: { text: "m2" } });

    const abcRes = await waMessagesGet(
      new NextRequest("http://localhost:3000/api/whatsapp/messages?limit=abc")
    );
    expect(abcRes.status).toBe(200);
    expect((await abcRes.json()).messages).toHaveLength(2);

    const zeroRes = await waMessagesGet(
      new NextRequest("http://localhost:3000/api/whatsapp/messages?limit=0")
    );
    expect(zeroRes.status).toBe(200);
    expect((await zeroRes.json()).messages).toHaveLength(1);

    const hugeRes = await waMessagesGet(
      new NextRequest("http://localhost:3000/api/whatsapp/messages?limit=999")
    );
    expect(hugeRes.status).toBe(200);
    expect((await hugeRes.json()).messages).toHaveLength(2);
  });

  it("POST /api/sandbox/simulate rejects unsupported actions (400), missing bills (404), and auto-seeds sample bill when empty", async () => {
    const badAction = await sandboxPost(
      new NextRequest("http://localhost:3000/api/sandbox/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete_everything" }),
      })
    );
    expect(badAction.status).toBe(400);
    expect((await badAction.json()).code).toBe("VALIDATION_ERROR");

    const missingBill = await sandboxPost(
      new NextRequest("http://localhost:3000/api/sandbox/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "upi_payment_received",
          billId: "bill_unknown_sim",
        }),
      })
    );
    expect(missingBill.status).toBe(404);
    expect((await missingBill.json()).code).toBe("NOT_FOUND");

    // Calling upi_payment_received with no billId on an empty DB auto-seeds a sample bill & marks it PAID
    const autoSeed = await sandboxPost(
      new NextRequest("http://localhost:3000/api/sandbox/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "upi_payment_received" }),
      })
    );
    expect(autoSeed.status).toBe(200);
    const autoSeedJson = await autoSeed.json();
    expect(autoSeedJson.ok).toBe(true);
    expect(autoSeedJson.simulated).toBe(true);
    expect(autoSeedJson.bill.status).toBe("PAID");
  });
});
