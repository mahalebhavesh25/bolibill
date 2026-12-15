# BoliBill — System Architecture (SDLC Rebuild)

> Closed-loop multilingual voice-to-bill, buyer verification, Khata ledger, and WhatsApp/UPI reconciliation platform for Indian contractors and shopkeepers.
> Zero-Key Docker Boot (`node:sqlite` + deterministic TypeScript integer-paise core) with optional Cloud AI acceleration (`Sarvam AI` + `Gemini Flash-Lite`).

See also: [SDLC Rebuild ADR](REBUILD_ADR.md) · [Complete UML & User Interaction Diagrams](UML.md)

---

## 1. End-to-End Runtime Topology & Layered Architecture

```mermaid
flowchart TB
  subgraph Client["Client App (Next.js 15 App Router — WCAG 2.1 AA Daylight Parchi Shell)"]
    Shell["Main App Shell\n(app/page.tsx + hooks/use{SystemHealth,ToastUndo,ContractorWorkspace,LedgerVoiceActions,UpiQr})"]
    Verify["Public Buyer Portal\n(app/verify/[billId]/page.tsx + hooks/useVerifyParchi + components/verify/*)"]
    VoiceHook["Unified Voice Capture & Speech\n(lib/useVoiceCapture.ts + lib/speech.ts — MediaRecorder/RMS, playbackSeq)"]
    PDF["Bilingual PDF & Share Core\n(lib/exportHelpers.ts — Lazy jsPDF + Canvas Shaping + UPI QR)"]
    I18n["5-Lang UI & Client Utils\n(lib/i18n.ts, lib/clientMappers.ts, lib/publicConfig.ts)"]
    LocalCache["Browser localStorage & Session Context\n(lib/storage.ts — Offline Drafts, Profile, Portable ?d= Snapshots)"]
  end

  subgraph HttpLayer["HTTP Boundary & Thin Route Controllers (app/api/** + lib/http/*)"]
    HttpGuard["lib/http/{validation,response,rateLimit,security}.ts\n(Byte/MIME/Length Caps, Bounded Rate Limiter, HMAC/Token Checks, Envelopes)"]
    VoiceAPI["POST/GET /api/voice\n(10MB/MIME Guard, Bounded Rate Limit, Sarvam 3-Tier Fallback)"]
    ParseAPI["POST /api/parse -> lib/services/parseService.ts"]
    TranslateAPI["POST /api/translate"]
    BillsAPI["/api/bills/* & /sync\n(GET/POST/DELETE Clear, v2 Supersede, Approve, Dispute, Payment)"]
    LedgerAPI["/api/ledger/briefing & /query -> lib/services/khataQueryService.ts"]
    NudgesAPI["POST /api/nudges/dispatch -> lib/services/nudgeService.ts"]
    HooksAPI["Webhooks & Sandbox\n(/whatsapp/{webhook,messages}, /payments/webhook, /sandbox/simulate)"]
    OpsAPI["Ops & Telemetry\n(/health, /metrics CSV-Safe, /profile)"]
  end

  subgraph Core["Deterministic Domain Core (lib/* — 0% LLM Arithmetic)"]
    Integrity["lib/types.ts, lib/paise.ts, lib/integrity.ts\n(Integer Paise, HIGH_VALUE_THRESHOLD=500000, SHA-256 Seal, Constant-Time Crypto)"]
    Parser["lib/parser/{indic,numbers,language,readback,billExtractor,intents}.ts\n(Facade: lib/voiceParser.ts)"]
    LedgerSvc["lib/ledger/{errors,tx,customers,bills,payments,messaging,analytics,profile}.ts\n(Facade: lib/ledgerService.ts — BEGIN IMMEDIATE Tx)"]
    RateVocab["lib/rateMemory.ts & lib/tradeVocabulary.ts\n(Atomic ON CONFLICT Rate Recall + Top-50 Trade Keyterms)"]
    Bridge["lib/translate/{glossary,engine}.ts\n(Facade: lib/translateBridge.ts — Digits Locked)"]
    Adapters["lib/ai/{geminiClient,sarvamClient,whatsappCloud}.ts + lib/webhookHandlers.ts\n(Lazy-Key Cloud Adapters + Meta CDN SSRF Guard)"]
  end

  subgraph Data["Persistence & Offline Assets"]
    SQLite[("Embedded SQLite (node:sqlite)\nlib/db.ts — /app/data/bolibill.db or /tmp/bolibill.db")]
    Fonts["Offline Local Indic Fonts (next/font/local)\npublic/fonts/NotoSans{Devanagari,Kannada,Tamil}-Regular.ttf"]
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
  Shell --> Fonts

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

  VoiceAPI --> HttpGuard
  ParseAPI --> HttpGuard
  TranslateAPI --> HttpGuard
  BillsAPI --> HttpGuard
  LedgerAPI --> HttpGuard
  NudgesAPI --> HttpGuard
  HooksAPI --> HttpGuard
  OpsAPI --> HttpGuard

  VoiceAPI --> RateVocab
  VoiceAPI --> Adapters
  ParseAPI --> Parser
  ParseAPI --> Bridge
  ParseAPI --> Adapters
  TranslateAPI --> Bridge
  BillsAPI --> LedgerSvc
  LedgerAPI --> LedgerSvc
  LedgerAPI --> Parser
  LedgerAPI --> Adapters
  NudgesAPI --> LedgerSvc
  NudgesAPI --> Adapters
  HooksAPI --> Adapters

  LedgerSvc --> Integrity
  LedgerSvc --> RateVocab
  Adapters --> LedgerSvc
  Adapters --> Parser
  LedgerSvc <--> SQLite
  RateVocab <--> SQLite

  Adapters -. "If SARVAM_API_KEY set" .-> Sarvam
  Adapters -. "If GEMINI_API_KEY set" .-> Gemini
  Adapters -. "If Meta/Payment secrets set" .-> MetaUPI
```

