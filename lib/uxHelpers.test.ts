import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_DEMO_VIDEO_URL,
  getDemoVideoUrl,
  toYouTubeEmbedUrl,
} from "./env";
import { buildVerifyPath } from "./exportHelpers";
import {
  buildContractorReturnHref,
  mergeBotMessages,
  normalizeContractorTab,
} from "./storage";
import type { WhatsAppMessageRecord } from "./types";

describe("Demo Video Env & YouTube Embed Helpers", () => {
  const origPublic = process.env.NEXT_PUBLIC_DEMO_VIDEO_URL;
  const origServer = process.env.DEMO_VIDEO_URL;

  afterEach(() => {
    if (origPublic === undefined) delete process.env.NEXT_PUBLIC_DEMO_VIDEO_URL;
    else process.env.NEXT_PUBLIC_DEMO_VIDEO_URL = origPublic;

    if (origServer === undefined) delete process.env.DEMO_VIDEO_URL;
    else process.env.DEMO_VIDEO_URL = origServer;
  });

  it("falls back to hackathon demo URL when env vars are unset or placeholder", () => {
    delete process.env.NEXT_PUBLIC_DEMO_VIDEO_URL;
    delete process.env.DEMO_VIDEO_URL;
    expect(getDemoVideoUrl()).toBe(DEFAULT_DEMO_VIDEO_URL);

    process.env.NEXT_PUBLIC_DEMO_VIDEO_URL = "placeholder_url";
    expect(getDemoVideoUrl()).toBe(DEFAULT_DEMO_VIDEO_URL);
  });

  it("reads configured NEXT_PUBLIC_DEMO_VIDEO_URL or DEMO_VIDEO_URL", () => {
    process.env.NEXT_PUBLIC_DEMO_VIDEO_URL = "https://youtu.be/abc123XYZ";
    expect(getDemoVideoUrl()).toBe("https://youtu.be/abc123XYZ");
  });

  it("converts watch, youtu.be, and shorts links to privacy-enhanced YouTube embed URLs", () => {
    expect(
      toYouTubeEmbedUrl("https://www.youtube.com/watch?v=Dp96RqTfDO0")
    ).toBe("https://www.youtube-nocookie.com/embed/Dp96RqTfDO0?rel=0");
    expect(toYouTubeEmbedUrl("https://youtu.be/Dp96RqTfDO0")).toBe(
      "https://www.youtube-nocookie.com/embed/Dp96RqTfDO0?rel=0"
    );
    expect(toYouTubeEmbedUrl("https://www.youtube.com/shorts/Dp96RqTfDO0")).toBe(
      "https://www.youtube-nocookie.com/embed/Dp96RqTfDO0?rel=0"
    );
    expect(toYouTubeEmbedUrl("https://example.com/not-youtube")).toBeNull();
  });
});

describe("WhatsApp Bot Message Merge & Return Navigation Helpers", () => {
  it("merges optimistic and persisted messages cleanly without duplicating", () => {
    const optimistic: WhatsAppMessageRecord = {
      id: "sim_out_1",
      wamid: null,
      direction: "outbound",
      phone: "919876543210",
      billId: "bill_abc",
      payload: { type: "whatsapp_draft_reply", text: "Estimate ready" },
      deliveryStatus: "sent",
      retryCount: 0,
      nextRetryAt: null,
      createdAt: "2026-12-11T10:00:01.000Z",
    };
    const serverCopy: WhatsAppMessageRecord = {
      ...optimistic,
      id: "wa_srv_99",
    };
    const olderInbound: WhatsAppMessageRecord = {
      id: "wa_srv_98",
      wamid: "wamid_in_1",
      direction: "inbound",
      phone: "919876543210",
      billId: "bill_abc",
      payload: { type: "audio", text: "Voice note" },
      deliveryStatus: "sent",
      retryCount: 0,
      nextRetryAt: null,
      createdAt: "2026-12-11T10:00:00.000Z",
    };

    const merged = mergeBotMessages([optimistic], [serverCopy, olderInbound]);
    expect(merged).toHaveLength(2);
    expect(merged[0].id).toBe("wa_srv_98");
    expect(merged[1].id).toBe("wa_srv_99");
  });

  it("builds verify links and preserves exact originating contractor tab on return", () => {
    expect(normalizeContractorTab("khata")).toBe("khata");
    expect(normalizeContractorTab("unknown")).toBeNull();

    const khataHref = buildVerifyPath("bill_123", { fromTab: "khata" });
    expect(khataHref).toBe("/verify/bill_123?from=khata");

    expect(buildContractorReturnHref({ tab: "khata" })).toBe("/?tab=khata");
    expect(buildContractorReturnHref({ tab: "bot" })).toBe("/?tab=bot");
    expect(
      buildContractorReturnHref({ tab: "create", billId: "bill_123" })
    ).toBe("/?tab=create&billId=bill_123");
  });
});
