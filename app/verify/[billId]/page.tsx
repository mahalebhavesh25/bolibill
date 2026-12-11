"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import QRCode from "qrcode";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  FileDown,
  ShieldCheck,
} from "lucide-react";
import type { LedgerBillRow, RevisionDiff } from "@/lib/ledgerService";
import type { Bill, TargetLanguage } from "@/lib/types";
import { fromPaise } from "@/lib/paise";
import {
  clientBillToLedgerRow,
  ledgerRowToClientBill,
} from "@/lib/clientMappers";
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
  decodePortableBillParam,
  downloadBillPdf,
} from "@/lib/exportHelpers";
import { getUiStrings } from "@/lib/i18n";
import {
  getBilingualBillLabels,
  translateBillViaApi,
} from "@/lib/translateBridge";
import { speakReadback, targetLangToSpeechLocale } from "@/lib/speech";
import DesktopPerspectiveBar from "@/components/layout/DesktopPerspectiveBar";

export default function VerifyCustomerParchiPage() {
  const params = useParams<{ billId: string }>();
  const billId = params?.billId || "";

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
  const bt = getUiStrings(buyerLang);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [qrUrl, setQrUrl] = useState("");
  const [profile, setProfile] = useState(DEFAULT_PROFILE);
  const [voiceEngine, setVoiceEngine] = useState<
    "local-zero-key" | "sarvam-cloud"
  >("local-zero-key");
  const [engineMode, setEngineMode] = useState<
    | "local-zero-key"
    | "gemini-cloud"
    | "sarvam-cloud"
    | "sarvam-gemini-cloud"
  >("local-zero-key");
  const [engineLabel, setEngineLabel] = useState("Zero-Key Local");
  const [returnHref, setReturnHref] = useState("/");

  const loadBillDetail = useCallback(async () => {
    if (!billId) return;
    setLoading(true);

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
      setBill(fallbackRow);
      setDiff(null);
      setIntegrityFailed(false);
      setApproverName((prev) => prev || fallbackRow.customerName);
      const initialLang = (fallbackRow.customerLang || "en") as TargetLanguage;
      setBuyerLang(initialLang);
      setNotFoundError(false);

      if (initialLang !== "en") {
        const translated = await translateBillViaApi({
          items: fallbackRow.items,
          sourceLang: "hi-IN",
          targetLang: initialLang,
        });
        setBill((curr) =>
          curr ? { ...curr, items: translated.items } : curr
        );
      }
      return true;
    };

    try {
      const res = await fetch(`/api/bills/${encodeURIComponent(billId)}`);
      if (res.status === 409) {
        const errData = (await res.json().catch(() => ({}))) as {
          status?: string;
          integrityValid?: boolean;
          bill?: LedgerBillRow;
          revisionDiff?: RevisionDiff | null;
        };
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
        if (!recovered) {
          setNotFoundError(true);
        }
        return;
      }
      const data = (await res.json()) as {
        bill: LedgerBillRow;
        revisionDiff: RevisionDiff | null;
        integrityValid?: boolean;
      };
      upsertBill(ledgerRowToClientBill(data.bill));
      setBill(data.bill);
      setDiff(data.revisionDiff || null);
      setIntegrityFailed(
        data.integrityValid === false || data.bill.status === "INTEGRITY_FAILED"
      );
      setApproverName((prev) => prev || data.bill.customerName);
      const initialLang = (data.bill.customerLang || "en") as TargetLanguage;
      setBuyerLang(initialLang);
      setNotFoundError(false);

      if (initialLang !== "en") {
        const translated = await translateBillViaApi({
          items: data.bill.items,
          sourceLang: "hi-IN",
          targetLang: initialLang,
        });
        setBill((curr) =>
          curr ? { ...curr, items: translated.items } : curr
        );
      }
    } catch {
      const recovered = await tryClientFallback();
      if (!recovered) {
        setNotFoundError(true);
      }
    } finally {
      setLoading(false);
    }
  }, [billId]);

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
    void loadBillDetail();
    fetch("/api/health")
      .then((r) => r.json())
      .then((d: { engine?: string; voiceEngine?: string; label?: string }) => {
        if (
          d.voiceEngine === "sarvam-cloud" ||
          d.engine === "sarvam-cloud" ||
          d.engine === "sarvam-gemini-cloud"
        ) {
          setVoiceEngine("sarvam-cloud");
        } else {
          setVoiceEngine("local-zero-key");
        }
        if (
          d.engine === "sarvam-gemini-cloud" ||
          d.engine === "sarvam-cloud" ||
          d.engine === "gemini-cloud"
        ) {
          setEngineMode(d.engine);
        }
        if (d.label) setEngineLabel(d.label);
      })
      .catch(() => {});
  }, [loadBillDetail]);

  useEffect(() => {
    if (!bill) return;
    const duePaise =
      bill.advancePaise > 0
        ? bill.advancePaise
        : bill.balanceDuePaise > 0
          ? bill.balanceDuePaise
          : bill.grandTotalPaise;
    const dueRupees = Math.max(1, Math.round(duePaise / 100));
    const upiParams = new URLSearchParams({
      pa: profile.upiId || "mahalemerchants@upi",
      pn: profile.businessName || "Mahale Merchants",
      am: String(dueRupees),
      cu: "INR",
      tn: `${bill.docType} v${bill.version} ${bill.customerName}`.slice(0, 50),
    });
    QRCode.toDataURL(`upi://pay?${upiParams.toString()}`, {
      width: 220,
      margin: 1,
      errorCorrectionLevel: "M",
    })
      .then((url) => setQrUrl(url))
      .catch(() => {});
  }, [bill, profile]);

  const handleChangeBuyerLang = async (nextLang: TargetLanguage) => {
    setBuyerLang(nextLang);
    if (!bill) return;
    const translated = await translateBillViaApi({
      items: bill.items,
      sourceLang: "hi-IN",
      targetLang: nextLang,
    });
    setBill((curr) => (curr ? { ...curr, items: translated.items } : curr));
  };

  const handleListenVoiceSummary = () => {
    if (!bill) return;
    const totalRs = fromPaise(bill.grandTotalPaise).toLocaleString("en-IN");
    const dueRs = fromPaise(
      bill.advancePaise > 0 ? bill.advancePaise : bill.balanceDuePaise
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
    speakReadback(
      script,
      targetLangToSpeechLocale(buyerLang),
      voiceEngine
    );
  };

  const handleDownloadBuyerPdf = async () => {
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
      setPdfBusy(false);
    }
  };

  const handleApproveScope = async () => {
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
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        bill?: LedgerBillRow;
      };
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
      setApproveError("Network error approving parchi.");
    } finally {
      setApproveBusy(false);
    }
  };

  const handleSimulateUpiPay = async () => {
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
      if (res.ok) {
        const simData = (await res.json().catch(() => ({}))) as {
          bill?: LedgerBillRow;
          result?: { bill?: LedgerBillRow };
        };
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
      }
    } finally {
      setPayBusy(false);
    }
  };

  const handleDisputeScope = async () => {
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
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        bill?: LedgerBillRow;
      };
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
      setApproveError("Network error submitting scope issue.");
    } finally {
      setDisputeBusy(false);
    }
  };

  const addedOrModifiedNames = new Set(
    (diff?.changes || [])
      .filter((c) => c.changeType === "added" || c.changeType === "modified")
      .map((c) => c.name.toLowerCase())
  );

  const isIntegrityFailed =
    integrityFailed || bill?.status === "INTEGRITY_FAILED";
  const isSuperseded = bill?.status === "SUPERSEDED";
  const isVoided = bill?.status === "VOIDED";
  const isDisputed = bill?.status === "DISPUTED";
  const isLocked =
    isIntegrityFailed || isSuperseded || isVoided;
  const isPaid =
    !isLocked && (bill?.status === "PAID" || bill?.balanceDuePaise === 0);
  const isApproved =
    Boolean(bill?.approvedAt) || bill?.status === "SCOPE_APPROVED";

  return (
    <div className="min-h-[100dvh] w-full overflow-x-hidden flex flex-col items-center md:pb-8 bg-[#F8FAFC] md:bg-[#0B1120]">
      <DesktopPerspectiveBar
        surface="customer"
        verifyBillId={billId}
        contractorHref={returnHref}
        engineMode={engineMode}
        engineLabel={engineLabel}
      />

      <main className="w-full min-w-0 md:max-w-[440px] md:mx-auto md:pt-3 flex-1 flex flex-col">
        <div className="flex-1 flex flex-col min-w-0 w-full bg-[#F8FAFC] text-[#0F172A] md:rounded-[30px] md:border-[3px] md:border-slate-800 md:shadow-2xl md:min-h-[780px] overflow-hidden">
          {/* Customer Portal Top Header */}
          <header className="bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <Link
                href={returnHref}
                aria-label="Back to previous screen"
                className="min-h-10 px-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 flex items-center justify-center gap-1 text-xs font-extrabold shrink-0 transition"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>{bt.backBtn}</span>
              </Link>
              <div className="min-w-0">
                <span className="text-[11px] font-mono font-bold text-emerald-700 block truncate">
                  bolibill/verify/{billId}
                </span>
                <h1 className="text-sm font-extrabold text-slate-900 truncate">
                  {bt.verifiedDigitalParchi}
                </h1>
              </div>
            </div>

            {isIntegrityFailed ? (
              <span className="px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-rose-600 text-white shrink-0">
                {bt.sealMismatchPill}
              </span>
            ) : isSuperseded ? (
              <span className="px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-slate-700 text-white shrink-0">
                {bt.supersededPill}
              </span>
            ) : isDisputed ? (
              <span className="px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-rose-100 text-rose-800 border border-rose-300 shrink-0">
                {bt.disputedPill}
              </span>
            ) : isPaid ? (
              <span className="px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-emerald-600 text-white shrink-0">
                {bt.paidVerifiedPill}
              </span>
            ) : isApproved ? (
              <span className="px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-blue-600 text-white shrink-0">
                {bt.scopeApprovedPill}
              </span>
            ) : (
              <span className="px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-amber-50 text-amber-800 border border-amber-200 shrink-0">
                {bt.pendingSignOffPill}
              </span>
            )}
          </header>

          {/* Scrollable Customer Parchi Content */}
          <div className="flex-1 overflow-y-auto mobile-scroll p-4 space-y-4">
            {isIntegrityFailed && bill && (
              <div className="rounded-xl border-2 border-rose-400 bg-rose-50 p-3.5 text-xs text-rose-900 space-y-1">
                <div className="font-extrabold flex items-center gap-1.5 text-rose-800">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  Cryptographic Seal Mismatch (INTEGRITY_FAILED)
                </div>
                <p className="font-medium">
                  This parchi failed SHA-256 verification against its sealed line
                  items and totals. Sign-off and payment actions are locked.
                </p>
              </div>
            )}

            {isSuperseded && bill && (
              <div className="rounded-xl border border-blue-300 bg-blue-50 p-3.5 text-xs text-blue-950 space-y-2">
                <div className="font-extrabold">
                  Superseded by Newer Scope Revision
                </div>
                <p className="font-medium text-blue-900">
                  This v{bill.version} parchi has been replaced. Sign-off and
                  payments apply only to the latest revision.
                </p>
                {bill.supersededByBillId && (
                  <Link
                    href={`/verify/${encodeURIComponent(bill.supersededByBillId)}${
                      returnHref.includes("tab=")
                        ? `?from=${encodeURIComponent(
                            new URLSearchParams(returnHref.split("?")[1] || "").get("tab") || "khata"
                          )}`
                        : ""
                    }`}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-extrabold text-white"
                  >
                    Open Latest Revision →
                  </Link>
                )}
              </div>
            )}

            {isDisputed && bill && (
              <div className="rounded-xl border border-rose-300 bg-rose-50 p-3.5 text-xs text-rose-950 space-y-1">
                <div className="font-extrabold">
                  Scope Issue Flagged by Buyer
                </div>
                {bill.disputeReason && (
                  <p className="font-medium text-rose-900">
                    Reason: {bill.disputeReason}
                  </p>
                )}
              </div>
            )}

            {actionNotice && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-extrabold text-emerald-900">
                {actionNotice}
              </div>
            )}

            {loading ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-6 text-center text-xs font-semibold text-slate-500">
                Verifying cryptographic parchi seal...
              </div>
            ) : notFoundError || !bill ? (
              <div className="bg-amber-50 rounded-2xl border border-amber-300 p-6 text-center space-y-2">
                <AlertTriangle className="mx-auto h-6 w-6 text-amber-700" />
                <h2 className="text-sm font-extrabold text-slate-900">
                  Parchi Not Found
                </h2>
                <p className="text-xs font-medium text-slate-600">
                  Bill ID <span className="font-mono">{billId}</span> does not
                  exist in this server&apos;s SQLite ledger.
                </p>
              </div>
            ) : (
              <>
                {/* Serrated Receipt Parchi Card */}
                <article className="bg-white rounded-t-2xl border border-slate-200 shadow-sm p-4 pb-6 parchi-serrated space-y-4 overflow-hidden">
                  <div className="flex items-start justify-between border-b border-slate-100 pb-3 gap-2">
                    <div className="min-w-0">
                      <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-700 block">
                        {profile.businessName}
                        {profile.city ? ` · ${profile.city}` : ""}
                      </span>
                      <h2 className="text-base font-extrabold text-slate-900 mt-0.5 truncate">
                        {bill.customerName}
                      </h2>
                      <p className="text-xs text-slate-500">
                        {new Date(bill.createdAt).toLocaleDateString("en-IN", {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })}{" "}
                        · #{bill.shortSeal}
                      </p>
                    </div>

                    <div className="text-right shrink-0">
                      <span className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[10px] font-mono font-bold block">
                        {bill.docType.toUpperCase()} v{bill.version}
                      </span>
                      {buyerLang !== "en" && (
                        <span className="text-[10px] font-bold text-emerald-700 block mt-0.5">
                          {bill.docType === "Estimate"
                            ? getBilingualBillLabels(buyerLang).estimateNative
                            : getBilingualBillLabels(buyerLang).invoiceNative}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Dual-Language Voice Summary Bar */}
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={handleListenVoiceSummary}
                      className="flex items-center gap-2.5 text-left min-w-0"
                    >
                      <span className="w-9 h-9 rounded-full bg-emerald-700 text-white flex items-center justify-center text-xs shrink-0 shadow">
                        🔊
                      </span>
                      <div className="min-w-0">
                        <span className="text-xs font-extrabold text-slate-900 block">
                          {bt.listenAudioSummaryBtn}
                        </span>
                        <span className="text-[11px] text-slate-500 block truncate">
                          {bt.buyerLanguageLabel}
                        </span>
                      </div>
                    </button>

                    <select
                      aria-label="Select buyer language"
                      value={buyerLang}
                      onChange={(e) =>
                        void handleChangeBuyerLang(
                          e.target.value as TargetLanguage
                        )
                      }
                      className="bg-white border border-slate-300 rounded-lg px-2 py-1.5 text-xs font-bold text-slate-900 shrink-0"
                    >
                      <option value="en">English</option>
                      <option value="mr">मराठी</option>
                      <option value="hi">हिन्दी</option>
                      <option value="kn">ಕನ್ನಡ</option>
                      <option value="ta">தமிழ்</option>
                    </select>
                  </div>

                  {/* Revised v2 Scope Diff Callout */}
                  {(bill.version > 1 || diff) && (
                    <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 text-xs text-blue-950">
                      <strong className="block font-extrabold">
                        🔍 Revised v{bill.version} Scope-Lock Update
                        {diff
                          ? ` (+₹${fromPaise(diff.deltaPaise).toLocaleString("en-IN")})`
                          : ""}
                      </strong>
                      <span className="text-[11px] text-blue-800">
                        Newly added or updated scope items are highlighted in
                        blue below.
                      </span>
                    </div>
                  )}

                  {/* Itemized List */}
                  <div className="divide-y divide-slate-100">
                    {bill.items.map((item) => {
                      const title =
                        buyerLang === "en"
                          ? item.name
                          : item.translatedName || item.name;
                      const isV2 =
                        addedOrModifiedNames.has(item.name.toLowerCase()) ||
                        (bill.version > 1 && item.id.startsWith("rev_"));

                      return (
                        <div
                          key={item.id}
                          className={`py-3 flex items-start justify-between gap-3 ${
                            isV2
                              ? "bg-blue-50/70 -mx-2 px-2 rounded-xl border border-blue-200"
                              : ""
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-slate-900">
                              {title}
                            </div>
                            {title !== item.name && (
                              <div className="text-[11px] text-slate-500">
                                {item.name}
                              </div>
                            )}
                            {isV2 && (
                              <span className="inline-block mt-1 px-2 py-0.5 rounded bg-blue-600 text-white text-[9px] font-extrabold">
                                NEW IN v{bill.version}
                              </span>
                            )}
                          </div>

                          <div className="text-right font-mono shrink-0">
                            <div className="text-sm font-extrabold text-slate-900 tabular-nums">
                              {item.rateSource === "tbd"
                                ? "TBD"
                                : `₹${item.subtotal.toLocaleString("en-IN")}`}
                            </div>
                            <div className="text-[11px] text-slate-500 tabular-nums">
                              {item.qty}{" "}
                              {buyerLang === "en"
                                ? item.unit
                                : item.translatedUnit || item.unit}{" "}
                              × ₹
                              {item.rate.toLocaleString("en-IN")}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="parchi-perforation" />

                  {/* Totals Summary */}
                  {(() => {
                    const labels = getBilingualBillLabels(buyerLang);
                    const isDual = buyerLang !== "en";
                    return (
                      <div className="space-y-2">
                        <div className="flex justify-between text-xs text-slate-600">
                          <span>
                            Subtotal
                            {isDual && labels.subtotalNative
                              ? ` / ${labels.subtotalNative}`
                              : ""}
                          </span>
                          <span className="font-mono font-semibold tabular-nums">
                            ₹
                            {fromPaise(bill.subtotalPaise).toLocaleString(
                              "en-IN"
                            )}
                          </span>
                        </div>

                        {bill.gstPaise > 0 && (
                          <div className="flex justify-between text-xs text-slate-600">
                            <span>
                              18% GST
                              {isDual && labels.gstNative
                                ? ` / ${labels.gstNative}`
                                : ""}
                            </span>
                            <span className="font-mono font-semibold tabular-nums">
                              ₹{fromPaise(bill.gstPaise).toLocaleString("en-IN")}
                            </span>
                          </div>
                        )}

                        <div className="flex justify-between items-baseline pt-1">
                          <span className="text-xs font-extrabold uppercase text-slate-500">
                            Grand Total
                            {isDual && labels.grandTotalNative
                              ? ` / ${labels.grandTotalNative}`
                              : ""}
                          </span>
                          <span className="text-2xl font-extrabold font-mono text-slate-900 tabular-nums">
                            ₹
                            {fromPaise(bill.grandTotalPaise).toLocaleString(
                              "en-IN"
                            )}
                          </span>
                        </div>

                        {bill.paidPaise > 0 && (
                          <div className="flex justify-between text-xs font-bold text-emerald-700">
                            <span>
                              Paid / Settled
                              {isDual && labels.paidNative
                                ? ` (${labels.paidNative})`
                                : ""}
                            </span>
                            <span className="font-mono tabular-nums">
                              ₹
                              {fromPaise(bill.paidPaise).toLocaleString(
                                "en-IN"
                              )}
                            </span>
                          </div>
                        )}

                        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 flex justify-between items-center">
                          <span className="text-xs font-extrabold text-emerald-950">
                            {bill.advancePaise > 0 && bill.paidPaise === 0
                              ? `Advance Payable${isDual && labels.advanceNative ? ` / ${labels.advanceNative}` : ""}`
                              : `Balance Due${isDual && labels.balanceDueNative ? ` / ${labels.balanceDueNative}` : ""}`}
                          </span>
                          <span className="text-lg font-extrabold font-mono text-emerald-800 tabular-nums">
                            ₹
                            {fromPaise(
                              bill.advancePaise > 0 && bill.paidPaise === 0
                                ? bill.advancePaise
                                : bill.balanceDuePaise
                            ).toLocaleString("en-IN")}
                          </span>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Dark SHA-256 Scope Seal Card */}
                  <div className="p-3 rounded-xl bg-slate-900 text-slate-300 font-mono text-[10px] space-y-1">
                    <div
                      className={`flex justify-between font-bold ${
                        isIntegrityFailed ? "text-rose-400" : "text-emerald-400"
                      }`}
                    >
                      <span>🛡️ SHA-256 SCOPE SEAL</span>
                      <span>
                        {isIntegrityFailed
                          ? "MISMATCH"
                          : isSuperseded
                            ? "SUPERSEDED"
                            : "VERIFIED"}
                      </span>
                    </div>
                    <div className="break-all text-slate-400">
                      {bill.sha256Hash}
                    </div>
                  </div>
                </article>

                {/* Scannable UPI QR & 1-Tap Sign-Off Card */}
                <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 text-center space-y-3">
                  {qrUrl && !isLocked && (
                    <div className="inline-block p-3 bg-white border-2 border-slate-900 rounded-2xl">
                      <img
                        src={qrUrl}
                        alt={`UPI QR for ${profile.upiId}`}
                        className="h-32 w-32"
                      />
                    </div>
                  )}

                  {!isLocked && (
                    <div>
                      <div className="text-xs font-extrabold text-slate-900">
                        Scan with any UPI App
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                        {profile.upiId}
                      </div>
                    </div>
                  )}

                  {isLocked ? (
                    <div className="p-3.5 rounded-xl bg-slate-100 border border-slate-300 text-slate-800 text-xs font-extrabold">
                      {isIntegrityFailed
                        ? "⛔ Verification locked due to hash mismatch."
                        : isSuperseded
                          ? "🔒 Superseded revision — use the latest parchi link above."
                          : "🔒 This parchi is voided."}
                    </div>
                  ) : !isPaid ? (
                    <div className="space-y-2.5 pt-1 text-left">
                      {!isApproved && (
                        <div>
                          <label
                            htmlFor="approver-name"
                            className="block text-xs font-bold text-slate-600 mb-1"
                          >
                            {bt.yourNameSignOffLabel}
                          </label>
                          <input
                            id="approver-name"
                            type="text"
                            value={approverName}
                            onChange={(e) => setApproverName(e.target.value)}
                            placeholder={bill.customerName}
                            className="min-h-12 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm font-semibold text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
                          />
                        </div>
                      )}

                      {approveError && (
                        <div className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs font-bold text-rose-700">
                          {approveError}
                        </div>
                      )}

                      {isApproved ? (
                        <div className="w-full min-h-12 px-4 rounded-xl bg-blue-100 text-blue-900 border border-blue-300 font-extrabold text-xs flex items-center justify-center gap-1.5">
                          <CheckCircle2 className="h-4 w-4" />
                          Scope Approved by {bill.approvedBy}
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleApproveScope()}
                          disabled={approveBusy || isDisputed}
                          className="w-full min-h-12 px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white shadow-md font-extrabold text-xs flex items-center justify-center gap-1.5 transition disabled:opacity-50"
                        >
                          <ShieldCheck className="h-4 w-4" />
                          {approveBusy
                            ? bt.verifyingSealBtn
                            : `✍️ ${bt.approveScopeConfirmBtn}`}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => void handleSimulateUpiPay()}
                        disabled={payBusy}
                        className="w-full min-h-12 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-sm shadow-md transition disabled:opacity-50"
                      >
                        {payBusy
                          ? bt.processingBtn
                          : `⚡ ${bt.payNowDemoBtn} — ₹${fromPaise(
                              bill.advancePaise > 0 && bill.paidPaise === 0
                                ? bill.advancePaise
                                : bill.balanceDuePaise
                            ).toLocaleString("en-IN")}`}
                      </button>

                      {!isDisputed && (
                        <div className="pt-1">
                          {!disputeOpen ? (
                            <button
                              type="button"
                              onClick={() => setDisputeOpen(true)}
                              className="w-full min-h-10 rounded-xl border border-rose-200 bg-rose-50/70 hover:bg-rose-100 text-xs font-bold text-rose-800 transition"
                            >
                              🚩 {bt.flagScopeIssueBtn}
                            </button>
                          ) : (
                            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 space-y-2">
                              <textarea
                                rows={2}
                                value={disputeText}
                                onChange={(e) => setDisputeText(e.target.value)}
                                placeholder="Describe quantity or rate mismatch..."
                                className="w-full rounded-lg border border-rose-200 bg-white p-2 text-xs text-slate-900 focus:border-rose-500 focus:outline-none"
                              />
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  onClick={() => void handleDisputeScope()}
                                  disabled={disputeBusy}
                                  className="flex-1 min-h-10 rounded-lg bg-rose-700 text-white text-xs font-extrabold disabled:opacity-50"
                                >
                                  {disputeBusy ? "Submitting..." : "Submit Dispute"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDisputeOpen(false)}
                                  className="px-3 min-h-10 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-700"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-950 text-xs font-extrabold">
                      ✅ Paid &amp; Reconciled! Receipt logged in SQLite.
                    </div>
                  )}

                  {!isLocked && (
                    <button
                      type="button"
                      onClick={() => void handleDownloadBuyerPdf()}
                      disabled={pdfBusy}
                      className="w-full min-h-11 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-900 font-extrabold text-xs flex items-center justify-center gap-1.5 transition disabled:opacity-50"
                    >
                      <FileDown className="h-4 w-4" />
                      {pdfBusy
                        ? bt.generatingPdfBtn
                        : `${bt.downloadPdfBtn} (${buyerLang.toUpperCase()})`}
                    </button>
                  )}
                </section>
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