---

## 2. Voice Capture, Multilingual NLU & Bilingual Output Pipeline

1. **Unified Capture & Speech Lifecycle (`lib/useVoiceCapture.ts`, `lib/speech.ts`, `hooks/useSystemHealth.ts`):**
   - Driven strictly by `useSystemHealth()` reading `/api/health` (recognizing both `"sarvam-cloud"` and `"sarvam-gemini-cloud"` as Sarvam cloud voice engines).
   - Opens a single `getUserMedia({ audio })` stream shared between a 5-bar `AudioContext` RMS equalizer and `MediaRecorder` (`250ms` chunked blobs choosing `audio/webm;codecs=opus` -> `audio/webm` -> `audio/mp4` [`.m4a`] -> `audio/aac` -> `audio/ogg`), stopping newly acquired tracks immediately if cancelled or unmounted mid-prompt and aborting in-flight `/api/voice` uploads.
   - `lib/speech.ts` centralizes both Web `speechSynthesis` and Sarvam WAV `playAudioBase64()` playback behind a monotonic `playbackSeq` token so `stopSpeaking()` cancels in-flight fetches, pauses active audio, and clears the 12s headless safety timer.
   - Falls back automatically to Web `SpeechRecognition` (`detectTranscriptLanguage()`) or the shared `WisprFallbackDrawer` when zero-key or mic-restricted.
