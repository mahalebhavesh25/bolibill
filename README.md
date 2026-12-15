# BoliBill — Bolkar Bill Banao

> **Scaler × Wispr Flow Hackathon ("India Runs on Voice") — Round 3 Finale (Bengaluru · 13 Dec 2026)**  
> Track: *Livelihoods & Small Business*

BoliBill turns a 15-second voice note in **5 Indian languages + Auto detection** (`Auto / हिन्दी / मराठी / ಕನ್ನಡ / தமிழ் / English`) into a **SHA-256 tamper-sealed**, itemized bilingual Estimate/Invoice PDF with an embedded UPI QR code, a zero-login Buyer Sign-Off portal (`/verify/[billId]`), a 5-language Owner/Buyer Khata & Dues ledger, and closed-loop WhatsApp/UPI webhook reconciliation.

<p align="center">
  <img src="docs/poster.png" width="760" alt="BoliBill Round 3 Finale Poster" />
</p>

<p align="center">
  <a href="docs/ARCHITECTURE.md">Architecture Docs</a> ·
  <a href="docs/REBUILD_ADR.md">SDLC Rebuild ADR</a> ·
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

Then open **http://localhost:3000** (and verify health at `http://localhost:3000/api/health`). Builds 100% offline/airgapped using bundled `next/font/local` Indic fonts (`public/fonts/`), pinned `node:22.14-alpine`, non-root `nextjs:nodejs`, `no-new-privileges:true`, and a native `/api/health` container `HEALTHCHECK`.

---

## Dual-Mode Hybrid Voice Architecture

| Mode | Condition | STT / TTS Engine | Parser & Deterministic Math |
| :--- | :--- | :--- | :--- |
| **Local Zero-Key (Default)** | No `.env` / no API keys | Single-stream `MediaRecorder` / Web `SpeechRecognition` (`detectTranscriptLanguage()`) + Wispr Flow / Text fallback + `speechSynthesis` readback | Deterministic `lib/parser/*` (`lib/voiceParser.ts` facade) + `lib/paise.ts` integer-paise arithmetic |
| **Hybrid Cloud (Optional)** | `SARVAM_API_KEY` and/or `GEMINI_API_KEY` set in env | Server `/api/voice` via `lib/ai/sarvamClient.ts` (`saaras:v4` codemix with top-50 trade keyterms `-> saarika:v2.5 -> saaras:v3`, `bulbul:v4-flash -> v3 -> v2` TTS) with local fallback | Server `/api/parse` & `/api/ledger/query` via `lib/ai/geminiClient.ts` (`gemini-3.5-flash-lite -> gemini-3.1-flash-lite` JSON NLU only; else `lib/parser/*`) + `calculateBillTotals()` |

All API keys remain strictly server-side (`process.env.SARVAM_API_KEY` and `process.env.GEMINI_API_KEY` are lazy-checked only inside server handlers via `lib/env.ts`; client-safe config lives in `lib/publicConfig.ts`). Every line subtotal, 18% GST calculation, grand total, partial payment, running balance, and high-value warning (`HIGH_VALUE_THRESHOLD = 500000`) is computed strictly in TypeScript integer-paise arithmetic—never by an LLM. Default shop branding starts cleanly as **Mahale Merchants** (`mahalemerchants@upi`).

---

## Core Features

1. **Bolkar Bill Banao (`Create` Tab + Fixed `100dvh` Bottom Nav)**
   - Floating `76px` pulsing hero mic with 5-bar `AudioContext` RMS equalizer, **6-locale voice input chip strip** (`Auto | हिन्दी | मराठी | ಕನ್ನಡ | தமிழ் | English`), and collapsible **Wispr Flow / Text Dictation** fallback drawer (`components/ui/WisprFallbackDrawer.tsx`).
   - **3 Preloaded Quick Demo Scenarios** + **Recent Customer Chips** calling the real parser + localized safety audio readback (`lib/speech.ts` with monotonic `playbackSeq` cancellation and timer cleanup).
2. **Deterministic Indian Number, Self-Correction & Rate Memory Engine (`lib/parser/*`, `lib/rateMemory.ts`)**
   - Normalizes Indian spoken numbers & fractions (`ek..das`, `saade chaar hazaar -> 4500`, `dedh hazaar -> 1500`, `dhai hazaar -> 2500`, `sawa do hazaar -> 2250`, `ek lakh -> 100000`, `pachas percent -> 50%`) and handles Indic phonetic matching (`transliterateIndicToLatin()`).
   - Overwrites existing `qty` or `rate` on self-corrections (`"4 nahi 5 bucket kar do"`) instead of duplicating rows.
   - Auto-fills omitted rates from 8 pre-seeded + learned SQLite `rate_memory` entries (atomic `ON CONFLICT` upserts), flags price updates (`Updated: ₹X -> ₹Y`), and enforces a server-side `Rate TBD` gate (`HTTP 409 RATE_TBD_UNRESOLVED`).
