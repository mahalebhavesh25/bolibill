"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Bill } from "@/lib/types";

export interface BillHistoryEntry {
  bill: Bill;
  phase: 1 | 2;
  ts: number;
}

export interface UseToastUndoResult {
  toastMessage: string | null;
  undoSnapshot: Bill | null;
  undoSecondsLeft: number;
  billHistory: BillHistoryEntry[];
  showToast: (msg: string, snapshot?: Bill | null) => void;
  dismissToast: () => void;
  pushBillHistory: (
    snapshot?: Bill | null,
    phase?: 1 | 2,
    coalesceBurst?: boolean
  ) => void;
  clearHistory: () => void;
  canUndoForBill: (activeBill: Bill | null) => boolean;
  popUndoEntry: (activeBill: Bill | null) => BillHistoryEntry | null;
}

const MAX_HISTORY_ENTRIES = 15;
const BURST_COALESCE_MS = 600;
const AUTO_DISMISS_MS = 3800;
const UNDO_COUNTDOWN_SECONDS = 10;

/**
 * Manages the floating toast banner, 10-second undo countdown, and 15-entry
 * burst-coalescing bill undo stack with clean unmount timer teardown.
 */
export function useToastUndo(): UseToastUndoResult {
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [undoSnapshot, setUndoSnapshot] = useState<Bill | null>(null);
  const [undoSecondsLeft, setUndoSecondsLeft] = useState<number>(0);
  const [billHistory, setBillHistory] = useState<BillHistoryEntry[]>([]);
  const toastTimerRef = useRef<number | null>(null);

  const clearToastTimer = useCallback(() => {
    if (toastTimerRef.current !== null && typeof window !== "undefined") {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearToastTimer();
    };
  }, [clearToastTimer]);

  const showToast = useCallback(
    (msg: string, snapshot?: Bill | null) => {
      clearToastTimer();
      setToastMessage(msg);
      if (snapshot) {
        setUndoSnapshot(snapshot);
        setUndoSecondsLeft(UNDO_COUNTDOWN_SECONDS);
      } else {
        setUndoSnapshot(null);
        setUndoSecondsLeft(0);
        if (typeof window !== "undefined") {
          toastTimerRef.current = window.setTimeout(() => {
            toastTimerRef.current = null;
            setToastMessage(null);
          }, AUTO_DISMISS_MS);
        }
      }
    },
    [clearToastTimer]
  );

  const dismissToast = useCallback(() => {
    clearToastTimer();
    setToastMessage(null);
    setUndoSnapshot(null);
    setUndoSecondsLeft(0);
  }, [clearToastTimer]);

  useEffect(() => {
    if (undoSecondsLeft <= 0) {
      if (undoSnapshot) {
        setUndoSnapshot(null);
        setToastMessage(null);
      }
      return;
    }
    const timer = window.setTimeout(() => {
      setUndoSecondsLeft((s) => Math.max(0, s - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [undoSecondsLeft, undoSnapshot]);

  const pushBillHistory = useCallback(
    (snapshot?: Bill | null, phase: 1 | 2 = 1, coalesceBurst = false) => {
      if (!snapshot) return;
      const now = Date.now();
      setBillHistory((prev) => {
        const last = prev[prev.length - 1];
        if (
          last &&
          last.bill.id === snapshot.id &&
          last.phase === phase &&
          last.bill.grandTotal === snapshot.grandTotal &&
          last.bill.items.length === snapshot.items.length &&
          last.bill.gstEnabled === snapshot.gstEnabled &&
          last.bill.advancePct === snapshot.advancePct &&
          last.bill.docType === snapshot.docType &&
          last.bill.customerName === snapshot.customerName
        ) {
          return prev;
        }
        if (
          coalesceBurst &&
          last &&
          last.bill.id === snapshot.id &&
          last.phase === phase &&
          now - last.ts < BURST_COALESCE_MS
        ) {
          // Keep the initial pre-burst snapshot so 1 Undo reverts the whole field edit
          return prev;
        }
        return [
          ...prev.slice(-(MAX_HISTORY_ENTRIES - 1)),
          { bill: snapshot, phase, ts: now },
        ];
      });
    },
    []
  );

  const clearHistory = useCallback(() => {
    setBillHistory([]);
    setUndoSnapshot(null);
    setUndoSecondsLeft(0);
  }, []);

  const canUndoForBill = useCallback(
    (activeBill: Bill | null) =>
      Boolean(
        undoSnapshot ||
          (activeBill && billHistory.some((h) => h.bill.id === activeBill.id))
      ),
    [billHistory, undoSnapshot]
  );

  const popUndoEntry = useCallback(
    (activeBill: Bill | null): BillHistoryEntry | null => {
      const activeHistoryEntry =
        activeBill && billHistory.length > 0
          ? [...billHistory]
              .reverse()
              .find((h) => h.bill.id === activeBill.id) || null
          : null;

      const targetBill = activeHistoryEntry?.bill || undoSnapshot;
      if (!targetBill) return null;

      const targetPhase: 1 | 2 = activeHistoryEntry?.phase || 1;
      if (activeHistoryEntry) {
        setBillHistory((prev) => {
          const idx = prev.lastIndexOf(activeHistoryEntry);
          return idx >= 0
            ? [...prev.slice(0, idx), ...prev.slice(idx + 1)]
            : prev;
        });
      }
      setUndoSnapshot(null);
      setUndoSecondsLeft(0);

      return { bill: targetBill, phase: targetPhase, ts: Date.now() };
    },
    [billHistory, undoSnapshot]
  );

  return {
    toastMessage,
    undoSnapshot,
    undoSecondsLeft,
    billHistory,
    showToast,
    dismissToast,
    pushBillHistory,
    clearHistory,
    canUndoForBill,
    popUndoEntry,
  };
}
