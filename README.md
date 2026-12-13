# BoliBill — Bolkar Bill Banao

> **Scaler × Wispr Flow Hackathon ("India Runs on Voice") — Round 3 Finale (Bengaluru · 13 Dec 2026)**  
> Track: *Livelihoods & Small Business*

BoliBill turns a 15-second voice note in **5 Indian languages + Auto detection** (`Auto / हिन्दी / मराठी / ಕನ್ನಡ / தமிழ் / English`) into a **SHA-256 tamper-sealed**, itemized bilingual Estimate/Invoice PDF with an embedded UPI QR code, a zero-login Buyer Sign-Off portal (`/verify/[billId]`), a 5-language Owner/Buyer Khata & Dues ledger, and closed-loop WhatsApp/UPI webhook reconciliation.

<p align="center">
  <img src="docs/poster.png" width="760" alt="BoliBill Round 3 Finale Poster" />
</p>

<p align="center">
  <a href="docs/ARCHITECTURE.md">Architecture Docs</a> ·
  <a href="docs/architecture.html">Visual Architecture</a> ·
  <a href="docs/UML.md">Complete UML Diagrams</a> ·
  <a href="docs/BoliBill-Pitch-Deck.pdf">Pitch Deck PDF</a>
</p>

---

## 1-Command Zero-Key Docker Startup

No `.env` file and no API keys required:

```bash
docker compose up --build
```

Then open **http://localhost:3000** (and verify health at `http://localhost:3000/api/health`).

---

## Dual-Mode Hybrid Voice Architecture

| Mode | Condition | STT / TTS Engine | Parser & Deterministic Math |
| :--- | :--- | :--- | :--- |
| **Local Zero-Key (Default)** | No `.env` / no API keys | Single-stream `MediaRecorder` / Web `SpeechRecognition` (`detectTranscriptLanguage()`) + Wispr Flow / Text fallback + `speechSynthesis` readback | Deterministic `lib/voiceParser.ts` + `lib/paise.ts` integer-paise arithmetic |
| **Hybrid Cloud (Optional)** | `SARVAM_API_KEY` and/or `GEMINI_API_KEY` set in env | Server `/api/voice` (`saaras:v4` codemix with top-50 trade keyterms `-> saarika:v2.5`, `bulbul:v4-flash -> v3 -> v2` TTS) with local fallback | Server `/api/parse` & `/api/ledger/query` (`gemini-3.5-flash-lite -> gemini-3.1-flash-lite` JSON NLU only; else `lib/voiceParser.ts`) + `calculateBillTotals()` |

All API keys remain strictly server-side (`process.env.SARVAM_API_KEY` and `process.env.GEMINI_API_KEY` are lazy-checked only inside API routes). Every line subtotal, 18% GST calculation, grand total, partial payment, and running balance is computed strictly in TypeScript integer-paise arithmetic—never by an LLM. Default shop branding starts cleanly as **Mahale Merchants** (`mahalemerchants@upi`).

---

## Core Features

1. **Bolkar Bill Banao (`Create` Tab + Fixed `100dvh` Bottom Nav)**
   - Floating `76px` pulsing hero mic with 5-bar `AudioContext` RMS equalizer, **6-locale voice input chip strip** (`Auto | हिन्दी | मराठी | ಕನ್ನಡ | தமிழ் | English`), and collapsible **Wispr Flow / Text Dictation** fallback drawer.
   - **3 Preloaded Quick Demo Scenarios** + **Recent Customer Chips** calling the real parser + localized safety audio readback.
2. **Deterministic Indian Number, Self-Correction & Rate Memory Engine (`lib/voiceParser.ts`, `lib/rateMemory.ts`)**
   - Normalizes Indian spoken numbers & fractions (`ek..das`, `saade chaar hazaar -> 4500`, `dedh hazaar -> 1500`, `dhai hazaar -> 2500`, `sawa do hazaar -> 2250`, `ek lakh -> 100000`, `pachas percent -> 50%`) and handles Indic phonetic matching (`transliterateIndicToLatin()`).
   - Overwrites existing `qty` or `rate` on self-corrections (`"4 nahi 5 bucket kar do"`) instead of duplicating rows.
   - Auto-fills omitted rates from 8 pre-seeded + learned SQLite `rate_memory` entries, flags price updates (`Updated: ₹X -> ₹Y`), and enforces a server-side `Rate TBD` gate (`HTTP 409 RATE_TBD_UNRESOLVED`).