3. **2-Phase Verification, 5-Lang WCAG 2.1 AA UI & Smart Bilingual PDF (`lib/i18n.ts`, `lib/exportHelpers.ts`)**
   - **Accessible Owner App Language Switcher** (`en`/`hi`/`mr`/`kn`/`ta`, defaulting to English) persisted in SQLite `business_profile`, plus multi-step `billHistory` undo (`hooks/useToastUndo.ts`), 10-second `Undo Fix` toast recovery, App Router error/loading boundaries, focus-trapped bottom sheets, keyboard-navigable menus, and ≥44px touch targets.
   - **Step 1 (Verify & Fix):** Localized 5-second audio readback with Mute/Replay, hands-free `"Haan"` / `"Undo"` voice confirmation, continuous `"Speak Fix"`, and `item.id`-safe editing with `HIGH_VALUE_THRESHOLD` (`>₹5,00,000`) warnings.
   - **Step 2 (Bridge & Dispatch):** Zero-click Buyer Language auto-matching (`customers.preferred_lang -> detectedLang -> hi`), locked-digit 5-language translation (`Owner View | Customer View`), lazy-loaded `jsPDF` high-DPI `<canvas>` Indic-shaped **Bilingual PDF** (`resolvePdfLanguagePair()` + bundled Devanagari/Kannada/Tamil fonts + UPI QR + SHA-256 `shortSeal` + 7-day Estimate validity), and clean `wa.me` WhatsApp dispatch.
4. **Khata & Dues, Public Buyer Portal & Two-Way WhatsApp Bot**
   - **Khata Ledger (`components/ledger/*`):** Customer-grouped dues, `Aaj ka Hisaab` morning audio briefing (`GET /api/ledger/briefing`), AI multilingual Khata search (`/api/ledger/query` with IST calendar date), atomic `BEGIN IMMEDIATE` partial payments (`+ Payment`), `Revised v2` Scope-Lock (`SUPERSEDED` parent + `paid_paise` carryover), and cooldown-guarded 5-language **Gentle / Firm / Final** nudges.
   - **Buyer Sign-Off Portal (`/verify/[billId]` + `hooks/useVerifyParchi.ts` + `components/verify/*`):** Zero-login public digital *parchi* with `NEW IN v2` diffs, bilingual toggle + audio summary, scannable UPI QR (`hooks/useUpiQr.ts`), **1-Tap Approve Scope**, **Flag Scope Issue (`DISPUTED`)**, SHA-256 tamper lock (`INTEGRITY_FAILED`), and context-preserving Back navigation.
   - **WhatsApp Bot & Workspace Tools (`⋮`):** Live scrollable chat feed, `AB0` Closed-Loop Sandbox Simulator, embedded Hackathon Demo Video modal (`NEXT_PUBLIC_DEMO_VIDEO_URL`), Saaras v4 top-50 keyterms inspector, and safe `Clear All Bills` (`DELETE /api/bills`, keeping Business Profile & Rate Memory intact).

---

## Modular SDLC Architecture, Security Hardening & Quality Gates

