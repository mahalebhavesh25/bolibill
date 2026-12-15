import React, { useState } from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PROFILE } from "@/lib/storage";
import type { Bill } from "@/lib/types";
import { parseVoiceBill, recalculateBill } from "@/lib/voiceParser";
import VerificationCard, { type VerificationCardProps } from "./VerificationCard";

vi.mock("qrcode", () => ({
  default: {
    toDataURL: vi.fn(() => Promise.resolve("data:image/png;base64,MOCK_QR")),
  },
}));

function ControlledVerificationCard(
  props: Omit<VerificationCardProps, "bill" | "onUpdateBill"> & {
    initialBill: Bill;
    onBillUpdated?: (b: Bill) => void;
  }
) {
  const { initialBill, onBillUpdated, ...rest } = props;
  const [bill, setBill] = useState<Bill>(initialBill);
  return (
    <VerificationCard
      {...rest}
      bill={bill}
      onUpdateBill={(next) => {
        setBill(next);
        onBillUpdated?.(next);
      }}
    />
  );
}

describe("VerificationCard Component (components/bill/VerificationCard.tsx)", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("computes deterministic line math, 18% GST toggle, and advance % accurately", () => {
    const baseBill = parseVoiceBill(
      "Ramesh ji ke painting ka estimate banao: Asian Paints Royale 5 bucket 3200 each, labour 14000"
    ).bill;
    const onBillUpdated = vi.fn();

    render(
      <ControlledVerificationCard
        initialBill={baseBill}
        profile={DEFAULT_PROFILE}
        ownerLang="en"
        appliedCorrections={[]}
        onApplyVoiceFix={vi.fn()}
        onNewBill={vi.fn()}
        onBillUpdated={onBillUpdated}
      />
    );

    // Base total: 5*3200 (16,000) + 14,000 = 30,000
    expect(screen.getAllByText("₹30,000").length).toBeGreaterThanOrEqual(1);

    // Toggle 18% GST -> GST = 5,400, Grand Total = 35,400
    const gstCheckbox = screen.getByRole("checkbox");
    fireEvent.click(gstCheckbox);
    expect(screen.getByText("₹5,400")).toBeInTheDocument();
    expect(screen.getByText("₹35,400")).toBeInTheDocument();

    // Select 50% advance -> Advance = 17,700, Balance = 17,700
    const advanceSelect = screen.getByLabelText(/advance/i);
    fireEvent.change(advanceSelect, { target: { value: "50" } });
    expect(screen.getAllByText("₹17,700").length).toBeGreaterThanOrEqual(2);

    const latestBill = onBillUpdated.mock.calls.at(-1)?.[0] as Bill;
    expect(latestBill.gstEnabled).toBe(true);
    expect(latestBill.grandTotalPaise).toBe(3540000);
    expect(latestBill.advancePaise).toBe(1770000);
  });

  it("displays Rate TBD lock badge, blocks Phase 2 when confirm returns null, and resolves inline rate cleanly", async () => {
    const tbdBill = recalculateBill({
      ...parseVoiceBill("Kiran ji ka estimate banao: Royale 2 bucket 3200 each").bill,
      items: [
        {
          id: "item_tbd_1",
          name: "Custom Marble Polish",
          qty: 2,
          unit: "sqft",
          rate: 0,
          subtotal: 0,
          needsReview: true,
          rateSource: "tbd",
          warning: "Rate TBD",
        },
      ],
    });

    const onConfirmBlocked = vi.fn().mockResolvedValue(null);
    const onTriggerUndoToast = vi.fn();

    render(
      <ControlledVerificationCard
        initialBill={tbdBill}
        profile={DEFAULT_PROFILE}
        ownerLang="en"
        appliedCorrections={[]}
        onApplyVoiceFix={vi.fn()}
        onConfirmAndPersist={onConfirmBlocked}
        onTriggerUndoToast={onTriggerUndoToast}
        onNewBill={vi.fn()}
      />
    );

    expect(screen.getByText(/needs rate/i)).toBeInTheDocument();
    expect(screen.getByText(/rate tbd/i)).toBeInTheDocument();

    // Confirming while TBD gate returns null stays on Step 1
    fireEvent.click(screen.getByRole("button", { name: /confirm/i }));
    await waitFor(() => expect(onConfirmBlocked).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("button", { name: /confirm/i })).toBeInTheDocument();

    // Open Add Rate sheet and resolve rate to ₹1,200 (2 * 1,200 = ₹2,400)
    fireEvent.click(screen.getByRole("button", { name: /add rate/i }));
    const rateInput = screen.getByRole("spinbutton");
    fireEvent.change(rateInput, { target: { value: "1200" } });
    fireEvent.submit(rateInput.closest("form")!);

    expect(screen.queryByText(/rate tbd/i)).not.toBeInTheDocument();
    expect(screen.getAllByText("₹2,400").length).toBeGreaterThanOrEqual(2);
    expect(onTriggerUndoToast).toHaveBeenCalledTimes(1);
  });

  it("renders highValueWarning alert banner strictly above ₹5,00,000 threshold", () => {
    const atThreshold = recalculateBill({
      ...parseVoiceBill("Builder ka bill: Steel 1 unit 500000").bill,
      items: [
        {
          id: "hv_1",
          name: "TMT Steel",
          qty: 1,
          unit: "ton",
          rate: 500000,
          subtotal: 500000,
          needsReview: false,
          rateSource: "spoken",
        },
      ],
    });

    const { rerender } = render(
      <VerificationCard
        bill={atThreshold}
        profile={DEFAULT_PROFILE}
        ownerLang="en"
        appliedCorrections={[]}
        onUpdateBill={vi.fn()}
        onApplyVoiceFix={vi.fn()}
        onNewBill={vi.fn()}
      />
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    const aboveThreshold = recalculateBill({
      ...atThreshold,
      items: [{ ...atThreshold.items[0]!, rate: 500001 }],
    });
    rerender(
      <VerificationCard
        bill={aboveThreshold}
        profile={DEFAULT_PROFILE}
        ownerLang="en"
        appliedCorrections={[]}
        onUpdateBill={vi.fn()}
        onApplyVoiceFix={vi.fn()}
        onNewBill={vi.fn()}
      />
    );
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });

  it("edits and deletes items strictly by item.id and enforces the 0-item deletion guard", () => {
    const twoItemBill = recalculateBill({
      ...parseVoiceBill("Suresh ka bill: Royale 2 bucket 3200 each").bill,
      items: [
        {
          id: "id_first",
          name: "Asian Paints Royale",
          qty: 2,
          unit: "bucket",
          rate: 3200,
          subtotal: 6400,
          needsReview: false,
          rateSource: "spoken",
        },
        {
          id: "id_second",
          name: "Birla Putty",
          qty: 1,
          unit: "bag",
          rate: 1000,
          subtotal: 1000,
          needsReview: false,
          rateSource: "spoken",
        },
      ],
    });

    render(
      <ControlledVerificationCard
        initialBill={twoItemBill}
        profile={DEFAULT_PROFILE}
        ownerLang="en"
        appliedCorrections={[]}
        onApplyVoiceFix={vi.fn()}
        onNewBill={vi.fn()}
      />
    );

    // Edit second item qty from 1 -> 3 (6400 + 3000 = 9400)
    fireEvent.click(screen.getByRole("button", { name: "Edit Birla Putty" }));
    const qtyInput = screen.getByLabelText(/^qty$/i);
    fireEvent.change(qtyInput, { target: { value: "3" } });
    expect(screen.getAllByText("₹9,400").length).toBeGreaterThanOrEqual(2);

    // Delete second item by item.id -> leaves only first item (₹6,400)
    fireEvent.click(screen.getByRole("button", { name: "Remove Birla Putty" }));
    expect(screen.queryByText("Birla Putty")).not.toBeInTheDocument();
    expect(screen.getAllByText("₹6,400").length).toBeGreaterThanOrEqual(2);

    // Last remaining item cannot be deleted (0-item guard disables delete button)
    fireEvent.click(screen.getByRole("button", { name: "Edit Asian Paints Royale" }));
    const disabledRemoveBtn = screen.getByRole("button", {
      name: "Cannot remove the only item in a bill",
    });
    expect(disabledRemoveBtn).toBeDisabled();
  });
});
