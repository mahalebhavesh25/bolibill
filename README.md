# BoliBill — Bolkar Bill Banao

> **Scaler × Wispr Flow Hackathon ("India Runs on Voice") — Round 2 Prototype**  
> Track: *Livelihoods & Small Business*

BoliBill turns a 15-second spoken Hinglish or English note into a verified, itemized bilingual Estimate or Invoice PDF with an embedded UPI QR code and 1-tap WhatsApp sharing—plus spoken self-corrections, Scope-Lock revisions (`Revised v2`), and culturally calibrated *Udhaar* payment reminders.

<p align="center">
  <img src="docs/tech-stack.png" width="480" alt="BoliBill Architecture & Tech Stack" />
</p>

<p align="center">
  <a href="docs/ARCHITECTURE.md">Full Architecture Diagrams</a>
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
| **Local Zero-Key (Default)** | No `.env` / no API keys | Browser Web Speech API (`SpeechRecognition` + `speechSynthesis`) + Wispr Flow / Text fallback | Deterministic `lib/voiceParser.ts` + TypeScript arithmetic |
| **Hybrid Cloud (Optional)** | `SARVAM_API_KEY` and/or `GEMINI_API_KEY` set in env | Server-side `/api/voice` (`saarika:v2.5` STT & `bulbul:v2` TTS when `SARVAM_API_KEY` is set) with local fallback | Server-side `/api/parse` (`gemini-3.5-flash-lite` -> `gemini-3.1-flash-lite` when `GEMINI_API_KEY` is set; else `lib/voiceParser.ts`) + `recalculateBill()` |

All API keys remain strictly server-side (`process.env.SARVAM_API_KEY` and `process.env.GEMINI_API_KEY` are lazy-checked only inside API routes). Every line subtotal, 18% GST calculation, grand total, and advance amount is computed deterministically in TypeScript—never by an LLM. Default shop branding starts cleanly as **Mahale Merchants** (`mahalemerchants@upi`).

---

## Core Features

1. **Bolkar Bill Banao (Voice Capture + 3 Instant Demos)**
   - Pulsing microphone button (`hi-IN` Hinglish / `en-IN` toggle) with live audio visualizer and transcript preview (`"Sun raha hoon..."`).
   - Collapsible **Type / Wispr Flow Dictate** fallback.
   - **3 Preloaded Demo Buttons** running the real parser + spoken TTS readback:
     - *Painter Estimate*: Handles mid-sentence self-correction (`"4 nahi 5 bucket kar do"`) -> ₹34,500 total, 50% advance ₹17,250.
     - *Hardware Bill (GST)*: Recognizes Indian trade units (`coil`, `dabba`, `piece`) + 18% GST.
     - *Scope Revision*: Appends on-site additions to create `Revised v2`.
2. **Deterministic Indian Number & Self-Correction Engine (`lib/voiceParser.ts`)**
   - Normalizes Indian spoken numbers & fractions (`ek..das`, `saade chaar hazaar` -> `4500`, `dedh hazaar` -> `1500`, `dhai hazaar` -> `2500`, `sawa do hazaar` -> `2250`, `ek lakh` -> `100000`, `pachas percent` -> `50%`).
   - Overwrites existing `qty` or `rate` on self-corrections (`nahi`, `sorry`, `badal do`, `kar do`) instead of duplicating rows.
   - Flags missing rates (`needsReview: true`) and high-value bills (`> ₹5,00,000`).
3. **5-Second Verification & Audio Readback**
   - Auto-plays spoken confirmation via `speechSynthesis` with Mute & Replay controls.
   - **"Speak Fix"** continuous listening mode (3.5s silence auto-stop or tap-to-stop) to modify rates/GST in place without re-dictating the whole bill.
   - **Download PDF** (bilingual English + Hinglish labels, 7-day Estimate validity note, + embedded UPI QR via `jspdf` + `qrcode`) & **Send on WhatsApp** (clean UPI ID + Amount Due summary without raw URL-encoded `upi://pay`, optional 10-digit unsaved `wa.me/91<digits>` routing, never auto-sent).
4. **Pending Bills ("Udhaar")**
   - Saved in browser `localStorage` (no database or login wall).
   - Paid/Pending toggle, **Add Scope (Voice)** for `Revised v2`, and **Remind** drawer with **Gentle / Firm / Final** Hinglish templates + TTS preview + WhatsApp share.

---

