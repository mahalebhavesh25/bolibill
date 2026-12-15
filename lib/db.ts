import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import { DatabaseSync } from "node:sqlite";

export const DEFAULT_BUSINESS_ID = "default";
export const DEFAULT_SHOP_NAME = "Mahale Merchants";
export const DEFAULT_UPI_VPA = "mahalemerchants@upi";

const SQL_IDENTIFIER_REGEX = /^[a-z_][a-z0-9_]*$/i;

const globalForDb = globalThis as unknown as {
  __bolibillDb?: DatabaseSync;
  __bolibillDbPath?: string;
};

function canUseDirectory(dirPath: string): boolean {
  try {
    fs.mkdirSync(dirPath, { recursive: true });
    const suffix = crypto.randomBytes(4).toString("hex");
    const probe = path.join(
      dirPath,
      `.write-probe-${process.pid}-${Date.now()}-${suffix}`
    );
    fs.writeFileSync(probe, "ok");
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolves the embedded SQLite database location, honoring BOLIBILL_DB_PATH
 * and falling back safely to /tmp/bolibill.db (or os.tmpdir()) on read-only hosts.
 */
export function resolveDbPath(): string {
  const requested = process.env.BOLIBILL_DB_PATH?.trim();
  if (requested === ":memory:") return ":memory:";

  const primary = requested || "/app/data/bolibill.db";
  if (canUseDirectory(path.dirname(primary))) {
    return primary;
  }

  const tmpFallback = path.join(os.tmpdir(), "bolibill.db");
  canUseDirectory(path.dirname(tmpFallback));
  return tmpFallback;
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS business_profile (
  id TEXT PRIMARY KEY,
  shop_name TEXT NOT NULL,
  upi_vpa TEXT NOT NULL,
  phone TEXT,
  default_lang TEXT DEFAULT 'en',
  gstin TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT,
  phone_normalized TEXT,
  preferred_lang TEXT DEFAULT 'en',
  lang_overridden INT DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bills (
  id TEXT PRIMARY KEY,
  bill_number TEXT,
  business_id TEXT DEFAULT 'default',
  customer_id TEXT NOT NULL,
  version INT DEFAULT 1,
  parent_bill_id TEXT,
  superseded_by_bill_id TEXT,
  doc_type TEXT NOT NULL,
  source_lang TEXT DEFAULT 'hi-IN',
  detected_lang TEXT,
  customer_lang TEXT,
  lang_source TEXT DEFAULT 'default',
  items_json TEXT NOT NULL,
  subtotal_paise INT NOT NULL,
  gst_paise INT NOT NULL,
  grand_total_paise INT NOT NULL,
  advance_paise INT NOT NULL,
  paid_paise INT DEFAULT 0,
  balance_due_paise INT NOT NULL,
  gst_enabled INT DEFAULT 0,
  advance_pct INT DEFAULT 0,
  status TEXT NOT NULL,
  sha256_hash TEXT NOT NULL,
  short_seal TEXT,
  hash_version INT DEFAULT 1,
  approved_at TEXT,
  approved_by TEXT,
  disputed_at TEXT,
  dispute_reason TEXT,
  expires_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  bill_id TEXT NOT NULL,
  amount_paise INT NOT NULL,
  mode TEXT NOT NULL,
  reference TEXT,
  simulated INT DEFAULT 0,
  paid_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rate_memory (
  id TEXT PRIMARY KEY,
  normalized_name TEXT UNIQUE NOT NULL,
  display_name TEXT NOT NULL,
  unit TEXT NOT NULL,
  rate_paise INT NOT NULL,
  prev_rate_paise INT,
  usage_count INT DEFAULT 1,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS pilot_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  time_to_bill_ms INT,
  language TEXT,
  speak_fix_count INT DEFAULT 0,
  bill_id TEXT,
  customer_id TEXT,
  simulated INT DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS whatsapp_messages (
  id TEXT PRIMARY KEY,
  wamid TEXT UNIQUE,
  direction TEXT NOT NULL,
  phone TEXT,
  bill_id TEXT,
  payload_json TEXT NOT NULL,
  delivery_status TEXT DEFAULT 'sent',
  retry_count INT DEFAULT 0,
  next_retry_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS nudges (
  id TEXT PRIMARY KEY,
  bill_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  tone TEXT NOT NULL,
  target_lang TEXT NOT NULL,
  channel TEXT DEFAULT 'whatsapp',
  delivery_status TEXT DEFAULT 'pending',
  retry_count INT DEFAULT 0,
  next_retry_at TEXT,
  sent_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_bills_customer ON bills(customer_id);
CREATE INDEX IF NOT EXISTS idx_bills_status ON bills(status);
CREATE INDEX IF NOT EXISTS idx_bills_created_at ON bills(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_bill ON payments(bill_id);
CREATE INDEX IF NOT EXISTS idx_customers_name_lower ON customers(LOWER(name));
CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_created ON whatsapp_messages(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_bill ON whatsapp_messages(bill_id);
CREATE INDEX IF NOT EXISTS idx_pilot_events_created ON pilot_events(created_at DESC);
`;

const SEED_RATE_MEMORY_ITEMS: ReadonlyArray<{
  id: string;
  normalizedName: string;
  displayName: string;
  unit: string;
  ratePaise: number;
}> = [
  {
    id: "rm_seed_royale",
    normalizedName: "asian paints royale",
    displayName: "Asian Paints Royale",
    unit: "bucket",
    ratePaise: 320000,
  },
  {
    id: "rm_seed_finolex",
    normalizedName: "finolex wire",
    displayName: "Finolex Wire",
    unit: "coil",
    ratePaise: 185000,
  },
  {
    id: "rm_seed_anchor",
    normalizedName: "anchor switches",
    displayName: "Anchor Switches",
    unit: "peti",
    ratePaise: 180000,
  },
  {
    id: "rm_seed_dr_fixit",
    normalizedName: "dr fixit",
    displayName: "Dr. Fixit",
    unit: "dabba",
    ratePaise: 125000,
  },
  {
    id: "rm_seed_ultratech",
    normalizedName: "ultratech cement",
    displayName: "Ultratech Cement",
    unit: "bag",
    ratePaise: 41000,
  },
  {
    id: "rm_seed_birla_putty",
    normalizedName: "birla putty",
    displayName: "Birla Putty",
    unit: "bag",
    ratePaise: 95000,
  },
  {
    id: "rm_seed_astral_cpvc",
    normalizedName: "astral cpvc pipe",
    displayName: "Astral CPVC Pipe",
    unit: "piece",
    ratePaise: 32000,
  },
  {
    id: "rm_seed_painter_labour",
    normalizedName: "painter labour",
    displayName: "Painter Labour",
    unit: "day",
    ratePaise: 80000,
  },
];

function ensureColumns(
  db: DatabaseSync,
  table: string,
  columnDefs: Array<[string, string]>
): void {
  if (!SQL_IDENTIFIER_REGEX.test(table)) {
    throw new Error(`Invalid SQL table identifier: ${table}`);
  }
  const cols = db
    .prepare(`PRAGMA table_info(${table})`)
    .all<{ name?: string }>();
  const existing = new Set(cols.map((c) => String(c.name || "")));
  for (const [colName, colType] of columnDefs) {
    if (!SQL_IDENTIFIER_REGEX.test(colName)) {
      throw new Error(`Invalid SQL column identifier: ${colName}`);
    }
    if (!existing.has(colName)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${colName} ${colType};`);
    }
  }
}

function seedDefaultBusinessProfile(db: DatabaseSync): void {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT OR IGNORE INTO business_profile
      (id, shop_name, upi_vpa, phone, default_lang, gstin, updated_at)
     VALUES (?, ?, ?, NULL, 'en', NULL, ?)`
  ).run(DEFAULT_BUSINESS_ID, DEFAULT_SHOP_NAME, DEFAULT_UPI_VPA, now);
}

function seedInitialRateMemory(db: DatabaseSync): void {
  const row = db
    .prepare("SELECT COUNT(*) AS cnt FROM rate_memory")
    .get<{ cnt?: number }>();
  if ((row?.cnt ?? 0) > 0) return;

  const now = new Date().toISOString();
  const stmt = db.prepare(
    `INSERT OR IGNORE INTO rate_memory
      (id, normalized_name, display_name, unit, rate_paise, prev_rate_paise, usage_count, updated_at)
     VALUES (?, ?, ?, ?, ?, NULL, 1, ?)`
  );
  for (const seed of SEED_RATE_MEMORY_ITEMS) {
    stmt.run(
      seed.id,
      seed.normalizedName,
      seed.displayName,
      seed.unit,
      seed.ratePaise,
      now
    );
  }
}

export function initializeDatabase(db: DatabaseSync, dbPath: string): void {
  if (dbPath !== ":memory:") {
    try {
      db.exec("PRAGMA journal_mode = WAL;");
    } catch {
      // Ignore if host filesystem disallows WAL sidecar
    }
  }
  db.exec("PRAGMA busy_timeout = 3000;");
  db.exec(SCHEMA_SQL);

  // Safe idempotent column migrations for pre-existing databases
  ensureColumns(db, "customers", [
    ["lang_overridden", "INT DEFAULT 0"],
    ["phone_normalized", "TEXT"],
  ]);

  ensureColumns(db, "bills", [
    ["bill_number", "TEXT"],
    ["business_id", "TEXT DEFAULT 'default'"],
    ["superseded_by_bill_id", "TEXT"],
    ["source_lang", "TEXT DEFAULT 'hi-IN'"],
    ["detected_lang", "TEXT"],
    ["customer_lang", "TEXT"],
    ["lang_source", "TEXT DEFAULT 'default'"],
    ["gst_enabled", "INT DEFAULT 0"],
    ["advance_pct", "INT DEFAULT 0"],
    ["short_seal", "TEXT"],
    ["hash_version", "INT DEFAULT 1"],
    ["disputed_at", "TEXT"],
    ["dispute_reason", "TEXT"],
    ["expires_at", "TEXT"],
  ]);

  ensureColumns(db, "pilot_events", [
    ["bill_id", "TEXT"],
    ["customer_id", "TEXT"],
  ]);

  ensureColumns(db, "whatsapp_messages", [
    ["delivery_status", "TEXT DEFAULT 'sent'"],
    ["retry_count", "INT DEFAULT 0"],
    ["next_retry_at", "TEXT"],
  ]);

  // Unique gateway UTR / reference index (non-null only) and lookup indexes
  db.exec(
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_reference ON payments(reference) WHERE reference IS NOT NULL;"
  );
  db.exec(
    "CREATE INDEX IF NOT EXISTS idx_customers_phone_norm ON customers(phone_normalized);"
  );
  db.exec(
    "CREATE INDEX IF NOT EXISTS idx_customers_name_lower ON customers(LOWER(name));"
  );
  db.exec(
    "CREATE INDEX IF NOT EXISTS idx_bills_created_at ON bills(created_at DESC);"
  );
  db.exec(
    "CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_created ON whatsapp_messages(created_at DESC);"
  );
  db.exec(
    "CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_bill ON whatsapp_messages(bill_id);"
  );
  db.exec(
    "CREATE INDEX IF NOT EXISTS idx_pilot_events_created ON pilot_events(created_at DESC);"
  );
  db.exec(
    "CREATE INDEX IF NOT EXISTS idx_nudges_bill_tone ON nudges(bill_id, tone, created_at);"
  );

  // Backfill phone_normalized for any pre-existing customer rows
  db.exec(
    "UPDATE customers SET phone_normalized = phone WHERE phone IS NOT NULL AND phone_normalized IS NULL;"
  );

  seedDefaultBusinessProfile(db);
  seedInitialRateMemory(db);
}

/**
 * Returns the active embedded SQLite DatabaseSync connection, auto-migrating
 * schema tables and default seed rows on first open.
 */
export function getDb(): DatabaseSync {
  const targetPath = resolveDbPath();
  if (globalForDb.__bolibillDb && globalForDb.__bolibillDbPath === targetPath) {
    return globalForDb.__bolibillDb;
  }

  if (globalForDb.__bolibillDb) {
    try {
      globalForDb.__bolibillDb.close();
    } catch {
      // ignore close errors during test path swaps
    }
  }

  const db = new DatabaseSync(targetPath);
  initializeDatabase(db, targetPath);

  globalForDb.__bolibillDb = db;
  globalForDb.__bolibillDbPath = targetPath;
  return db;
}

export function resetDbForTests(): void {
  if (globalForDb.__bolibillDb) {
    try {
      globalForDb.__bolibillDb.close();
    } catch {
      // ignore
    }
  }
  globalForDb.__bolibillDb = undefined;
  globalForDb.__bolibillDbPath = undefined;
}
