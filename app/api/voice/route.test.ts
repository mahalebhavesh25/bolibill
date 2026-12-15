import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetRateLimiterForTests } from "@/lib/http/rateLimit";
import { MAX_AUDIO_UPLOAD_BYTES } from "@/lib/http/validation";
import { useIsolatedTestDb } from "@/test/helpers/testDb";
import { GET as voiceGet, POST as voicePost } from "./route";

describe("Voice STT/TTS & Keyterms API (/api/voice)", () => {
  useIsolatedTestDb({ prefix: "bolibill-voice-api-" });

  beforeEach(() => {
    resetRateLimiterForTests();
  });

  afterEach(() => {
    resetRateLimiterForTests();
  });

  it("GET /api/voice returns mode and top trade keyterms without API keys", async () => {
    const res = await voiceGet();
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.ok).toBe(true);
    expect(data.mode).toBe("local-zero-key");
    expect(Array.isArray(data.keyterms)).toBe(true);
    expect(data.keyterms.length).toBeGreaterThanOrEqual(8);
    expect(data.keyterms).toContain("Asian Paints Royale");

    process.env.SARVAM_API_KEY = "valid_sarvam_key_1234";
    const cloudRes = await (await voiceGet()).json();
    expect(cloudRes.mode).toBe("cloud");
  });

  it("returns local-zero-key fallback cleanly for both TTS and STT when SARVAM_API_KEY is unset", async () => {
    const ttsRes = await voicePost(
      new NextRequest("http://localhost:3000/api/voice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "tts", text: "Namaste", language: "hi-IN" }),
      })
    );
    expect(ttsRes.status).toBe(200);
    expect((await ttsRes.json()).mode).toBe("local-zero-key");

    const form = new FormData();
    form.append("file", new File([new Uint8Array(512)], "clip.webm", { type: "audio/webm" }));
    const sttRes = await voicePost(
      new NextRequest("http://localhost:3000/api/voice", {
        method: "POST",
        body: form,
      })
    );
    expect(sttRes.status).toBe(200);
    const sttJson = await sttRes.json();
    expect(sttJson.mode).toBe("local-zero-key");
    expect(sttJson.keytermCount).toBeGreaterThanOrEqual(8);
  });

  it("enforces missing file (400), 10MB audio cap (413), and MIME allowlist (415) in cloud mode", async () => {
    process.env.SARVAM_API_KEY = "valid_sarvam_key_1234";

    // Missing file -> 400
    const noFileForm = new FormData();
    noFileForm.append("language", "hi-IN");
    const noFileRes = await voicePost(
      new NextRequest("http://localhost:3000/api/voice", {
        method: "POST",
        body: noFileForm,
      })
    );
    expect(noFileRes.status).toBe(400);
    expect((await noFileRes.json()).code).toBe("VALIDATION_ERROR");

    // Unsupported MIME -> 415
    const badMimeForm = new FormData();
    badMimeForm.append(
      "file",
      new File([new Uint8Array(512)], "exploit.html", { type: "text/html" })
    );
    const badMimeRes = await voicePost(
      new NextRequest("http://localhost:3000/api/voice", {
        method: "POST",
        body: badMimeForm,
      })
    );
    expect(badMimeRes.status).toBe(415);
    expect((await badMimeRes.json()).code).toBe("UNSUPPORTED_MEDIA_TYPE");

    // >10MB audio upload -> 413
    const hugeForm = new FormData();
    hugeForm.append(
      "file",
      new File([new Uint8Array(MAX_AUDIO_UPLOAD_BYTES + 1)], "huge.webm", {
        type: "audio/webm",
      })
    );
    const hugeRes = await voicePost(
      new NextRequest("http://localhost:3000/api/voice", {
        method: "POST",
        body: hugeForm,
      })
    );
    expect(hugeRes.status).toBe(413);
    expect((await hugeRes.json()).code).toBe("PAYLOAD_TOO_LARGE");
  });

  it("supports Sarvam 3-tier STT/TTS fallback and sanitizes upstream 5xx without leaking raw details", async () => {
    process.env.SARVAM_API_KEY = "valid_sarvam_key_1234";

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      // TTS 3-tier fallback: 404 -> 422 -> 200
      .mockResolvedValueOnce(new Response("unsupported v4", { status: 404 }))
      .mockResolvedValueOnce(new Response("unsupported v3", { status: 422 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ audios: ["WAV_FALLBACK_V2"] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      );

    const ttsRes = await voicePost(
      new NextRequest("http://localhost:3000/api/voice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "tts", text: "Namaskar", language: "mr" }),
      })
    );
    expect(ttsRes.status).toBe(200);
    expect(await ttsRes.json()).toMatchObject({
      ok: true,
      mode: "sarvam-cloud",
      audioBase64: "WAV_FALLBACK_V2",
    });

    // Upstream 500 with sensitive detail must NOT leak raw upstream body
    fetchMock.mockResolvedValueOnce(
      new Response("SENSITIVE_INTERNAL_SARVAM_STACK_TRACE_XYZ", { status: 502 })
    );
    const errForm = new FormData();
    errForm.append(
      "file",
      new File([new Uint8Array(512)], "clip.ogg", { type: "audio/ogg" })
    );
    const sttErrRes = await voicePost(
      new NextRequest("http://localhost:3000/api/voice", {
        method: "POST",
        body: errForm,
      })
    );
    expect(sttErrRes.status).toBe(200);
    const sttErrJson = await sttErrRes.json();
    expect(sttErrJson.mode).toBe("local-zero-key");
    expect(sttErrJson.fallbackReason).toBe("Sarvam STT unavailable (HTTP 502)");
    expect(JSON.stringify(sttErrJson)).not.toContain("SENSITIVE_INTERNAL");
    expect(sttErrJson.detail).toBeUndefined();
  });

  it("enforces bounded rate limiting (429 + Retry-After) and resets cleanly via resetRateLimiterForTests", async () => {
    process.env.SARVAM_API_KEY = "valid_sarvam_key_1234";

    for (let i = 0; i < 30; i += 1) {
      const okRes = await voicePost(
        new NextRequest("http://localhost:3000/api/voice", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-forwarded-for": "198.51.100.42",
          },
          body: JSON.stringify({ action: "ping" }),
        })
      );
      expect(okRes.status).toBe(200);
    }

    // 31st request within 60s window hits 429 RATE_LIMITED with Retry-After header
    const limited = await voicePost(
      new NextRequest("http://localhost:3000/api/voice", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-forwarded-for": "198.51.100.42",
        },
        body: JSON.stringify({ action: "ping" }),
      })
    );
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
    const limitedJson = await limited.json();
    expect(limitedJson.ok).toBe(false);
    expect(limitedJson.code).toBe("RATE_LIMITED");

    // Resetting clears the bucket immediately
    resetRateLimiterForTests();
    const afterReset = await voicePost(
      new NextRequest("http://localhost:3000/api/voice", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-forwarded-for": "198.51.100.42",
        },
        body: JSON.stringify({ action: "ping" }),
      })
    );
    expect(afterReset.status).toBe(200);
  });
});
