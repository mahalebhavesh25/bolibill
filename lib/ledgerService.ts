/**
 * Backward-compatible facade for BoliBill's embedded SQLite ledger repositories.
 * All implementation lives in focused modules under `lib/ledger/*`.
 */

export { DEFAULT_BUSINESS_ID } from "./db";
export type {
  CustomerLedgerSummary,
  LedgerBillRow,
  LedgerConflictCode,
  RevisionDiff,
  RevisionItemChange,
} from "./types";

export { LedgerConflictError, LedgerNotFoundError } from "./ledger/errors";
export { withImmediateTransaction } from "./ledger/tx";

export {
  findCustomerByName,
  findOrCreateCustomer,
  listCustomers,
  updateCustomerPreferredLang,
} from "./ledger/customers";

export {
  approveBillWithSeal,
  clearBillsInLedger,
  computeRevisionDiff,
  createBillInLedger,
  disputeBillInLedger,
  ensureBillSnapshotInLedger,
  getBillDetailFromLedger,
  getBillRowById,
  listBillsFromLedger,
  syncLegacyBillsToLedger,
  updateBillItemsInLedger,
  type CreateBillInput,
} from "./ledger/bills";

export { listPaymentsForBill, recordPaymentForBill } from "./ledger/payments";

export {
  buildMorningBriefing,
  getPilotMetrics,
  logPilotEvent,
  type MorningBriefingCustomer,
  type MorningBriefingResult,
} from "./ledger/analytics";

export {
  checkNudgeCooldown,
  computeNextRetryIso,
  listWhatsAppMessages,
  logWhatsAppMessage,
  MAX_OUTBOX_RETRIES,
  recordNudgeInLedger,
  updateWhatsAppDeliveryStatus,
} from "./ledger/messaging";

export {
  getBusinessProfileFromLedger,
  upsertBusinessProfileInLedger,
} from "./ledger/profile";
