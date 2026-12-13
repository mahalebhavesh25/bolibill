# BoliBill — System Architecture (Round 3 Hardened)

> Closed-loop multilingual voice-to-bill, buyer verification, Khata ledger, and WhatsApp/UPI reconciliation platform for Indian contractors and shopkeepers.
> Zero-Key Docker Boot (`node:sqlite` + deterministic TypeScript integer-paise core) with optional Cloud AI acceleration (`Sarvam AI` + `Gemini Flash-Lite`).

See also: [Complete UML & User Interaction Diagrams](UML.md)

---

## 1. End-to-End Runtime Topology & Dual-Mode Engine

```mermaid
flowchart TB
  subgraph Client["Client App (Next.js App Router — Daylight Parchi Mobile Shell)"]
    Shell["Main App Shell\n(app/page.tsx — Fixed 100dvh, 5-Lang UI, Multi-Step Undo)"]
    Verify["Public Buyer Portal\n(app/verify/[billId]/page.tsx — Return-Context Back Nav)"]
    VoiceHook["Unified Voice Capture Hook\n(lib/useVoiceCapture.ts — MediaRecorder + AudioContext RMS / Web Speech)"]
    PDF["Bilingual PDF & Share Core\n(lib/exportHelpers.ts — Smart Owner/Buyer Pair + Canvas Shaping + QR)"]
    I18n["5-Lang UI & Labels\n(lib/i18n.ts — EN / HI / MR / KN / TA)"]
    LocalCache["Browser localStorage & Session Context\n(Offline Drafts, Profile, Portable ?d= Snapshots, ReturnCtx)"]
  end

  subgraph Server["Next.js Route Handlers (app/api/*)"]
    VoiceAPI["POST /api/voice\n(Saaras v4 + Keyterms / Bulbul TTS)"]
    ParseAPI["POST /api/parse\n(Gemini NLU -> Local Fallback)"]
    TranslateAPI["POST /api/translate\n(5-Lang Bridge, Digits Locked)"]
    BillsAPI["/api/bills/* & /sync\n(GET/POST/DELETE Clear, v2 Supersede, Approve, Dispute, Payment)"]
    LedgerAPI["/api/ledger/briefing & /query\n(Morning Audio & AI Khata Search)"]
    NudgesAPI["POST /api/nudges/dispatch\n(5-Lang Cooldown Nudges)"]
    HooksAPI["Webhooks & Sandbox\n(/whatsapp/webhook, /payments/webhook, /sandbox/simulate)"]
    OpsAPI["Ops & Telemetry\n(/health, /metrics, /profile)"]
  end

  subgraph Core["Deterministic Server Core (lib/* — 0% LLM Arithmetic)"]
    Integrity["lib/integrity.ts & lib/paise.ts\n(Integer Paise Math + SHA-256 Seal + Timing-Safe HMAC)"]
    Parser["lib/voiceParser.ts\n(Indic Transliteration, Numerals, Self-Correction, Ledger Intents)"]
    LedgerSvc["lib/ledgerService.ts\n(BEGIN IMMEDIATE Tx, Overpayment Guard, Outbox & Snapshots)"]
    RateVocab["lib/rateMemory.ts & lib/tradeVocabulary.ts\n(Fuzzy Rate Recall + Top-50 Trade Keyterms)"]
    Bridge["lib/translateBridge.ts\n(EN / HI / MR / KN / TA Glossary & Labels)"]
    WebhookSvc["lib/webhookHandlers.ts\n(Idempotent Bot & UPI Reconciliation)"]
  end

  subgraph Data["Persistence & Bundled Assets"]
    SQLite[("Embedded SQLite (node:sqlite)\n/app/data/bolibill.db or /tmp/bolibill.db")]
    Fonts["Bundled Indic TTF Fonts\npublic/fonts/NotoSans{Devanagari,Kannada,Tamil}-Regular.ttf"]
  end

  subgraph Cloud["Optional Cloud Services (Unset -> HTTP 200 local-zero-key)"]
    Sarvam["Sarvam AI\n(Saaras v4 codemix STT + Bulbul v4-flash TTS)"]
    Gemini["Gemini Flash-Lite\n(3.5 -> 3.1 JSON Extraction, NLU & Translation)"]
    MetaUPI["WhatsApp Cloud API & UPI Gateway"]
  end

  Shell --> VoiceHook
  Shell --> PDF
  Shell --> I18n
  Shell <--> LocalCache
  Verify --> I18n
  Verify <--> LocalCache
  PDF --> Fonts

  VoiceHook --> VoiceAPI
  Shell --> ParseAPI
  Shell --> TranslateAPI
  Shell --> BillsAPI
  Shell --> LedgerAPI
  Shell --> NudgesAPI
  Shell --> HooksAPI
  Shell --> OpsAPI
  Verify --> BillsAPI
  Verify --> HooksAPI

  VoiceAPI --> RateVocab
  ParseAPI --> Parser
  ParseAPI --> Bridge
  TranslateAPI --> Bridge
  BillsAPI --> LedgerSvc
  LedgerAPI --> LedgerSvc
  LedgerAPI --> Parser
  NudgesAPI --> LedgerSvc
  HooksAPI --> WebhookSvc

  LedgerSvc --> Integrity
  LedgerSvc --> RateVocab
  WebhookSvc --> LedgerSvc
  WebhookSvc --> Parser
  LedgerSvc <--> SQLite
  RateVocab <--> SQLite

  VoiceAPI -. "If SARVAM_API_KEY set" .-> Sarvam
  ParseAPI -. "If GEMINI_API_KEY set" .-> Gemini
  LedgerAPI -. "If GEMINI_API_KEY set" .-> Gemini
  TranslateAPI -. "If Cloud key set" .-> Gemini
  HooksAPI -. "If Meta/Payment secrets set" .-> MetaUPI
```

