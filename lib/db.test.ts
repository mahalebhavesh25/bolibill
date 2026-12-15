import fs from "fs";
import os from "os";
import path from "path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { useIsolatedTestDb } from "@/test/helpers/testDb";
import {
  DEFAULT_BUSINESS_ID,
  DEFAULT_SHOP_NAME,
  DEFAULT_UPI_VPA,
  getDb,
  initializeDatabase,
  resetDbForTests,
  resolveDbPath,
} from "./db";

describe("Embedded SQLite Database (lib/db.ts)", () => {
  const dbCtx = useIsolatedTestDb({ prefix: "bolibill-db-" });

  it("exports standardized default business constants", () => {
    expect(DEFAULT_BUSINESS_ID).toBe("default");
    expect(DEFAULT_SHOP_NAME).toBe("Mahale Merchants");
    expect(DEFAULT_UPI_VPA).toBe("mahalemerchants@upi");
  });

  it("honors :memory:, honors writable BOLIBILL_DB_PATH, and falls back to tmpdir when path is unwritable", () => {
    process.env.BOLIBILL_DB_PATH = ":memory:";
    expect(resolveDbPath()).toBe(":memory:");

    const customPath = path.join(dbCtx.tmpDir, "nested", "custom.db");
    process.env.BOLIBILL_DB_PATH = customPath;
    expect(resolveDbPath()).toBe(customPath);

    // Placing a regular file where the parent directory would be created forces mkdirSync/write probe failure
    const blockingFile = path.join(dbCtx.tmpDir, "not-a-directory");
    fs.writeFileSync(blockingFile, "blocker");
    process.env.BOLIBILL_DB_PATH = path.join(blockingFile, "sub", "blocked.db");
    expect(resolveDbPath()).toBe(path.join(os.tmpdir(), "bolibill.db"));
  });

  it("reuses singleton per path, switches cleanly on path change, and resets via resetDbForTests", () => {
    const db1 = getDb();
    const db2 = getDb();
    expect(db2 === db1).toBe(true);

    // Switching BOLIBILL_DB_PATH without resetDbForTests closes prior connection and opens a new one
    process.env.BOLIBILL_DB_PATH = path.join(dbCtx.tmpDir, "second.db");
    const db3 = getDb();
    expect(db3 === db1).toBe(false);
    expect(() => db1.prepare("SELECT 1")).toThrow();
    expect(db3.prepare("SELECT 1 AS ok").get<{ ok?: number }>()?.ok).toBe(1);

    resetDbForTests();
    const db4 = getDb();
    expect(db4 === db3).toBe(false);
    expect(() => db3.prepare("SELECT 1")).toThrow();
    expect(db4.prepare("SELECT 1 AS ok").get<{ ok?: number }>()?.ok).toBe(1);
  });

  it("creates all tables, required indexes, and idempotent seed rows", () => {
    const db = getDb();

    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all<{ name?: string }>()
      .map((r) => r.name);

    expect(tables).toEqual(
      expect.arrayContaining([
        "business_profile",
        "customers",
        "bills",
        "payments",
        "rate_memory",
        "pilot_events",
        "whatsapp_messages",
        "nudges",
      ])
    );

    const indexes = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'index'")
      .all<{ name?: string }>()
      .map((r) => r.name);

    expect(indexes).toEqual(
      expect.arrayContaining([
        "idx_bills_customer",
        "idx_bills_status",
        "idx_bills_created_at",
        "idx_payments_bill",
        "idx_payments_reference",
        "idx_customers_phone_norm",
        "idx_customers_name_lower",
        "idx_whatsapp_messages_created",
        "idx_whatsapp_messages_bill",
        "idx_pilot_events_created",
        "idx_nudges_bill_tone",
      ])
    );

    const profile = db
      .prepare("SELECT * FROM business_profile WHERE id = ?")
      .get<{ shop_name?: string; upi_vpa?: string }>(DEFAULT_BUSINESS_ID);
    expect(profile?.shop_name).toBe(DEFAULT_SHOP_NAME);
    expect(profile?.upi_vpa).toBe(DEFAULT_UPI_VPA);

    const countBefore = db
      .prepare("SELECT COUNT(*) AS cnt FROM rate_memory")
      .get<{ cnt?: number }>()?.cnt;
    expect(countBefore).toBe(8);

    // Calling initializeDatabase again must be completely idempotent
    initializeDatabase(db, dbCtx.dbPath);
    const countAfter = db
      .prepare("SELECT COUNT(*) AS cnt FROM rate_memory")
      .get<{ cnt?: number }>()?.cnt;
    expect(countAfter).toBe(8);
  });

  it("migrates legacy table schemas idempotently and backfills phone_normalized", () => {
    const legacyDb = new DatabaseSync(":memory:");
    try {
      legacyDb.exec(`
        CREATE TABLE customers (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          phone TEXT,
          preferred_lang TEXT DEFAULT 'en',
          created_at TEXT NOT NULL
        );
        CREATE TABLE bills (
          id TEXT PRIMARY KEY,
          customer_id TEXT NOT NULL,
          version INT DEFAULT 1,
          parent_bill_id TEXT,
          doc_type TEXT NOT NULL,
          items_json TEXT NOT NULL,
          subtotal_paise INT NOT NULL,
          gst_paise INT NOT NULL,
          grand_total_paise INT NOT NULL,
          advance_paise INT NOT NULL,
          paid_paise INT DEFAULT 0,
          balance_due_paise INT NOT NULL,
          status TEXT NOT NULL,
          sha256_hash TEXT NOT NULL,
          approved_at TEXT,
          approved_by TEXT,
          created_at TEXT NOT NULL
        );
        CREATE TABLE pilot_events (
          id TEXT PRIMARY KEY,
          event_type TEXT NOT NULL,
          time_to_bill_ms INT,
          language TEXT,
          speak_fix_count INT DEFAULT 0,
          simulated INT DEFAULT 0,
          created_at TEXT NOT NULL
        );
        CREATE TABLE whatsapp_messages (
          id TEXT PRIMARY KEY,
          wamid TEXT UNIQUE,
          direction TEXT NOT NULL,
          phone TEXT,
          bill_id TEXT,
          payload_json TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        INSERT INTO customers (id, name, phone, preferred_lang, created_at)
        VALUES ('cust_legacy_1', 'Ramesh Legacy', '9876543210', 'hi', '2026-01-01T00:00:00.000Z');
      `);

      initializeDatabase(legacyDb, ":memory:");

      const customerCols = legacyDb
        .prepare("PRAGMA table_info(customers)")
        .all<{ name?: string }>()
        .map((c) => c.name);
      expect(customerCols).toEqual(
        expect.arrayContaining(["lang_overridden", "phone_normalized"])
      );

      const billCols = legacyDb
        .prepare("PRAGMA table_info(bills)")
        .all<{ name?: string }>()
        .map((c) => c.name);
      expect(billCols).toEqual(
        expect.arrayContaining([
          "bill_number",
          "business_id",
          "superseded_by_bill_id",
          "gst_enabled",
          "advance_pct",
          "short_seal",
          "hash_version",
          "disputed_at",
          "dispute_reason",
          "expires_at",
        ])
      );

      const migratedCustomer = legacyDb
        .prepare("SELECT phone_normalized FROM customers WHERE id = ?")
        .get<{ phone_normalized?: string }>("cust_legacy_1");
      expect(migratedCustomer?.phone_normalized).toBe("9876543210");
    } finally {
      legacyDb.close();
    }
  });
});