2. **Domain-Biased STT & Hybrid Extraction (`app/api/voice/route.ts`, `lib/services/parseService.ts`, `lib/ai/*`):**
   - When `SARVAM_API_KEY` is present, `/api/voice` enforces 10MB/MIME validation (`validateAudioUpload`) and bounded per-client rate limiting (`getNamedRateLimiter("voice")`), pulls top-50 materials via `getTopTradeKeyterms(50)`, and delegates to `lib/ai/sarvamClient.ts` (`saaras:v4` codemix -> `saarika:v2.5` -> `saaras:v3`; TTS `bulbul:v4-flash -> v3 -> v2`).
   - `lib/services/parseService.ts` calls `lib/ai/geminiClient.ts` (`gemini-3.5-flash-lite` -> `gemini-3.1-flash-lite`) strictly for structured JSON extraction—never pricing math—or executes `lib/parser/*` (`parseVoiceBill()`, `applyVoiceFix()`) deterministically offline.
   - All subtotals, 18% GST, advance percentages, running balances, `HIGH_VALUE_THRESHOLD` (`500000`), and SHA-256 digests are computed in TypeScript integer-paise arithmetic (`lib/paise.ts`, `lib/integrity.ts`).
3. **AI Khata Search & Indic Phonetic Matching (`lib/services/khataQueryService.ts`, `lib/parser/intents.ts`):**
   - Interprets natural-language Hinglish, Hindi/Marathi Devanagari, Kannada, Tamil, and English Khata queries (`customer_balance`, `daily_sale` using deterministic IST `UTC+5:30` calendar dates via `getIstCalendarDate()`, `pending_summary`, `top_debtors`, `send_reminder`, `record_payment`).
   - Uses `lib/ai/geminiClient.ts` NLU classification when `GEMINI_API_KEY` is set and falls back deterministically to `detectLedgerIntent()`, `transliterateIndicToLatin()`, and consonant-skeleton matching inside `disambiguateCustomerMatches()`. Server totals sum SQLite ledger rows only.
4. **Offline-Safe Fonts, 5-Language WCAG 2.1 AA UI & Lazy Bilingual PDFs (`app/layout.tsx`, `lib/i18n.ts`, `lib/exportHelpers.ts`, `lib/translate/*`):**
   - `app/layout.tsx` loads bundled Indic TTFs (`public/fonts/NotoSans{Devanagari,Kannada,Tamil}-Regular.ttf`) via `next/font/local` and offline-safe sans/mono stacks so `npm run build` succeeds 100% offline/airgapped.
   - Full UI localization (`getUiStrings()`, `OWNER_LANGUAGE_OPTIONS`) starts in **English (`en`)** with an accessible header language selector persisted to SQLite `business_profile.default_lang` & `localStorage`, updating the shell, Khata, WhatsApp Bot, safety readback (`buildReadbackText(bill, ownerLang)`), and morning briefing (`GET /api/ledger/briefing?lang=...`).
   - Buyer language auto-resolves via `customers.preferred_lang` (when `lang_overridden = 1`) -> spoken `detectedLang` -> `"hi"`, keeping all numeric quantities and Rupee digits locked during translation (`lib/translate/engine.ts`).
   - `lib/exportHelpers.ts` lazy-imports `jsPDF` inside `downloadBillPdf()` (trimming ~300KB from initial client bundles), pairs `OwnerLang + CustomerLang` via `resolvePdfLanguagePair()`, and shapes Indic glyphs onto a ~305 DPI offscreen `<canvas>` (with Node font/ASCII fallback for tests).
5. **App Router Boundaries, Modular Hooks & Workspace Controls (`app/*`, `hooks/*`, `components/*`):**
   - Resilient Daylight Parchi App Router boundaries (`app/error.tsx`, `app/global-error.tsx`, `app/not-found.tsx`, `app/loading.tsx`, `app/verify/[billId]/error.tsx`) plus WCAG 2.1 AA focus-trapped `BottomSheet`, isolated `aria-live` `Toast`, skip-to-content `#main-content` landmark, and `prefers-reduced-motion` support.
   - Domain hooks (`useSystemHealth`, `useToastUndo`, `useContractorWorkspace`, `useLedgerVoiceActions`, `useUpiQr`, `useVerifyParchi`) decouple orchestration from presentation components.

---

## 3. Closed-Loop Ledger, Security & Continuity Invariants

