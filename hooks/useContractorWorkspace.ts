"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  Bill,
  BusinessProfile,
  CustomerRecord,
  LedgerBillRow,
  TargetLanguage,
} from "@/lib/types";
import type { AppTab } from "@/components/layout/BottomNav";
import type { RecentCustomerChip } from "@/components/bill/CreateVoiceDock";
import { isBillOpen, ledgerRowToClientBill } from "@/lib/clientMappers";
import { normalizeTargetLanguage } from "@/lib/translateBridge";
import {
  DEFAULT_PROFILE,
  loadProfile,
  loadReturnContext,
  normalizeContractorTab,
  saveProfile,
  saveReturnContext,
  seedInitialBillsIfEmpty,
  upsertBill,
} from "@/lib/storage";

export interface HydratedRoutePayload {
  tab?: AppTab;
  bill?: Bill;
  phase?: 1 | 2;
  ownerLang: TargetLanguage;
}

export interface UseContractorWorkspaceOptions {
  activeTab: AppTab;
  activeBill: Bill | null;
  activePhase: 1 | 2;
  onNotifyToast: (message: string) => void;
  onHydrateRoute: (payload: HydratedRoutePayload) => void;
  onPersistedBill?: (updated: Bill, originalId: string) => void;
}

export interface UseContractorWorkspaceResult {
  profile: BusinessProfile;
  ownerLang: TargetLanguage;
  dbBills: LedgerBillRow[];
  dbCustomers: CustomerRecord[];
  recentCustomers: RecentCustomerChip[];
  ledgerPendingCount: number;
  totalReceivablePaise: number;
  botMessageCount: number;
  refreshTick: number;
  refreshCountsFromApi: () => Promise<void>;
  bumpRefresh: () => void;
  persistBill: (
    confirmedBill: Bill,
    langOverridden?: boolean
  ) => Promise<Bill | null | void>;
  saveBusinessProfile: (updated: BusinessProfile) => void;
  changeOwnerLang: (nextLang: TargetLanguage) => void;
  resetWorkspaceData: () => void;
}

/**
 * Manages contractor workspace hydration (URL/session return context, profile sync,
 * SQLite ledger counts, recent customers) and bill persistence with abortable fetches.
 */
