export {
  DEFAULT_DEMO_VIDEO_URL,
  extractYouTubeVideoId,
  getAppUrl,
  getDemoVideoUrl,
  normalizeDemoVideoUrl,
  toYouTubeEmbedUrl,
} from "./publicConfig";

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
  if (typeof process === "undefined" || !process.env) return null;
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