```mermaid
sequenceDiagram
  actor C as Contractor
  actor B as Buyer
  participant App as Contractor UI & Khata
  participant API as Next.js API + lib/http/*
  participant DB as SQLite (lib/ledger/*)
  participant Verify as Buyer Portal (/verify/[billId])

  C->>App: Confirm Bill (Step 1 -> Step 2)
  App->>API: POST /api/bills (validated bounds + parentBillId if Scope v2)
  API->>API: Reject if any rateSource == "tbd" (HTTP 409 RATE_TBD_UNRESOLVED)
  API->>DB: BEGIN IMMEDIATE -> anti-overwrite check, compute SHA-256 seal, supersede parent (carry paid_paise), ON CONFLICT rate_memory, log pilot_events -> COMMIT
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
    API->>DB: BEGIN IMMEDIATE -> validate seal & state -> SCOPE_APPROVED or DISPUTED
  end

  B->>API: UPI Payment Webhook or AB0 Sandbox (upi_payment_received)
  API->>API: verifyWebhookSignature() (strict 64-hex HMAC) when secret configured
  API->>DB: BEGIN IMMEDIATE -> deduplicate payments.reference, guard overpayment (409), flip PARTIAL/PAID, enqueue PAID_RECEIPT in whatsapp_messages -> COMMIT
```

### Security & Data Integrity Hardening
- **HTTP Security Headers (`next.config.ts`)**: `poweredByHeader: false` plus `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), geolocation=(), microphone=(self)`, `X-DNS-Prefetch-Control: off`.
- **Webhook Defenses**:
  - `GET /api/whatsapp/webhook`: constant-time `verifyConstantTimeToken()` + `Content-Type: text/plain; charset=utf-8` & `X-Content-Type-Options: nosniff` on challenge echo (prevents reflected XSS).
  - `POST /api/whatsapp/webhook`: strict `sha256=`-prefixed 64-hex HMAC verification; Meta status-only callbacks (`entry` with no `messages[]`) return `200 { ok: true, ignored: true, reason: "status_update" }` with zero phantom bills; race-safe `INSERT OR IGNORE` `wamid` deduplication.
  - `lib/ai/whatsappCloud.ts`: validates `https:`, port `443`, no userinfo, Meta CDN host allowlist (`fbsbx.com`, `fbcdn.net`, `facebook.com`, `whatsapp.net`, `whatsapp.com`) on initial URL and every manual redirect hop, plus 10MB cap before sending `Bearer ${waToken}`.
- **Input Validation, Rate Limiting & Output Safety (`lib/http/*`)**:
  - Zero-dependency runtime payload validation (`DEFAULT_MAX_JSON_BYTES = 256KB`, `MAX_SYNC_JSON_BYTES = 1MB`, `MAX_AUDIO_UPLOAD_BYTES = 10MB`, item/array/string bounds, safe integer query parsing).
  - Bounded sliding-window rate limiter (`lib/http/rateLimit.ts`, max-bucket eviction) preventing memory growth under spoofed `X-Forwarded-For` floods.
  - Consistent `{ ok: false, error, code }` envelopes (`lib/http/response.ts`) with sanitized `500 INTERNAL_ERROR` responses and RFC-4180 + spreadsheet formula-injection escaping (`escapeCsvCell`) on `GET /api/metrics?format=csv`.
- **Transactional SQLite Continuity (`lib/db.ts`, `lib/ledger/*`)**:
  - All multi-step mutations execute inside `withImmediateTransaction()` (`BEGIN IMMEDIATE` with re-entrant guard); `createBillInLedger()` blocks overwriting terminal/tampered bills (`SUPERSEDED`/`VOIDED`/`INTEGRITY_FAILED`) instead of `INSERT OR REPLACE`; `upsertRateMemory()` uses atomic `ON CONFLICT`; `lib/db.ts` provisions 11 lookup/sort indexes and collision-safe write probes.
  - Zero-Key Docker persists SQLite in named volume `bolibill_data:/app/data`; read-only/serverless hosts fall back to `/tmp/bolibill.db` with SHA-256-verified `billSnapshot` / `?d=` hydration and `POST /api/bills/sync`.