3. **2-Phase Verification, 5-Lang UI & Smart Bilingual PDF (`lib/i18n.ts`, `lib/exportHelpers.ts`)**
   - **1-Tap Owner App Language Switcher** (`EN / हि / म / ಕ / த`, defaulting to English) persisted in SQLite `business_profile`, plus multi-step `billHistory` undo & 10-second `Undo Fix` toast recovery.
   - **Step 1 (Verify & Fix):** Localized 5-second audio readback with Mute/Replay, hands-free `"Haan"` / `"Undo"` voice confirmation, and continuous `"Speak Fix"`.
   - **Step 2 (Bridge & Dispatch):** Zero-click Buyer Language auto-matching (`customers.preferred_lang -> detectedLang -> hi`), locked-digit 5-language translation (`Owner View | Customer View`), high-DPI `<canvas>` Indic-shaped **Bilingual PDF** (`resolvePdfLanguagePair()` collapsing matching languages to `English + CustomerLang` + bundled Devanagari/Kannada/Tamil fonts + UPI QR + SHA-256 `shortSeal` + 7-day Estimate validity), and clean `wa.me` WhatsApp dispatch.
4. **Khata & Dues, Public Buyer Portal & Two-Way WhatsApp Bot**
   - **Khata Ledger (`CustomerKhataTab`):** Customer-grouped dues, `Aaj ka Hisaab` morning audio briefing (`GET /api/ledger/briefing`), AI multilingual Khata search (`/api/ledger/query`), atomic `BEGIN IMMEDIATE` partial payments (`+ Payment`), `Revised v2` Scope-Lock (`SUPERSEDED` parent + `paid_paise` carryover), and cooldown-guarded 5-language **Gentle / Firm / Final** nudges.
   - **Buyer Sign-Off Portal (`/verify/[billId]`):** Zero-login public digital *parchi* with `NEW IN v2` diffs, bilingual toggle + audio summary, scannable UPI QR, **1-Tap Approve Scope**, **Flag Scope Issue (`DISPUTED`)**, SHA-256 tamper lock (`INTEGRITY_FAILED`), and context-preserving Back navigation.
   - **WhatsApp Bot & Workspace Tools (`⋮`):** Live scrollable chat feed, `AB0` Closed-Loop Sandbox Simulator, embedded Hackathon Demo Video modal (`NEXT_PUBLIC_DEMO_VIDEO_URL`), Saaras v4 top-50 keyterms inspector, and safe `Clear All Bills` (`DELETE /api/bills`, keeping Business Profile & Rate Memory intact).

---

## Round 3 Hardened Architecture & 98 Automated Tests Proof

