import type { DatabaseSync } from "node:sqlite";
import { getDb } from "./db";

const CORE_TRADE_UNITS = [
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

/**
 * Collects the merchant's top N recurring material names, brands, and Indian
 * trade units from SQLite `rate_memory` and historical `bills` for Saaras v4 keyterm biasing.
 */
export function getTopTradeKeyterms(
  limit = 50,
  db: DatabaseSync = getDb()
): string[] {
  const maxTerms = Math.max(1, Math.min(100, Math.round(limit)));
  const seen = new Set<string>();
  const terms: string[] = [];

  const pushTerm = (raw?: string | null) => {
    const clean = String(raw || "").replace(/\s+/g, " ").trim();
    if (!clean || clean.length < 2 || clean.length > 48) return;
    if (/\b\d{3,}\b/.test(clean) || /[^\x00-\x7F].*\d/.test(clean)) return;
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
      .all() as Array<{ display_name?: string; unit?: string }>;

    for (const row of rateRows) {
      pushTerm(row.display_name);
      if (terms.length >= maxTerms) return terms.slice(0, maxTerms);
    }

    const billRows = db
      .prepare("SELECT items_json FROM bills ORDER BY created_at DESC LIMIT 40")
      .all() as Array<{ items_json?: string }>;

    for (const row of billRows) {
      if (!row.items_json) continue;
      try {
        const items = JSON.parse(row.items_json) as Array<{
          name?: string;
          unit?: string;
        }>;
        for (const it of items) {
          pushTerm(it.name);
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
