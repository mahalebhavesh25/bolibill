"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  BusinessProfile,
  LedgerBillRow,
  RevisionDiff,
  TargetLanguage,
} from "@/lib/types";
import type { VoiceEngineMode } from "@/hooks/useSystemHealth";
import {
  clientBillToLedgerRow,
  ledgerRowToClientBill,
} from "@/lib/clientMappers";
import {
  buildUpiLink,
  decodePortableBillParam,
  downloadBillPdf,
} from "@/lib/exportHelpers";
import { fromPaise } from "@/lib/paise";
import {
  speakReadback,
  stopSpeaking,
  targetLangToSpeechLocale,
} from "@/lib/speech";
import {
  buildContractorReturnHref,
  DEFAULT_PROFILE,
  loadBills,
  loadProfile,
  loadReturnContext,
  normalizeContractorTab,
  upsertBill,
} from "@/lib/storage";
import {
  normalizeTargetLanguage,
  translateBillViaApi,
} from "@/lib/translateBridge";

export interface UseVerifyParchiResult {
  bill: LedgerBillRow | null;
  diff: RevisionDiff | null;
  loading: boolean;
  notFoundError: boolean;
  approverName: string;
  setApproverName: (name: string) => void;
  approveBusy: boolean;
  payBusy: boolean;
  disputeBusy: boolean;
  pdfBusy: boolean;
  disputeOpen: boolean;
  setDisputeOpen: (open: boolean) => void;
  disputeText: string;
  setDisputeText: (val: string) => void;
  approveError: string | null;
  actionNotice: string | null;
  buyerLang: TargetLanguage;
  profile: BusinessProfile;
  returnHref: string;
  isSpeaking: boolean;
  isIntegrityFailed: boolean;
  isSuperseded: boolean;
  isVoided: boolean;
  isDisputed: boolean;
  isLocked: boolean;
  isPaid: boolean;
  isApproved: boolean;
  upiLink: string | null;
  handleChangeBuyerLang: (nextLang: TargetLanguage) => Promise<void>;
  handleListenVoiceSummary: () => void;
  handleDownloadBuyerPdf: () => Promise<void>;
  handleApproveScope: () => Promise<void>;
  handleSimulateUpiPay: () => Promise<void>;
  handleDisputeScope: () => Promise<void>;
}

