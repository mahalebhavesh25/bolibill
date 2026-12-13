# BoliBill — Complete UML & User Interaction Diagrams (Round 3 Hardened)

Comprehensive behavioral, structural, security, and persistence UML specification grounded in the live BoliBill codebase (`app/page.tsx`, `app/verify/[billId]/page.tsx`, `lib/i18n.ts`, `lib/useVoiceCapture.ts`, `lib/voiceParser.ts`, `lib/paise.ts`, `lib/integrity.ts`, `lib/rateMemory.ts`, `lib/translateBridge.ts`, `lib/tradeVocabulary.ts`, `lib/ledgerService.ts`, `lib/clientMappers.ts`, `lib/webhookHandlers.ts`, `lib/exportHelpers.ts`, `lib/storage.ts`, and `lib/db.ts`).

**Architectural Invariants:**
1. **Zero-Key Local Boot:** All core flows and webhooks boot and pass end-to-end via `docker compose up --build` with zero `.env` keys (`mode: "local-zero-key"`).
2. **0% LLM Arithmetic:** Every monetary value in persistence and domain models is stored and computed strictly in TypeScript integer paise (`INT`).
3. **Server-Side Enforcement:** Rate-TBD gating (`HTTP 409 RATE_TBD_UNRESOLVED`), SHA-256 tamper rejection (`HTTP 409 INTEGRITY_FAILED` including snapshot rehydration via `ensureBillSnapshotInLedger`), SQLite `BEGIN IMMEDIATE` payment idempotency (`idx_payments_reference` unique non-null index), overpayment rejection (`HTTP 409 OVERPAYMENT_REJECTED`), dispute/supersession state locks (`HTTP 409 BILL_STATE_CONFLICT`), nudge cooldown (`HTTP 429 NUDGE_COOLDOWN_ACTIVE`), and constant-time webhook HMAC verification (`verifyHmacSha256`) live on the server—never only in UI state.

---

## 1. User Interaction Diagram — Use Case Diagram

Shows primary and secondary external actors (`Contractor`, `Buyer`, `WhatsApp Cloud Webhook`, `UPI Payment Gateway`, and optional cloud AI services `Sarvam AI` / `Gemini Flash-Lite`) with UML `<<include>>` and `<<extend>>` relationships.

```mermaid
flowchart LR
  Contractor["Contractor / Shopkeeper"]
  Buyer["Customer / Buyer"]
  WAWebhook["WhatsApp Cloud Webhook"]
  PayWebhook["UPI Payment Gateway"]
  Sarvam["Sarvam AI (Optional Cloud STT/TTS)"]
  Gemini["Gemini Flash-Lite (Optional Extract/Translate)"]

  subgraph BoliBill["BoliBill System (Next.js + SQLite + Deterministic Paise Core)"]
    direction TB

    subgraph VoiceGroup["Voice Capture, Parsing & Resilience"]
      UC1(["UC1: Create Bill via Multilingual Voice - Auto, hi, mr, kn, ta, en"])
      UC2(["UC2: Wispr Flow / Text Dictation Fallback"])
      UC3(["UC3: Localized 5s Safety Readback & Hands-Free Haan or Undo"])
      UC4(["UC4: Continuous Speak Fix & Multi-Step Undo Stack"])
      UC5(["UC5: Rate Memory Recall & Inline Add Rate"])
      UC18(["UC18: Offline Draft Cache & 1-Time SQLite Sync"])
    end

    subgraph BillGroup["Verification, Seal & Dispatch"]
      UC6(["UC6: Deterministic Paise Totals, 18% GST & SHA-256 Seal"])
      UC7(["UC7: Bilingual Bridge & Per-Customer Preferred Lang Memory"])
      UC8(["UC8: Export Smart Owner+Buyer PDF with UPI QR & 7-Day Validity"])
      UC9(["UC9: Share Clean Summary via WhatsApp Link"])
      UC17(["UC17: Configure 5-Lang Owner UI, Business Profile & UPI VPA"])
    end

    subgraph KhataGroup["Khata, Scope Revisions & Cash Recovery"]
      UC10(["UC10: Morning Audio Briefing - Aaj ka Hisaab / Today's Ledger"])
      UC11(["UC11: AI Multilingual Khata Search & Partial Repayments"])
      UC12(["UC12: Remind Bhejo Voice Command & Cooldown-Tracked Nudges"])
      UC13(["UC13: Issue Revised Scope v2+ & Supersede Prior Version"])
    end

    subgraph LoopGroup["Closed-Loop Bot, Sign-Off & Workspace Ops"]
      UC14(["UC14: Two-Way WhatsApp Bot & AB0 Sandbox Simulator"])
      UC15a(["UC15a: Public Buyer Portal - Verify, Approve, Dispute & Return Context"])
      UC15b(["UC15b: Idempotent UPI Payment Reconciliation & Paid Receipt Outbox"])
      UC16(["UC16: Inspect Top-50 Keyterms, Demo Video & Clear All Bills"])
    end
  end

  %% Primary Contractor Initiations
  Contractor --> UC1
  Contractor --> UC10
  Contractor --> UC11
  Contractor --> UC12
  Contractor --> UC13
  Contractor --> UC14
  Contractor --> UC16
  Contractor --> UC17

  %% Core <<include>> dependencies
  UC1 -. "<<include>>" .-> UC6
  UC1 -. "<<include>>" .-> UC3
  UC1 -. "<<include>>" .-> UC5
  UC1 -. "<<include>>" .-> UC7
  UC13 -. "<<include>>" .-> UC6
  UC14 -. "<<include>>" .-> UC6

  %% Optional / Fallback <<extend>> branches
  UC2 -. "<<extend>> (Mic Denied / Desktop)" .-> UC1
  UC4 -. "<<extend>> (Correction Needed)" .-> UC1
  UC18 -. "<<extend>> (Offline / Migration)" .-> UC1
  UC8 -. "<<extend>>" .-> UC6
  UC9 -. "<<extend>>" .-> UC6

  %% Buyer & External Webhook Actors
  Buyer --> UC15a
  Buyer --> UC15b
  WAWebhook --> UC14
  PayWebhook --> UC15b

  %% Secondary Optional Cloud AI Actors
  UC1 -. "Optional Key" .-> Sarvam
  UC1 -. "Optional Key" .-> Gemini
  UC7 -. "Optional Key" .-> Gemini
  UC11 -. "Optional Key" .-> Gemini
  UC12 -. "Optional Key" .-> Sarvam
```

