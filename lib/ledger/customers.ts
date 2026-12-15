import type { DatabaseSync } from "node:sqlite";
import { getDb } from "../db";
import type { CustomerRecord } from "../types";
import {
  makeEntityId,
  normalizeLedgerLang,
  normalizePhoneDigits,
  rowToCustomer,
  withImmediateTransaction,
} from "./tx";

export function findCustomerByName(
  name: string,
  db: DatabaseSync = getDb()
): CustomerRecord | null {
  const cleanName = (name || "").trim();
  if (!cleanName) return null;
  const row = db
    .prepare("SELECT * FROM customers WHERE LOWER(name) = LOWER(?) LIMIT 1")
    .get(cleanName);
  return row ? rowToCustomer(row) : null;
}

export function updateCustomerPreferredLang(
  customerIdOrName: string,
  lang: string,
  db: DatabaseSync = getDb()
): CustomerRecord | null {
  const key = (customerIdOrName || "").trim();
  if (!key) return null;
  const normalizedLang = normalizeLedgerLang(lang, "hi");

  return withImmediateTransaction(db, () => {
    const row = db
      .prepare(
        "SELECT * FROM customers WHERE id = ? OR LOWER(name) = LOWER(?) LIMIT 1"
      )
      .get(key, key);
    if (!row) return null;
    db.prepare(
      "UPDATE customers SET preferred_lang = ?, lang_overridden = 1 WHERE id = ?"
    ).run(normalizedLang, row.id);
    const updated = db
      .prepare("SELECT * FROM customers WHERE id = ? LIMIT 1")
      .get(row.id);
    return updated ? rowToCustomer(updated) : null;
  });
}

export function findOrCreateCustomer(
  name: string,
  phone?: string | null,
  preferredLang = "hi",
  db: DatabaseSync = getDb(),
  langOverridden = false
): CustomerRecord {
  const cleanName = (name || "Walk-in Customer").trim() || "Walk-in Customer";
  const cleanPhone = normalizePhoneDigits(phone);
  const safeLang = normalizeLedgerLang(preferredLang, "hi");

  return withImmediateTransaction(db, () => {
    // Match explicit customer names before phone lookup so forwarded orders from one
    // contractor's WhatsApp number never collapse distinct customers into one account.
    if (cleanName.toLowerCase() !== "walk-in customer") {
      const byName = db
        .prepare("SELECT * FROM customers WHERE LOWER(name) = LOWER(?) LIMIT 1")
        .get(cleanName);
      if (byName) {
        if (cleanPhone && !byName.phone) {
          db.prepare(
            "UPDATE customers SET phone = ?, phone_normalized = ? WHERE id = ?"
          ).run(cleanPhone, cleanPhone, byName.id);
          byName.phone = cleanPhone;
          byName.phone_normalized = cleanPhone;
        }
        if (langOverridden) {
          db.prepare(
            "UPDATE customers SET preferred_lang = ?, lang_overridden = 1 WHERE id = ?"
          ).run(safeLang, byName.id);
          byName.preferred_lang = safeLang;
          byName.lang_overridden = 1;
        }
        return rowToCustomer(byName);
      }
    }

    if (cleanPhone && cleanName.toLowerCase() === "walk-in customer") {
      const byPhone = db
        .prepare(
          "SELECT * FROM customers WHERE phone_normalized = ? OR phone = ? LIMIT 1"
        )
        .get(cleanPhone, cleanPhone);
      if (byPhone) {
        if (langOverridden) {
          db.prepare(
            "UPDATE customers SET preferred_lang = ?, lang_overridden = 1 WHERE id = ?"
          ).run(safeLang, byPhone.id);
          byPhone.preferred_lang = safeLang;
          byPhone.lang_overridden = 1;
        }
        return rowToCustomer(byPhone);
      }
    }

    const id = makeEntityId("cust");
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO customers (id, name, phone, phone_normalized, preferred_lang, lang_overridden, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      cleanName,
      cleanPhone,
      cleanPhone,
      safeLang,
      langOverridden ? 1 : 0,
      now
    );

    return {
      id,
      name: cleanName,
      phone: cleanPhone,
      phoneNormalized: cleanPhone,
      preferredLang: safeLang,
      preferredLangExplicit: langOverridden,
      createdAt: now,
    };
  });
}

export function listCustomers(db: DatabaseSync = getDb()): CustomerRecord[] {
  const rows = db
    .prepare("SELECT * FROM customers ORDER BY created_at DESC")
    .all();
  return rows.map(rowToCustomer);
}
