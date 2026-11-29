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

## Local Development & Verification

```bash
npm install
npm test        # Runs Vitest unit suite for lib/voiceParser.ts
npm run build   # Production Next.js build
npm run dev     # Starts dev server on http://localhost:3000
```
