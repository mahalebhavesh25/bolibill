"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";

/**
 * Generates a scannable UPI QR data URL in the browser with cancellation
 * so stale async generations never overwrite newer links or set state after unmount.
 */
export function useUpiQr(
  upiLink: string | null | undefined,
  width = 200
): { qrDataUrl: string | null; isGenerating: boolean } {
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);

  useEffect(() => {
    const cleanLink = upiLink?.trim() || "";
    if (!cleanLink || typeof window === "undefined") {
      setQrDataUrl(null);
      setIsGenerating(false);
      return;
    }

    let cancelled = false;
    setIsGenerating(true);

    QRCode.toDataURL(cleanLink, {
      width,
      margin: 1,
      errorCorrectionLevel: "M",
    })
      .then((url) => {
        if (!cancelled) {
          setQrDataUrl(url);
          setIsGenerating(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setQrDataUrl(null);
          setIsGenerating(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [upiLink, width]);

  return { qrDataUrl, isGenerating };
}