---

## 2. Voice Capture, Multilingual NLU & Bilingual Output Pipeline

1. **Unified Capture (`lib/useVoiceCapture.ts`):**
   - Driven strictly by `/api/health`'s `voiceEngine` (`"sarvam-cloud"` vs `"local-zero-key"`).
   - Opens a single `getUserMedia({ audio })` stream shared between a 5-bar `AudioContext` RMS equalizer and `MediaRecorder` (`250ms` chunked blobs choosing `audio/webm;codecs=opus` -> `audio/webm` -> `audio/mp4` [`.m4a`] -> `audio/aac` -> `audio/ogg`) so Android/iOS Chrome and desktop browsers avoid dual-stream hardware locks.
   - Falls back automatically to Web `SpeechRecognition` (with `detectTranscriptLanguage()`) or the collapsible Wispr Flow / Text Dictation drawer when zero-key or mic-restricted.
   - Shared across Create Hero Mic (`app/page.tsx`), `Speak Fix` (`components/bill/VerificationCard.tsx`), hands-free confirmation (`"Haan"` / `"Undo"` in `components/bill/ReadbackBar.tsx`), and Khata voice search (`components/ledger/CustomerKhataTab.tsx`).
2. **Domain-Biased STT & Hybrid Extraction (`app/api/voice/route.ts`, `app/api/parse/route.ts`):**
   - When `SARVAM_API_KEY` is present, `/api/voice` pulls the contractor's top-50 materials via `getTopTradeKeyterms(50)` (`lib/tradeVocabulary.ts`) and calls Sarvam `saaras:v4` (`mode: "codemix"`, `language_code: "unknown"` in `auto` mode), falling back cleanly to `saarika:v2.5` or local Web Speech diagnostics.
   - `/api/parse` calls Gemini (`gemini-3.5-flash-lite` -> `gemini-3.1-flash-lite`) strictly for structured item/customer JSON extraction—never pricing math—or executes `parseVoiceBill()` / `applyVoiceFix()` in `lib/voiceParser.ts` locally.
   - All subtotals, 18% GST, advance percentages, running balances, and SHA-256 digests are computed strictly in TypeScript integer-paise arithmetic (`lib/paise.ts`, `lib/integrity.ts`).
