export type DocType = "Estimate" | "Invoice";
export type BillLanguage = "hi-IN" | "en-IN";
export type BillStatus = "Pending" | "Paid";
export type ReminderTone = "Gentle" | "Firm" | "Final";

export interface BillItem {
  id: string;
  name: string;
  qty: number;
  unit: string;
  rate: number;
  subtotal: number;
  needsReview: boolean;
  warning?: string;
}

export interface Bill {
  id: string;
  billNumber: string;
  customerName: string;
  docType: DocType;
  language: BillLanguage;
  items: BillItem[];
  gstEnabled: boolean;
  subtotal: number;
  gstAmount: number;
  grandTotal: number;
  advancePct: number;
  advanceAmount: number;
  highValueWarning: boolean;
  status: BillStatus;
  version: number;
  revisionLabel?: string;
  rawTranscript: string;
  createdAt: string;
  updatedAt: string;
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
}
