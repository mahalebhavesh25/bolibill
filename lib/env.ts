const PLACEHOLDER_PATTERN =
  /^(your_|placeholder|changeme|replace_with|sk-your|<|xxx)/i;

export type ConfiguredEnvKey =
  | "GEMINI_API_KEY"
  | "SARVAM_API_KEY"
  | "WHATSAPP_TOKEN"
  | "WHATSAPP_PHONE_NUMBER_ID"
  | "WHATSAPP_VERIFY_TOKEN"
  | "WHATSAPP_APP_SECRET"
  | "PAYMENT_WEBHOOK_SECRET";

/**
 * Lazy-reads a secret/token from process.env inside server handlers and ignores
 * empty strings or .env.example placeholder values.
 */
export function getConfiguredApiKey(name: ConfiguredEnvKey): string | null {
  const raw = process.env[name]?.trim();
  if (!raw) return null;
  if (raw === "undefined" || raw === "null") return null;
  if (PLACEHOLDER_PATTERN.test(raw)) return null;
  // Verify tokens or short webhook secrets may be shorter than AI API keys,
  // while AI keys are typically >= 12 chars.
  if ((name === "GEMINI_API_KEY" || name === "SARVAM_API_KEY") && raw.length < 12) {
    return null;
  }
  return raw;
}

export const DEFAULT_DEMO_VIDEO_URL =
  "https://www.youtube.com/watch?v=Dp96RqTfDO0";

export function getAppUrl(): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, "");
  }
  return "http://localhost:3000";
}

export function getDemoVideoUrl(): string {
  const candidates = [
    process.env.NEXT_PUBLIC_DEMO_VIDEO_URL?.trim(),
    process.env.DEMO_VIDEO_URL?.trim(),
  ];
  for (const candidate of candidates) {
    if (
      candidate &&
      candidate !== "undefined" &&
      candidate !== "null" &&
      !PLACEHOLDER_PATTERN.test(candidate) &&
      /^https?:\/\//i.test(candidate)
    ) {
      return candidate;
    }
  }
  return DEFAULT_DEMO_VIDEO_URL;
}

export function extractYouTubeVideoId(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.replace(/^www\./i, "").toLowerCase();
    let candidate = "";

    if (host === "youtu.be") {
      candidate = parsed.pathname.split("/").filter(Boolean)[0] || "";
    } else if (
      host === "youtube.com" ||
      host === "m.youtube.com" ||
      host === "youtube-nocookie.com"
    ) {
      if (parsed.pathname === "/watch") {
        candidate = parsed.searchParams.get("v") || "";
      } else {
        const parts = parsed.pathname.split("/").filter(Boolean);
        if (
          parts.length >= 2 &&
          (parts[0] === "embed" || parts[0] === "shorts" || parts[0] === "live")
        ) {
          candidate = parts[1];
        }
      }
    }

    return /^[A-Za-z0-9_-]{6,20}$/.test(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

export function toYouTubeEmbedUrl(rawUrl: string): string | null {
  const id = extractYouTubeVideoId(rawUrl);
  return id ? `https://www.youtube-nocookie.com/embed/${id}?rel=0` : null;
}