See [docs/REBUILD_ADR.md](docs/REBUILD_ADR.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full layered design.

| Pillar | What Was Built & Hardened | Key Modules / Endpoints |
| :--- | :--- | :--- |
| **`AB0` Integrity Core & HTTP Security** | Integer-paise deterministic arithmetic (`HIGH_VALUE_THRESHOLD = 500000`), canonical SHA-256 seals, strict 64-hex `verifyHmacSha256` & `verifyConstantTimeSecret`, HTTP security headers (`X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `poweredByHeader: false`), zero-dep request validation/size caps, bounded sliding-window rate limiter, consistent `{ ok, error, code }` envelopes, CSV formula-injection neutralization | `lib/paise.ts`, `lib/integrity.ts`, `lib/http/{response,validation,rateLimit,security}.ts`, `next.config.ts`, `POST /api/sandbox/simulate` |
| **`F1` Modular Embedded SQLite Ledger** | Persistent 8-table indexed `node:sqlite` schema (`/app/data/bolibill.db` + `/tmp` fallback) decomposed into 8 acyclic repositories (`errors`, `tx`, `customers`, `bills`, `payments`, `messaging`, `analytics`, `profile`) with `BEGIN IMMEDIATE` atomic mutations, anti-overwrite guards on terminal states, unique `reference` idempotency, overpayment guard (`409`), typed `LedgerNotFoundError` (`404`), and `localStorage` `/sync` | `lib/db.ts`, `lib/ledger/*`, `lib/ledgerService.ts` (facade), `/api/bills`, `/api/bills/[id]`, `/api/bills/[id]/payment`, `/api/bills/sync` |
| **`F2`/`F3` Modular Voice Parser & Rate Memory** | 6-module deterministic NLP pipeline (`indic`, `numbers`, `language`, `readback`, `billExtractor`, `intents`), atomic `ON CONFLICT` `rate_memory` recall, `Rate TBD` server gating (`409`), multilingual Khata AI Search (`lib/services/khataQueryService.ts` + IST date), customer disambiguation, `"Haan"`/`"Undo"` classifier & morning audio briefing | `lib/parser/*`, `lib/voiceParser.ts` (facade), `lib/rateMemory.ts`, `lib/services/*`, `GET /api/ledger/briefing`, `POST /api/ledger/query` |
| **`F4`/`F5` Offline-Safe 5-Lang UI, Hooks & PDFs** | Offline-safe `next/font/local` Indic fonts, WCAG 2.1 AA primitives, App Router error/loading boundaries, extracted domain hooks (`hooks/*`), lazy-loaded `jsPDF` high-DPI `<canvas>` Indic shaping, unified cloud adapters (`lib/ai/*`), SQLite telemetry + health check | `app/layout.tsx`, `hooks/*`, `components/{ui,layout,bill,ledger,bot,verify}/*`, `lib/i18n.ts`, `lib/exportHelpers.ts`, `/api/voice`, `/api/metrics`, `/api/health`, `/api/profile` |
| **`AB4`/`AB2` Keyterm STT & Language Bridge** | Top-50 SQLite material keyterm biasing for Sarvam `saaras:v4` (`codemix`, 3-tier STT/TTS fallbacks, 10MB/MIME upload guard, bounded rate limit) and decomposed 5-language (`en`/`hi`/`mr`/`kn`/`ta`) numeric-locked translation bridge + per-customer `preferred_lang` memory | `lib/tradeVocabulary.ts`, `lib/translate/{glossary,engine}.ts`, `lib/translateBridge.ts`, `lib/ai/{geminiClient,sarvamClient}.ts`, `POST /api/parse`, `POST /api/translate` |
| **`AB1`/`AB3`/`AB5` WhatsApp Bot, Sign-Off & UPI** | Two-way Meta WhatsApp Cloud API bot (race-safe `wamid` dedupe, status-callback no-op preventing phantom bills, constant-time verify challenge with `text/plain` XSS defense, `X-Hub-Signature-256` HMAC, Meta CDN SSRF allowlist on media fetch, outbox backoff `30s * 2^n`), Buyer Scope Sign-Off & Dispute (`/approve`, `/dispute`), Razorpay/UPI HMAC reconciliation & 5-language cooldown nudges | `lib/ai/whatsappCloud.ts`, `lib/webhookHandlers.ts`, `lib/services/nudgeService.ts`, `/api/whatsapp/webhook`, `/api/whatsapp/messages`, `/api/bills/[id]/approve`, `/api/bills/[id]/dispute`, `/api/payments/webhook`, `/api/nudges/dispatch` |
| **`F0` SDLC Quality Gates, CI & Coverage** | ESLint v9 flat config (`--max-warnings=0`, 0 errors/warnings), strict TypeScript (`noUnusedLocals`, `noUnusedParameters`, `noImplicitReturns`, `noFallthroughCasesInSwitch`), **189 passing Vitest tests across 25 files** (**80.45% line / 96.29% function V8 coverage** via hermetic `test/helpers/testDb.ts` + `happy-dom` UI/hook tests), offline build + zero-key Docker runtime smoke check in CI | `eslint.config.mjs`, `tsconfig.json`, `vitest.config.ts`, `test/helpers/testDb.ts`, `.github/workflows/ci.yml`, `**/*.test.ts(x)` |

---

## Local Development & Quality Verification

Requires **Node.js `>=22.13.0`** (for unflagged built-in `node:sqlite`).

```bash
npm install
npm run lint:strict    # ESLint v9 flat config (--max-warnings=0; 0 errors, 0 warnings)
npm run typecheck      # next typegen && tsc --noEmit (strict TS, 0 errors)
npm test               # Runs 189 Vitest tests across 25 files (Node + happy-dom)
npm run test:coverage  # Full V8 coverage report (80.45% lines, 96.29% functions)
npm run check          # Combined lint + typecheck + test gate
npm run build          # Offline-safe production Next.js build
npm run dev            # Starts dev server on http://localhost:3000
```

## Persistence & Deployment Notes
- **Docker / Single-Node (`docker compose up --build`)**: Embedded `node:sqlite` persists all 8 tables durably in the named volume (`bolibill_data:/app/data/bolibill.db`) with zero `.env` keys required, `init: true` for clean WAL shutdown, and native `/api/health` healthchecks.
- **Vercel Serverless (`/tmp` Continuity Fallback)**: Because serverless containers use isolated ephemeral `/tmp/bolibill.db` files, BoliBill attaches portable `?d=` base64url snapshots on `/verify/[billId]` links, caches bills in browser `localStorage` (`POST /api/bills/sync` on load), and hydrates cold containers idempotently via `billSnapshot` / `parentBillSnapshot` on `/api/bills`, `/api/bills/[id]`, `/approve`, `/dispute`, `/payment`, `/nudges/dispatch`, and `/sandbox/simulate`. Cross-device remote state on Vercel remains ephemeral across `/tmp` recycles unless hosted on a persistent container/volume.