3. **AI Khata Search & Indic Phonetic Matching (`app/api/ledger/query/route.ts`, `lib/voiceParser.ts`):**
   - Interprets natural-language Hinglish, Hindi/Marathi Devanagari, Kannada, Tamil, and English Khata queries (`customer_balance`, `daily_sale`, `pending_summary`, `top_debtors`, `send_reminder`, `record_payment`).
   - Uses Gemini NLU classification when `GEMINI_API_KEY` is configured and falls back deterministically to `detectLedgerIntent()`, `transliterateIndicToLatin()`, and consonant-skeleton matching inside `disambiguateCustomerMatches()`. Server math sums SQLite `ledgerService.ts` rows only.
4. **5-Language App UI Localization & Smart Bilingual PDFs (`lib/i18n.ts`, `lib/exportHelpers.ts`, `lib/translateBridge.ts`):**
   - Full UI localization (`getUiStrings()`, `OWNER_LANGUAGE_OPTIONS`) starts in **English (`en`)** by default with a 1-tap header switcher (`EN / हि / म / ಕ / த`) persisted to SQLite `business_profile.default_lang` & `localStorage`, updating the shell, Khata, WhatsApp Bot, safety readback (`buildReadbackText(bill, ownerLang)`), and morning briefing (`GET /api/ledger/briefing?lang=...`).
   - Buyer language auto-resolves via `customers.preferred_lang` (when `lang_overridden = 1`) -> spoken `detectedLang` -> `"hi"`, keeping all numeric quantities and Rupee digits locked during translation (`translateBillContent()`).
   - `resolvePdfLanguagePair(ownerLang, customerLang)` pairs `OwnerLang + CustomerLang` cleanly and collapses automatically to `English + CustomerLang` when they match (avoiding redundant duplicate-language columns).
   - In the browser, `ensureBrowserFontLoaded()` loads `public/fonts/NotoSans{Devanagari,Kannada,Tamil}-Regular.ttf` and `renderShapedIndicPng()` rasterizes Indic strings through an offscreen ~305 DPI `<canvas>` so browser HarfBuzz/CoreText shapes conjuncts and matras accurately before embedding crisp PNG slices into `jsPDF` (with Node font/ASCII fallback for tests).
5. **Fixed Shell, Multi-Step Undo, Return Context & Workspace Controls (`app/page.tsx`, `WorkspaceSheets.tsx`, `app/api/bills/route.ts`):**
   - Outer shell locks cleanly to `100dvh` with a fixed bottom thumb dock (`BottomNav.tsx`) and scrollable workspace container.
   - Multi-step `billHistory` undo stack complements the 10s Undo Fix toast across consecutive voice/manual edits; `bolibill_return_ctx_v1` (`lib/storage.ts`) restores the contractor's exact tab/bill state when navigating back from `/verify/[billId]`.
   - Overflow menu (`AppHeader.tsx`) exposes `AB0 Sandbox Simulator`, `Hackathon Demo Video` (`NEXT_PUBLIC_DEMO_VIDEO_URL`), `Saaras v4 Trade Keyterms`, `Business Profile`, `Buyer /verify`, and `Clear All Bills` (`DELETE /api/bills` -> `clearBillsInLedger()`, preserving `business_profile` and `rate_memory`), while `/api/metrics` stays active on the backend.

---

## 3. Closed-Loop Ledger, Security & Vercel Continuity Flow

