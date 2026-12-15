import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, vi } from "vitest";
import { resetDbForTests } from "@/lib/db";

export const DEFAULT_ISOLATED_ENV_KEYS = [
  "BOLIBILL_DB_PATH",
  "GEMINI_API_KEY",
  "SARVAM_API_KEY",
  "WHATSAPP_TOKEN",
  "WHATSAPP_PHONE_NUMBER_ID",
  "WHATSAPP_VERIFY_TOKEN",
  "WHATSAPP_APP_SECRET",
  "PAYMENT_WEBHOOK_SECRET",
] as const;

export interface IsolatedDbContext {
  readonly tmpDir: string;
  readonly dbPath: string;
  switchDb(fileName?: string): string;
}

export interface UseIsolatedTestDbOptions {
  /** Prefix for the temporary directory created under os.tmpdir(). */
  prefix?: string;
  /** Environment variables to snapshot, clear before each test, and restore after. */
  envKeys?: readonly string[];
  /** Whether to call vi.restoreAllMocks() on teardown (default: true). */
  restoreMocks?: boolean;
}

/**
 * Registers Vitest beforeEach/afterEach hooks that isolate `BOLIBILL_DB_PATH`
 * in a unique temp directory, clear configured secret env vars for zero-key
 * determinism, reset the SQLite singleton, and remove temp files on teardown.
 */
export function useIsolatedTestDb(
  options: UseIsolatedTestDbOptions = {}
): IsolatedDbContext {
  const prefix = options.prefix ?? "bolibill-test-";
  const envKeys = options.envKeys ?? DEFAULT_ISOLATED_ENV_KEYS;
  const restoreMocks = options.restoreMocks ?? true;

  let tmpDir = "";
  let dbPath = "";
  const envBackup: Record<string, string | undefined> = {};

  beforeEach(() => {
    resetDbForTests();
    for (const key of envKeys) {
      envBackup[key] = process.env[key];
      delete process.env[key];
    }
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    dbPath = path.join(tmpDir, "ledger.db");
    process.env.BOLIBILL_DB_PATH = dbPath;
  });

  afterEach(() => {
    resetDbForTests();
    if (restoreMocks) {
      vi.restoreAllMocks();
    }
    for (const key of envKeys) {
      const prev = envBackup[key];
      if (prev === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = prev;
      }
    }
    if (tmpDir) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      tmpDir = "";
    }
    dbPath = "";
  });

  return {
    get tmpDir() {
      return tmpDir;
    },
    get dbPath() {
      return dbPath;
    },
    switchDb(fileName = `ledger-${Date.now()}.db`): string {
      resetDbForTests();
      dbPath = path.join(tmpDir, fileName);
      process.env.BOLIBILL_DB_PATH = dbPath;
      return dbPath;
    },
  };
}