| Pillar | What Was Built (Round 3 Hardened Backend, 5-Lang UI & Webhooks) | Key Files / Endpoints |
| :--- | :--- | :--- |
| **`AB0` Integrity Core & Sandbox** | Integer-paise deterministic arithmetic (`toPaise`, `calculateBillTotals`), canonical SHA-256 seals (`computeBillHash`, `verifyBillIntegrity`), timing-safe HMAC verification (`verifyHmacSha256`), and zero-key webhook/payment simulator | `lib/paise.ts`, `lib/integrity.ts`, `POST /api/sandbox/simulate` |
| **`F1` Embedded SQLite Ledger** | Persistent 8-table `node:sqlite` schema (`/app/data/bolibill.db` + `/tmp` fallback) with `BEGIN IMMEDIATE` atomic payments, unique `reference` idempotency, overpayment guard (`409`), `v1 -> SUPERSEDED -> v2` diffs, `DELETE /api/bills` reset, and `localStorage` `/sync` | `lib/db.ts`, `lib/ledgerService.ts`, `/api/bills`, `/api/bills/[id]`, `/api/bills/[id]/payment`, `/api/bills/sync` |
| **`F2`/`F3` Rate Memory & Voice Ledger** | 8 pre-seeded contractor items, fuzzy recall, automatic price-change alerts, `Rate TBD` server gating (`409`), multilingual Khata AI Search (`/api/ledger/query` + `transliterateIndicToLatin`), customer disambiguation, `"Haan"`/`"Undo"` classifier & morning audio briefing | `lib/rateMemory.ts`, `lib/voiceParser.ts`, `GET /api/ledger/briefing`, `POST /api/ledger/query` |
| **`F4`/`F5` 5-Lang UI, Canvas Indic PDFs & TTS** | Full 5-language Owner UI (`lib/i18n.ts`), high-DPI `<canvas>` Indic shaping (`NotoSans{Devanagari,Kannada,Tamil}-Regular.ttf`), smart `resolvePdfLanguagePair()`, SHA-256 `shortSeal` + QR on PDFs, `bulbul:v4-flash` fallback chain, SQLite telemetry + health check | `lib/i18n.ts`, `public/fonts/`, `lib/exportHelpers.ts`, `/api/voice`, `/api/metrics`, `/api/health`, `/api/profile` |
| **`AB4`/`AB2` Keyterm STT & Language Bridge** | Top-50 SQLite material keyterm biasing for Sarvam `saaras:v4` (`codemix`, `language_code: "unknown"` in `auto` mode) and 5-language (`en`/`hi`/`mr`/`kn`/`ta`) numeric-locked translation bridge + per-customer `preferred_lang` memory | `lib/tradeVocabulary.ts`, `lib/translateBridge.ts`, `POST /api/parse`, `POST /api/translate` |
| **`AB1`/`AB3`/`AB5` WhatsApp Bot, Sign-Off & UPI** | Two-way Meta WhatsApp Cloud API bot (`wamid` dedupe, `X-Hub-Signature-256` HMAC, outbox backoff `30s * 2^n`), Buyer Scope Sign-Off & Dispute (`/approve`, `/dispute`), Razorpay/UPI HMAC reconciliation & 5-language cooldown nudges | `/api/whatsapp/webhook`, `/api/whatsapp/messages`, `/api/bills/[id]/approve`, `/api/bills/[id]/dispute`, `/api/payments/webhook`, `/api/nudges/dispatch` |
| **`F0` CI & Automated Benchmark** | **98 passing Vitest tests across 10 files** covering pan-India dialects, Indic scripts, fractions, i18n, ledger intents, SHA-256 seals, `Rate TBD` / overpayment `409` gates, HMAC auth, and zero-key API fallbacks + GitHub Actions CI | `.github/workflows/ci.yml`, `lib/*.test.ts`, `app/api/*.test.ts` |

---

## Local Development & Verification

```bash
npm install
npx tsc --noEmit # TypeScript type verification (0 errors)
npm test         # Runs 98 Vitest tests across 10 files (parser, i18n, integrity, rate-memory, translation, PDF & APIs)
npm run build    # Production Next.js build
npm run dev      # Starts dev server on http://localhost:3000
```

## Persistence & Deployment Notes
- **Docker / Single-Node (`docker compose up --build`)**: Embedded `node:sqlite` persists all 8 tables durably in the named volume (`bolibill_data:/app/data/bolibill.db`) with zero `.env` keys required.
- **Vercel Serverless (`/tmp` Continuity Fallback)**: Because serverless containers use isolated ephemeral `/tmp/bolibill.db` files, BoliBill attaches portable `?d=` base64url snapshots on `/verify/[billId]` links, caches bills in browser `localStorage` (`POST /api/bills/sync` on load), and hydrates cold containers idempotently via `billSnapshot` / `parentBillSnapshot` on `/api/bills`, `/api/bills/[id]`, `/approve`, `/dispute`, `/payment`, `/nudges/dispatch`, and `/sandbox/simulate`. Cross-device remote state on Vercel remains ephemeral across `/tmp` recycles unless hosted on a persistent container/volume.
