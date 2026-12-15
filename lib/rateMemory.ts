import crypto from "crypto";
import type { DatabaseSync } from "node:sqlite";
import { getDb } from "./db";
import { fromPaise, toPaise } from "./integrity";
import { withImmediateTransaction } from "./ledger/tx";
import type { BillItem, RateMemoryRecord } from "./types";

export function normalizeRateKey(name: string): string {
  return String(name || "")
    .toLowerCase()
    .replace(/[.,/#!$%^&*;:{}=\-_`~()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function rowToRateMemory(row: Record<string, unknown>): RateMemoryRecord {
  return {
    id: String(row.id),
    normalizedName: String(row.normalized_name),
    displayName: String(row.display_name),
    unit: String(row.unit),
    ratePaise: Number(row.rate_paise || 0),
    prevRatePaise:
      row.prev_rate_paise === null || row.prev_rate_paise === undefined
        ? null
        : Number(row.prev_rate_paise),
    usageCount: Number(row.usage_count || 1),
    updatedAt: String(row.updated_at || ""),
  };
}

export function listRateMemory(db: DatabaseSync = getDb()): RateMemoryRecord[] {
  const rows = db
    .prepare(
      "SELECT * FROM rate_memory ORDER BY usage_count DESC, updated_at DESC"
    )
    .all();
  return rows.map(rowToRateMemory);
}

const GENERIC_UNITS = new Set([
  "bucket",
  "coil",
  "peti",
  "dabba",
  "bag",
  "piece",
  "day",
  "unit",
  "job",
  "kg",
  "litre",
]);

/**
 * Fuzzy-matches an item name against stored rate_memory rows.
 * Prefers exact normalized key, then brand/item substring or shared distinctive tokens.
 */
export function fuzzyMatchRateMemory(
  rawName: string,
  db: DatabaseSync = getDb()
): RateMemoryRecord | null {
  const target = normalizeRateKey(rawName);
  if (!target) return null;

  const exactRow = db
    .prepare("SELECT * FROM rate_memory WHERE normalized_name = ? LIMIT 1")
    .get(target);
  if (exactRow) return rowToRateMemory(exactRow);

  const all = listRateMemory(db);
  // Direct containment for recognizable brand names (min 5 chars)
  for (const rec of all) {
    if (
      rec.normalizedName.length >= 5 &&
      target.length >= 5 &&
      (rec.normalizedName.includes(target) || target.includes(rec.normalizedName))
    ) {
      return rec;
    }
  }

  // Token similarity excluding generic trade units
  const targetTokens = target
    .split(" ")
    .filter((t) => t.length >= 3 && !GENERIC_UNITS.has(t));
  if (targetTokens.length === 0) return null;

  let best: RateMemoryRecord | null = null;
  let bestScore = 0;

  for (const rec of all) {
    const recTokens = rec.normalizedName
      .split(" ")
      .filter((t) => t.length >= 3 && !GENERIC_UNITS.has(t));
    if (recTokens.length === 0) continue;

    let overlap = 0;
    for (const tok of targetTokens) {
      if (recTokens.includes(tok)) {
        overlap += 1;
      }
    }
    if (overlap === 0) continue;

    // Require strong semantic coverage (either >=2 shared tokens, or single distinctive brand token matching >=50%)
    const score = overlap / Math.max(targetTokens.length, recTokens.length);
    const distinctiveSingle =
      overlap === 1 &&
      targetTokens.length <= 2 &&
      recTokens.length <= 2 &&
      recTokens[0] === targetTokens[0];

    if ((score >= 0.5 || overlap >= 2 || distinctiveSingle) && score > bestScore) {
      bestScore = score;
      best = rec;
    }
  }

  return best;
}

/**
 * Atomically upserts a spoken rate into rate_memory using ON CONFLICT inside an
 * IMMEDIATE transaction, returning previous rate (in rupees) if changed.
 */
export function upsertRateMemory(
  displayName: string,
  unit: string,
  rateRupees: number,
  db: DatabaseSync = getDb()
): { record: RateMemoryRecord; rateChangedFrom?: number } {
  const normalizedName = normalizeRateKey(displayName) || "misc item";
  const newRatePaise = toPaise(rateRupees);
  const cleanUnit = (unit || "unit").trim() || "unit";
  const cleanDisplayName = displayName.trim() || normalizedName;
  const now = new Date().toISOString();

  return withImmediateTransaction(db, () => {
    const existingRow = db
      .prepare("SELECT * FROM rate_memory WHERE normalized_name = ? LIMIT 1")
      .get(normalizedName);
    const existing = existingRow ? rowToRateMemory(existingRow) : null;
    const changed = Boolean(
      existing && existing.ratePaise > 0 && existing.ratePaise !== newRatePaise
    );

    const id = `rm_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`;
    db.prepare(
      `INSERT INTO rate_memory
        (id, normalized_name, display_name, unit, rate_paise, prev_rate_paise, usage_count, updated_at)
       VALUES (?, ?, ?, ?, ?, NULL, 1, ?)
       ON CONFLICT(normalized_name) DO UPDATE SET
         display_name = CASE
           WHEN TRIM(excluded.display_name) != '' THEN excluded.display_name
           ELSE rate_memory.display_name
         END,
         unit = excluded.unit,
         prev_rate_paise = CASE
           WHEN rate_memory.rate_paise > 0 AND rate_memory.rate_paise != excluded.rate_paise
             THEN rate_memory.rate_paise
           ELSE rate_memory.prev_rate_paise
         END,
         rate_paise = excluded.rate_paise,
         usage_count = rate_memory.usage_count + 1,
         updated_at = excluded.updated_at`
    ).run(id, normalizedName, cleanDisplayName, cleanUnit, newRatePaise, now);

    const saved = db
      .prepare("SELECT * FROM rate_memory WHERE normalized_name = ? LIMIT 1")
      .get(normalizedName)!;

    return {
      record: rowToRateMemory(saved),
      rateChangedFrom:
        changed && existing ? fromPaise(existing.ratePaise) : undefined,
    };
  });
}

/**
 * Reconciles spoken bill items against merchant rate_memory:
 * - Spoken positive rate -> updates rate_memory and flags rateChangedFrom if changed.
 * - Omitted rate (<= 0) -> populates fuzzy-matched rate ("memory" / "Last rate · confirm")
 *   or tags unknown items as rateSource: "tbd" ("Rate TBD").
 */
export function reconcileItemRates(
  items: BillItem[],
  db: DatabaseSync = getDb()
): BillItem[] {
  return items.map((item) => {
    const qty = Number.isFinite(item.qty) && item.qty > 0 ? item.qty : 1;

    if (typeof item.rate === "number" && Number.isFinite(item.rate) && item.rate > 0) {
      const ratePaise = toPaise(item.rate);
      const { rateChangedFrom } = upsertRateMemory(
        item.name,
        item.unit,
        item.rate,
        db
      );
      const subtotalPaise = Math.round(qty * ratePaise);
      return {
        ...item,
        qty,
        ratePaise,
        subtotalPaise,
        subtotal: fromPaise(subtotalPaise),
        rateSource: "spoken",
        rateChangedFrom,
        needsReview: false,
        warning: undefined,
      };
    }

    const match = fuzzyMatchRateMemory(item.name, db);
    if (match && match.ratePaise > 0) {
      const rate = fromPaise(match.ratePaise);
      const subtotalPaise = Math.round(qty * match.ratePaise);
      return {
        ...item,
        qty,
        unit: !item.unit || item.unit === "unit" ? match.unit : item.unit,
        rate,
        ratePaise: match.ratePaise,
        subtotalPaise,
        subtotal: fromPaise(subtotalPaise),
        rateSource: "memory",
        needsReview: true,
        warning: "Last rate · confirm",
      };
    }

    return {
      ...item,
      qty,
      rate: 0,
      ratePaise: 0,
      subtotal: 0,
      subtotalPaise: 0,
      rateSource: "tbd",
      needsReview: true,
      warning: "Rate TBD",
    };
  });
}
