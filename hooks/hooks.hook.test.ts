import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseVoiceBill } from "@/lib/voiceParser";
import { useSystemHealth } from "./useSystemHealth";
import { type BillHistoryEntry, useToastUndo } from "./useToastUndo";

describe("Frontend Hooks (useSystemHealth & useToastUndo)", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe("useSystemHealth", () => {
    it("treats both sarvam-cloud and sarvam-gemini-cloud as Sarvam cloud voice engines", async () => {
      const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            engine: "sarvam-gemini-cloud",
            voiceEngine: "sarvam-cloud",
            label: "AI Voice · Sarvam + Gemini",
            demoVideoUrl: "https://youtu.be/customDemo1",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

      const { result } = renderHook(() => useSystemHealth());
      expect(result.current.loaded).toBe(false);

      await waitFor(() => expect(result.current.loaded).toBe(true));
      expect(result.current.voiceEngine).toBe("sarvam-cloud");
      expect(result.current.engineMode).toBe("sarvam-gemini-cloud");
      expect(result.current.engineLabel).toBe("AI Voice · Sarvam + Gemini");
      expect(result.current.demoVideoUrl).toBe("https://youtu.be/customDemo1");

      // Also recognizes engine === "sarvam-cloud" even without voiceEngine field
      fetchMock.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            engine: "sarvam-cloud",
            label: "Sarvam AI Cloud",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );
      const second = renderHook(() => useSystemHealth("https://youtu.be/initDemo2"));
      await waitFor(() => expect(second.result.current.loaded).toBe(true));
      expect(second.result.current.voiceEngine).toBe("sarvam-cloud");
      expect(second.result.current.demoVideoUrl).toBe("https://youtu.be/initDemo2");
    });

    it("falls back safely on fetch error and aborts in-flight request on unmount", async () => {
      vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("offline"));
      const { result } = renderHook(() => useSystemHealth());
      await waitFor(() => expect(result.current.loaded).toBe(true));
      expect(result.current.voiceEngine).toBe("local-zero-key");
      expect(result.current.engineMode).toBe("local-zero-key");

      // Unmount aborts pending fetch via AbortController
      let capturedSignal: AbortSignal | undefined;
      vi.spyOn(globalThis, "fetch").mockImplementationOnce((_url, init) => {
        capturedSignal = init?.signal ?? undefined;
        return new Promise<Response>(() => {});
      });

      const pending = renderHook(() => useSystemHealth());
      expect(capturedSignal).toBeDefined();
      expect(capturedSignal?.aborted).toBe(false);
      pending.unmount();
      expect(capturedSignal?.aborted).toBe(true);
    });
  });

  describe("useToastUndo", () => {
    it("auto-dismisses regular toasts, counts down undo toasts, and cleans timers on unmount", () => {
      vi.useFakeTimers();
      const sampleBill = parseVoiceBill(
        "Ramesh ji ka bill: Royale 2 bucket 3200 each"
      ).bill;

      const { result, unmount } = renderHook(() => useToastUndo());

      // Simple toast auto-dismisses after 3800ms
      act(() => {
        result.current.showToast("Saved!");
      });
      expect(result.current.toastMessage).toBe("Saved!");
      expect(result.current.undoSnapshot).toBeNull();

      act(() => {
        vi.advanceTimersByTime(3800);
      });
      expect(result.current.toastMessage).toBeNull();

      // Undo toast starts at 10s and clears when countdown hits 0
      act(() => {
        result.current.showToast("Updated rate", sampleBill);
      });
      expect(result.current.undoSecondsLeft).toBe(10);
      expect(result.current.undoSnapshot?.id).toBe(sampleBill.id);

      for (let i = 0; i < 10; i += 1) {
        act(() => {
          vi.advanceTimersByTime(1000);
        });
      }
      expect(result.current.undoSecondsLeft).toBe(0);
      expect(result.current.undoSnapshot).toBeNull();
      expect(result.current.toastMessage).toBeNull();

      // Start another toast and unmount cleanly without pending timer leaks
      act(() => {
        result.current.showToast("Cleanup test");
      });
      unmount();
      expect(() => vi.advanceTimersByTime(5000)).not.toThrow();
    });

    it("coalesces burst edits within 600ms, caps history at 15, and pops undo entries per bill", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-12-15T10:00:00.000Z"));

      const base = parseVoiceBill("Suresh ka bill: Royale 2 bucket 3200 each").bill;
      const { result } = renderHook(() => useToastUndo());

      // Push initial snapshot + rapid burst within 600ms -> keeps pre-burst snapshot
      act(() => {
        result.current.pushBillHistory({ ...base, grandTotal: 6400 }, 1, true);
      });
      act(() => {
        vi.advanceTimersByTime(200);
        result.current.pushBillHistory({ ...base, grandTotal: 7000 }, 1, true);
      });
      expect(result.current.billHistory).toHaveLength(1);
      expect(result.current.billHistory[0]?.bill.grandTotal).toBe(6400);

      // After >600ms, next distinct edit pushes a second snapshot
      act(() => {
        vi.advanceTimersByTime(700);
        result.current.pushBillHistory({ ...base, grandTotal: 8000 }, 1, true);
      });
      expect(result.current.billHistory).toHaveLength(2);
      expect(result.current.canUndoForBill(base)).toBe(true);

      // Pop returns latest entry for active bill
      const poppedRef: { value: BillHistoryEntry | null } = { value: null };
      act(() => {
        poppedRef.value = result.current.popUndoEntry(base);
      });
      expect(poppedRef.value?.bill.grandTotal).toBe(8000);
      expect(result.current.billHistory).toHaveLength(1);

      // Pushing >15 entries caps stack at 15
      for (let i = 1; i <= 20; i += 1) {
        act(() => {
          vi.advanceTimersByTime(1000);
          result.current.pushBillHistory({ ...base, grandTotal: 1000 * i }, 1, false);
        });
      }
      expect(result.current.billHistory).toHaveLength(15);

      act(() => {
        result.current.clearHistory();
      });
      expect(result.current.billHistory).toHaveLength(0);
      expect(result.current.canUndoForBill(base)).toBe(false);
    });
  });
});