## Round 3 Architecture & 60+ Parser Test Proof

| Pillar | What Was Added (Round 3 Backend, Data & Webhooks) | Key Files / Endpoints |
| :--- | :--- | :--- |
| **`AB0` Integrity Core & Sandbox** | Integer-paise deterministic arithmetic (`toPaise`, `calculateBillTotals`), canonical SHA-256 seals (`computeBillHash`), and zero-key webhook/payment simulator | `lib/paise.ts`, `lib/integrity.ts`, `POST /api/sandbox/simulate` |
| **`F1` Embedded SQLite Ledger** | Persistent SQLite schema (`node:sqlite`, `/app/data/bolibill.db` + `/tmp` fallback) with `customers`, `bills`, `payments`, partial repayments (`PARTIAL`/`PAID`), revision diffs (`v1 -> v2`), and idempotent `localStorage` migration | `lib/db.ts`, `lib/ledgerService.ts`, `/api/bills`, `/api/bills/[id]`, `/api/bills/[id]/payment`, `/api/bills/sync` |
| **`F2`/`F3` Rate Memory & Voice Ledger** | 8 pre-seeded contractor items, automatic rate-memory upsert & price-change alerts, `Rate TBD` safe exclusions, spoken ledger queries, customer disambiguation, `"Haan"`/`"Undo"` classifier & morning audio briefing | `lib/rateMemory.ts`, `lib/voiceParser.ts`, `GET /api/ledger/briefing` |
| **`F4`/`F5` Native PDF, `bulbul:v4-flash` & Metrics** | Bundled `NotoSansDevanagari-Regular.ttf` native-script support, SHA-256 `shortSeal` + verification QR on PDFs, `bulbul:v4-flash` TTS fallback chain, SQLite telemetry + CSV export | `public/fonts/NotoSansDevanagari-Regular.ttf`, `lib/exportHelpers.ts`, `/api/voice`, `/api/metrics`, `/api/health` |
| **`AB4`/`AB2` Keyterm STT & Language Bridge** | Top-50 SQLite material keyterm biasing for Sarvam `saaras:v4` (`codemix`) and 5-language (`en`/`hi`/`mr`/`kn`/`ta`) numeric-locked translation bridge + dual-language PDF output | `lib/tradeVocabulary.ts`, `lib/translateBridge.ts`, `POST /api/parse` |
| **`AB1`/`AB3`/`AB5` WhatsApp Bot, Seal & UPI** | Two-way Meta WhatsApp Cloud API bot (`wamid` dedupe, HMAC verify, forwarded customer orders, interactive replies), cryptographic Scope-Lock `/approve`, Razorpay/UPI HMAC reconciliation & regional voice-note nudges | `/api/whatsapp/webhook`, `/api/whatsapp/messages`, `/api/bills/[id]/approve`, `/api/payments/webhook`, `/api/nudges/dispatch` |
| **`F0` CI & Automated Benchmark** | 69+ automated Vitest tests covering pan-India dialects, Indian fractions, ledger intents, SHA-256 seals, SQLite partial payments, and zero-key fallback webhooks + GitHub Actions CI | `.github/workflows/ci.yml`, `lib/*.test.ts`, `app/api/*.test.ts` |

---

## Local Development & Verification

```bash
npm install
npx tsc --noEmit # TypeScript type verification (0 errors)
npm test         # Runs 60+ Vitest tests across parser, integrity, rate-memory, translation & APIs
npm run build    # Production Next.js build
npm run dev      # Starts dev server on http://localhost:3000
```

## Persistence & Deployment Notes
- **Docker / Single-Node (`docker compose up --build`)**: Embedded `node:sqlite` persists all 8 tables durably in the named volume (`bolibill_data:/app/data/bolibill.db`) with zero `.env` keys required.
- **Vercel Serverless (`/tmp` Continuity Fallback)**: Because serverless containers use isolated ephemeral `/tmp/bolibill.db` files, BoliBill attaches portable `?d=` base64url snapshots on `/verify/[billId]` links, caches bills in browser `localStorage` (`POST /api/bills/sync` on load), and hydrates cold containers idempotently via `billSnapshot` / `parentBillSnapshot` on `/api/bills`, `/api/bills/[id]`, `/approve`, `/dispute`, `/payment`, `/nudges/dispatch`, and `/sandbox/simulate`. Cross-device remote state on Vercel remains ephemeral across `/tmp` recycles unless hosted on a persistent container/volume.