export function useContractorWorkspace({
  activeTab,
  activeBill,
  activePhase,
  onNotifyToast,
  onHydrateRoute,
  onPersistedBill,
}: UseContractorWorkspaceOptions): UseContractorWorkspaceResult {
  const [profile, setProfile] = useState<BusinessProfile>(DEFAULT_PROFILE);
  const [dbBills, setDbBills] = useState<LedgerBillRow[]>([]);
  const [dbCustomers, setDbCustomers] = useState<CustomerRecord[]>([]);
  const [ledgerPendingCount, setLedgerPendingCount] = useState<number>(0);
  const [totalReceivablePaise, setTotalReceivablePaise] = useState<number>(0);
  const [botMessageCount, setBotMessageCount] = useState<number>(0);
  const [refreshTick, setRefreshTick] = useState<number>(0);

  const hydratedRouteRef = useRef(false);
  const mountedRef = useRef(true);
  const refreshAbortRef = useRef<AbortController | null>(null);
  const onNotifyToastRef = useRef(onNotifyToast);
  const onHydrateRouteRef = useRef(onHydrateRoute);
  const onPersistedBillRef = useRef(onPersistedBill);

  useEffect(() => {
    onNotifyToastRef.current = onNotifyToast;
    onHydrateRouteRef.current = onHydrateRoute;
    onPersistedBillRef.current = onPersistedBill;
  });

  const refreshCountsFromApi = useCallback(async (externalSignal?: AbortSignal) => {
    refreshAbortRef.current?.abort();
    const controller = new AbortController();
    refreshAbortRef.current = controller;

    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort();
        return;
      }
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }

    try {
      const [billsRes, waRes] = await Promise.all([
        fetch("/api/bills", { signal: controller.signal }),
        fetch("/api/whatsapp/messages?limit=40", { signal: controller.signal }),
      ]);

      if (controller.signal.aborted || !mountedRef.current) return;

      if (billsRes.ok) {
        const bData = (await billsRes.json()) as {
          bills?: LedgerBillRow[];
          customers?: Array<{
            customerId: string;
            customerName: string;
            phone: string | null;
            preferredLang?: TargetLanguage;
            preferredLangExplicit?: boolean;
          }>;
        };
        if (controller.signal.aborted || !mountedRef.current) return;

        const rows = bData.bills || [];
        setDbBills(rows);
        setDbCustomers(
          (bData.customers || []).map((c) => ({
            id: c.customerId,
            name: c.customerName,
            phone: c.phone,
            preferredLang: c.preferredLang || "en",
            preferredLangExplicit: c.preferredLangExplicit,
            createdAt: "",
          }))
        );
        const openRows = rows.filter(isBillOpen);
        setLedgerPendingCount(openRows.length);
        setTotalReceivablePaise(
          openRows.reduce((sum, b) => sum + b.balanceDuePaise, 0)
        );
      }

      if (waRes.ok) {
        const wData = (await waRes.json()) as { messages?: unknown[] };
        if (controller.signal.aborted || !mountedRef.current) return;
        setBotMessageCount((wData.messages || []).length);
      }
    } catch {
      // Ignore abort or offline errors gracefully
    } finally {
      if (externalSignal) {
        externalSignal.removeEventListener("abort", onExternalAbort);
      }
      if (refreshAbortRef.current === controller) {
        refreshAbortRef.current = null;
      }
    }
  }, []);

  const bumpRefresh = useCallback(() => {
    setRefreshTick((t) => t + 1);
    void refreshCountsFromApi();
  }, [refreshCountsFromApi]);

  // Initial mount hydration with clean AbortController teardown
  useEffect(() => {
    mountedRef.current = true;
    const controller = new AbortController();

    const localProf = loadProfile();
    const initialOwnerLang: TargetLanguage = localProf.defaultLang || "en";
    setProfile(localProf);

    fetch("/api/profile", { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            profile?: {
              shopName?: string;
              upiVpa?: string;
              phone?: string | null;
              gstin?: string | null;
              defaultLang?: string;
            };
          } | null
        ) => {
          if (controller.signal.aborted || !mountedRef.current || !data?.profile) {
            return;
          }
          const merged: BusinessProfile = {
            businessName: data.profile.shopName || localProf.businessName,
            upiId: data.profile.upiVpa || localProf.upiId,
            phone: data.profile.phone ?? localProf.phone ?? "",
            city: localProf.city || "Pune",
            gstin: data.profile.gstin ?? localProf.gstin ?? "",
            defaultLang:
              localProf.defaultLang && localProf.defaultLang !== "en"
                ? localProf.defaultLang
                : normalizeTargetLanguage(data.profile.defaultLang || "en"),
          };
          setProfile(merged);
          saveProfile(merged);
        }
      )
      .catch(() => {});

    const seeded = seedInitialBillsIfEmpty();
    setLedgerPendingCount(seeded.filter((b) => b.status !== "Paid").length);

    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      const paramTab = normalizeContractorTab(sp.get("tab"));
      const paramBillId = sp.get("billId");
      const storedCtx = loadReturnContext();
      const targetTab = paramTab || storedCtx?.tab;
      const targetBillId =
        paramBillId || (targetTab === "create" ? storedCtx?.billId || null : null);

      if (targetTab === "create" && targetBillId) {
        const localMatch = seeded.find((b) => b.id === targetBillId);
        if (localMatch) {
          onHydrateRouteRef.current({
            tab: targetTab,
            bill: localMatch,
            phase:
              storedCtx?.billId === targetBillId && storedCtx.phase === 2
                ? 2
                : undefined,
            ownerLang: initialOwnerLang,
          });
        } else {
          onHydrateRouteRef.current({
            tab: targetTab,
            ownerLang: initialOwnerLang,
          });
          fetch(`/api/bills/${encodeURIComponent(targetBillId)}`, {
            signal: controller.signal,
          })
            .then((r) => (r.ok ? r.json() : null))
            .then((data: { bill?: LedgerBillRow } | null) => {
              if (controller.signal.aborted || !mountedRef.current || !data?.bill) {
                return;
              }
              const restored = ledgerRowToClientBill(data.bill);
              upsertBill(restored);
              onHydrateRouteRef.current({
                tab: "create",
                bill: restored,
                phase:
                  storedCtx?.billId === targetBillId && storedCtx.phase === 2
                    ? 2
                    : undefined,
                ownerLang: initialOwnerLang,
              });
            })
            .catch(() => {});
        }
      } else if (targetTab) {
        onHydrateRouteRef.current({
          tab: targetTab,
          ownerLang: initialOwnerLang,
        });
      }
      hydratedRouteRef.current = true;
    }

    if (seeded.length > 0) {
      fetch("/api/bills/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bills: seeded }),
        signal: controller.signal,
      })
        .catch(() => {})
        .finally(() => {
          if (!controller.signal.aborted && mountedRef.current) {
            void refreshCountsFromApi(controller.signal);
          }
        });
    } else {
      void refreshCountsFromApi(controller.signal);
    }

    return () => {
      mountedRef.current = false;
      controller.abort();
      refreshAbortRef.current?.abort();
      refreshAbortRef.current = null;
    };
  }, [refreshCountsFromApi]);

  // Keep URL query & sessionStorage return context synchronized after route hydration
  useEffect(() => {
    if (!hydratedRouteRef.current || typeof window === "undefined") return;
    saveReturnContext({
      tab: activeTab,
      billId: activeTab === "create" ? activeBill?.id || null : null,
      phase: activePhase,
    });
    const params = new URLSearchParams();
    params.set("tab", activeTab);
    if (activeTab === "create" && activeBill?.id) {
      params.set("billId", activeBill.id);
    }
    const nextRelativeUrl = `/?${params.toString()}`;
    const currentRelativeUrl = `${window.location.pathname}${window.location.search}`;
    if (currentRelativeUrl !== nextRelativeUrl) {
      window.history.replaceState(null, "", nextRelativeUrl);
    }
  }, [activeTab, activeBill, activePhase]);

  const persistBill = useCallback(
    async (
      confirmedBill: Bill,
      langOverridden = false
    ): Promise<Bill | null | void> => {
      try {
        const res = await fetch("/api/bills", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: confirmedBill.id,
            customerName: confirmedBill.customerName,
            preferredLang:
              confirmedBill.customerLang ||
              confirmedBill.detectedLang ||
              (confirmedBill.language === "hi-IN" ? "hi" : "en"),
            langOverridden:
              langOverridden || confirmedBill.langSource === "manual",
            docType: confirmedBill.docType,
            items: confirmedBill.items,
            gstEnabled: confirmedBill.gstEnabled,
            advancePct: confirmedBill.advancePct,
            paidPaise: confirmedBill.paidPaise || 0,
            version: confirmedBill.version,
            parentBillId: confirmedBill.parentBillId || null,
          }),
        });

        if (res.ok) {
          const saved = (await res.json()) as {
            bill?: LedgerBillRow;
            shortSeal?: string;
          };
          bumpRefresh();
          if (saved.bill) {
            const updatedBill: Bill = {
              ...confirmedBill,
              id: saved.bill.id,
              billNumber: saved.bill.billNumber || confirmedBill.billNumber,
              customerId: saved.bill.customerId || confirmedBill.customerId,
              customerName: saved.bill.customerName || confirmedBill.customerName,
              items: saved.bill.items,
              version: saved.bill.version,
              subtotalPaise: saved.bill.subtotalPaise,
              gstPaise: saved.bill.gstPaise,
              grandTotalPaise: saved.bill.grandTotalPaise,
              advancePaise: saved.bill.advancePaise,
              sha256Hash: saved.bill.sha256Hash,
              shortSeal: saved.bill.shortSeal,
              hashVersion: saved.bill.hashVersion,
              createdAt: saved.bill.createdAt,
              paidPaise: saved.bill.paidPaise,
              balanceDuePaise: saved.bill.balanceDuePaise,
              approvedAt: saved.bill.approvedAt,
              approvedBy: saved.bill.approvedBy,
              disputedAt: saved.bill.disputedAt,
              disputeReason: saved.bill.disputeReason,
              supersededByBillId: saved.bill.supersededByBillId,
              status:
                saved.bill.status === "PAID"
                  ? "Paid"
                  : saved.bill.status === "PARTIAL"
                    ? "Partial"
                    : "Pending",
            };
            upsertBill(updatedBill);
            onPersistedBillRef.current?.(updatedBill, confirmedBill.id);
            return updatedBill;
          }
        } else {
          const errData = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          onNotifyToastRef.current(
            errData.error || "Could not seal bill. Check Rate TBD items."
          );
          return null;
        }
      } catch {
        // Allow local offline confirmation gracefully
      }
    },
    [bumpRefresh]
  );

  const saveBusinessProfile = useCallback((updated: BusinessProfile) => {
    setProfile(updated);
    saveProfile(updated);
    fetch("/api/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        shopName: updated.businessName,
        upiVpa: updated.upiId,
        phone: updated.phone || null,
        gstin: updated.gstin || null,
        defaultLang: updated.defaultLang || "en",
      }),
    }).catch(() => {});
    onNotifyToastRef.current("Saved business profile");
  }, []);

  const changeOwnerLang = useCallback((nextLang: TargetLanguage) => {
    setProfile((prev) => {
      const updated: BusinessProfile = { ...prev, defaultLang: nextLang };
      saveProfile(updated);
      return updated;
    });
    fetch("/api/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ defaultLang: nextLang }),
    }).catch(() => {});
  }, []);

  const resetWorkspaceData = useCallback(() => {
    setDbBills([]);
    setDbCustomers([]);
    setLedgerPendingCount(0);
    setTotalReceivablePaise(0);
    setBotMessageCount(0);
  }, []);

  const recentCustomers = useMemo<RecentCustomerChip[]>(() => {
    const seen = new Set<string>();
    const chips: RecentCustomerChip[] = [];
    for (const b of dbBills) {
      const key = b.customerName.trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      chips.push({ id: b.id, label: b.customerName });
      if (chips.length >= 4) break;
    }
    return chips;
  }, [dbBills]);

  const ownerLang: TargetLanguage = profile.defaultLang || "en";

  return {
    profile,
    ownerLang,
    dbBills,
    dbCustomers,
    recentCustomers,
    ledgerPendingCount,
    totalReceivablePaise,
    botMessageCount,
    refreshTick,
    refreshCountsFromApi,
    bumpRefresh,
    persistBill,
    saveBusinessProfile,
    changeOwnerLang,
    resetWorkspaceData,
  };
}
