import crypto from "crypto";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it } from "vitest";
import { LedgerConflictError, LedgerNotFoundError } from "@/lib/ledgerService";
import {
  createSlidingWindowRateLimiter,
  getNamedRateLimiter,
  resetRateLimiterForTests,
} from "./rateLimit";
import { apiError, apiOk, handleRouteError } from "./response";
import {
  getClientIp,
  hashClientIp,
  verifyConstantTimeToken,
  verifyWebhookSignature,
} from "./security";
import {
  asOptionalBillSnapshot,
  asOptionalBoolean,
  asOptionalFiniteNumber,
  asOptionalNullableString,
  asOptionalString,
  asRequiredString,
  escapeCsvCell,
  HttpValidationError,
  MAX_AUDIO_UPLOAD_BYTES,
  parseJsonBody,
  parseSafeIntParam,
  validateAudioUpload,
  validateBillItemsInput,
} from "./validation";

describe("HTTP Foundation (lib/http/*)", () => {
  afterEach(() => {
    resetRateLimiterForTests();
  });

  describe("validation.ts", () => {
    it("neutralizes spreadsheet formula injection in escapeCsvCell across all dangerous prefixes", () => {
      expect(escapeCsvCell("=CMD|' /C calc'!A0")).toBe(`"'=CMD|' /C calc'!A0"`);
      expect(escapeCsvCell("+1+1")).toBe(`"'+1+1"`);
      expect(escapeCsvCell("-2+3")).toBe(`"'-2+3"`);
      expect(escapeCsvCell("@SUM(A1:A2)")).toBe(`"'@SUM(A1:A2)"`);
      expect(escapeCsvCell("\t=1")).toBe(`"'\t=1"`);
      expect(escapeCsvCell("\r=1")).toBe(`"'\r=1"`);
      expect(escapeCsvCell('quoted "value"')).toBe(`"quoted ""value"""`);
      expect(escapeCsvCell(null)).toBe(`""`);
      expect(escapeCsvCell(42)).toBe(`"42"`);
    });

    it("enforces 10MB audio size limit and MIME allowlist in validateAudioUpload", () => {
      const okAudio = new File([new Uint8Array(1024)], "clip.webm", {
        type: "audio/webm;codecs=opus",
      });
      expect(validateAudioUpload(okAudio)).toEqual({
        ok: true,
        mimeType: "audio/webm",
        size: 1024,
      });

      const okMp4 = new File([new Uint8Array(512)], "clip.m4a", {
        type: "audio/mp4",
      });
      expect(validateAudioUpload(okMp4)).toEqual({
        ok: true,
        mimeType: "audio/mp4",
        size: 512,
      });

      const badMime = new File([new Uint8Array(512)], "payload.html", {
        type: "text/html",
      });
      expect(validateAudioUpload(badMime)).toEqual({
        ok: false,
        status: 415,
        error: "Unsupported audio MIME type: text/html.",
      });

      // Exceeding maxBytes returns 413
      const oversized = { size: MAX_AUDIO_UPLOAD_BYTES + 1, type: "audio/webm" } as Blob;
      const oversizedRes = validateAudioUpload(oversized);
      expect(oversizedRes.ok).toBe(false);
      if (!oversizedRes.ok) {
        expect(oversizedRes.status).toBe(413);
      }
    });

    it("parses and clamps integer query params safely in parseSafeIntParam", () => {
      expect(parseSafeIntParam(null, 50, 1, 200)).toBe(50);
      expect(parseSafeIntParam("", 50, 1, 200)).toBe(50);
      expect(parseSafeIntParam("abc", 50, 1, 200)).toBe(50);
      expect(parseSafeIntParam("12abc", 50, 1, 200)).toBe(50);
      expect(parseSafeIntParam("12.5", 50, 1, 200)).toBe(50);
      expect(parseSafeIntParam("0", 50, 1, 200)).toBe(1);
      expect(parseSafeIntParam("-25", 50, 1, 200)).toBe(1);
      expect(parseSafeIntParam("999", 50, 1, 200)).toBe(200);
      expect(parseSafeIntParam(" 42 ", 50, 1, 200)).toBe(42);
    });

    it("enforces byte cap (413), malformed JSON (400), and plain-object body in parseJsonBody", async () => {
      // Malformed JSON -> 400
      const badReq = new NextRequest("http://localhost:3000/api/test", {
        method: "POST",
        body: "{not-json",
      });
      await expect(parseJsonBody(badReq)).rejects.toMatchObject({
        statusCode: 400,
        code: "VALIDATION_ERROR",
      });

      // JSON array instead of plain object -> 400
      const arrReq = new NextRequest("http://localhost:3000/api/test", {
        method: "POST",
        body: "[1,2,3]",
      });
      await expect(parseJsonBody(arrReq)).rejects.toMatchObject({
        statusCode: 400,
        code: "VALIDATION_ERROR",
      });

      // Empty allowed vs disallowed
      const emptyReq = new NextRequest("http://localhost:3000/api/test", {
        method: "POST",
        body: "",
      });
      expect(await parseJsonBody(emptyReq, { allowEmpty: true })).toEqual({});

      // Declared Content-Length exceeding maxBytes -> 413
      const headerTooLarge = new NextRequest("http://localhost:3000/api/test", {
        method: "POST",
        headers: { "content-length": "9999" },
        body: "{}",
      });
      await expect(
        parseJsonBody(headerTooLarge, { maxBytes: 128 })
      ).rejects.toMatchObject({
        statusCode: 413,
        code: "PAYLOAD_TOO_LARGE",
      });

      // Actual UTF-8 body exceeding maxBytes -> 413
      const bigReq = new NextRequest("http://localhost:3000/api/test", {
        method: "POST",
        body: JSON.stringify({ data: "x".repeat(500) }),
      });
      await expect(parseJsonBody(bigReq, { maxBytes: 128 })).rejects.toMatchObject({
        statusCode: 413,
        code: "PAYLOAD_TOO_LARGE",
      });
    });

    it("validates primitive fields, bill items, and optional bill snapshots", () => {
      expect(asOptionalString("  hi ", "field", 10)).toBe("hi");
      expect(() => asOptionalString(123, "field", 10)).toThrow(HttpValidationError);
      expect(() => asOptionalString("too long string", "field", 5)).toThrow(
        HttpValidationError
      );
      expect(() => asRequiredString("   ", "name", 20)).toThrow(HttpValidationError);
      expect(asOptionalNullableString(null, "phone", 20)).toBeNull();
      expect(asOptionalNullableString("  ", "phone", 20)).toBeNull();
      expect(asOptionalBoolean(true, "flag")).toBe(true);
      expect(() => asOptionalBoolean("true", "flag")).toThrow(HttpValidationError);
      expect(asOptionalFiniteNumber(5.6, "n", { integer: true, min: 0, max: 10 })).toBe(6);
      expect(() => asOptionalFiniteNumber(-1, "n", { min: 0 })).toThrow(HttpValidationError);

      const items = validateBillItemsInput([
        { name: "Royale", qty: 2, unit: "bucket", rate: 3200, rateSource: "spoken" },
      ]);
      expect(items[0]?.name).toBe("Royale");
      expect(() => validateBillItemsInput("not-array")).toThrow(HttpValidationError);
      expect(() => validateBillItemsInput([1, 2], 1)).toThrow(HttpValidationError);

      expect(asOptionalBillSnapshot(undefined)).toBeUndefined();
      expect(() => asOptionalBillSnapshot({ id: "", items: [] })).toThrow(
        HttpValidationError
      );
      expect(() => asOptionalBillSnapshot({ id: "b1", items: "bad" })).toThrow(
        HttpValidationError
      );
    });
  });

  describe("rateLimit.ts", () => {
    it("enforces sliding window, evicts expired & oldest buckets at cap, and resets via resetRateLimiterForTests", () => {
      const limiter = createSlidingWindowRateLimiter({
        windowMs: 10_000,
        maxRequests: 2,
        maxBuckets: 16,
      });

      const t0 = 1_000_000;
      expect(limiter.check("ip-a", t0)).toEqual({
        allowed: true,
        remaining: 1,
        retryAfterSeconds: 0,
      });
      expect(limiter.check("ip-a", t0 + 1000)).toEqual({
        allowed: true,
        remaining: 0,
        retryAfterSeconds: 0,
      });
      const blocked = limiter.check("ip-a", t0 + 2000);
      expect(blocked.allowed).toBe(false);
      expect(blocked.remaining).toBe(0);
      expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(8);

      // Once window elapses, ip-a is allowed again
      expect(limiter.check("ip-a", t0 + 11_000).allowed).toBe(true);

      // Flood >maxBuckets distinct keys -> size never exceeds maxBuckets (16)
      for (let i = 0; i < 30; i += 1) {
        limiter.check(`spoof-ip-${i}`, t0 + 12_000);
      }
      expect(limiter.size()).toBeLessThanOrEqual(16);

      // Named limiter registry resets cleanly
      const named = getNamedRateLimiter("test-voice-bucket", { maxRequests: 1 });
      expect(named.check("client-1", t0).allowed).toBe(true);
      expect(named.check("client-1", t0 + 1).allowed).toBe(false);
      resetRateLimiterForTests();
      expect(named.size()).toBe(0);
      expect(named.check("client-1", t0 + 2).allowed).toBe(true);
    });
  });

  describe("security.ts & response.ts", () => {
    it("verifies client IP extraction/hashing, constant-time tokens, and webhook signatures", () => {
      const req = new NextRequest("http://localhost:3000/api/test", {
        headers: { "x-forwarded-for": "203.0.113.5, 10.0.0.1" },
      });
      expect(getClientIp(req)).toBe("203.0.113.5");
      expect(hashClientIp("203.0.113.5")).toHaveLength(8);
      expect(hashClientIp("203.0.113.5")).toBe(hashClientIp("203.0.113.5"));

      expect(verifyConstantTimeToken("tok_abc", "tok_abc")).toBe(true);
      expect(verifyConstantTimeToken("tok_abc", "tok_xyz")).toBe(false);

      const rawBody = '{"event":"ping"}';
      const secret = "wh_secret";
      const hex = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");

      expect(verifyWebhookSignature(rawBody, hex, secret)).toBe(true);
      expect(
        verifyWebhookSignature(rawBody, hex, secret, { requireSha256Prefix: true })
      ).toBe(false);
      expect(
        verifyWebhookSignature(rawBody, `sha256=${hex}`, secret, {
          requireSha256Prefix: true,
        })
      ).toBe(true);
      expect(verifyWebhookSignature(rawBody, null, secret)).toBe(false);
    });

    it("maps validation, conflict, not-found, and unknown errors without leaking raw 500 internals", async () => {
      const okRes = apiOk({ value: 1 });
      expect(okRes.status).toBe(200);
      expect(await okRes.json()).toEqual({ ok: true, value: 1 });

      const errRes = apiError(422, "Bad input", "BAD_INPUT", { field: "qty" });
      expect(errRes.status).toBe(422);
      expect(await errRes.json()).toEqual({
        ok: false,
        error: "Bad input",
        code: "BAD_INPUT",
        field: "qty",
      });

      const valRes = handleRouteError(
        new HttpValidationError("Missing field", { issues: ["transcript"] })
      );
      expect(valRes.status).toBe(400);
      expect(await valRes.json()).toMatchObject({
        ok: false,
        error: "Missing field",
        code: "VALIDATION_ERROR",
        issues: ["transcript"],
      });

      const nfRes = handleRouteError(new LedgerNotFoundError("Bill not found."));
      expect(nfRes.status).toBe(404);
      expect(await nfRes.json()).toMatchObject({
        ok: false,
        error: "Bill not found.",
        code: "NOT_FOUND",
      });

      const conflictRes = handleRouteError(
        new LedgerConflictError("OVERPAYMENT_REJECTED", "Exceeds balance", {
          balanceDuePaise: 1000,
        })
      );
      expect(conflictRes.status).toBe(409);
      expect(await conflictRes.json()).toMatchObject({
        ok: false,
        error: "Exceeds balance",
        code: "OVERPAYMENT_REJECTED",
        balanceDuePaise: 1000,
      });

      // Raw internal SQLite/stack error message MUST NOT leak in 500 JSON
      const internalRes = handleRouteError(
        new Error("SQLITE_CORRUPT: internal path /app/data/bolibill.db"),
        "Safe fallback error."
      );
      expect(internalRes.status).toBe(500);
      const internalJson = await internalRes.json();
      expect(internalJson).toEqual({
        ok: false,
        error: "Safe fallback error.",
        code: "INTERNAL_ERROR",
      });
      expect(JSON.stringify(internalJson)).not.toContain("SQLITE_CORRUPT");
    });
  });
});
