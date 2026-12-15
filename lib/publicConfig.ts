const PLACEHOLDER_PATTERN =
  /^(your_|placeholder|changeme|replace_with|sk-your|<|xxx)/i;

export const DEFAULT_DEMO_VIDEO_URL =
  "https://www.youtube.com/watch?v=Dp96RqTfDO0";

/**
 * Validates and normalizes an external HTTP(S) demo video URL, rejecting empty
 * strings, literal "undefined"/"null", and .env.example placeholder tokens.
 * Safe for both client and server bundles (zero server secret references).
 */
export function normalizeDemoVideoUrl(rawUrl?: string | null): string | null {
  const candidate = rawUrl?.trim();
  if (!candidate) return null;
  if (candidate === "undefined" || candidate === "null") return null;
  if (PLACEHOLDER_PATTERN.test(candidate)) return null;
  if (!/^https?:\/\//i.test(candidate)) return null;
  return candidate;
}

export function getAppUrl(): string {
  const configured =
    typeof process !== "undefined" ? process.env.NEXT_PUBLIC_APP_URL?.trim() : undefined;
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, "");
  }
  return "http://localhost:3000";
}

export function getDemoVideoUrl(): string {
  const candidates =
    typeof process !== "undefined"
      ? [process.env.NEXT_PUBLIC_DEMO_VIDEO_URL, process.env.DEMO_VIDEO_URL]
      : [];
  for (const candidate of candidates) {
    const normalized = normalizeDemoVideoUrl(candidate);
    if (normalized) {
      return normalized;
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
