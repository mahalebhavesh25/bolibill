# ADR-001: BoliBill SDLC Quality Rebuild Architecture

- **Status**: Accepted (Branch: `rebuild`)
- **Scope**: Core Domain, Embedded SQLite Ledger, NLP/AI Adapters, API Security Layer, Frontend UX/A11y, and DevOps Quality Gates

## 1. Context & Non-Negotiable Guardrails (`AGENTS.md`)

BoliBill evolved rapidly into a feature-complete voice-first billing & khata application, accumulating several god modules (`lib/ledgerService.ts` 1,815 LOC, `lib/voiceParser.ts` 1,807 LOC, fat API routes >500 LOC, monolithic page components) and edge-case security/concurrency gaps. This rebuild elevates engineering rigor while strictly honoring all four `AGENTS.md` guardrails:

1. **Zero-Key Docker Startup**: `docker compose up --build` starts cleanly on port `3000` with no `.env` file and no API keys. Cloud secrets are lazy-checked inside server handlers only—never initialized or validated at module import time.
2. **No Bloat**: Zero external database containers, zero Redis, zero login wall, and zero new runtime npm dependencies. Persistence stays cleanly on zero-setup embedded `node:sqlite` + browser `localStorage` continuity.
3. **SSR-Safe Client APIs**: All browser APIs (`SpeechRecognition`, `speechSynthesis`, `jspdf`, `localStorage`, `<canvas>`) remain strictly isolated behind `'use client'` modules and `typeof window !== 'undefined'` guards, with client type imports decoupled from server SQLite modules.
4. **Deterministic Math Only**: Every line subtotal, 18% GST calculation, grand total, advance amount, running balance, and high-value warning (`HIGH_VALUE_THRESHOLD = 500000`) is computed deterministically in integer paise in TypeScript (`lib/paise.ts`)—never by an LLM.

## 2. Layered Module Architecture & Dependency Boundaries

To preserve 100% compatibility with existing imports and all 99 baseline tests while breaking up god modules, the codebase adopts a strict acyclic layered layout with thin backward-compatible facades:

| Layer | Modules | Responsibility |
| --- | --- | --- |
| **Core Contracts & Math** | `lib/types.ts`, `lib/paise.ts`, `lib/integrity.ts`, `types/node-sqlite.d.ts` | Pure domain interfaces (`Bill`, `LedgerBillRow`, `RevisionDiff`, `LedgerConflictCode`), integer-paise arithmetic, `HIGH_VALUE_THRESHOLD`, canonical SHA-256 scope sealing, constant-time HMAC/secret checks. Zero DB or network side effects. |
| **SQLite Persistence & Ledger** | `lib/db.ts`, `lib/rateMemory.ts`, `lib/tradeVocabulary.ts`, `lib/ledger/{errors,tx,customers,bills,payments,messaging,analytics,profile}.ts`, barrel `lib/ledgerService.ts` | Schema migration, indexed embedded SQLite (`node:sqlite`), transactional `BEGIN IMMEDIATE` repositories, rate-memory fuzzy matching, and typed domain errors (`LedgerConflictError`, `LedgerNotFoundError`). |
| **NLP, Translation & Cloud Adapters** | `lib/parser/*` (barrel `lib/voiceParser.ts`), `lib/translate/*` (barrel `lib/translateBridge.ts`), `lib/ai/{geminiClient,sarvamClient,whatsappCloud}.ts`, `lib/publicConfig.ts`, `lib/env.ts`, `lib/webhookHandlers.ts` | Pure Indic transliteration, Indian number/unit normalization, deterministic bill/intent extraction, 5-language offline glossary + cloud Gemini/Sarvam/Meta adapters with lazy key checks. |
| **HTTP Boundary & Services** | `lib/http/{response,validation,rateLimit,security}.ts`, `lib/services/{parseService,khataQueryService,nudgeService}.ts`, `app/api/**/route.ts`, `next.config.ts` | Runtime payload validation & size caps, bounded sliding-window rate limiting, standardized `{ ok, error, code }` envelopes, HTTP security headers, and thin route controllers. |
| **Frontend Shell, Hooks & Views** | `app/**`, `components/{ui,layout,bill,ledger,bot,verify}/**`, `hooks/**`, `lib/{clientMappers,storage,i18n,speech,useVoiceCapture,exportHelpers}.ts` | Offline-safe local Indic fonts, WCAG 2.1 AA primitives, App Router error boundaries, extracted domain hooks, and lazy-loaded PDF export. |

