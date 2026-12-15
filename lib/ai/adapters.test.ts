import { describe, expect, it, vi } from "vitest";
import { useIsolatedTestDb } from "@/test/helpers/testDb";
import { getDb } from "../db";
import { listWhatsAppMessages, logWhatsAppMessage, MAX_OUTBOX_RETRIES } from "../ledgerService";
import {
  callSarvamTts as facadeCallSarvamTts,
  normalizeSarvamLang as facadeNormalizeSarvamLang,
  synthesizeSarvamTtsBase64 as facadeSynthesizeSarvamTtsBase64,
} from "../sarvamTts";
import {
  cleanGeminiJsonText,
  GEMINI_FALLBACK_MODEL,
  GEMINI_PRIMARY_MODEL,
  generateGeminiJson,
} from "./geminiClient";
import {
  callSarvamStt,
  callSarvamTts,
  normalizeSarvamLang,
  synthesizeSarvamTtsBase64,
  transcribeSarvamAudio,
} from "./sarvamClient";
import {
  deliverWhatsAppOutboxText,
  downloadWhatsAppMedia,
  getWhatsAppCloudCredentials,
  isAllowedMetaMediaUrl,
  MAX_WHATSAPP_MEDIA_BYTES,
  sendWhatsAppCloudText,
} from "./whatsappCloud";