---

## 2. User Interaction Diagram — End-to-End Voice Billing, Fallbacks & Verification Sequence

Captures the full happy path plus runtime failure fallbacks (STT/LLM timeout or HTTP 429, mic permission denied), customer name disambiguation, hands-free `"Haan"` / `"Undo"`, offline `localStorage` sync, and the server-side `Rate TBD` approval gate (HTTP 409).

```mermaid
sequenceDiagram
  actor C as Contractor
  participant UI as Mobile UI (useVoiceCapture & VerificationCard)
  participant LS as Browser localStorage (Offline Drafts)
  participant Voice as /api/voice (Sarvam STT/TTS or Web Speech)
  participant Parse as /api/parse & /api/ledger/query
  participant Ledger as /api/bills (ledgerService + integrity)
  participant DB as SQLite (bolibill.db)
  participant Out as exportHelpers (Canvas Indic PDF QR & wa.me)

  opt First Load Legacy/Offline Sync
    UI->>LS: Read unsynced offline drafts & /api/health voiceEngine
    UI->>Ledger: POST /api/bills/sync (idempotent batch)
    Ledger->>DB: Upsert drafts into customers & bills
    Ledger-->>UI: Synced bill IDs
  end

  C->>UI: Select language chip (Auto/hi/mr/kn/ta/en) & tap Speak mic
  alt Mic Permission Denied or Desktop Counter Mode
    UI-->>C: Open Wispr Flow / Text Dictation Drawer
    C->>UI: Dictate or type transcript
  else Cloud STT (voiceEngine == "sarvam-cloud")
    UI->>UI: Single getUserMedia -> AudioContext RMS + MediaRecorder (.webm/.m4a/.aac/.ogg)
    UI->>Voice: POST /api/voice (audio blob, language=auto)
    Voice->>DB: Load TradeVocabulary.getTopTradeKeyterms(50)
    alt Sarvam Saaras v4 Succeeds
      Voice-->>UI: transcript + detectedLang (codemix)
    else Timeout / HTTP 429 / Empty Audio
      Voice-->>UI: Fallback signal -> Browser Web Speech API or Diagnostics
      UI->>UI: Capture transcript via SpeechRecognition
    end
  else Zero-Key Local Mode (voiceEngine == "local-zero-key")
    UI->>UI: Web SpeechRecognition + detectTranscriptLanguage()
  end

  UI->>LS: Auto-cache draft transcript locally
  UI->>Parse: POST /api/parse (transcript, mode=create, spokenLang)

  alt GEMINI_API_KEY configured
    Parse->>Parse: Call gemini-3.5-flash-lite (JSON extraction only)
    opt HTTP 429 or Timeout
      Parse->>Parse: Retry gemini-3.1-flash-lite -> fallback to local voiceParser.ts
    end
  else Zero-Key Local Mode
    Parse->>Parse: Run deterministic lib/voiceParser.ts
  end

  Parse->>Parse: detectLedgerIntent(transcript)

  alt Spoken Ledger Command (sale / udhaar / balance / top_debtors / payment / remind)
    Parse-->>UI: ledgerIntent metadata (or POST /api/ledger/query on Khata)
    UI->>Ledger: Query /api/bills, /api/ledger/query, or POST payment / nudges/dispatch
    Ledger-->>UI: Live balance, receipt, or reminder confirmation (0% LLM math)
    UI-->>C: Display banner & play TTS confirmation
  else New Bill Draft
    Parse->>DB: reconcileItemRates() against rate_memory (spoken / memory / tbd)
    Parse->>DB: disambiguateCustomerMatches() + transliterateIndicToLatin()
    alt Multiple Matching Customers Found
      Parse-->>UI: candidates[] + NeedsDisambiguation flag
      UI-->>C: Show 1-tap / voice customer disambiguation chips
      C->>UI: Select exact customer (e.g., Ramesh Painter vs Ramesh Hardware)
    end
    Parse->>Parse: IntegrityCore.calculateBillTotals() (integer paise) + computeBillHash(v1)
    Parse-->>UI: BillDraft + detectedLang + customerLang + buildReadbackText(ownerLang)
    UI-->>C: Render Step 1 VerificationCard + dark ReadbackBar (localized 5s TTS)
  end

  opt Hands-Free Confirmation, Speak Fix or Multi-Step Undo (Step 1)
    C->>UI: Speak "Haan / Bhej do", "Undo", or correction phrase
    alt Command is "Undo" (or Tap Toast Undo)
      UI->>UI: Pop billHistory stack / undoSnapshot & restore prior bill state
    else Command is "Fix"
      UI->>Parse: POST /api/parse (mode=fix, existingBill)
      Parse-->>UI: Push snapshot to billHistory + updated BillDraft + paise totals
      UI-->>C: Flash modified row + show 10s Undo Fix toast
    end
  end

  C->>UI: Tap Confirm Bill -> (or say "Haan, bhej do")
  UI->>Ledger: POST /api/bills (items, gstEnabled, advancePct, preferredLang)

  alt Any line item has rateSource == "tbd" (Server Gate)
    Ledger-->>UI: HTTP 409 Conflict ("Resolve Rate TBD items before sealing")
    UI-->>C: Highlight amber TBD row with inline + Add Rate input
  else All items priced
    Ledger->>DB: BEGIN IMMEDIATE -> upsert customer, insert sealed bill (hash_version=1), update rate_memory, log pilot_events -> COMMIT
    Ledger-->>UI: Persisted LedgerBillRow + SHA-256 shortSeal
    UI->>LS: Clear synced offline draft
  end

  opt Manual Customer Language Override in Step 2
    C->>UI: Change Customer Language (EN/MR/HI/KN/TA)
    UI->>Ledger: PATCH /api/bills/[id] (preferredLang, langOverridden=true, billSnapshot)
    Ledger->>DB: Update customers.preferred_lang & lang_overridden=1
    UI->>UI: TranslateBridge.translateBillContent() with locked Rupee digits
  end

  alt Download Smart Bilingual PDF
    C->>Out: Tap Bilingual PDF -> resolvePdfLanguagePair(ownerLang, customerLang)
    Out->>Out: Load NotoSans{Devanagari,Kannada,Tamil}-Regular.ttf + renderShapedIndicPng()
    Out-->>C: Smart Owner+Buyer PDF (collapsing matches to EN+Buyer) + UPI QR + SHA-256 Seal + 7-day note
  else Send on WhatsApp
    C->>Out: Enter optional 10-digit mobile & tap Send on WhatsApp
    Out-->>C: Save ReturnCtx & open wa.me/91 URL with /verify/[billId]?d=snapshot link
  end
```

