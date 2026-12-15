export type DocType = "Estimate" | "Invoice";
export type BillLanguage = "hi-IN" | "en-IN";
export type VoiceLocaleOption = "auto" | "hi-IN" | "mr-IN" | "kn-IN" | "ta-IN" | "en-IN";
export type BillStatus = "Pending" | "Partial" | "Paid";
export type LedgerBillStatus =
  | "PENDING"
  | "SCOPE_APPROVED"
  | "PARTIAL"
  | "PAID"
  | "SUPERSEDED"
  | "DISPUTED"
  | "VOIDED"
  | "INTEGRITY_FAILED";
export type ReminderTone = "Gentle" | "Firm" | "Final";
export type TargetLanguage = "en" | "hi" | "mr" | "kn" | "ta";
export type LangResolutionSource = "saved" | "detected" | "default" | "manual";
export type RateSource = "spoken" | "memory" | "tbd";
export type ConfirmationCommand = "confirm" | "undo" | "fix";
export type DeliveryStatus = "pending" | "sending" | "sent" | "failed";

export type LedgerConflictCode =
  | "OVERPAYMENT_REJECTED"
  | "BILL_STATE_CONFLICT"
  | "RATE_TBD_UNRESOLVED"
  | "INTEGRITY_FAILED"
  | "INVALID_PARENT_STATE"
  | "PAYMENT_REFERENCE_CONFLICT";

export interface BillItem {
  id: string;
  name: string;
  qty: number;
  unit: string;
  rate: number;
  subtotal: number;
  needsReview: boolean;
  warning?: string;
  rateSource?: RateSource;
  rateChangedFrom?: number;
  rateChangedFromPaise?: number;
  ratePaise?: number;
  subtotalPaise?: number;
  translatedName?: string;
  translatedUnit?: string;
}

export interface Bill {
  id: string;
  billNumber: string;
  customerId?: string;
  customerName: string;
  docType: DocType;
  language: BillLanguage;
  sourceLang?: string;
  items: BillItem[];
  gstEnabled: boolean;
  subtotal: number;
  gstAmount: number;
  grandTotal: number;
  advancePct: number;
  advanceAmount: number;
  subtotalPaise?: number;
  gstPaise?: number;
  grandTotalPaise?: number;
  advancePaise?: number;
  highValueWarning: boolean;
  status: BillStatus;
  version: number;
  parentBillId?: string | null;
  supersededByBillId?: string | null;
  revisionLabel?: string;
  rawTranscript: string;
  createdAt: string;
  updatedAt: string;
  paidPaise?: number;
  balanceDuePaise?: number;
  sha256Hash?: string;
  shortSeal?: string;
  hashVersion?: number;
  approvedAt?: string | null;
  approvedBy?: string | null;
  disputedAt?: string | null;
  disputeReason?: string | null;
  customerLang?: TargetLanguage;
  detectedLang?: TargetLanguage;
  langSource?: LangResolutionSource;
  langOverridden?: boolean;
  notes?: string;
  translatedNotes?: string;
}

export interface LedgerBillRow {
  id: string;
  billNumber: string;
  businessId: string;
  customerId: string;
  customerName: string;
  customerPhone: string | null;
  customerLang: string;
  customerLangExplicit?: boolean;
  sourceLang: string;
  detectedLang: string | null;
  langSource: string;
  version: number;
  parentBillId: string | null;
  supersededByBillId: string | null;
  docType: DocType;
  items: BillItem[];
  subtotalPaise: number;
  gstPaise: number;
  grandTotalPaise: number;
  advancePaise: number;
  paidPaise: number;
  balanceDuePaise: number;
  gstEnabled: boolean;
  advancePct: number;
  status: LedgerBillStatus;
  sha256Hash: string;
  shortSeal: string;
  hashVersion: number;
  approvedAt: string | null;
  approvedBy: string | null;
  disputedAt: string | null;
  disputeReason: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface RevisionItemChange {
  name: string;
  changeType: "added" | "removed" | "modified";
  previousSubtotalPaise?: number;
  currentSubtotalPaise?: number;
  previousQty?: number;
  currentQty?: number;
  previousRatePaise?: number;
  currentRatePaise?: number;
}

export interface RevisionDiff {
  previousBillId: string;
  previousVersion: number;
  currentVersion: number;
  previousTotalPaise: number;
  currentTotalPaise: number;
  deltaPaise: number;
  changes: RevisionItemChange[];
}

export interface CustomerLedgerSummary {
  customerId: string;
  customerName: string;
  phone: string | null;
  preferredLang: string;
  preferredLangExplicit: boolean;
  billCount: number;
  totalBilledPaise: number;
  totalPaidPaise: number;
  runningBalancePaise: number;
}

export interface ParseResult {
  bill: Bill;
  appliedCorrections: string[];
  warnings: string[];
  readbackText: string;
}

export interface BusinessProfile {
  businessName: string;
  upiId: string;
  phone?: string;
  city?: string;
  gstin?: string;
  defaultLang?: TargetLanguage;
}

export interface BusinessProfileRecord {
  id: string;
  shopName: string;
  upiVpa: string;
  phone: string | null;
  defaultLang: TargetLanguage;
  gstin: string | null;
  updatedAt: string;
}

export interface CustomerRecord {
  id: string;
  name: string;
  phone: string | null;
  phoneNormalized?: string | null;
  preferredLang: TargetLanguage;
  preferredLangExplicit?: boolean;
  createdAt: string;
}

export interface PaymentRecord {
  id: string;
  billId: string;
  amountPaise: number;
  mode: string;
  reference: string | null;
  simulated: boolean;
  paidAt: string;
}

export interface RateMemoryRecord {
  id: string;
  normalizedName: string;
  displayName: string;
  unit: string;
  ratePaise: number;
  prevRatePaise: number | null;
  usageCount: number;
  updatedAt: string;
}

export interface PilotEventRecord {
  id: string;
  eventType: string;
  timeToBillMs: number | null;
  language: string | null;
  speakFixCount: number;
  billId?: string | null;
  customerId?: string | null;
  simulated: boolean;
  createdAt: string;
}

export interface WhatsAppMessageRecord {
  id: string;
  wamid: string | null;
  direction: "inbound" | "outbound";
  phone: string | null;
  billId: string | null;
  payload: Record<string, unknown>;
  deliveryStatus?: DeliveryStatus;
  retryCount?: number;
  nextRetryAt?: string | null;
  createdAt: string;
}

export interface NudgeRecord {
  id: string;
  billId: string;
  customerId: string;
  tone: string;
  targetLang: TargetLanguage;
  channel: string;
  deliveryStatus: DeliveryStatus;
  retryCount: number;
  nextRetryAt: string | null;
  sentAt: string | null;
  createdAt: string;
}