describe("Unified Cloud AI & Messaging Adapters (lib/ai/*)", () => {
  useIsolatedTestDb({ prefix: "bolibill-ai-adapters-" });

  describe("geminiClient.ts", () => {
    it("cleans markdown JSON fences cleanly", () => {
      expect(cleanGeminiJsonText('```json\n{"ok":true}\n```')).toBe('{"ok":true}');
      expect(cleanGeminiJsonText("```\n[1,2]\n```")).toBe("[1,2]");
      expect(cleanGeminiJsonText('  {"a":1}  ')).toBe('{"a":1}');
    });

    it("returns status 0 without calling fetch when GEMINI_API_KEY is missing", async () => {
      const fetchSpy = vi.spyOn(globalThis, "fetch");
      const res = await generateGeminiJson({ userPrompt: "hello" });
      expect(res.ok).toBe(false);
      expect(res.status).toBe(0);
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("falls back from primary to fallback model on 429 or schema validation failure", async () => {
      const fetchMock = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(new Response("rate limited", { status: 429 }))
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              candidates: [
                { content: { parts: [{ text: '```json\n{"count": 5}\n```' }] } },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          )
        );

      const res = await generateGeminiJson<{ count: number }>({
        apiKey: "valid_gemini_test_key_1234",
        systemPrompt: "Extract count",
        userPrompt: "five items",
        validate: (v): v is { count: number } =>
          Boolean(v && typeof v === "object" && typeof (v as { count?: unknown }).count === "number"),
      });

      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.model).toBe(GEMINI_FALLBACK_MODEL);
        expect(res.data).toEqual({ count: 5 });
      }
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(String(fetchMock.mock.calls[0]?.[0])).toContain(GEMINI_PRIMARY_MODEL);
      expect(String(fetchMock.mock.calls[1]?.[0])).toContain(GEMINI_FALLBACK_MODEL);

      // Schema validation failure on primary should also fall through to fallback
      fetchMock
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              candidates: [{ content: { parts: [{ text: '{"wrong":true}' }] } }],
            }),
            { status: 200 }
          )
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              candidates: [{ content: { parts: [{ text: '{"count":9}' }] } }],
            }),
            { status: 200 }
          )
        );

      const validatedRes = await generateGeminiJson<{ count: number }>({
        apiKey: "valid_gemini_test_key_1234",
        userPrompt: "nine items",
        validate: (v): v is { count: number } =>
          Boolean(v && typeof v === "object" && typeof (v as { count?: unknown }).count === "number"),
      });
      expect(validatedRes.ok).toBe(true);
      if (validatedRes.ok) {
        expect(validatedRes.data.count).toBe(9);
      }
    });

    it("short-circuits immediately on 401/403 and handles aborted signals & timeouts", async () => {
      const fetchMock = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(new Response("unauthorized", { status: 401 }));

      const authRes = await generateGeminiJson({
        apiKey: "bad_gemini_key_1234",
        userPrompt: "test",
      });
      expect(authRes.ok).toBe(false);
      expect(authRes.status).toBe(401);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // Pre-aborted external signal returns 499 without network call
      const controller = new AbortController();
      controller.abort();
      const abortRes = await generateGeminiJson({
        apiKey: "valid_gemini_key_1234",
        userPrompt: "test",
        signal: controller.signal,
      });
      expect(abortRes.ok).toBe(false);
      expect(abortRes.status).toBe(499);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // Fetch timeout / network throw across both models returns 504
      fetchMock.mockRejectedValue(new DOMException("Timed out", "TimeoutError"));
      const timeoutRes = await generateGeminiJson({
        apiKey: "valid_gemini_key_1234",
        userPrompt: "test",
      });
      expect(timeoutRes.ok).toBe(false);
      expect(timeoutRes.status).toBe(504);
    });
  });

  describe("sarvamClient.ts & lib/sarvamTts.ts facade", () => {
    it("normalizes all 5 supported languages and preserves sarvamTts facade exports", () => {
      expect(facadeNormalizeSarvamLang).toBe(normalizeSarvamLang);
      expect(facadeCallSarvamTts).toBe(callSarvamTts);
      expect(facadeSynthesizeSarvamTtsBase64).toBe(synthesizeSarvamTtsBase64);

      expect(normalizeSarvamLang("en")).toBe("en-IN");
      expect(normalizeSarvamLang("mr-IN")).toBe("mr-IN");
      expect(normalizeSarvamLang("kn")).toBe("kn-IN");
      expect(normalizeSarvamLang("ta")).toBe("ta-IN");
      expect(normalizeSarvamLang("fr-FR")).toBe("hi-IN");
    });

    it("falls back through bulbul:v4-flash -> bulbul:v3 -> bulbul:v2 and clips text to 500 chars", async () => {
      const fetchMock = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(new Response("bad model", { status: 404 }))
        .mockResolvedValueOnce(new Response("unprocessable", { status: 422 }))
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ audios: ["V2_WAV_B64"] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          })
        );

      const longText = "A".repeat(700);
      const audio = await synthesizeSarvamTtsBase64(
        "sarvam_test_key_1234",
        longText,
        "kn"
      );

      expect(audio).toBe("V2_WAV_B64");
      expect(fetchMock).toHaveBeenCalledTimes(3);

      const body1 = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
      const body2 = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body));
      const body3 = JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body));
      expect(body1.model).toBe("bulbul:v4-flash");
      expect(body1.text).toHaveLength(500);
      expect(body1.target_language_code).toBe("kn-IN");
      expect(body2.model).toBe("bulbul:v3");
      expect(body3.model).toBe("bulbul:v2");
      expect(body3.inputs[0]).toHaveLength(500);

      // Non-fallback HTTP 500 stops on first attempt and returns null
      fetchMock.mockResolvedValueOnce(new Response("server error", { status: 500 }));
      const failed = await synthesizeSarvamTtsBase64(
        "sarvam_test_key_1234",
        "Namaste",
        "hi"
      );
      expect(failed).toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(4);
    });

    it("falls back through saaras:v4 -> saarika:v2.5 -> saaras:v3 with keyterms on v4", async () => {
      const fetchMock = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(new Response("bad request", { status: 400 }))
        .mockResolvedValueOnce(new Response("not found", { status: 404 }))
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              transcript: "Asian Paints Royale 5 bucket",
              language_code: "mr-IN",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          )
        );

      const bytes = new Uint8Array(256).buffer;
      const result = await transcribeSarvamAudio(
        "sarvam_test_key_1234",
        bytes,
        "audio/mp4;codecs=mp4a.40.2",
        "auto",
        { keyterms: ["Asian Paints Royale", "bucket"] }
      );

      expect(result).toEqual({
        ok: true,
        status: 200,
        transcript: "Asian Paints Royale 5 bucket",
        languageCode: "mr-IN",
      });
      expect(fetchMock).toHaveBeenCalledTimes(3);

      const form1 = fetchMock.mock.calls[0]?.[1]?.body as FormData;
      const form2 = fetchMock.mock.calls[1]?.[1]?.body as FormData;
      const form3 = fetchMock.mock.calls[2]?.[1]?.body as FormData;
      expect(form1.get("model")).toBe("saaras:v4");
      expect(form1.get("mode")).toBe("codemix");
      expect(form1.get("prompt")).toBe("Asian Paints Royale, bucket");
      expect(form1.get("language_code")).toBe("unknown");
      expect(form2.get("model")).toBe("saarika:v2.5");
      expect(form2.get("prompt")).toBeNull();
      expect(form3.get("model")).toBe("saaras:v3");
      expect(form3.get("mode")).toBe("transcribe");

      // Network failure is caught cleanly without throwing
      fetchMock.mockRejectedValueOnce(new Error("offline"));
      const failed = await transcribeSarvamAudio(
        "sarvam_test_key_1234",
        bytes,
        "audio/webm",
        "hi"
      );
      expect(failed).toEqual({
        ok: false,
        status: 500,
        transcript: null,
        languageCode: null,
      });

      // Explicit locale maps cleanly in callSarvamStt
      fetchMock.mockResolvedValueOnce(new Response("{}", { status: 200 }));
      await callSarvamStt("sarvam_test_key_1234", bytes, "audio/ogg", "ta");
      const lastForm = fetchMock.mock.calls.at(-1)?.[1]?.body as FormData;
      expect(lastForm.get("language_code")).toBe("ta-IN");
    });
  });

  describe("whatsappCloud.ts", () => {
    it("enforces strict Meta CDN HTTPS allowlist in isAllowedMetaMediaUrl (SSRF defense)", () => {
      // Allowed Meta CDN hosts
      expect(
        isAllowedMetaMediaUrl("https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=1")
      ).toBe(true);
      expect(
        isAllowedMetaMediaUrl("https://scontent-bom2-1.cdninstagram.fbcdn.net/v/media.ogg")
      ).toBe(true);
      expect(isAllowedMetaMediaUrl("https://graph.facebook.com/v21.0/12345")).toBe(true);
      expect(isAllowedMetaMediaUrl("https://mmg.whatsapp.net/o1/v/t62.7117")).toBe(true);
      expect(isAllowedMetaMediaUrl("https://media.whatsapp.com:443/audio.ogg")).toBe(true);

      // Rejected SSRF / protocol / port / userinfo / host-spoofing vectors
      expect(isAllowedMetaMediaUrl("http://lookaside.fbsbx.com/media")).toBe(false);
      expect(isAllowedMetaMediaUrl("https://169.254.169.254/latest/meta-data/")).toBe(false);
      expect(isAllowedMetaMediaUrl("https://evil.com/audio.ogg")).toBe(false);
      expect(isAllowedMetaMediaUrl("https://lookaside.fbsbx.com.evil.com/audio.ogg")).toBe(false);
      expect(isAllowedMetaMediaUrl("https://user:pass@lookaside.fbsbx.com/audio.ogg")).toBe(false);
      expect(isAllowedMetaMediaUrl("https://lookaside.fbsbx.com:8443/audio.ogg")).toBe(false);
      expect(isAllowedMetaMediaUrl("https://lookaside.fbsbx.com./audio.ogg")).toBe(false);
      expect(isAllowedMetaMediaUrl("not-a-url")).toBe(false);
      expect(isAllowedMetaMediaUrl("")).toBe(false);
    });

    it("blocks SSRF initial URLs, SSRF redirects, oversized >10MB payloads, and invalid media IDs", async () => {
      const fetchMock = vi.spyOn(globalThis, "fetch");

      // Invalid mediaId never calls fetch
      expect(await downloadWhatsAppMedia("../etc/passwd", "wa_token_123")).toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();

      // Non-Meta URL returned by Graph API is blocked before sending Bearer token
      fetchMock.mockResolvedValueOnce(
        new Response(JSON.stringify({ url: "https://attacker.example/steal-token" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      );
      expect(await downloadWhatsAppMedia("media_ssrf_1", "wa_token_123")).toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // Redirect from Meta CDN to metadata IP is rejected before fetching target
      fetchMock
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ url: "https://lookaside.fbsbx.com/v1/media_2" }), {
            status: 200,
          })
        )
        .mockResolvedValueOnce(
          new Response(null, {
            status: 302,
            headers: { location: "http://169.254.169.254/latest/meta-data/" },
          })
        );
      expect(await downloadWhatsAppMedia("media_ssrf_2", "wa_token_123")).toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(3);

      // Declared Content-Length > 10MB is rejected
      fetchMock
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ url: "https://lookaside.fbsbx.com/v1/huge" }), {
            status: 200,
          })
        )
        .mockResolvedValueOnce(
          new Response(new Uint8Array(64), {
            status: 200,
            headers: {
              "content-type": "audio/ogg",
              "content-length": String(MAX_WHATSAPP_MEDIA_BYTES + 1),
            },
          })
        );
      expect(await downloadWhatsAppMedia("media_huge", "wa_token_123")).toBeNull();

      // Valid Meta redirect hop + valid audio payload succeeds
      fetchMock
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ url: "https://lookaside.fbsbx.com/v1/good" }), {
            status: 200,
          })
        )
        .mockResolvedValueOnce(
          new Response(null, {
            status: 302,
            headers: { location: "https://scontent.fbcdn.net/final.ogg" },
          })
        )
        .mockResolvedValueOnce(
          new Response(new Uint8Array([1, 2, 3, 4]), {
            status: 200,
            headers: { "content-type": "audio/ogg; codecs=opus" },
          })
        );
      const downloaded = await downloadWhatsAppMedia("media_good", "wa_token_123");
      expect(downloaded).not.toBeNull();
      expect(downloaded?.bytes.byteLength).toBe(4);
      expect(downloaded?.contentType).toBe("audio/ogg");
      expect(downloaded?.url).toBe("https://scontent.fbcdn.net/final.ogg");
    });

    it("skips send without credentials and updates SQLite outbox delivery status & retries cleanly", async () => {
      expect(getWhatsAppCloudCredentials()).toBeNull();
      const skipped = await sendWhatsAppCloudText({
        to: "919876543210",
        body: "Hello",
      });
      expect(skipped.ok).toBe(false);
      expect(skipped.skipped).toBe(true);

      const db = getDb();
      const msg1 = logWhatsAppMessage(
        {
          direction: "outbound",
          phone: "919876543210",
          payload: { text: "Draft 1" },
          deliveryStatus: "pending",
        },
        db
      ).record;

      const fetchMock = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(new Response(JSON.stringify({ messages: [{ id: "m1" }] }), { status: 200 }));

      const okDelivery = await deliverWhatsAppOutboxText({
        messageId: msg1.id,
        to: "919876543210",
        body: "Draft 1",
        token: "wa_live_token",
        phoneNumberId: "100200300",
        db,
      });
      expect(okDelivery).toMatchObject({
        delivered: true,
        status: "sent",
        retryCount: 0,
        nextRetryAt: null,
        httpStatus: 200,
      });

      // Failed delivery increments retryCount and schedules nextRetryAt
      const msg2 = logWhatsAppMessage(
        {
          direction: "outbound",
          phone: "919876543210",
          payload: { text: "Draft 2" },
          deliveryStatus: "pending",
        },
        db
      ).record;

      fetchMock.mockResolvedValueOnce(new Response("upstream down", { status: 503 }));
      const failDelivery = await deliverWhatsAppOutboxText({
        messageId: msg2.id,
        to: "919876543210",
        body: "Draft 2",
        token: "wa_live_token",
        phoneNumberId: "100200300",
        currentRetryCount: 0,
        db,
      });
      expect(failDelivery.delivered).toBe(false);
      expect(failDelivery.status).toBe("failed");
      expect(failDelivery.retryCount).toBe(1);
      expect(failDelivery.nextRetryAt).toBeTruthy();

      // Persisted state in SQLite matches
      const persisted = listWhatsAppMessages(10, db).find((m) => m.id === msg2.id);
      expect(persisted?.deliveryStatus).toBe("failed");
      expect(persisted?.retryCount).toBe(1);
      expect(persisted?.nextRetryAt).toBe(failDelivery.nextRetryAt);

      // Exhausted retries cap at MAX_OUTBOX_RETRIES with nextRetryAt === null
      fetchMock.mockRejectedValueOnce(new Error("network down"));
      const exhausted = await deliverWhatsAppOutboxText({
        messageId: msg2.id,
        to: "919876543210",
        body: "Draft 2",
        token: "wa_live_token",
        phoneNumberId: "100200300",
        currentRetryCount: MAX_OUTBOX_RETRIES - 1,
        db,
      });
      expect(exhausted.retryCount).toBe(MAX_OUTBOX_RETRIES);
      expect(exhausted.nextRetryAt).toBeNull();
    });
  });
});
