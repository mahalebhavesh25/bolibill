/**
 * Backward-compatible facade for BoliBill's deterministic voice parser,
 * Indic transliterator, number/unit normalizer, readback scripts, and ledger intents.
 * All implementation lives in focused modules under `lib/parser/*`.
 */

export {
  normalizeDevanagariInput,
  toPdfAscii,
  transliterateIndicToLatin,
} from "./parser/indic";

export { normalizeIndianNumbers, normalizeUnit } from "./parser/numbers";

export {
  detectTranscriptLanguage,
  getLanguageChipLabel,
  getShortLanguageLabel,
} from "./parser/language";

export { buildReadbackText } from "./parser/readback";

export {
  applyVoiceFix,
  parseVoiceBill,
  recalculateBill,
} from "./parser/billExtractor";

export {
  detectLedgerIntent,
  disambiguateCustomerMatches,
  parseConfirmationCommand,
  type CustomerDisambiguationResult,
  type LedgerIntent,
} from "./parser/intents";