---

## 3. User Interaction Diagram — Khata Briefing, Nudges, Scope v2, Buyer Sign-Off & Authenticated Webhooks

Illustrates post-bill closed-loop lifelines including Meta/UPI HMAC authentication, SHA-256 tamper rejection, `v1 -> Superseded` versioning, Buyer scope dispute, `BEGIN IMMEDIATE` idempotent payment reconciliation with overpayment guard, and Outbox receipt dispatch.

```mermaid
sequenceDiagram
  actor C as Contractor
  actor B as Buyer (Customer)
  participant App as Khata & Bot UI (CustomerKhataTab & WhatsAppBotTab)
  participant Verify as Buyer Portal (/verify/[billId])
  participant API as Backend APIs (briefing, nudges, bills, approve, dispute)
  participant Hook as Authenticated Webhooks (/api/whatsapp & /api/payments & /api/sandbox)
  participant DB as SQLite (bolibill.db)
  participant WAAPI as WhatsApp Cloud API (or Local Bot Outbox)

  C->>App: Tap Morning Briefing on Khata tab (or search via Voice / AI Search)
  alt Morning Briefing
    App->>API: GET /api/ledger/briefing?lang=ownerLang
    API->>DB: Aggregate pending/partial bills & top overdue customers
    API-->>App: Localized script ending with "bolo 'Remind bhejo'" (hi/mr/kn/ta/en)
    App-->>C: Speak morning summary via Bulbul / Web Speech TTS (voiceEngine)
  else Spoken / Text Khata Query
    App->>API: POST /api/ledger/query (query, customers)
    API->>API: Gemini NLU classification (or transliterateIndicToLatin fallback, 0% LLM math)
    API-->>App: Matched customers / totals / intent (daily_sale, pending_summary, top_debtors)
  end

  opt Workspace Reset (Overflow Menu -> Clear All Bills)
    C->>App: Confirm Clear All Bills
    App->>API: DELETE /api/bills
    API->>DB: BEGIN IMMEDIATE -> delete bills, customers, payments, nudges, whatsapp_messages, pilot_events (keep profile & rate_memory) -> COMMIT
    App->>App: Clear localStorage bill/bot caches & set skip-seed marker
  end

  C->>App: Speak "Remind bhejo" (or open Remind sheet)
  App->>API: POST /api/nudges/dispatch (billId, tone, targetLang, force?)
  API->>DB: Check 5-min NUDGES cooldown per (bill_id, tone) unless preview/force
  alt Cooldown Active & Not Forced
    API-->>App: HTTP 429 NUDGE_COOLDOWN_ACTIVE (retryAfterSeconds)
  else Allowed
    API->>DB: Record nudge in NUDGES + WhatsApp outbound log
    API-->>App: Localized text (hi/mr/kn/ta/en) + Bulbul audio or spoken fallback
    App-->>C: Play 5-language Audio Preview & open WhatsApp share
  end

  opt Mid-Job Addition (Scope v2+ from PENDING, SCOPE_APPROVED, PARTIAL, or DISPUTED)
    C->>App: Open Add Scope v2 sheet & submit extra items
    App->>API: POST /api/parse (mode=scope) + POST /api/bills (parentBillId)
    API->>DB: BEGIN IMMEDIATE -> mark v1 status=SUPERSEDED (superseded_by_bill_id=v2), carry forward paid_paise, insert Revised v2 + SHA-256 hash -> COMMIT
    API-->>App: RevisionDiff (+deltaPaise) + new /verify/[v2BillId] link
  end

  opt Inbound WhatsApp Bot (Live Cloud or AB0 Sandbox)
    C->>Hook: GET /api/whatsapp/webhook (hub.challenge) OR POST inbound audio/text
    alt Cloud Mode (WHATSAPP_APP_SECRET set)
      Hook->>Hook: Verify X-Hub-Signature-256 via verifyHmacSha256
      opt Invalid Signature
        Hook-->>WAAPI: HTTP 401 Unauthorized
      end
    else Zero-Key AB0 Sandbox Mode
      Hook->>Hook: Accept simulated=1 payload from /api/sandbox/simulate
    end
    Hook->>DB: Check whatsapp_messages.wamid UK (skip if duplicate)
    Hook->>DB: Parse bill (allowTbdDraft=true), persist draft, queue outbound reply in whatsapp_messages
    Hook->>WAAPI: Dispatch via Meta Graph (AbortSignal.timeout(8000); retry 30s x 2^n on error)
    Hook-->>App: Hydrate fresh/active bot state via mergeBotMessages & render scrollable bubbles/cards
  end

  C->>B: Share /verify/[billId]?d=snapshot link
  B->>Verify: Open public Digital Parchi page (localized audio, Bilingual PDF & ReturnCtx Back Nav)
  Verify->>API: GET /api/bills/[id] (or rehydrate via ?d=/billSnapshot on ephemeral /tmp)
  API->>DB: Fetch/ensure snapshot via ensureBillSnapshotInLedger() + verifyBillIntegrity(hash_version)
  alt Bill is SUPERSEDED
    API-->>Verify: Bill with status=SUPERSEDED & supersededByBillId
    Verify-->>B: Render Superseded banner linking to latest /verify/[supersededByBillId] (actions locked)
  else Hash Mismatch (Tamper Detected)
    API-->>Verify: HTTP 409 INTEGRITY_FAILED + bill payload
    Verify-->>B: Render Red Tamper Warning (QR, Approve, Dispute & Pay locked)
  else Valid Hash
    API-->>Verify: Bill + RevisionDiff (NEW IN v2) + SHA-256 Seal + UPI QR
  end

  alt Buyer Approves Scope
    B->>Verify: Enter name & tap Approve Scope & Confirm
    Verify->>API: POST /api/bills/[id]/approve (approvedBy)
    API->>DB: Reject SUPERSEDED/VOIDED/DISPUTED (409) & hash mismatch (409); else set approved_at, approved_by, status=SCOPE_APPROVED, log pilot_events
    API-->>Verify: SCOPE APPROVED ✓
  else Buyer Flags Scope Issue
    B->>Verify: Tap Flag Scope Issue & enter reason
    Verify->>API: POST /api/bills/[id]/dispute (reason)
    API->>DB: Reject SUPERSEDED/VOIDED/PAID (409); else set status=DISPUTED, disputed_at, dispute_reason
    API-->>Verify: DISPUTED (Approve locked until Contractor issues Revised v2)
  end

  B->>Hook: Scan UPI QR & Pay (Live Payment Gateway Webhook or AB0 Sandbox)
  alt Cloud Mode (PAYMENT_WEBHOOK_SECRET set)
    Hook->>Hook: Verify x-razorpay/x-webhook-signature via verifyHmacSha256 (HTTP 401 on invalid)
  end
  Hook->>DB: BEGIN IMMEDIATE (withImmediateTransaction)
  alt Duplicate UTR / Gateway Reference (payments.reference seen)
    DB-->>Hook: Idempotent hit -> return existing payment (HTTP 200, idempotent=true)
  else Overpayment Guard (paid_paise + amount_paise > grand_total_paise)
    DB-->>Hook: Rollback -> HTTP 409 OVERPAYMENT_REJECTED
  else Valid Payment
    Hook->>DB: Insert PAYMENTS + update balance_due_paise/PARTIAL/PAID + enqueue PAID_RECEIPT in whatsapp_messages (pending) -> COMMIT
    Hook->>WAAPI: Outbox delivery (pending -> sending -> sent | failed; AbortSignal.timeout(8000); computeNextRetryIso 30s x 2^n max 5)
    Hook-->>Verify: Display PAID & VERIFIED ✓
  end
```

