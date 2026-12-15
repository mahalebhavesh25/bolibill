import type { DatabaseSync } from "node:sqlite";
import { getDb } from "./db";

const CORE_TRADE_UNITS: ReadonlyArray<string> = [
  "bucket",
  "dabba",
  "peti",
  "coil",
  "sqft",
  "bag",
  "piece",
  "kg",
  "litre",
  "day",
  "running feet",
];

function hasNonAsciiBeforeDigit(text: string): boolean {
  let seenNonAscii = false;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code > 0x7f) {
      seenNonAscii = true;
    } else if (seenNonAscii && code >= 0x30 && code <= 0x39) {
      return true;
    }
  }
  return false;
}

/**
 * Collects the merchant's top N recurring material names, brands, and Indian
 * trade units from SQLite `rate_memory` and historical `bills` for Saaras v4 keyterm biasing.
 */
export function getTopTradeKeyterms(
  limit = 50,
  db: DatabaseSync = getDb()
): string[] {
  const safeLimit = Number.isFinite(limit) ? limit : 50;
  const maxTerms = Math.max(1, Math.min(100, Math.round(safeLimit)));
  const seen = new Set<string>();
  const terms: string[] = [];

  const pushTerm = (raw?: string | null): void => {
    const clean = String(raw || "").replace(/\s+/g, " ").trim();
    if (!clean || clean.length < 2 || clean.length > 48) return;
    if (/\b\d{3,}\b/.test(clean) || hasNonAsciiBeforeDigit(clean)) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    terms.push(clean);
  };

  try {
    const rateRows = db
      .prepare(
        "SELECT display_name, unit FROM rate_memory ORDER BY usage_count DESC, updated_at DESC LIMIT 60"
      )
      .all<{ display_name?: string; unit?: string }>();

    for (const row of rateRows) {
      pushTerm(row.display_name);
      if (terms.length >= maxTerms) return terms.slice(0, maxTerms);
    }

    const billRows = db
      .prepare("SELECT items_json FROM bills ORDER BY created_at DESC LIMIT 40")
      .all<{ items_json?: string }>();

    for (const row of billRows) {
      if (!row.items_json) continue;
      try {
        const parsed: unknown = JSON.parse(row.items_json);
        if (!Array.isArray(parsed)) continue;
        for (const it of parsed as Array<{ name?: string; unit?: string }>) {
          pushTerm(it?.name);
          if (terms.length >= maxTerms) return terms.slice(0, maxTerms);
        }
      } catch {
        // Skip malformed historical item JSON
      }
    }
  } catch {
    // Fall back gracefully to core units if DB query fails
  }

  for (const unit of CORE_TRADE_UNITS) {
    pushTerm(unit);
    if (terms.length >= maxTerms) break;
  }

  return terms.slice(0, maxTerms);
}
