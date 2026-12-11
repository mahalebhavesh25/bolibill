import { describe, it, expect } from "vitest";
import {
  extensionFromMimeType,
  isMobileBrowser,
  selectPreferredAudioMime,
} from "./useVoiceCapture";
import {
  clientBillToLedgerRow,
  ledgerRowToClientBill,
} from "./clientMappers";
import { parseVoiceBill, recalculateBill } from "./voiceParser";

describe("useVoiceCapture audio helpers & clientMappers", () => {
  it("selects preferred audio MIME types across Chrome/Android and iOS Safari", () => {
    const chrome = selectPreferredAudioMime(
      (mime) => mime === "audio/webm;codecs=opus" || mime === "audio/webm"
    );
    expect(chrome).toEqual({
      mimeType: "audio/webm;codecs=opus",
      extension: "webm",
    });

    const iosSafari = selectPreferredAudioMime((mime) => mime === "audio/mp4");
    expect(iosSafari).toEqual({
      mimeType: "audio/mp4",
      extension: "m4a",
    });

    const aacOnly = selectPreferredAudioMime((mime) => mime === "audio/aac");
    expect(aacOnly).toEqual({
      mimeType: "audio/aac",
      extension: "aac",
    });

    const fallback = selectPreferredAudioMime(() => false);
    expect(fallback).toEqual({ mimeType: "", extension: "webm" });
  });

  it("maps MIME types to expected upload extensions and detects mobile UAs", () => {
    expect(extensionFromMimeType("audio/mp4;codecs=mp4a.40.2")).toBe("m4a");
    expect(extensionFromMimeType("audio/aac")).toBe("aac");
    expect(extensionFromMimeType("audio/ogg;codecs=opus")).toBe("ogg");
    expect(extensionFromMimeType("audio/webm")).toBe("webm");

    expect(
      isMobileBrowser(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148"
      )
    ).toBe(true);
    expect(
      isMobileBrowser("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0")
    ).toBe(false);
  });

  it("round-trips Bill <-> LedgerBillRow with exact integer-paise math", () => {
    const { bill } = parseVoiceBill(
      "Ramesh ji ka invoice banao: Royale 2 bucket 3200 each, 50% advance"
    );
    const withGst = recalculateBill({ ...bill, gstEnabled: true });
    const tagged = {
      ...withGst,
      sha256Hash: "0123456789abcdef0123456789abcdef",
      shortSeal: "0123456789AB",
      paidPaise: 100000,
    };

    const row = clientBillToLedgerRow(tagged);
    expect(row.grandTotalPaise).toBe(755200);
    expect(row.paidPaise).toBe(100000);
    expect(row.balanceDuePaise).toBe(655200);
    expect(row.status).toBe("PARTIAL");

    const back = ledgerRowToClientBill(row);
    expect(back.grandTotalPaise).toBe(755200);
    expect(back.paidPaise).toBe(100000);
    expect(back.balanceDuePaise).toBe(655200);
    expect(back.status).toBe("Partial");
    expect(back.shortSeal).toBe("0123456789AB");
  });
});
