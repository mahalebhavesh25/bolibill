import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getConfiguredApiKey } from "./env";
import {
  DEFAULT_DEMO_VIDEO_URL,
  extractYouTubeVideoId,
  getAppUrl,
  getDemoVideoUrl,
  normalizeDemoVideoUrl,
  toYouTubeEmbedUrl,
} from "./publicConfig";

const ENV_KEYS = [
  "GEMINI_API_KEY",
  "SARVAM_API_KEY",
  "WHATSAPP_TOKEN",
  "WHATSAPP_PHONE_NUMBER_ID",
  "WHATSAPP_VERIFY_TOKEN",
  "WHATSAPP_APP_SECRET",
  "PAYMENT_WEBHOOK_SECRET",
  "NEXT_PUBLIC_APP_URL",
  "NEXT_PUBLIC_DEMO_VIDEO_URL",
  "DEMO_VIDEO_URL",
] as const;

describe("Lazy Env Secrets & Client-Safe Public Config (lib/env.ts & lib/publicConfig.ts)", () => {
  const backup: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const k of ENV_KEYS) {
      backup[k] = process.env[k];
      delete process.env[k];
    }
  });

  afterEach(() => {
    for (const k of ENV_KEYS) {
      if (backup[k] === undefined) delete process.env[k];
      else process.env[k] = backup[k];
    }
  });

  it("rejects empty, whitespace, literal null/undefined, and .env.example placeholder keys", () => {
    expect(getConfiguredApiKey("GEMINI_API_KEY")).toBeNull();

    for (const invalid of [
      "",
      "   ",
      "undefined",
      "null",
      "your_gemini_api_key_here",
      "placeholder_key_123456",
      "changeme_secret_1234",
      "replace_with_real_key",
      "sk-your-api-key-1234",
      "<INSERT_KEY_HERE>",
      "xxxxxxxxxxxxxxx",
    ]) {
      process.env.GEMINI_API_KEY = invalid;
      expect(getConfiguredApiKey("GEMINI_API_KEY")).toBeNull();
    }
  });

  it("enforces >=12 chars for AI keys while permitting shorter webhook secrets and trims whitespace", () => {
    process.env.GEMINI_API_KEY = "short_key";
    expect(getConfiguredApiKey("GEMINI_API_KEY")).toBeNull();

    process.env.SARVAM_API_KEY = "12345678901";
    expect(getConfiguredApiKey("SARVAM_API_KEY")).toBeNull();

    process.env.GEMINI_API_KEY = "  AIzaSyRealKey123456  ";
    expect(getConfiguredApiKey("GEMINI_API_KEY")).toBe("AIzaSyRealKey123456");

    process.env.PAYMENT_WEBHOOK_SECRET = "  pay_sec  ";
    expect(getConfiguredApiKey("PAYMENT_WEBHOOK_SECRET")).toBe("pay_sec");

    process.env.WHATSAPP_VERIFY_TOKEN = "verify1";
    expect(getConfiguredApiKey("WHATSAPP_VERIFY_TOKEN")).toBe("verify1");
  });

  it("validates and normalizes demo video URLs and precedence safely", () => {
    expect(normalizeDemoVideoUrl(undefined)).toBeNull();
    expect(normalizeDemoVideoUrl("   ")).toBeNull();
    expect(normalizeDemoVideoUrl("undefined")).toBeNull();
    expect(normalizeDemoVideoUrl("null")).toBeNull();
    expect(normalizeDemoVideoUrl("placeholder_url")).toBeNull();
    expect(normalizeDemoVideoUrl("javascript:alert(1)")).toBeNull();
    expect(normalizeDemoVideoUrl("ftp://example.com/demo.mp4")).toBeNull();
    expect(normalizeDemoVideoUrl("  https://youtu.be/Dp96RqTfDO0  ")).toBe(
      "https://youtu.be/Dp96RqTfDO0"
    );

    // Fallback when unset
    expect(getDemoVideoUrl()).toBe(DEFAULT_DEMO_VIDEO_URL);

    // Falls back to DEMO_VIDEO_URL when NEXT_PUBLIC_DEMO_VIDEO_URL is invalid
    process.env.NEXT_PUBLIC_DEMO_VIDEO_URL = "your_demo_url";
    process.env.DEMO_VIDEO_URL = "https://youtu.be/serverDemo1";
    expect(getDemoVideoUrl()).toBe("https://youtu.be/serverDemo1");

    // Prefers NEXT_PUBLIC_DEMO_VIDEO_URL when valid
    process.env.NEXT_PUBLIC_DEMO_VIDEO_URL = "https://youtu.be/publicDemo2";
    expect(getDemoVideoUrl()).toBe("https://youtu.be/publicDemo2");
  });

  it("extracts YouTube video IDs across watch/youtu.be/shorts/embed/live URLs and builds nocookie embeds", () => {
    expect(extractYouTubeVideoId("https://www.youtube.com/watch?v=Dp96RqTfDO0")).toBe(
      "Dp96RqTfDO0"
    );
    expect(extractYouTubeVideoId("https://m.youtube.com/watch?v=abc_123-XYZ")).toBe(
      "abc_123-XYZ"
    );
    expect(extractYouTubeVideoId("https://youtu.be/Dp96RqTfDO0?si=test")).toBe(
      "Dp96RqTfDO0"
    );
    expect(extractYouTubeVideoId("https://www.youtube.com/shorts/Dp96RqTfDO0")).toBe(
      "Dp96RqTfDO0"
    );
    expect(extractYouTubeVideoId("https://www.youtube.com/live/Dp96RqTfDO0")).toBe(
      "Dp96RqTfDO0"
    );
    expect(
      extractYouTubeVideoId("https://www.youtube-nocookie.com/embed/Dp96RqTfDO0")
    ).toBe("Dp96RqTfDO0");

    expect(extractYouTubeVideoId("https://example.com/watch?v=Dp96RqTfDO0")).toBeNull();
    expect(extractYouTubeVideoId("https://youtu.be/bad")).toBeNull();
    expect(extractYouTubeVideoId("not a url")).toBeNull();

    expect(toYouTubeEmbedUrl("https://youtu.be/Dp96RqTfDO0")).toBe(
      "https://www.youtube-nocookie.com/embed/Dp96RqTfDO0?rel=0"
    );
    expect(toYouTubeEmbedUrl("https://vimeo.com/123456")).toBeNull();
  });

  it("normalizes getAppUrl by stripping trailing slashes and defaulting safely in SSR", () => {
    expect(typeof window).toBe("undefined");
    expect(getAppUrl()).toBe("http://localhost:3000");

    process.env.NEXT_PUBLIC_APP_URL = "https://bolibill.example.com///";
    expect(getAppUrl()).toBe("https://bolibill.example.com");

    process.env.NEXT_PUBLIC_APP_URL = "ftp://invalid.host";
    expect(getAppUrl()).toBe("http://localhost:3000");
  });
});
