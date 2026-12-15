/**
 * Backward-compatible facade for Sarvam TTS helpers.
 * Shared Sarvam STT/TTS fallback logic lives in `lib/ai/sarvamClient.ts`.
 */

export {
  callSarvamTts,
  normalizeSarvamLang,
  synthesizeSarvamTtsBase64,
} from "./ai/sarvamClient";
