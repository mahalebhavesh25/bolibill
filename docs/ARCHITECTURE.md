# BoliBill — Architecture Reference

Visual system reference grounded in the BoliBill codebase ([app/page.tsx](../app/page.tsx), [components/VoiceRecorder.tsx](../components/VoiceRecorder.tsx), [lib/voiceParser.ts](../lib/voiceParser.ts), and [docker-compose.yml](../docker-compose.yml)).

---

## 1. High-Level System & Deployment Map

```mermaid
flowchart TB
  subgraph Local["Local Zero-Key Docker (docker compose up)"]
    direction LR
    L_UI["Browser Mic & UI (Web Speech API)"]
    L_Parse["lib/voiceParser.ts (Deterministic Math)"]
    L_Out["Mahale Merchants: localStorage + jsPDF UPI QR + wa.me/91"]
    L_UI --> L_Parse --> L_Out
  end

  subgraph Cloud["Cloud / Hosted Mode (bolibill.vercel.app)"]
    direction LR
    C_UI["Same React UI (app/page.tsx)"]
    C_Voice["/api/voice (Optional SARVAM_API_KEY STT/TTS)"]
    C_Parse["/api/parse (Gemini Flash-Lite or Local Fallback)"]
    C_Math["Deterministic TS Math (recalculateBill)"]
    C_Health["/api/health (Engine Mode Badge)"]
    C_UI --> C_Voice --> C_Parse --> C_Math
    C_UI --> C_Health
  end
```

---

## 2. End-to-End Voice & `Speak Fix` Sequence

```mermaid
sequenceDiagram
  participant U as Contractor
  participant UI as VoiceRecorder / VerificationCard
  participant Speech as Web Speech / SpeechSynthesis
  participant API as /api/parse (Gemini + Local)
  participant Math as lib/voiceParser.ts
  participant Out as jsPDF QR + Clean WhatsApp

  U->>UI: Tap Mic and speak Hinglish, Hindi, or Marathi
  UI->>Speech: Capture transcript or /api/voice Sarvam STT
  Speech-->>UI: Return transcript on recognition end
  UI->>API: POST /api/parse (mode create)
  API->>Math: Extract items and compute deterministic totals
  Math-->>UI: Return Bill + 5-sec readbackText
  UI->>Speech: Auto-play 5-second TTS readback
  U->>UI: Tap Speak Fix (continuous, 3.5s silence or Tap Stop)
  UI->>API: POST /api/parse (mode fix, existingBill)
  API->>Math: Overwrite target field and recalculate totals
  Math-->>UI: Updated Bill + Heard/Changed notice
  U->>Out: Download PDF (UPI QR + 7-day note) or wa.me/91 share
```

---

## 3. Codebase File Map

```mermaid
flowchart LR
  subgraph AppDir["app/"]
    AppShell["page.tsx, layout.tsx, globals.css - 2-tab mobile UI shell"]
    ApiHealth["api/health/route.ts - Independent voice and parse status"]
    ApiParse["api/parse/route.ts - Gemini Flash-Lite with local fallback"]
    ApiVoice["api/voice/route.ts - Sarvam STT and TTS proxy"]
  end

  subgraph CompDir["components/"]
    CompRec["VoiceRecorder.tsx - Mic visualizer and 3 demos"]
    CompVer["VerificationCard.tsx - Continuous Speak Fix, 10-digit WA"]
    CompPend["PendingBillsTab.tsx - Udhaar list, Scope-Lock, reminders"]
    CompProf["BusinessProfileModal.tsx - Mahale Merchants profile modal"]
  end

  subgraph LibDir["lib/"]
    LibParser["voiceParser.ts & types.ts - Indian numbers, TS math"]
    LibState["storage.ts, speech.ts, env.ts - localStorage, TTS, runtime keys"]
    LibExport["exportHelpers.ts - ASCII jsPDF, UPI QR, clean WA"]
  end

  subgraph RootDir["Root Config"]
    RootCfg["Dockerfile, docker-compose.yml, .env.example, next.config.ts - Zero-key Linux container build"]
  end

  AppShell --> CompRec
  AppShell --> CompVer
  AppShell --> CompPend
  AppShell --> CompProf
  CompRec --> ApiParse
  CompVer --> LibExport
  ApiParse --> LibParser
  ApiVoice --> LibState
```

---

## 4. Hackathon Tooling Roles

| Tool / Layer | Role in BoliBill (1-Line Summary) |
| :--- | :--- |
| **Wispr Flow** | Builder voice-coding dictation workflow plus in-app text dictation fallback when browser mic is unavailable. |
| **Web Speech API** | Zero-key in-browser microphone capture (`SpeechRecognition`) and 5-second audio readback (`speechSynthesis`). |
| **Gemini Flash-Lite** | Server-side transcript-to-JSON extraction (`3.5-flash-lite` → `3.1-flash-lite`) for Devanagari, Hinglish, and self-corrections on Vercel. |
| **Sarvam AI** | Optional server-side Indian STT (`saarika:v2.5`) and regional TTS (`bulbul:v2`) foundation for Round 3 multilingual voice. |
| **Deterministic TS** | Computes every line subtotal, 18% GST, grand total, and advance amount in `lib/voiceParser.ts`—never LLM math. |
