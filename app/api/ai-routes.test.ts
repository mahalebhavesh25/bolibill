import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { createBillInLedger } from "@/lib/ledgerService";
import {
  executeKhataQuery,
  getIstCalendarDate,
} from "@/lib/services/khataQueryService";
import type { BillItem, LedgerBillRow } from "@/lib/types";
import { useIsolatedTestDb } from "@/test/helpers/testDb";
import { POST as ledgerQueryPost } from "./ledger/query/route";
import { POST as nudgePost } from "./nudges/dispatch/route";
import { POST as translatePost } from "./translate/route";

const SAMPLE_ITEMS: BillItem[] = [
  {
    id: "i1",
    name: "Asian Paints Royale",
    qty: 5,
    unit: "bucket",
    rate: 3200,
    ratePaise: 320000,
    subtotal: 16000,
    subtotalPaise: 1600000,
    needsReview: false,
    rateSource: "spoken",
  },
];

describe("AI & Multilingual API Routes (/api/translate, /api/ledger/query, /api/nudges/dispatch)", () => {
  useIsolatedTestDb({ prefix: "bolibill-ai-routes-" });

  describe("POST /api/translate", () => {
    it("translates offline across all 5 languages and rejects invalid JSON with 400", async () => {
      const badJson = await translatePost(
        new NextRequest("http://localhost:3000/api/translate", {
          method: "POST",
          body: "{bad",
        })
      );
      expect(badJson.status).toBe(400);
      expect((await badJson.json()).code).toBe("VALIDATION_ERROR");

      for (const [lang, expectedSnippet] of [
        ["en", "Asian Paints Royale"],
        ["hi", "एशियन पेंट्स रॉयल"],
        ["mr", "एशियन पेंट्स रॉयल"],
        ["kn", "ಏಷ್ಯನ್ ಪೇಂಟ್ಸ್ ರಾಯಲ್"],
        ["ta", "ஏசியன் பெயிண்ட்ஸ் ராயல்"],
      ] as const) {
        const res = await translatePost(
          new NextRequest("http://localhost:3000/api/translate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              items: SAMPLE_ITEMS,
              targetLang: lang,
              notes: "Valid 7 days",
            }),
          })
        );
        expect(res.status).toBe(200);
        const data = await res.json();
        expect(data.ok).toBe(true);
        expect(data.mode).toBe("local-zero-key");
        expect(data.items[0].translatedName).toContain(expectedSnippet);
        expect(data.items[0].qty).toBe(5);
        expect(data.items[0].rate).toBe(3200);
        expect(data.items[0].subtotalPaise).toBe(1600000);
      }
    });

    it("uses mocked Gemini cloud translation for unlisted items/notes while strictly locking numeric fields", async () => {
      process.env.GEMINI_API_KEY = "valid_gemini_key_1234";
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify([
                        "इटालियन इपॉक्सी ग्राउट",
                        "७ दिवसांसाठी वैध",
                      ]),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

      const unlistedItem: BillItem = {
        id: "i-unlisted",
        name: "Italian Epoxy Grout",
        qty: 5,
        unit: "bucket",
        rate: 3200,
        ratePaise: 320000,
        subtotal: 16000,
        subtotalPaise: 1600000,
        needsReview: false,
        rateSource: "spoken",
      };

      const res = await translatePost(
        new NextRequest("http://localhost:3000/api/translate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            items: [unlistedItem],
            notes: "Valid 7 days",
            targetLang: "mr",
          }),
        })
      );
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.mode).toBe("cloud");
      expect(data.items[0].translatedName).toBe("इटालियन इपॉक्सी ग्राउट");
      expect(data.translatedNotes).toBe("७ दिवसांसाठी वैध");
      // Deterministic numeric lock: qty, rate, and paise subtotals remain untouched
      expect(data.items[0].qty).toBe(5);
      expect(data.items[0].rate).toBe(3200);
      expect(data.items[0].ratePaise).toBe(320000);
      expect(data.items[0].subtotal).toBe(16000);
      expect(data.items[0].subtotalPaise).toBe(1600000);
    });
  });

  describe("POST /api/ledger/query & IST Calendar Helper", () => {
    it("computes IST (UTC+5:30) midnight boundary accurately in getIstCalendarDate & daily_sale", async () => {
      // 19:00 UTC on Dec 14 is 00:30 IST on Dec 15!
      expect(getIstCalendarDate("2026-12-14T19:00:00.000Z")).toBe("2026-12-15");
      // 18:00 UTC on Dec 14 is 23:30 IST on Dec 14
      expect(getIstCalendarDate("2026-12-14T18:00:00.000Z")).toBe("2026-12-14");
      expect(getIstCalendarDate("2026-12-15")).toBe("2026-12-15");

      // Bill created at 19:00 UTC Dec 14 counts as Dec 15 IST sale, NOT Dec 14 IST sale
      createBillInLedger({
        customerName: "Midnight Client",
        items: SAMPLE_ITEMS,
        createdAt: "2026-12-14T19:00:00.000Z",
      });

      const dec15Sale = await executeKhataQuery(
        { query: "Aaj ki kul sale?", responseLang: "en" },
        { now: new Date("2026-12-14T19:30:00.000Z") }
      );
      expect(dec15Sale.intent).toBe("daily_sale");
      expect(dec15Sale.answer).toContain("16,000");

      const dec14Sale = await executeKhataQuery(
        { query: "Aaj ki kul sale?", responseLang: "en" },
        { now: new Date("2026-12-14T18:00:00.000Z") }
      );
      expect(dec14Sale.answer).toContain("₹0");
    });

    it("resolves all 6 Khata intents, disambiguation, 5 responseLangs, cold-container merge, and 400 validation", async () => {
      // 400 on missing query or non-array bills
      const emptyQuery = await ledgerQueryPost(
        new NextRequest("http://localhost:3000/api/ledger/query", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query: "   " }),
        })
      );
      expect(emptyQuery.status).toBe(400);

      const badBills = await ledgerQueryPost(
        new NextRequest("http://localhost:3000/api/ledger/query", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query: "Aaj ki kul sale?", bills: "bad" }),
        })
      );
      expect(badBills.status).toBe(400);

      const r1 = createBillInLedger({
        customerName: "Ramesh Sharma",
        items: SAMPLE_ITEMS,
      });
      createBillInLedger({
        customerName: "Ramesh Patil",
        items: [
          {
            id: "i2",
            name: "Finolex Wire",
            qty: 2,
            unit: "coil",
            rate: 1850,
            subtotal: 3700,
            needsReview: false,
            rateSource: "spoken",
          },
        ],
      });

      // 1. pending_summary across all 5 languages
      for (const [lang, expected] of [
        ["en", "Total pending dues"],
        ["hi", "Kul pending udhaar"],
        ["mr", "एकूण येणे बाकी"],
        ["kn", "ಒಟ್ಟು ಬಾಕಿ ಮೊತ್ತ"],
        ["ta", "மொத்த பாக்கி தொகை"],
      ] as const) {
        const res = await ledgerQueryPost(
          new NextRequest("http://localhost:3000/api/ledger/query", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              query: "Kitna udhaar baaki hai?",
              responseLang: lang,
            }),
          })
        );
        expect(res.status).toBe(200);
        const data = await res.json();
        expect(data.intent).toBe("pending_summary");
        expect(data.answer).toContain(expected);
        expect(data.answer).toContain("19,700");
      }

      // 2. top_debtors
      const debtors = await (
        await ledgerQueryPost(
          new NextRequest("http://localhost:3000/api/ledger/query", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              query: "सबसे ज्यादा बाकी किसका है?",
              responseLang: "en",
            }),
          })
        )
      ).json();
      expect(debtors.intent).toBe("top_debtors");
      expect(debtors.answer).toContain("Ramesh Sharma");

      // 3. Ambiguous customer_balance -> needsDisambiguation: true
      const ambBal = await (
        await ledgerQueryPost(
          new NextRequest("http://localhost:3000/api/ledger/query", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ query: "Ramesh ka kitna baaki hai?" }),
          })
        )
      ).json();
      expect(ambBal.intent).toBe("customer_balance");
      expect(ambBal.needsDisambiguation).toBe(true);
      expect(ambBal.disambiguationOptions).toHaveLength(2);

      // 4. Ambiguous record_payment -> paymentIntent + disambiguationOptions
      const ambPay = await (
        await ledgerQueryPost(
          new NextRequest("http://localhost:3000/api/ledger/query", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ query: "Ramesh ne 2000 UPI jama kiya" }),
          })
        )
      ).json();
      expect(ambPay.intent).toBe("record_payment");
      expect(ambPay.needsDisambiguation).toBe(true);
      expect(ambPay.paymentIntent).toEqual({
        amountRupees: 2000,
        amountPaise: 200000,
        mode: "UPI",
      });

      // 5. send_reminder targets highest pending bill when no specific customer named
      const remind = await (
        await ledgerQueryPost(
          new NextRequest("http://localhost:3000/api/ledger/query", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ query: "Remind bhejo", responseLang: "en" }),
          })
        )
      ).json();
      expect(remind.intent).toBe("send_reminder");
      expect(remind.reminderBillId).toBe(r1.id);

      // 6. Cold-container client-supplied customer/bill merge
      const coldBill: LedgerBillRow = {
        ...r1,
        id: "bill_cold_client_only",
        customerId: "cust_cold_1",
        customerName: "Vikram Cold",
        grandTotalPaise: 500000,
        balanceDuePaise: 500000,
      };
      const merged = await (
        await ledgerQueryPost(
          new NextRequest("http://localhost:3000/api/ledger/query", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              query: "Vikram Cold ka kitna baaki hai?",
              responseLang: "en",
              bills: [coldBill],
              customers: [
                {
                  customerId: "cust_cold_1",
                  customerName: "Vikram Cold",
                  billCount: 1,
                  totalBilledPaise: 500000,
                  totalPaidPaise: 0,
                  runningBalancePaise: 500000,
                },
              ],
            }),
          })
        )
      ).json();
      expect(merged.matchedCustomerIds).toEqual(["cust_cold_1"]);
      expect(merged.answer).toContain("5,000");
    });
  });

  describe("POST /api/nudges/dispatch", () => {
    it("enforces 400/404 validation, final tone across languages, 429 cooldown + Retry-After, and cloud TTS audio", async () => {
      const missingId = await nudgePost(
        new NextRequest("http://localhost:3000/api/nudges/dispatch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tone: "final" }),
        })
      );
      expect(missingId.status).toBe(400);

      const unknownBill = await nudgePost(
        new NextRequest("http://localhost:3000/api/nudges/dispatch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ billId: "bill_missing_nudge", tone: "final" }),
        })
      );
      expect(unknownBill.status).toBe(404);
      expect((await unknownBill.json()).code).toBe("NOT_FOUND");

      const bill = createBillInLedger({
        customerName: "Nudge Customer",
        items: SAMPLE_ITEMS,
      });

      // Preview final tone in all 5 languages (does NOT trigger cooldown)
      for (const [lang, expected] of [
        ["en", "Final Reminder"],
        ["hi", "अंतिम रिमाइंडर"],
        ["mr", "अंतिम स्मरणपत्र"],
        ["kn", "ಅಂತಿಮ ಜ್ಞಾಪನೆ"],
        ["ta", "இறுதி நினைவூட்டல்"],
      ] as const) {
        const res = await nudgePost(
          new NextRequest("http://localhost:3000/api/nudges/dispatch", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              billId: bill.id,
              tone: "final",
              targetLang: lang,
              preview: true,
            }),
          })
        );
        expect(res.status).toBe(200);
        const data = await res.json();
        expect(data.tone).toBe("final");
        expect(data.message).toContain(expected);
        expect(data.nudgeId).toBeNull();
      }

      // Mocked Sarvam cloud synthesis returns mode: "cloud" + audioBase64
      process.env.SARVAM_API_KEY = "valid_sarvam_key_1234";
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        new Response(JSON.stringify({ audios: ["NUDGE_WAV_B64"] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      );

      const sent = await nudgePost(
        new NextRequest("http://localhost:3000/api/nudges/dispatch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            billId: bill.id,
            tone: "final",
            targetLang: "hi",
            preview: false,
          }),
        })
      );
      expect(sent.status).toBe(200);
      const sentJson = await sent.json();
      expect(sentJson.mode).toBe("cloud");
      expect(sentJson.audioBase64).toBe("NUDGE_WAV_B64");
      expect(sentJson.scriptFallback).toBeNull();

      // Immediate repeat same tone returns 429 NUDGE_COOLDOWN_ACTIVE + Retry-After header
      const throttled = await nudgePost(
        new NextRequest("http://localhost:3000/api/nudges/dispatch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            billId: bill.id,
            tone: "final",
            targetLang: "hi",
            preview: false,
          }),
        })
      );
      expect(throttled.status).toBe(429);
      expect(Number(throttled.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
      const throttledJson = await throttled.json();
      expect(throttledJson.ok).toBe(false);
      expect(throttledJson.code).toBe("NUDGE_COOLDOWN_ACTIVE");
    });
  });
});
