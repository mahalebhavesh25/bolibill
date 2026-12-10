import fs from "fs";
import os from "os";
import path from "path";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { getDb, resetDbForTests } from "./db";
import {
  fuzzyMatchRateMemory,
  listRateMemory,
  normalizeRateKey,
  reconcileItemRates,
} from "./rateMemory";
import { getTopTradeKeyterms } from "./tradeVocabulary";
import type { BillItem } from "./types";

describe("F1/F2/AB4 SQLite Rate Memory & Dynamic Trade Vocabulary", () => {
  let tmpDir: string;
  const prevDbPath = process.env.BOLIBILL_DB_PATH;

  beforeEach(() => {
    resetDbForTests();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bolibill-rm-"));
    process.env.BOLIBILL_DB_PATH = path.join(tmpDir, "test.db");
  });

  afterEach(() => {
    resetDbForTests();
    if (prevDbPath === undefined) {
      delete process.env.BOLIBILL_DB_PATH;
    } else {
      process.env.BOLIBILL_DB_PATH = prevDbPath;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("auto-migrates schema and pre-seeds 8 Indian contractor items on empty DB", () => {
    const db = getDb();
    const seeds = listRateMemory(db);
    expect(seeds.length).toBeGreaterThanOrEqual(8);
    expect(seeds.map((s) => s.normalizedName)).toEqual(
      expect.arrayContaining([
        "asian paints royale",
        "finolex wire",
        "anchor switches",
        "dr fixit",
        "ultratech cement",
        "birla putty",
        "astral cpvc pipe",
        "painter labour",
      ])
    );
  });

  it("normalizes item keys cleanly and fuzzy-matches known contractor brands", () => {
    const db = getDb();
    expect(normalizeRateKey("Dr. Fixit (1L)")).toBe("dr fixit 1l");
    expect(fuzzyMatchRateMemory("Finolex Wire", db)?.ratePaise).toBe(185000);
    expect(fuzzyMatchRateMemory("Ultratech Cement", db)?.ratePaise).toBe(41000);
    expect(fuzzyMatchRateMemory("Birla Putty", db)?.ratePaise).toBe(95000);
    expect(fuzzyMatchRateMemory("Unknown Venetian Plaster", db)).toBeNull();
  });

  it("populates omitted rates from rate_memory ('memory') and flags unknown unpriced items as 'tbd'", () => {
    const db = getDb();
    const items: BillItem[] = [
      {
        id: "1",
        name: "Ultratech Cement",
        qty: 10,
        unit: "bag",
        rate: 0,
        subtotal: 0,
        needsReview: true,
      },
      {
        id: "2",
        name: "Italian Granite Adhesive",
        qty: 3,
        unit: "bag",
        rate: 0,
        subtotal: 0,
        needsReview: true,
      },
    ];

    const reconciled = reconcileItemRates(items, db);
    expect(reconciled[0].rateSource).toBe("memory");
    expect(reconciled[0].rate).toBe(410);
    expect(reconciled[0].subtotal).toBe(4100);
    expect(reconciled[0].warning).toBe("Last rate · confirm");

    expect(reconciled[1].rateSource).toBe("tbd");
    expect(reconciled[1].rate).toBe(0);
    expect(reconciled[1].warning).toBe("Rate TBD");
  });

  it("tracks spoken price changes with rateChangedFrom and updates rate_memory usage_count", () => {
    const db = getDb();
    const updated = reconcileItemRates(
      [
        {
          id: "1",
          name: "Ultratech Cement",
          qty: 5,
          unit: "bag",
          rate: 430,
          subtotal: 2150,
          needsReview: false,
        },
      ],
      db
    );
    expect(updated[0].rateSource).toBe("spoken");
    expect(updated[0].rateChangedFrom).toBe(410);

    const row = fuzzyMatchRateMemory("Ultratech Cement", db);
    expect(row?.ratePaise).toBe(43000);
    expect(row?.prevRatePaise).toBe(41000);
    expect(row?.usageCount).toBe(2);
  });

  it("builds top-50 trade keyterms dynamically from SQLite rate_memory and trade units (AB4)", () => {
    const db = getDb();
    reconcileItemRates(
      [
        {
          id: "9",
          name: "Berger WeatherCoat",
          qty: 4,
          unit: "bucket",
          rate: 2900,
          subtotal: 11600,
          needsReview: false,
        },
      ],
      db
    );
    const terms = getTopTradeKeyterms(50, db);
    expect(terms.length).toBeGreaterThanOrEqual(8);
    expect(terms.length).toBeLessThanOrEqual(50);
    expect(terms).toContain("Berger WeatherCoat");
    expect(terms).toContain("Asian Paints Royale");
    expect(terms).toContain("bucket");
  });
});