## 3. Data Integrity, Concurrency & Cryptographic Invariants

- **Transactional State Transitions**: All multi-step SQLite mutations (`createBillInLedger`, `updateBillItemsInLedger`, `recordPaymentForBill`, `approveBillWithSeal`, `disputeBillInLedger`, `syncLegacyBillsToLedger`, `ensureBillSnapshotInLedger`, `findOrCreateCustomer`, `updateCustomerPreferredLang`, `upsertBusinessProfileInLedger`, `upsertRateMemory`, `logWhatsAppMessage`, `clearBillsInLedger`) execute inside `withImmediateTransaction` (`BEGIN IMMEDIATE` with re-entrant nesting guard).
- **Safe Bill Upsert (No Silent Overwrites)**: `createBillInLedger` rejects overwriting terminal/tampered bills (`SUPERSEDED`, `VOIDED`, `INTEGRITY_FAILED`) with `LedgerConflictError("BILL_STATE_CONFLICT")` and uses targeted `UPDATE` (preserving `superseded_by_bill_id`, `disputed_at`, `dispute_reason`, `created_at`, and `paid_paise`) instead of `INSERT OR REPLACE`.
- **Race-Safe Idempotency**:
  - `payments.reference` enforces a partial unique index for gateway UTR idempotency and cross-bill conflict detection (`PAYMENT_REFERENCE_CONFLICT`).
  - `upsertRateMemory` uses atomic `INSERT ... ON CONFLICT(normalized_name) DO UPDATE` inside `BEGIN IMMEDIATE`.
  - `logWhatsAppMessage` uses atomic `INSERT OR IGNORE` on unique `wamid` with duplicate lookup so concurrent Meta webhook retries never throw `SQLITE_CONSTRAINT_UNIQUE`.
- **Canonical Scope Seal Stability**: `computeBillHash` (`hashVersion = 1`) maintains exact sorted-key canonical JSON serialization so existing persisted seals and `/verify/[billId]` portable snapshots remain cryptographically compatible.
- **Stored Rate & Tax Fidelity**: `updateBillItemsInLedger` preserves persisted `gstEnabled` and `advancePct` columns rather than re-deriving them from rounded paise ratios; `HIGH_VALUE_THRESHOLD = 500000` is imported from `lib/paise.ts` across parser, mappers, and PDF/portable decoders.
- **Database Hygiene**: `lib/db.ts` uses collision-safe write probes (`pid + timestamp + random hex`), validates migration SQL identifiers, and provisions indexes on `customers(LOWER(name))`, `bills(created_at DESC)`, `whatsapp_messages(created_at DESC)`, `whatsapp_messages(bill_id)`, and `pilot_events(created_at DESC)`.

## 4. Security Hardening Decisions

- **Webhook Cryptography**: `verifyHmacSha256` enforces strict 64-character hex validation before `timingSafeEqual`; `verifyConstantTimeSecret` hashes secrets with SHA-256 prior to `timingSafeEqual` so mismatched lengths do not leak timing metadata.
- **HTTP & Webhook Hygiene**: Security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy` preserving `microphone=(self)`, `poweredByHeader: false`), `text/plain; charset=utf-8` on WhatsApp challenge echoes, no-op handling of Meta status-only webhooks, HTTPS Meta CDN host validation before bearer-token audio fetch, CSV formula-injection neutralization, bounded rate limiting, and sanitized 500 error responses.

## 5. Quality Gates & Verification Strategy

- **Tooling**: ESLint v9 flat config (`@next/eslint-plugin-next`, `typescript-eslint`, `eslint-plugin-react-hooks`), strict TypeScript (`next typegen && tsc --noEmit`), Vitest coverage (`@vitest/coverage-v8`), and hermetic temp-DB isolation (`test/helpers/testDb.ts`).
- **Container & CI**: Pinned `node:22.14-alpine`, strict `npm ci`, lean `.dockerignore`, native `/api/health` Docker healthcheck, and zero-key `docker compose up -d --build` CI smoke test.