---

## 4. Bill Lifecycle State Machine (`stateDiagram-v2`)

Tracks deterministic state transitions from voice ingestion through disambiguation, voice confirmation, server-side rate gating, versioning (`SUPERSEDED`), dispute/tamper locking (`DISPUTED` / `INTEGRITY_FAILED`), and idempotent UPI settlement (`PENDING | SCOPE_APPROVED | PARTIAL | PAID | SUPERSEDED | DISPUTED | VOIDED | INTEGRITY_FAILED`). Estimates also record a passive 7-day `expires_at` timestamp on creation.

```mermaid
stateDiagram-v2
  [*] --> ParsingVoice : Speak, Dictate (Wispr), or Bot Voice Note
  ParsingVoice --> LedgerAction : Daily Sale / Balance / Payment / Remind Intent
  LedgerAction --> [*]

  ParsingVoice --> NeedsDisambiguation : Multiple Matching Customers in SQLite
  NeedsDisambiguation --> DraftNeedsRate : Customer Selected & Any rateSource = tbd
  NeedsDisambiguation --> DraftReady : Customer Selected & All Rates Resolved

  ParsingVoice --> DraftNeedsRate : Single/New Customer & Any rateSource = tbd
  ParsingVoice --> DraftReady : Single/New Customer & All Rates Resolved

  DraftNeedsRate --> DraftReady : Inline + Add Rate or Speak Fix
  DraftReady --> AwaitingVoiceConfirm : 5s Safety TTS Readback Plays
  AwaitingVoiceConfirm --> DraftReady : Speak Fix / Undo / Toggle GST (10s Undo)

  AwaitingVoiceConfirm --> PENDING : Confirm Bill or Say "Haan" (POST /api/bills -> SHA-256)
  DraftReady --> PENDING : Confirm Bill (Server rejects rateSource=tbd with 409 RATE_TBD_UNRESOLVED unless allowDraft)

  PENDING --> INTEGRITY_FAILED : SHA-256 Mismatch (HTTP 409, Locked)
  SCOPE_APPROVED --> INTEGRITY_FAILED : SHA-256 Mismatch (HTTP 409, Locked)
  PARTIAL --> INTEGRITY_FAILED : SHA-256 Mismatch (HTTP 409, Locked)

  PENDING --> VOIDED : Contractor Cancels Bill
  PENDING --> DISPUTED : Buyer Flags Issue (POST /api/bills/[id]/dispute)
  PENDING --> SCOPE_APPROVED : Buyer Approves (POST /api/bills/[id]/approve)
  SCOPE_APPROVED --> DISPUTED : Buyer Challenges Scope Prior to Settlement
  PARTIAL --> DISPUTED : Buyer Challenges Scope Prior to Settlement

  %% Mid-job Scope v2 creates child bill & supersedes parent
  PENDING --> SUPERSEDED : Revised v2 Issued (superseded_by_bill_id=v2)
  SCOPE_APPROVED --> SUPERSEDED : Revised v2 Issued (superseded_by_bill_id=v2)
  PARTIAL --> SUPERSEDED : Revised v2 Issued (paid_paise carried forward to v2)
  DISPUTED --> SUPERSEDED : Dispute Resolved via Revised v2

  %% Payments (Idempotent & Overpayment-Guarded via BEGIN IMMEDIATE)
  PENDING --> PARTIAL : Partial Payment (0 < paidPaise < grandTotalPaise)
  SCOPE_APPROVED --> PARTIAL : Partial Payment (0 < paidPaise < grandTotalPaise)
  DISPUTED --> PARTIAL : Partial Payment Recorded

  PENDING --> PAID : Full Payment (balanceDuePaise = 0)
  SCOPE_APPROVED --> PAID : Full Payment (balanceDuePaise = 0)
  PARTIAL --> PAID : Remaining Balance Paid (balanceDuePaise = 0)
  DISPUTED --> PAID : Full Balance Settled (balanceDuePaise = 0)

  PAID --> [*]
  SUPERSEDED --> [*]
  VOIDED --> [*]
  INTEGRITY_FAILED --> [*]
```

