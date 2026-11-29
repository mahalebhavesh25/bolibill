const PLACEHOLDER_PATTERN =
  /^(your_|placeholder|changeme|replace_with|sk-your|<|xxx)/i;

/**
 * Lazy-reads an API key from process.env inside server handlers and ignores
 * empty strings or .env.example placeholder values.
 */
export function getConfiguredApiKey(
  name: "GEMINI_API_KEY" | "SARVAM_API_KEY"
): string | null {
  const raw = process.env[name]?.trim();
  if (!raw) return null;
  if (raw === "undefined" || raw === "null") return null;
  if (PLACEHOLDER_PATTERN.test(raw)) return null;
  if (raw.length < 12) return null;
  return raw;
}