```mermaid
sequenceDiagram
  actor C as Contractor
  actor B as Buyer
  participant App as Contractor UI & Khata
  participant API as Next.js API Layer
  participant DB as SQLite (bolibill.db)
  participant Verify as Buyer Portal (/verify/[billId])

  C->>App: Confirm Bill (Step 1 -> Step 2)
  App->>API: POST /api/bills (with parentBillId if Scope v2)
  API->>API: Reject if any rateSource == "tbd" (HTTP 409 RATE_TBD_UNRESOLVED)
  API->>DB: BEGIN IMMEDIATE -> compute SHA-256 seal, supersede parent if v2 (carry paid_paise), update rate_memory, log pilot_events -> COMMIT
  API-->>App: Sealed Bill + shortSeal + portable ?d= snapshot token

  C->>B: Share /verify/[billId]?d=<snapshot> link
  B->>Verify: Open Public Digital Parchi
  Verify->>API: GET /api/bills/[id]
  alt SQLite Container Cold/Empty (e.g., Serverless Ephemeral /tmp)
    Verify->>API: Hydrate via billSnapshot / ?d= -> ensureBillSnapshotInLedger() verifies SHA-256
  end
  API-->>Verify: Bill + v1->v2 RevisionDiff + UPI QR (or 409 INTEGRITY_FAILED / SUPERSEDED redirect)

  alt Buyer Approves or Disputes
    B->>Verify: Approve Scope / Flag Scope Issue
    Verify->>API: POST /api/bills/[id]/approve or /dispute
    API->>DB: Validate seal & state -> SCOPE_APPROVED or DISPUTED
  end

  B->>API: UPI Payment Webhook or AB0 Sandbox (upi_payment_received)
  API->>API: verifyHmacSha256() when secret configured (else local-zero-key)
  API->>DB: BEGIN IMMEDIATE -> deduplicate payments.reference, guard overpayment (409), flip PARTIAL/PAID, enqueue PAID_RECEIPT in whatsapp_messages -> COMMIT
```

### Storage & Continuity Strategy
- **Zero-Key Docker (`docker-compose.yml`):** Persists SQLite across restarts using named volume `bolibill_data:/app/data` (`BOLIBILL_DB_PATH=/app/data/bolibill.db`) via Node's built-in `node:sqlite`.
- **Read-Only / Serverless Fallback (`lib/db.ts`):** Automatically falls back to `/tmp/bolibill.db` if `/app/data` is non-writable (e.g., Vercel).
- **Stateless Continuity Layer (`lib/exportHelpers.ts`, `lib/ledgerService.ts`):** Portable compressed `?d=` query payloads and client `billSnapshot` hydration allow buyer verification, approval, dispute, payment, nudge, and sandbox routes to re-seed ephemeral serverless instances only after `verifyBillIntegrity()` validates the SHA-256 seal (`INTEGRITY_FAILED` rejected with HTTP `409`), alongside idempotent `localStorage` -> `POST /api/bills/sync` startup reconciliation.

---

## 4. Repository File Map

```mermaid
flowchart LR
  subgraph Pages["Pages & Layout (app/)"]
    PageMain["app/page.tsx (3-Tab Daylight Parchi App)"]
    PageVerify["app/verify/[billId]/page.tsx (Buyer Portal)"]
    LayoutCSS["app/layout.tsx & app/globals.css"]
  end

  subgraph UI["Active UI Components (components/)"]
    BillUI["components/bill/\nCreateVoiceDock, VerificationCard, LineItemRow, ReadbackBar"]
    LedgerBotUI["components/ledger/CustomerKhataTab.tsx\ncomponents/bot/WhatsAppBotTab.tsx"]
    ChromeUI["components/layout/\nAppHeader, BottomNav, DesktopPerspectiveBar, WorkspaceSheets"]
    SharedUI["components/ui/{BottomSheet,Toast}.tsx\ncomponents/BusinessProfileModal.tsx"]
  end

  subgraph API["API Route Handlers (app/api/)"]
    BillsRoutes["bills/route.ts, bills/sync/route.ts\nbills/[id]/{route,approve,dispute,payment}.ts"]
    VoiceRoutes["voice/route.ts, parse/route.ts, translate/route.ts"]
    LedgerRoutes["ledger/{briefing,query}/route.ts\nnudges/dispatch/route.ts"]
    HookRoutes["whatsapp/{webhook,messages}/route.ts\npayments/webhook/route.ts, sandbox/simulate/route.ts"]
    OpsRoutes["health/route.ts, metrics/route.ts, profile/route.ts"]
  end

  subgraph Lib["Core Modules (lib/)"]
    VoiceLib["useVoiceCapture.ts, voiceParser.ts\nspeech.ts, sarvamTts.ts, tradeVocabulary.ts"]
    MathLedgerLib["paise.ts, integrity.ts, db.ts\nledgerService.ts, rateMemory.ts, clientMappers.ts"]
    BridgeHookLib["i18n.ts, translateBridge.ts, webhookHandlers.ts\nexportHelpers.ts, storage.ts, env.ts, types.ts"]
  end

  Pages --> UI
  UI --> API
  UI --> Lib
  API --> Lib
```

