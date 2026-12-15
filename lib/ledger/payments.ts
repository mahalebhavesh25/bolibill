import type { DatabaseSync } from "node:sqlite";
import { getDb } from "../db";
import {
  calculateBillTotals,
  formatINRFromPaise,
  verifyBillIntegrity,
} from "../integrity";
import type { LedgerBillRow, PaymentRecord } from "../types";
import { logPilotEvent } from "./analytics";
import { LedgerConflictError } from "./errors";
import {
  deriveLedgerStatus,
  makeEntityId,
  queryBillRowById,
  withImmediateTransaction,
} from "./tx";

export function listPaymentsForBill(
  billId: string,
  db: DatabaseSync = getDb()
): PaymentRecord[] {
  const rows = db
    .prepare("SELECT * FROM payments WHERE bill_id = ? ORDER BY paid_at DESC")
    .all(billId);
  return rows.map((r) => ({
    id: String(r.id),
    billId: String(r.bill_id),
    amountPaise: Number(r.amount_paise || 0),
    mode: String(r.mode || "UPI"),
    reference: r.reference ? String(r.reference) : null,
    simulated: Number(r.simulated || 0) === 1,
    paidAt: String(r.paid_at),
  }));
}

export function recordPaymentForBill(
  billId: string,
  input: {
    amountPaise: number;
    mode?: string;
    reference?: string | null;
    simulated?: boolean;
  },
  db: DatabaseSync = getDb()
): {
  bill: LedgerBillRow;
  payment: PaymentRecord;
  duplicate: boolean;
  idempotent: boolean;
} | null {
  return withImmediateTransaction(db, () => {
    const existing = queryBillRowById(billId, db);
    if (!existing) return null;

    if (
      existing.status === "SUPERSEDED" ||
      existing.status === "VOIDED" ||
      existing.status === "INTEGRITY_FAILED"
    ) {
      throw new LedgerConflictError(
        "BILL_STATE_CONFLICT",
        `Payments are blocked on ${existing.status} bills.`,
        { status: existing.status, supersededByBillId: existing.supersededByBillId }
      );
    }

    const integrity = verifyBillIntegrity({
      billId: existing.id,
      version: existing.version,
      customerName: existing.customerName,
      items: existing.items,
      grandTotalPaise: existing.grandTotalPaise,
      createdAt: existing.createdAt,
      sha256Hash: existing.sha256Hash,
      hashVersion: existing.hashVersion,
    });
    if (!integrity.valid) {
      throw new LedgerConflictError(
        "INTEGRITY_FAILED",
        "Bill SHA-256 integrity verification failed; payment rejected."
      );
    }

    const amountPaise = Math.max(0, Math.round(input.amountPaise));
    if (amountPaise <= 0) {
      throw new Error("Payment amount must be positive.");
    }

    const cleanRef = input.reference?.trim() || null;
    if (cleanRef) {
      const existingByRef = db
        .prepare("SELECT * FROM payments WHERE reference = ? LIMIT 1")
        .get(cleanRef);
      if (existingByRef) {
        if (String(existingByRef.bill_id) !== billId) {
          throw new LedgerConflictError(
            "PAYMENT_REFERENCE_CONFLICT",
            `Payment reference ${cleanRef} is already claimed by another bill.`
          );
        }
        return {
          bill: existing,
          payment: {
            id: String(existingByRef.id),
            billId,
            amountPaise: Number(existingByRef.amount_paise),
            mode: String(existingByRef.mode),
            reference: existingByRef.reference
              ? String(existingByRef.reference)
              : null,
            simulated: Number(existingByRef.simulated || 0) === 1,
            paidAt: String(existingByRef.paid_at),
          },
          duplicate: true,
          idempotent: true,
        };
      }
    }

    // Overpayment guard inside BEGIN IMMEDIATE lock
    if (existing.paidPaise + amountPaise > existing.grandTotalPaise) {
      throw new LedgerConflictError(
        "OVERPAYMENT_REJECTED",
        `Payment of ${formatINRFromPaise(amountPaise)} exceeds remaining balance ${formatINRFromPaise(existing.balanceDuePaise)}.`,
        { balanceDuePaise: existing.balanceDuePaise }
      );
    }

    const payId = makeEntityId("pay");
    const paidAt = new Date().toISOString();
    const payMode = (input.mode || "UPI").trim() || "UPI";

    db.prepare(
      `INSERT INTO payments (id, bill_id, amount_paise, mode, reference, simulated, paid_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      payId,
      billId,
      amountPaise,
      payMode,
      cleanRef,
      input.simulated ? 1 : 0,
      paidAt
    );

    const sumRow = db
      .prepare(
        "SELECT COALESCE(SUM(amount_paise), 0) AS total_paid FROM payments WHERE bill_id = ?"
      )
      .get<{ total_paid?: number }>(billId);
    const totalPaidPaise = Math.max(
      existing.paidPaise + amountPaise,
      Number(sumRow?.total_paid || 0)
    );

    const totals = calculateBillTotals(existing.items, {
      gstEnabled: existing.gstEnabled,
      advancePercent: existing.advancePct,
      paidPaise: totalPaidPaise,
    });

    const status = deriveLedgerStatus(
      totals.grandTotalPaise,
      totals.paidPaise,
      totals.balanceDuePaise,
      { approvedAt: existing.approvedAt, disputedAt: existing.disputedAt }
    );

    db.prepare(
      `UPDATE bills
       SET paid_paise = ?, balance_due_paise = ?, status = ?
       WHERE id = ?`
    ).run(totals.paidPaise, totals.balanceDuePaise, status, billId);

    logPilotEvent(
      {
        eventType: "payment_received",
        language: existing.customerLang,
        billId,
        customerId: existing.customerId,
        simulated: Boolean(input.simulated),
      },
      db
    );

    const updatedBill = queryBillRowById(billId, db)!;
    return {
      bill: updatedBill,
      payment: {
        id: payId,
        billId,
        amountPaise,
        mode: payMode,
        reference: cleanRef,
        simulated: Boolean(input.simulated),
        paidAt,
      },
      duplicate: false,
      idempotent: false,
    };
  });
}
