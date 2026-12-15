"use client";

import React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AlertTriangle, ArrowLeft } from "lucide-react";
import { getUiStrings } from "@/lib/i18n";
import { useSystemHealth } from "@/hooks/useSystemHealth";
import { useUpiQr } from "@/hooks/useUpiQr";
import { useVerifyParchi } from "@/hooks/useVerifyParchi";
import DesktopPerspectiveBar from "@/components/layout/DesktopPerspectiveBar";
import SkeletonCard from "@/components/ui/SkeletonCard";
import ParchiStatusBanners from "@/components/verify/ParchiStatusBanners";
import ParchiReceiptCard from "@/components/verify/ParchiReceiptCard";
import ParchiActionPanel from "@/components/verify/ParchiActionPanel";

export default function VerifyCustomerParchiPage() {
  const params = useParams<{ billId: string }>();
  const billId = params?.billId || "";

  const health = useSystemHealth();
  const parchi = useVerifyParchi(billId, health.voiceEngine);
  const { qrDataUrl } = useUpiQr(parchi.upiLink, 220);
  const bt = getUiStrings(parchi.buyerLang);

  return (
    <div className="min-h-[100dvh] w-full overflow-x-hidden flex flex-col items-center md:pb-8 bg-[#F8FAFC] md:bg-[#0B1120]">
      <DesktopPerspectiveBar
        surface="customer"
        verifyBillId={billId}
        contractorHref={parchi.returnHref}
        engineMode={health.engineMode}
        engineLabel={health.engineLabel}
      />

      <main
        id="main-content"
        className="w-full min-w-0 md:max-w-[440px] md:mx-auto md:pt-3 flex-1 flex flex-col"
      >
        <div className="flex-1 flex flex-col min-w-0 w-full bg-[#F8FAFC] text-[#0F172A] md:rounded-[30px] md:border-[3px] md:border-slate-800 md:shadow-2xl md:min-h-[780px] overflow-hidden">
          {/* Customer Portal Top Header */}
          <header
            aria-label={bt.verifiedDigitalParchi}
            className="bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between gap-2 shrink-0"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Link
                href={parchi.returnHref}
                aria-label="Back to previous screen"
                className="min-h-11 px-3 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 flex items-center justify-center gap-1 text-xs font-extrabold shrink-0 transition"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>{bt.backBtn}</span>
              </Link>
              <div className="min-w-0">
                <span className="text-[11px] font-mono font-bold text-emerald-800 block truncate">
                  bolibill/verify/{billId}
                </span>
                <h1 className="text-sm font-extrabold text-slate-900 truncate">
                  {bt.verifiedDigitalParchi}
                </h1>
              </div>
            </div>

            {parchi.isIntegrityFailed ? (
              <span className="px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-rose-700 text-white shrink-0">
                {bt.sealMismatchPill}
              </span>
            ) : parchi.isSuperseded ? (
              <span className="px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-slate-800 text-white shrink-0">
                {bt.supersededPill}
              </span>
            ) : parchi.isDisputed ? (
              <span className="px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-rose-100 text-rose-900 border border-rose-300 shrink-0">
                {bt.disputedPill}
              </span>
            ) : parchi.isPaid ? (
              <span className="px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-emerald-700 text-white shrink-0">
                {bt.paidVerifiedPill}
              </span>
            ) : parchi.isApproved ? (
              <span className="px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-blue-700 text-white shrink-0">
                {bt.scopeApprovedPill}
              </span>
            ) : (
              <span className="px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-amber-50 text-amber-900 border border-amber-300 shrink-0">
                {bt.pendingSignOffPill}
              </span>
            )}
          </header>

          {/* Scrollable Customer Parchi Content */}
          <div className="flex-1 overflow-y-auto mobile-scroll p-4 space-y-4">
            <ParchiStatusBanners
              bill={parchi.bill}
              isIntegrityFailed={parchi.isIntegrityFailed}
              isSuperseded={parchi.isSuperseded}
              isDisputed={parchi.isDisputed}
              actionNotice={parchi.actionNotice}
              returnHref={parchi.returnHref}
            />

            {parchi.loading ? (
              <SkeletonCard
                variant="parchi"
                label="Verifying cryptographic parchi seal..."
              />
            ) : parchi.notFoundError || !parchi.bill ? (
              <div
                role="alert"
                className="bg-amber-50 rounded-2xl border border-amber-300 p-6 text-center space-y-2"
              >
                <AlertTriangle
                  className="mx-auto h-6 w-6 text-amber-800"
                  aria-hidden="true"
                />
                <h2 className="text-sm font-extrabold text-slate-900">
                  Parchi Not Found
                </h2>
                <p className="text-xs font-medium text-slate-700">
                  Bill ID <span className="font-mono">{billId}</span> does not
                  exist in this server&apos;s SQLite ledger.
                </p>
              </div>
            ) : (
              <>
                <ParchiReceiptCard
                  bill={parchi.bill}
                  diff={parchi.diff}
                  profile={parchi.profile}
                  buyerLang={parchi.buyerLang}
                  isIntegrityFailed={parchi.isIntegrityFailed}
                  isSuperseded={parchi.isSuperseded}
                  isSpeaking={parchi.isSpeaking}
                  onChangeBuyerLang={(nextLang) =>
                    void parchi.handleChangeBuyerLang(nextLang)
                  }
                  onListenVoiceSummary={parchi.handleListenVoiceSummary}
                />

                <ParchiActionPanel
                  bill={parchi.bill}
                  profile={parchi.profile}
                  buyerLang={parchi.buyerLang}
                  qrUrl={qrDataUrl}
                  approverName={parchi.approverName}
                  approveBusy={parchi.approveBusy}
                  payBusy={parchi.payBusy}
                  disputeBusy={parchi.disputeBusy}
                  pdfBusy={parchi.pdfBusy}
                  disputeOpen={parchi.disputeOpen}
                  disputeText={parchi.disputeText}
                  approveError={parchi.approveError}
                  isIntegrityFailed={parchi.isIntegrityFailed}
                  isSuperseded={parchi.isSuperseded}
                  isDisputed={parchi.isDisputed}
                  isLocked={parchi.isLocked}
                  isPaid={parchi.isPaid}
                  isApproved={parchi.isApproved}
                  onChangeApproverName={parchi.setApproverName}
                  onApproveScope={() => void parchi.handleApproveScope()}
                  onSimulateUpiPay={() => void parchi.handleSimulateUpiPay()}
                  onOpenDispute={parchi.setDisputeOpen}
                  onChangeDisputeText={parchi.setDisputeText}
                  onSubmitDispute={() => void parchi.handleDisputeScope()}
                  onDownloadPdf={() => void parchi.handleDownloadBuyerPdf()}
                />
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