### Complete Key File Reference

- **UI Entry & Portal:** [app/page.tsx](../app/page.tsx), [app/verify/[billId]/page.tsx](../app/verify/%5BbillId%5D/page.tsx), [app/layout.tsx](../app/layout.tsx), [app/globals.css](../app/globals.css)
- **Active Components:** [components/bill/CreateVoiceDock.tsx](../components/bill/CreateVoiceDock.tsx), [components/bill/VerificationCard.tsx](../components/bill/VerificationCard.tsx), [components/bill/LineItemRow.tsx](../components/bill/LineItemRow.tsx), [components/bill/ReadbackBar.tsx](../components/bill/ReadbackBar.tsx), [components/ledger/CustomerKhataTab.tsx](../components/ledger/CustomerKhataTab.tsx), [components/bot/WhatsAppBotTab.tsx](../components/bot/WhatsAppBotTab.tsx), [components/layout/AppHeader.tsx](../components/layout/AppHeader.tsx), [components/layout/BottomNav.tsx](../components/layout/BottomNav.tsx), [components/layout/DesktopPerspectiveBar.tsx](../components/layout/DesktopPerspectiveBar.tsx), [components/layout/WorkspaceSheets.tsx](../components/layout/WorkspaceSheets.tsx), [components/BusinessProfileModal.tsx](../components/BusinessProfileModal.tsx), [components/ui/BottomSheet.tsx](../components/ui/BottomSheet.tsx), [components/ui/Toast.tsx](../components/ui/Toast.tsx)
- **Server & Domain Modules:** [lib/db.ts](../lib/db.ts), [lib/ledgerService.ts](../lib/ledgerService.ts), [lib/integrity.ts](../lib/integrity.ts), [lib/paise.ts](../lib/paise.ts), [lib/voiceParser.ts](../lib/voiceParser.ts), [lib/rateMemory.ts](../lib/rateMemory.ts), [lib/tradeVocabulary.ts](../lib/tradeVocabulary.ts), [lib/translateBridge.ts](../lib/translateBridge.ts), [lib/webhookHandlers.ts](../lib/webhookHandlers.ts), [lib/sarvamTts.ts](../lib/sarvamTts.ts)
- **Client & Shared Helpers:** [lib/i18n.ts](../lib/i18n.ts), [lib/useVoiceCapture.ts](../lib/useVoiceCapture.ts), [lib/clientMappers.ts](../lib/clientMappers.ts), [lib/exportHelpers.ts](../lib/exportHelpers.ts), [lib/speech.ts](../lib/speech.ts), [lib/storage.ts](../lib/storage.ts), [lib/types.ts](../lib/types.ts), [lib/env.ts](../lib/env.ts)
- **API Routes (`app/api/`):** [health](../app/api/health/route.ts), [voice](../app/api/voice/route.ts), [parse](../app/api/parse/route.ts), [translate](../app/api/translate/route.ts), [bills](../app/api/bills/route.ts), [bills/sync](../app/api/bills/sync/route.ts), [bills/[id]](../app/api/bills/%5Bid%5D/route.ts), [approve](../app/api/bills/%5Bid%5D/approve/route.ts), [dispute](../app/api/bills/%5Bid%5D/dispute/route.ts), [payment](../app/api/bills/%5Bid%5D/payment/route.ts), [ledger/briefing](../app/api/ledger/briefing/route.ts), [ledger/query](../app/api/ledger/query/route.ts), [nudges/dispatch](../app/api/nudges/dispatch/route.ts), [whatsapp/webhook](../app/api/whatsapp/webhook/route.ts), [whatsapp/messages](../app/api/whatsapp/messages/route.ts), [payments/webhook](../app/api/payments/webhook/route.ts), [sandbox/simulate](../app/api/sandbox/simulate/route.ts), [metrics](../app/api/metrics/route.ts), [profile](../app/api/profile/route.ts)
- **Test Suites (10 files, 98 tests):** [voiceParser.test.ts](../lib/voiceParser.test.ts), [integrity.test.ts](../lib/integrity.test.ts), [rateMemory.test.ts](../lib/rateMemory.test.ts), [translateBridge.test.ts](../lib/translateBridge.test.ts), [exportHelpers.test.ts](../lib/exportHelpers.test.ts), [i18n.test.ts](../lib/i18n.test.ts), [useVoiceCapture.test.ts](../lib/useVoiceCapture.test.ts), [uxHelpers.test.ts](../lib/uxHelpers.test.ts), [parse/route.test.ts](../app/api/parse/route.test.ts), [round3.test.ts](../app/api/round3.test.ts)
- **Bundled Fonts & Container:** [public/fonts/NotoSansDevanagari-Regular.ttf](../public/fonts/NotoSansDevanagari-Regular.ttf), [public/fonts/NotoSansKannada-Regular.ttf](../public/fonts/NotoSansKannada-Regular.ttf), [public/fonts/NotoSansTamil-Regular.ttf](../public/fonts/NotoSansTamil-Regular.ttf), [Dockerfile](../Dockerfile), [docker-compose.yml](../docker-compose.yml), [.github/workflows/ci.yml](../.github/workflows/ci.yml)

