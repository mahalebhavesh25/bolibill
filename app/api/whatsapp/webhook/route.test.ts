import crypto from "crypto";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { createBillInLedger, listBillsFromLedger } from "@/lib/ledgerService";
import { useIsolatedTestDb } from "@/test/helpers/testDb";
import { GET as waVerifyGet, POST as waWebhookPost } from "./route";

function signMeta(rawBody: string, secret: string): string {
  const hex = crypto
    .createHmac("sha256", secret)
    .update(rawBody, "utf8")
    .digest("hex");
  return `sha256=${hex}`;
}

describe("WhatsApp Cloud Webhook Security & Contract (/api/whatsapp/webhook)", () => {
  useIsolatedTestDb({ prefix: "bolibill-wa-wh-" });

  it("verifies GET challenge with text/plain + nosniff headers and rejects invalid tokens with 403", async () => {
    const badToken = await waVerifyGet(
      new NextRequest(
        "http://localhost:3000/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=999"
      )
    );
    expect(badToken.status).toBe(403);
    expect((await badToken.json()).code).toBe("FORBIDDEN");

    const badMode = await waVerifyGet(
      new NextRequest(
        "http://localhost:3000/api/whatsapp/webhook?hub.mode=unsubscribe&hub.verify_token=bolibill-verify&hub.challenge=999"
      )
    );
    expect(badMode.status).toBe(403);

    process.env.WHATSAPP_VERIFY_TOKEN = "custom-meta-token";
    const okRes = await waVerifyGet(
      new NextRequest(
        "http://localhost:3000/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=custom-meta-token&hub.challenge=%3Cscript%3E123%3C%2Fscript%3E"
      )
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(okRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await okRes.text()).toBe("<script>123</script>");
  });

  it("ignores Meta status-only callbacks (statuses[] without messages[]) and creates ZERO phantom bills", async () => {
    const statusCallback = {
      object: "whatsapp_business_account",
      entry: [
        {
          id: "waba_1",
          changes: [
            {
              field: "messages",
              value: {
                statuses: [
                  {
                    id: "wamid.status.1",
                    status: "delivered",
                    timestamp: "1734200000",
                    recipient_id: "919876543210",
                  },
                ],
              },
            },
          ],
        },
      ],
    };

    const res = await waWebhookPost(
      new NextRequest("http://localhost:3000/api/whatsapp/webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(statusCallback),
      })
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data).toEqual({
      ok: true,
      ignored: true,
      reason: "status_update",
    });

    // Critical invariant: ZERO phantom bills created in SQLite
    expect(listBillsFromLedger().bills).toHaveLength(0);
  });

  it("enforces X-Hub-Signature-256 HMAC verification (401/200) and parses Meta nested entry messages", async () => {
    process.env.WHATSAPP_APP_SECRET = "meta_app_secret_xyz";

    const nestedPayload = JSON.stringify({
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              value: {
                messages: [
                  {
                    id: "wamid_nested_100",
                    from: "919876543210",
                    type: "text",
                    context: { forwarded: true },
                    text: {
                      body: "Suresh ji ka estimate banao: Finolex wire 2 coil 1850 each",
                    },
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    // Missing header -> 401
    const noSig = await waWebhookPost(
      new NextRequest("http://localhost:3000/api/whatsapp/webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: nestedPayload,
      })
    );
    expect(noSig.status).toBe(401);
    expect((await noSig.json()).code).toBe("INVALID_SIGNATURE");

    // Raw hex WITHOUT required "sha256=" prefix -> 401
    const rawHex = crypto
      .createHmac("sha256", "meta_app_secret_xyz")
      .update(nestedPayload, "utf8")
      .digest("hex");
    const unprefixed = await waWebhookPost(
      new NextRequest("http://localhost:3000/api/whatsapp/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-hub-signature-256": rawHex,
        },
        body: nestedPayload,
      })
    );
    expect(unprefixed.status).toBe(401);

    // Valid sha256= HMAC -> 200 and parses nested Meta message
    const validRes = await waWebhookPost(
      new NextRequest("http://localhost:3000/api/whatsapp/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-hub-signature-256": signMeta(nestedPayload, "meta_app_secret_xyz"),
        },
        body: nestedPayload,
      })
    );
    expect(validRes.status).toBe(200);
    const validData = await validRes.json();
    expect(validData.ok).toBe(true);
    expect(validData.duplicate).toBe(false);
    expect(validData.forwardedOrderDetected).toBe(true);
    expect(validData.bill.grandTotalPaise).toBe(370000);
  });

  it("processes interactive ADD_SCOPE_V2 preserving persisted advancePct and rejects malformed JSON with 400", async () => {
    const parent = createBillInLedger({
      customerName: "Patil Scope",
      docType: "Estimate",
      gstEnabled: true,
      advancePct: 33,
      items: [
        {
          id: "i1",
          name: "Asian Paints Royale",
          qty: 2,
          unit: "bucket",
          rate: 3200,
          subtotal: 6400,
          needsReview: false,
          rateSource: "spoken",
        },
      ],
    });

    const scopeRes = await waWebhookPost(
      new NextRequest("http://localhost:3000/api/whatsapp/webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "interactive",
          interactiveReplyId: "ADD_SCOPE_V2",
          billId: parent.id,
          from: "919876543210",
          transcript: "bathroom waterproofing 3800",
        }),
      })
    );
    expect(scopeRes.status).toBe(200);
    const scopeJson = await scopeRes.json();
    expect(scopeJson.bill.version).toBe(2);
    expect(scopeJson.bill.parentBillId).toBe(parent.id);
    expect(scopeJson.bill.gstEnabled).toBe(true);
    expect(scopeJson.bill.advancePct).toBe(33);
    expect(scopeJson.outboundMessage.type).toBe("scope_v2_quote");

    const badJson = await waWebhookPost(
      new NextRequest("http://localhost:3000/api/whatsapp/webhook", {
        method: "POST",
        body: "{bad-json",
      })
    );
    expect(badJson.status).toBe(400);
    expect((await badJson.json()).code).toBe("VALIDATION_ERROR");
  });
});