---

## 4. Repository File Map

```mermaid
flowchart LR
  subgraph Pages["Pages, Boundaries & Hooks (app/, hooks/)"]
    PageMain["app/page.tsx, app/verify/[billId]/page.tsx\napp/{layout,globals.css,error,global-error,not-found,loading}.tsx"]
    Hooks["hooks/use{SystemHealth,ToastUndo,ContractorWorkspace,\nLedgerVoiceActions,UpiQr,VerifyParchi}.ts"]
  end

  subgraph UI["Modular UI Components (components/)"]
    BillUI["components/bill/\nCreateVoiceDock, VerificationCard, VerificationPhase2Dock,\nVerificationSheets, LineItemRow, ReadbackBar"]
    LedgerVerifyUI["components/ledger/{CustomerKhataTab,KhataBillCard,KhataSheets}\ncomponents/verify/{ParchiReceiptCard,ParchiActionPanel,ParchiStatusBanners}\ncomponents/bot/WhatsAppBotTab"]
    ChromeUI["components/layout/{AppHeader,BottomNav,DesktopPerspectiveBar,WorkspaceSheets}\ncomponents/ui/{BottomSheet,Toast,SkeletonCard,WisprFallbackDrawer}\ncomponents/BusinessProfileModal"]
  end

  subgraph API["Thin API Routes & Services (app/api/, lib/http/, lib/services/)"]
    HttpCore["lib/http/{response,validation,rateLimit,security}.ts\nlib/services/{parseService,khataQueryService,nudgeService}.ts"]
    Routes["19 Route Handlers under app/api/**\n(bills/*, voice, parse, translate, ledger/*, nudges, whatsapp/*, payments, sandbox, ops)"]
  end

  subgraph Domain["Layered Domain & Adapters (lib/)"]
    CoreLib["types.ts, paise.ts, integrity.ts, db.ts, rateMemory.ts, tradeVocabulary.ts\nlib/ledger/* (facade: ledgerService.ts)"]
    NlpAiLib["lib/parser/* (facade: voiceParser.ts)\nlib/translate/* (facade: translateBridge.ts)\nlib/ai/* (facade: sarvamTts.ts), webhookHandlers.ts, env.ts, publicConfig.ts"]
    ClientLib["i18n.ts, clientMappers.ts, storage.ts\nspeech.ts, useVoiceCapture.ts, exportHelpers.ts"]
  end

  Pages --> Hooks
  Pages --> UI
  UI --> ClientLib
  Hooks --> API
  API --> HttpCore
  HttpCore --> Domain
```

### Complete Key File Reference

