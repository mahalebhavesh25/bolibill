/**
 * Backward-compatible facade for BoliBill's Asymmetric Buyer-Seller Language Bridge (AB2).
 * Offline glossaries live in `lib/translate/glossary.ts`; execution engine lives in `lib/translate/engine.ts`.
 */

export {
  getBilingualBillLabels,
  normalizeTargetLanguage,
  translateOfflineLabel,
  translateUnitOffline,
  translateWordsOffline,
  type BilingualBillLabels,
  type LangDictionary,
} from "./translate/glossary";

export {
  translateBillContent,
  translateBillViaApi,
  type TranslateBridgeRequest,
  type TranslateBridgeResult,
  type TranslatedBillItem,
} from "./translate/engine";