> **Note:** Legacy Round 1/2 files (`components/VoiceRecorder.tsx`, `components/VerificationCard.tsx`, `components/PendingBillsTab.tsx`) remain untouched in git only as historical artifacts and are not imported by the active Round 3 app.

---

## 5. Technology & Tooling Stack

| Layer | Technology & Purpose | Zero-Key Local Fallback |
| --- | --- | --- |
| **Voice Input & Equalizer** | `lib/useVoiceCapture.ts` (`MediaRecorder` `.webm`/`.m4a`/`.aac`/`.ogg` + `AudioContext` 5-bar RMS) | Browser Web `SpeechRecognition` + Wispr Flow / Text Dictation Drawer |
| **Cloud Speech (STT / TTS)** | Sarvam AI (`saaras:v4` codemix with top-50 trade keyterms, `bulbul:v4-flash` -> `v3` -> `v2`) | Deterministic local parser + browser `speechSynthesis` readback |
| **NLU Extraction & Khata AI** | Gemini (`gemini-3.5-flash-lite` -> `gemini-3.1-flash-lite`) for JSON extraction & Khata classification | `lib/voiceParser.ts` + `transliterateIndicToLatin()` + skeleton matching |
| **Math, Integrity & Auth** | `lib/paise.ts` & `lib/integrity.ts` (integer paise, canonical SHA-256 seals, timing-safe HMAC) | Same deterministic server core runs offline with zero external keys |
| **Embedded Persistence** | Node `node:sqlite` (`/app/data/bolibill.db` Docker volume; `/tmp/bolibill.db` serverless fallback) | `localStorage` draft sync (`POST /api/bills/sync`) + `?d=` seal-checked snapshots |
| **5-Lang App UI & PDF/QR** | `lib/i18n.ts` (`EN/HI/MR/KN/TA` owner shell), `jsPDF` + `qrcode`, `resolvePdfLanguagePair()`, bundled Indic fonts + high-DPI `<canvas>` shaping | Runs 100% client-side with ASCII/TTF fallback in headless tests and English-default 1-tap switching |
| **CI & Automated Proof** | GitHub Actions (`tsc`, `vitest` — **98 tests / 10 files**, `next build`, `docker compose build`) + Next.js standalone image | `docker compose up --build` boots cleanly on port `3000` without `.env` (`DELETE /api/bills` reset included) |
