import type { DatabaseSync } from "node:sqlite";
import {
  DEFAULT_BUSINESS_ID,
  DEFAULT_SHOP_NAME,
  DEFAULT_UPI_VPA,
  getDb,
} from "../db";
import type { BusinessProfileRecord, TargetLanguage } from "../types";
import { normalizeLedgerLang, withImmediateTransaction } from "./tx";

export function getBusinessProfileFromLedger(
  db: DatabaseSync = getDb()
): BusinessProfileRecord {
  const row = db
    .prepare("SELECT * FROM business_profile WHERE id = ? LIMIT 1")
    .get(DEFAULT_BUSINESS_ID);

  if (!row) {
    return {
      id: DEFAULT_BUSINESS_ID,
      shopName: DEFAULT_SHOP_NAME,
      upiVpa: DEFAULT_UPI_VPA,
      phone: null,
      defaultLang: "en",
      gstin: null,
      updatedAt: new Date().toISOString(),
    };
  }

  return {
    id: String(row.id),
    shopName: String(row.shop_name || DEFAULT_SHOP_NAME),
    upiVpa: String(row.upi_vpa || DEFAULT_UPI_VPA),
    phone: row.phone ? String(row.phone) : null,
    defaultLang: normalizeLedgerLang(row.default_lang, "en"),
    gstin: row.gstin ? String(row.gstin) : null,
    updatedAt: String(row.updated_at || ""),
  };
}

export function upsertBusinessProfileInLedger(
  input: {
    shopName?: string;
    upiVpa?: string;
    phone?: string | null;
    defaultLang?: TargetLanguage;
    gstin?: string | null;
  },
  db: DatabaseSync = getDb()
): BusinessProfileRecord {
  return withImmediateTransaction(db, () => {
    const curr = getBusinessProfileFromLedger(db);
    const now = new Date().toISOString();
    const next: BusinessProfileRecord = {
      id: DEFAULT_BUSINESS_ID,
      shopName: input.shopName?.trim() || curr.shopName,
      upiVpa: input.upiVpa?.trim() || curr.upiVpa,
      phone: input.phone !== undefined ? input.phone : curr.phone,
      defaultLang: input.defaultLang
        ? normalizeLedgerLang(input.defaultLang, curr.defaultLang)
        : curr.defaultLang,
      gstin: input.gstin !== undefined ? input.gstin : curr.gstin,
      updatedAt: now,
    };

    db.prepare(
      `INSERT INTO business_profile
        (id, shop_name, upi_vpa, phone, default_lang, gstin, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         shop_name = excluded.shop_name,
         upi_vpa = excluded.upi_vpa,
         phone = excluded.phone,
         default_lang = excluded.default_lang,
         gstin = excluded.gstin,
         updated_at = excluded.updated_at`
    ).run(
      DEFAULT_BUSINESS_ID,
      next.shopName,
      next.upiVpa,
      next.phone,
      next.defaultLang,
      next.gstin,
      next.updatedAt
    );

    return next;
  });
}