export function useVerifyParchi(
  billId: string,
  voiceEngine: VoiceEngineMode
): UseVerifyParchiResult {
  const [bill, setBill] = useState<LedgerBillRow | null>(null);
  const [diff, setDiff] = useState<RevisionDiff | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFoundError, setNotFoundError] = useState(false);
  const [integrityFailed, setIntegrityFailed] = useState(false);

  const [approverName, setApproverName] = useState("");
  const [approveBusy, setApproveBusy] = useState(false);
  const [payBusy, setPayBusy] = useState(false);
  const [disputeBusy, setDisputeBusy] = useState(false);
  const [disputeOpen, setDisputeOpen] = useState(false);
  const [disputeText, setDisputeText] = useState("");
  const [approveError, setApproveError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const [buyerLang, setBuyerLang] = useState<TargetLanguage>("en");
  const [pdfBusy, setPdfBusy] = useState(false);
  const [profile, setProfile] = useState<BusinessProfile>(DEFAULT_PROFILE);
  const [returnHref, setReturnHref] = useState("/");
  const [isSpeaking, setIsSpeaking] = useState(false);

  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const langSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadSeqRef.current += 1;
      langSeqRef.current += 1;
      stopSpeaking();
    };
  }, []);

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.lang = buyerLang;
    }
  }, [buyerLang]);

  const loadBillDetail = useCallback(
    async (signal?: AbortSignal) => {
      if (!billId) {
        setLoading(false);
        setNotFoundError(true);
        return;
      }

      const loadSeq = ++loadSeqRef.current;
      const langSeq = ++langSeqRef.current;
      setLoading(true);

      const isStale = () =>
        !mountedRef.current ||
        Boolean(signal?.aborted) ||
        loadSeq !== loadSeqRef.current;

      const applyInitialTranslation = async (
        targetBill: LedgerBillRow,
        initialLang: TargetLanguage
      ) => {
        if (initialLang === "en") return;
        const translated = await translateBillViaApi({
          items: targetBill.items,
          sourceLang: targetBill.sourceLang || "hi-IN",
          targetLang: initialLang,
        });
        if (isStale() || langSeq !== langSeqRef.current) return;
        setBill((curr) =>
          curr && curr.id === targetBill.id
            ? { ...curr, items: translated.items }
            : curr
        );
      };

      const tryClientFallback = async (): Promise<boolean> => {
        const rawPortable =
          typeof window !== "undefined"
            ? new URLSearchParams(window.location.search).get("d")
            : null;
        const decodedPortable = rawPortable
          ? decodePortableBillParam(rawPortable)
          : null;
        const portableMatch =
          decodedPortable && decodedPortable.id === billId
            ? decodedPortable
            : null;
        const localMatch = loadBills().find((b) => b.id === billId) || null;
        const fallbackSource = portableMatch || localMatch;
        if (!fallbackSource) return false;

        const fallbackRow = clientBillToLedgerRow(fallbackSource);
        upsertBill(fallbackSource);
        if (isStale()) return true;

        setBill(fallbackRow);
        setDiff(null);
        setIntegrityFailed(false);
        setApproverName((prev) => prev || fallbackRow.customerName);
        const initialLang = normalizeTargetLanguage(
          fallbackRow.customerLang || "en"
        );
        setBuyerLang(initialLang);
        setNotFoundError(false);

        await applyInitialTranslation(fallbackRow, initialLang);
        return true;
      };

      try {
        const res = await fetch(`/api/bills/${encodeURIComponent(billId)}`, {
          signal,
        });
        if (isStale()) return;

        if (res.status === 409) {
          const errData = (await res.json().catch(() => ({}))) as {
            status?: string;
            integrityValid?: boolean;
            bill?: LedgerBillRow;
            revisionDiff?: RevisionDiff | null;
          };
          if (isStale()) return;
          if (errData.bill) {
            setBill(errData.bill);
            setDiff(errData.revisionDiff || null);
            setIntegrityFailed(true);
            setNotFoundError(false);
            return;
          }
        }

        if (!res.ok) {
          const recovered = await tryClientFallback();
          if (!isStale() && !recovered) {
            setNotFoundError(true);
          }
          return;
        }

        const data = (await res.json()) as {
          bill: LedgerBillRow;
          revisionDiff: RevisionDiff | null;
          integrityValid?: boolean;
        };
        if (isStale()) return;

        upsertBill(ledgerRowToClientBill(data.bill));
        setBill(data.bill);
        setDiff(data.revisionDiff || null);
        setIntegrityFailed(
          data.integrityValid === false ||
            data.bill.status === "INTEGRITY_FAILED"
        );
        setApproverName((prev) => prev || data.bill.customerName);
        const initialLang = normalizeTargetLanguage(
          data.bill.customerLang || "en"
        );
        setBuyerLang(initialLang);
        setNotFoundError(false);

        await applyInitialTranslation(data.bill, initialLang);
      } catch {
        if (isStale()) return;
        const recovered = await tryClientFallback();
        if (!isStale() && !recovered) {
          setNotFoundError(true);
        }
      } finally {
        if (!isStale()) {
          setLoading(false);
        }
      }
    },
    [billId]
  );

  useEffect(() => {
    setProfile(loadProfile());
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      const fromTab = normalizeContractorTab(sp.get("from"));
      const paramBillId = sp.get("billId");
      const storedCtx = loadReturnContext();
      if (fromTab) {
        setReturnHref(
          buildContractorReturnHref({
            tab: fromTab,
            billId:
              paramBillId ||
              (fromTab === "create" ? storedCtx?.billId || null : null),
          })
        );
      } else if (storedCtx) {
        setReturnHref(buildContractorReturnHref(storedCtx));
      }
    }

    const controller = new AbortController();
    void loadBillDetail(controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadBillDetail]);

  const handleChangeBuyerLang = useCallback(
    async (nextLang: TargetLanguage) => {
      const seq = ++langSeqRef.current;
      setBuyerLang(nextLang);
      if (!bill) return;

      const targetBillId = bill.id;
      const translated = await translateBillViaApi({
        items: bill.items,
        sourceLang: bill.sourceLang || "hi-IN",
        targetLang: nextLang,
      });
      if (!mountedRef.current || seq !== langSeqRef.current) return;

      setBill((curr) =>
        curr && curr.id === targetBillId
          ? { ...curr, items: translated.items }
          : curr
      );
    },
    [bill]
  );

  const handleListenVoiceSummary = useCallback(() => {
    if (!bill) return;
    if (isSpeaking) {
      stopSpeaking();
      setIsSpeaking(false);
      return;
    }

    const totalRs = fromPaise(bill.grandTotalPaise).toLocaleString("en-IN");
    const dueRs = fromPaise(
      bill.advancePaise > 0 && bill.paidPaise === 0
        ? bill.advancePaise
        : bill.balanceDuePaise
    ).toLocaleString("en-IN");

    const script =
      buyerLang === "mr"
        ? `${bill.customerName}, एकूण रक्कम ${totalRs} रुपये, देय रक्कम ${dueRs} रुपये.`
        : buyerLang === "kn"
          ? `${bill.customerName}, ಒಟ್ಟು ಮೊತ್ತ ${totalRs} ರೂಪಾಯಿ, ಪಾವತಿಸಬೇಕಾದ ಮೊತ್ತ ${dueRs} ರೂಪಾಯಿ.`
          : buyerLang === "ta"
            ? `${bill.customerName}, மொத்த தொகை ${totalRs} ரூபாய், செலுத்த வேண்டியது ${dueRs} ரூபாய்.`
            : buyerLang === "hi"
              ? `${bill.customerName} जी, कुल राशि ${totalRs} रुपये, देय राशि ${dueRs} रुपये।`
              : `${bill.customerName}, grand total Rs. ${totalRs}, payable Rs. ${dueRs}.`;

    void speakReadback(
      script,
      targetLangToSpeechLocale(buyerLang),
      voiceEngine,
      () => {
        if (mountedRef.current) setIsSpeaking(true);
      },
      () => {
        if (mountedRef.current) setIsSpeaking(false);
      }
    );
  }, [bill, buyerLang, isSpeaking, voiceEngine]);

  const handleDownloadBuyerPdf = useCallback(async () => {
    if (!bill) return;
    setPdfBusy(true);
    try {
      const clientBill = ledgerRowToClientBill(bill);
      await downloadBillPdf(
        { ...clientBill, customerLang: buyerLang },
        profile,
        {
          dualLanguage: true,
          ownerLang: profile.defaultLang || "en",
          customerLang: buyerLang,
        }
      );
    } finally {
      if (mountedRef.current) setPdfBusy(false);
    }
  }, [bill, buyerLang, profile]);

  const handleApproveScope = useCallback(async () => {
    if (!bill) return;
    setApproveBusy(true);
    setApproveError(null);
    try {
      const res = await fetch(
        `/api/bills/${encodeURIComponent(bill.id)}/approve`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            approvedBy: approverName.trim() || bill.customerName,
            billSnapshot: ledgerRowToClientBill(bill),
          }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        bill?: LedgerBillRow;
      };
      if (!mountedRef.current) return;

      if (!res.ok) {
        setApproveError(data.error || "Could not verify signature.");
        return;
      }
      if (data.bill) {
        upsertBill(ledgerRowToClientBill(data.bill));
        setBill(data.bill);
        setActionNotice("✍️ Scope approved & cryptographically locked!");
      }
    } catch {
      if (mountedRef.current) {
        setApproveError("Network error approving parchi.");
      }
    } finally {
      if (mountedRef.current) setApproveBusy(false);
    }
  }, [approverName, bill]);

  const handleSimulateUpiPay = useCallback(async () => {
    if (!bill) return;
    setPayBusy(true);
    setApproveError(null);
    try {
      const targetAmountPaise =
        bill.advancePaise > 0 && bill.paidPaise === 0
          ? bill.advancePaise
          : bill.balanceDuePaise;
      const res = await fetch("/api/sandbox/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "upi_payment_received",
          billId: bill.id,
          amountPaise: targetAmountPaise,
          billSnapshot: ledgerRowToClientBill(bill),
        }),
      });
      if (!mountedRef.current) return;

      if (res.ok) {
        const simData = (await res.json().catch(() => ({}))) as {
          bill?: LedgerBillRow;
          result?: { bill?: LedgerBillRow };
        };
        if (!mountedRef.current) return;
        const updatedBill = simData.bill || simData.result?.bill;
        if (updatedBill) {
          upsertBill(ledgerRowToClientBill(updatedBill));
          setBill(updatedBill);
        } else {
          await loadBillDetail();
        }
        setActionNotice(
          `⚡ Paid ₹${fromPaise(targetAmountPaise).toLocaleString("en-IN")} & reconciled in SQLite!`
        );
      } else {
        const errData = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        setApproveError(errData.error || "Could not reconcile UPI payment.");
      }
    } catch {
      if (mountedRef.current) {
        setApproveError("Network error processing payment.");
      }
    } finally {
      if (mountedRef.current) setPayBusy(false);
    }
  }, [bill, loadBillDetail]);

  const handleDisputeScope = useCallback(async () => {
    if (!bill) return;
    setDisputeBusy(true);
    setApproveError(null);
    try {
      const res = await fetch(
        `/api/bills/${encodeURIComponent(bill.id)}/dispute`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            reason:
              disputeText.trim() || "Buyer flagged scope or rate discrepancy",
            disputedBy: approverName.trim() || bill.customerName,
            billSnapshot: ledgerRowToClientBill(bill),
          }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        bill?: LedgerBillRow;
      };
      if (!mountedRef.current) return;

      if (!res.ok) {
        setApproveError(data.error || "Could not submit scope dispute.");
        return;
      }
      if (data.bill) {
        upsertBill(ledgerRowToClientBill(data.bill));
        setBill(data.bill);
        setDisputeOpen(false);
        setDisputeText("");
        setActionNotice("🚩 Scope issue flagged and recorded in ledger.");
      }
    } catch {
      if (mountedRef.current) {
        setApproveError("Network error submitting scope issue.");
      }
    } finally {
      if (mountedRef.current) setDisputeBusy(false);
    }
  }, [approverName, bill, disputeText]);

  const isIntegrityFailed =
    integrityFailed || bill?.status === "INTEGRITY_FAILED";
  const isSuperseded = bill?.status === "SUPERSEDED";
  const isVoided = bill?.status === "VOIDED";
  const isDisputed = bill?.status === "DISPUTED";
  const isLocked = isIntegrityFailed || isSuperseded || isVoided;
  const isPaid =
    !isLocked && (bill?.status === "PAID" || bill?.balanceDuePaise === 0);
  const isApproved =
    Boolean(bill?.approvedAt) || bill?.status === "SCOPE_APPROVED";

  const upiLink = useMemo(() => {
    if (!bill || isLocked) return null;
    const duePaise =
      bill.advancePaise > 0 && bill.paidPaise === 0
        ? bill.advancePaise
        : bill.balanceDuePaise > 0
          ? bill.balanceDuePaise
          : bill.grandTotalPaise;
    const dueRupees = Math.max(1, Math.round(duePaise / 100));
    const clientBill = ledgerRowToClientBill(bill);
    return buildUpiLink(
      {
        ...clientBill,
        billNumber: `v${bill.version}`,
        grandTotal: dueRupees,
        advanceAmount: dueRupees,
      },
      profile
    );
  }, [bill, isLocked, profile]);

  return {
    bill,
    diff,
    loading,
    notFoundError,
    approverName,
    setApproverName,
    approveBusy,
    payBusy,
    disputeBusy,
    pdfBusy,
    disputeOpen,
    setDisputeOpen,
    disputeText,
    setDisputeText,
    approveError,
    actionNotice,
    buyerLang,
    profile,
    returnHref,
    isSpeaking,
    isIntegrityFailed,
    isSuperseded,
    isVoided,
    isDisputed,
    isLocked,
    isPaid,
    isApproved,
    upiLink,
    handleChangeBuyerLang,
    handleListenVoiceSummary,
    handleDownloadBuyerPdf,
    handleApproveScope,
    handleSimulateUpiPay,
    handleDisputeScope,
  };
}
