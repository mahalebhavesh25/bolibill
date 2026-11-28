# BoliBill — Agent & Engineering Guardrails

STRICT NON-NEGOTIABLE GUARDRAILS (DO NOT VIOLATE):

1. **ZERO-KEY DOCKER STARTUP**:
   - The app MUST build and start via `docker compose up --build` on port `3000` with NO `.env` file and NO API keys.
   - Never initialize OpenAI/Sarvam SDKs or throw on missing keys at module import time—lazy-check `process.env.SARVAM_API_KEY` only inside server API routes (`app/api/*`).

2. **NO BLOAT**:
   - No database container, no Redis, no authentication/login wall, no accounting ledger.
   - Persist bills and business profile in browser `localStorage` only.

3. **CLIENT-ONLY BROWSER APIS**:
   - Guard all `window.SpeechRecognition`, `webkitSpeechRecognition`, `window.speechSynthesis`, `jspdf`, and `localStorage` calls inside `'use client'` components (and check `typeof window !== 'undefined'` when appropriate) so Next.js production builds (`next build`) never fail SSR.

4. **DETERMINISTIC MATH ONLY**:
   - Every line subtotal, 18% GST calculation, grand total, and advance amount MUST be computed deterministically in TypeScript code (`lib/voiceParser.ts`)—never by an LLM.