- **App Router Pages & Boundaries:** [app/page.tsx](../app/page.tsx), [app/verify/[billId]/page.tsx](../app/verify/%5BbillId%5D/page.tsx), [app/layout.tsx](../app/layout.tsx), [app/globals.css](../app/globals.css), [app/error.tsx](../app/error.tsx), [app/global-error.tsx](../app/global-error.tsx), [app/not-found.tsx](../app/not-found.tsx), [app/loading.tsx](../app/loading.tsx), [app/verify/[billId]/error.tsx](../app/verify/%5BbillId%5D/error.tsx)
- **Domain Hooks (`hooks/`):** [useSystemHealth.ts](../hooks/useSystemHealth.ts), [useToastUndo.ts](../hooks/useToastUndo.ts), [useContractorWorkspace.ts](../hooks/useContractorWorkspace.ts), [useLedgerVoiceActions.ts](../hooks/useLedgerVoiceActions.ts), [useUpiQr.ts](../hooks/useUpiQr.ts), [useVerifyParchi.ts](../hooks/useVerifyParchi.ts)
- **UI Components (`components/`):** `components/bill/{CreateVoiceDock,VerificationCard,VerificationPhase2Dock,VerificationSheets,LineItemRow,ReadbackBar}.tsx`, `components/ledger/{CustomerKhataTab,KhataBillCard,KhataSheets}.tsx`, `components/verify/{ParchiReceiptCard,ParchiActionPanel,ParchiStatusBanners}.tsx`, `components/bot/WhatsAppBotTab.tsx`, `components/layout/{AppHeader,BottomNav,DesktopPerspectiveBar,WorkspaceSheets}.tsx`, `components/ui/{BottomSheet,Toast,SkeletonCard,WisprFallbackDrawer}.tsx`, `components/BusinessProfileModal.tsx` *(legacy V1 files removed)*
- **Core Domain & Ledger:** [lib/types.ts](../lib/types.ts), [lib/paise.ts](../lib/paise.ts), [lib/integrity.ts](../lib/integrity.ts), [lib/db.ts](../lib/db.ts), [lib/rateMemory.ts](../lib/rateMemory.ts), [lib/tradeVocabulary.ts](../lib/tradeVocabulary.ts), `lib/ledger/{errors,tx,customers,bills,payments,messaging,analytics,profile}.ts`, [lib/ledgerService.ts](../lib/ledgerService.ts)
- **NLP, Translation & Cloud Adapters:** `lib/parser/{indic,numbers,language,readback,billExtractor,intents}.ts`, [lib/voiceParser.ts](../lib/voiceParser.ts), `lib/translate/{glossary,engine}.ts`, [lib/translateBridge.ts](../lib/translateBridge.ts), `lib/ai/{geminiClient,sarvamClient,whatsappCloud}.ts`, [lib/sarvamTts.ts](../lib/sarvamTts.ts), [lib/webhookHandlers.ts](../lib/webhookHandlers.ts), [lib/env.ts](../lib/env.ts), [lib/publicConfig.ts](../lib/publicConfig.ts)
- **HTTP Layer & Services:** `lib/http/{response,validation,rateLimit,security}.ts`, `lib/services/{parseService,khataQueryService,nudgeService}.ts`
- **Client Helpers:** [lib/i18n.ts](../lib/i18n.ts), [lib/clientMappers.ts](../lib/clientMappers.ts), [lib/storage.ts](../lib/storage.ts), [lib/speech.ts](../lib/speech.ts), [lib/useVoiceCapture.ts](../lib/useVoiceCapture.ts), [lib/exportHelpers.ts](../lib/exportHelpers.ts)
- **API Routes (`app/api/` — 19 routes):** [health](../app/api/health/route.ts), [voice](../app/api/voice/route.ts), [parse](../app/api/parse/route.ts), [translate](../app/api/translate/route.ts), [bills](../app/api/bills/route.ts), [bills/sync](../app/api/bills/sync/route.ts), [bills/[id]](../app/api/bills/%5Bid%5D/route.ts), [approve](../app/api/bills/%5Bid%5D/approve/route.ts), [dispute](../app/api/bills/%5Bid%5D/dispute/route.ts), [payment](../app/api/bills/%5Bid%5D/payment/route.ts), [ledger/briefing](../app/api/ledger/briefing/route.ts), [ledger/query](../app/api/ledger/query/route.ts), [nudges/dispatch](../app/api/nudges/dispatch/route.ts), [whatsapp/webhook](../app/api/whatsapp/webhook/route.ts), [whatsapp/messages](../app/api/whatsapp/messages/route.ts), [payments/webhook](../app/api/payments/webhook/route.ts), [sandbox/simulate](../app/api/sandbox/simulate/route.ts), [metrics](../app/api/metrics/route.ts), [profile](../app/api/profile/route.ts)
- **Automated Test Suite (25 files, 189 tests + hermetic helper):** [test/helpers/testDb.ts](../test/helpers/testDb.ts), `lib/{db,integrity,ledgerService,rateMemory,voiceParser,translateBridge,env,storage,speech,exportHelpers,i18n,useVoiceCapture,uxHelpers}.test.ts`, `lib/ai/adapters.test.ts`, `lib/http/http.test.ts`, `app/api/{round3,ops-routes,ai-routes}.test.ts`, `app/api/parse/route.test.ts`, `app/api/bills/state-machine.test.ts`, `app/api/payments/webhook/route.test.ts`, `app/api/whatsapp/webhook/route.test.ts`, `app/api/voice/route.test.ts`, `hooks/hooks.hook.test.ts`, `components/bill/VerificationCard.test.tsx`
- **Tooling, Fonts & Container:** [eslint.config.mjs](../eslint.config.mjs), [tsconfig.json](../tsconfig.json), [vitest.config.ts](../vitest.config.ts), [next.config.ts](../next.config.ts), `public/fonts/NotoSans{Devanagari,Kannada,Tamil}-Regular.ttf`, [Dockerfile](../Dockerfile), [docker-compose.yml](../docker-compose.yml), [.dockerignore](../.dockerignore), [.github/workflows/ci.yml](../.github/workflows/ci.yml)