---

## 5. Domain & Service Class Diagram (`classDiagram`)

Fully aligned with SQLite columns (`lib/db.ts`) and strictly integer-paise monetary properties (`*Paise`), plus all backend service modules (`WebhookHandlers`, `TranslateBridge`, `TradeVocabulary`, `ExportHelpers`, `BusinessProfile`, `NudgeRecord`, `PaymentRecord`, and `RateMemoryRecord`).

```mermaid
classDiagram
  class BusinessProfile {
    +string id
    +string shopName
    +string upiVpa
    +string phone
    +TargetLanguage defaultLang
    +string gstin
    +string updatedAt
  }

  class CustomerRecord {
    +string id
    +string name
    +string phone
    +string phoneNormalized
    +TargetLanguage preferredLang
    +boolean langOverridden
    +string createdAt
  }

  class Bill {
    +string id
    +string billNumber
    +string customerId
    +string customerName
    +DocType docType
    +TargetLanguage sourceLang
    +TargetLanguage detectedLang
    +TargetLanguage customerLang
    +LangResolutionSource langSource
    +BillItem[] items
    +boolean gstEnabled
    +number advancePct
    +number subtotalPaise
    +number gstPaise
    +number grandTotalPaise
    +number advancePaise
    +number paidPaise
    +number balanceDuePaise
    +BillStatus status
    +number version
    +string parentBillId
    +string supersededByBillId
    +number hashVersion
    +string sha256Hash
    +string shortSeal
    +string approvedAt
    +string approvedBy
    +string disputedAt
    +string disputeReason
    +string expiresAt
    +string createdAt
  }

  class BillItem {
    +string id
    +string name
    +string translatedName
    +number qty
    +string unit
    +number ratePaise
    +number subtotalPaise
    +boolean needsReview
    +RateSource rateSource
    +number rateChangedFromPaise
  }

  class PaymentRecord {
    +string id
    +string billId
    +number amountPaise
    +PaymentMode mode
    +string reference
    +boolean simulated
    +string paidAt
  }

  class RateMemoryRecord {
    +string id
    +string normalizedName
    +string displayName
    +string unit
    +number ratePaise
    +number prevRatePaise
    +number usageCount
    +string updatedAt
  }

  class NudgeRecord {
    +string id
    +string billId
    +string customerId
    +string tone
    +TargetLanguage targetLang
    +string channel
    +DeliveryStatus deliveryStatus
    +number retryCount
    +string nextRetryAt
    +string sentAt
    +string createdAt
  }

  class IntegrityCore {
    +toPaise(rupees) number
    +fromPaise(paise) number
    +formatINRFromPaise(paise) string
    +calculateBillTotals(items, opts) PaiseTotals
    +computeBillHash(payload) Seal
    +verifyBillIntegrity(bill) IntegrityResult
    +verifyHmacSha256(rawBody, sigHeader, secret) boolean
  }

  class VoiceParser {
    +detectTranscriptLanguage(text) TargetLanguage
    +transliterateIndicToLatin(text) string
    +detectLedgerIntent(transcript) LedgerIntent
    +parseConfirmationCommand(text) ConfirmAction
    +parseVoiceBill(transcript, existingBill) ParseResult
    +applyVoiceFix(bill, fixTranscript) ParseResult
    +buildReadbackText(bill, preferredLang) string
    +disambiguateCustomerMatches(query, customers) CustomerRecord[]
  }

  class I18nLocalization {
    +OWNER_LANGUAGE_OPTIONS Option[]
    +getUiStrings(lang) UiStrings
  }

  class UseVoiceCaptureHook {
    +selectPreferredAudioMime() PreferredAudioFormat
    +extensionFromMimeType(mime) SupportedAudioExt
    +startCapture(opts) Promise
    +stopCapture() void
    +audioBars number[]
  }

  class RateMemoryService {
    +normalizeRateKey(name) string
    +fuzzyMatchRateMemory(rawName, db) RateMemoryRecord
    +upsertRateMemory(name, unit, ratePaise, db) Result
    +reconcileItemRates(items, db) BillItem[]
  }

  class TradeVocabulary {
    +getTopTradeKeyterms(limit, db) string[]
  }

  class TranslateBridge {
    +translateBillContent(items, sourceLang, targetLang) TranslatedItems
    +getBilingualBillLabels(lang) BilingualBillLabels
    +lookupOfflineGlossary(term, targetLang) string
  }

  class LedgerService {
    +withImmediateTransaction(db, fn) T
    +getBusinessProfileFromLedger(db) BusinessProfile
    +upsertBusinessProfileInLedger(input, db) BusinessProfile
    +findOrCreateCustomer(name, phone, lang) CustomerRecord
    +createBillInLedger(input) LedgerBillRow
    +ensureBillSnapshotInLedger(snapshot, db) LedgerBillRow
    +getBillDetailFromLedger(billId) BillDetail
    +updateBillItemsInLedger(billId, patch) LedgerBillRow
    +clearBillsInLedger(db) ClearResult
    +recordPaymentForBill(billId, payment) PaymentResult
    +approveBillWithSeal(billId, approvedBy) ApprovalResult
    +disputeBillInLedger(billId, reason) LedgerBillRow
    +checkNudgeCooldown(billId, tone) CooldownStatus
    +recordNudgeInLedger(input) NudgeRecord
    +computeNextRetryIso(retryCount) string
    +buildMorningBriefing(lang) Briefing
    +getPilotMetrics() FunnelMetrics
  }

  class WebhookHandlers {
    +processInboundWhatsAppPayload(input) BotReply
    +processUpiPaymentWebhook(input) PaymentResult
  }

  class ExportHelpers {
    +resolvePdfLanguagePair(ownerLang, customerLang) PdfPair
    +downloadBillPdf(bill, profile, opts) Promise
    +renderShapedIndicPng(text, fontFamily, fontSizePt) string
    +encodePortableBillParam(bill) string
    +decodePortableBillParam(token) Bill
    +buildVerifyPath(bill, ctx) string
    +buildUpiLink(bill, profile) string
    +buildVerificationSealData(bill) SealData
    +buildWhatsAppShareUrl(bill, profile, phone) string
    +buildReminderText(bill, profile, tone) ReminderPayload
  }

  class StorageCache {
    +seedInitialBillsIfEmpty() Bill[]
    +clearStoredBillsAndBotCache() void
    +mergeBotMessages(existing, incoming) WhatsAppMessageRecord[]
    +saveReturnContext(ctx) void
    +loadReturnContext() ReturnContext
  }

  class ClientMappers {
    +ledgerRowToClientBill(row) Bill
    +clientBillToLedgerRow(bill) LedgerBillRow
  }

  BusinessProfile "1" <-- "0..*" Bill : issuedBy
  CustomerRecord "1" <-- "0..*" Bill : belongsTo
  Bill "1" *-- "1..*" BillItem : contains
  Bill "1" o-- "0..*" PaymentRecord : settledBy
  Bill "1" o-- "0..*" NudgeRecord : remindsFor
  RateMemoryService --> RateMemoryRecord : manages
  UseVoiceCaptureHook ..> VoiceParser : feeds audio or speech
  VoiceParser ..> Bill : drafts
  IntegrityCore ..> Bill : totals and seals
  TranslateBridge ..> BillItem : translates text only
  TradeVocabulary ..> RateMemoryRecord : aggregates top 50
  LedgerService ..> IntegrityCore : enforces math & hash
  LedgerService ..> RateMemoryService : reconciles rates
  WebhookHandlers ..> LedgerService : mutates atomically
  WebhookHandlers ..> VoiceParser : parses bot audio
  ExportHelpers ..> IntegrityCore : formats paise
  ExportHelpers ..> TranslateBridge : renders 5-lang canvas PDF
  I18nLocalization ..> ExportHelpers : supplies ownerLang
  StorageCache ..> ExportHelpers : preserves return context
  ClientMappers ..> Bill : maps SQLite <-> UI
```

---

## 6. SQLite Persistence ER Diagram (`erDiagram`)

Maps the complete embedded `node:sqlite` schema initialized in `lib/db.ts`, including `BUSINESS_PROFILE`, `NUDGES`, payment idempotency (`PAYMENTS.reference UK`), normalized customer phone indexing, `BILLS.hash_version` + `superseded_by_bill_id`, outbox delivery tracking on `WHATSAPP_MESSAGES`, and funnel foreign keys on `PILOT_EVENTS`.

```mermaid
erDiagram
  BUSINESS_PROFILE ||--o{ BILLS : issues
  CUSTOMERS ||--o{ BILLS : has
  BILLS ||--o| BILLS : revises_and_supersedes
  BILLS ||--o{ PAYMENTS : receives
  BILLS ||--o{ NUDGES : schedules
  CUSTOMERS ||--o{ NUDGES : receives
  BILLS ||--o{ WHATSAPP_MESSAGES : references
  BILLS ||--o{ PILOT_EVENTS : tracks
  CUSTOMERS ||--o{ PILOT_EVENTS : tracks

  BUSINESS_PROFILE {
    TEXT id PK
    TEXT shop_name
    TEXT upi_vpa
    TEXT phone
    TEXT default_lang
    TEXT gstin
    TEXT updated_at
  }

  CUSTOMERS {
    TEXT id PK
    TEXT name
    TEXT phone
    TEXT phone_normalized
    TEXT preferred_lang
    INT lang_overridden
    TEXT created_at
  }

  BILLS {
    TEXT id PK
    TEXT bill_number
    TEXT business_id FK
    TEXT customer_id FK
    INT version
    TEXT parent_bill_id FK
    TEXT superseded_by_bill_id FK
    TEXT doc_type
    TEXT source_lang
    TEXT detected_lang
    TEXT customer_lang
    TEXT lang_source
    TEXT items_json
    INT gst_enabled
    INT advance_pct
    INT subtotal_paise
    INT gst_paise
    INT grand_total_paise
    INT advance_paise
    INT paid_paise
    INT balance_due_paise
    TEXT status
    INT hash_version
    TEXT sha256_hash
    TEXT short_seal
    TEXT approved_at
    TEXT approved_by
    TEXT disputed_at
    TEXT dispute_reason
    TEXT expires_at
    TEXT created_at
  }

  PAYMENTS {
    TEXT id PK
    TEXT bill_id FK
    INT amount_paise
    TEXT mode
    TEXT reference UK
    INT simulated
    TEXT paid_at
  }

  NUDGES {
    TEXT id PK
    TEXT bill_id FK
    TEXT customer_id FK
    TEXT tone
    TEXT target_lang
    TEXT channel
    TEXT delivery_status
    INT retry_count
    TEXT next_retry_at
    TEXT sent_at
    TEXT created_at
  }

  RATE_MEMORY {
    TEXT id PK
    TEXT normalized_name UK
    TEXT display_name
    TEXT unit
    INT rate_paise
    INT prev_rate_paise
    INT usage_count
    TEXT updated_at
  }

  PILOT_EVENTS {
    TEXT id PK
    TEXT bill_id FK
    TEXT customer_id FK
    TEXT event_type
    INT time_to_bill_ms
    TEXT language
    INT speak_fix_count
    INT simulated
    TEXT created_at
  }

  WHATSAPP_MESSAGES {
    TEXT id PK
    TEXT wamid UK
    TEXT direction
    TEXT phone
    TEXT bill_id FK
    TEXT delivery_status
    INT retry_count
    TEXT next_retry_at
    TEXT payload_json
    TEXT created_at
  }
```