---

## 5. Technology, Security & Quality Stack

| Layer | Technology & Purpose | Zero-Key Local Fallback / Gate |
| --- | --- | --- |
| **Voice Input & Equalizer** | `lib/useVoiceCapture.ts` (`MediaRecorder` `.webm`/`.m4a`/`.aac`/`.ogg` + `AudioContext` 5-bar RMS) + `lib/speech.ts` (`playbackSeq`) | Browser Web `SpeechRecognition` + `WisprFallbackDrawer` + `speechSynthesis` |
| **Cloud Speech (STT / TTS)** | `lib/ai/sarvamClient.ts` (`saaras:v4` codemix with top-50 trade keyterms `-> saarika:v2.5 -> saaras:v3`; `bulbul:v4-flash -> v3 -> v2`) | Deterministic local parser + browser `speechSynthesis` readback |
| **NLU Extraction & Khata AI** | `lib/ai/geminiClient.ts` (`gemini-3.5-flash-lite -> gemini-3.1-flash-lite`) for JSON extraction, Khata intent & translation | `lib/parser/*` + `transliterateIndicToLatin()` + skeleton matching + `lib/translate/glossary.ts` |
| **Math, Integrity & HTTP** | `lib/paise.ts`, `lib/integrity.ts`, `lib/http/*`, `next.config.ts` (integer paise, SHA-256 seals, strict 64-hex HMAC, security headers, bounded rate limit, CSV escaping) | Runs 100% locally with zero external keys or runtime dependencies |
| **Embedded Persistence** | Node `node:sqlite` (`lib/db.ts` + `lib/ledger/*`, `/app/data/bolibill.db` Docker volume, `/tmp/bolibill.db` fallback) | `localStorage` draft sync (`POST /api/bills/sync`) + `?d=` seal-checked snapshots |
| **5-Lang UI, Fonts & PDF** | Offline-safe `next/font/local`, WCAG 2.1 AA primitives, `lib/i18n.ts`, lazy-loaded `jsPDF` + `qrcode`, `resolvePdfLanguagePair()`, high-DPI `<canvas>` Indic shaping | Builds 100% offline/airgapped with zero Google Fonts network dependency |
| **SDLC Quality Gates & CI** | ESLint v9 flat config (`--max-warnings=0`), strict TS (`noUnusedLocals`/`noUnusedParameters`), Vitest V8 coverage (**189 tests / 25 files**, **80.45% lines / 96.29% funcs**), pinned `node:22.14-alpine` Docker + CI zero-key runtime smoke test | `docker compose up --build` boots cleanly on port `3000` without `.env` and passes `/api/health` + `GET /` smoke verification |
