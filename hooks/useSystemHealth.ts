"use client";

import { useEffect, useState } from "react";
import {
  DEFAULT_DEMO_VIDEO_URL,
  normalizeDemoVideoUrl,
} from "@/lib/publicConfig";

export type VoiceEngineMode = "local-zero-key" | "sarvam-cloud";
export type EngineMode =
  | "local-zero-key"
  | "gemini-cloud"
  | "sarvam-cloud"
  | "sarvam-gemini-cloud";

export interface SystemHealthState {
  voiceEngine: VoiceEngineMode;
  engineMode: EngineMode;
  engineLabel: string;
  demoVideoUrl: string;
  loaded: boolean;
}

const DEFAULT_ENGINE_LABEL = "Local Voice · Zero-Key";

function resolveFallbackDemoUrl(initialDemoVideoUrl?: string): string {
  return (
    normalizeDemoVideoUrl(initialDemoVideoUrl) ||
    normalizeDemoVideoUrl(process.env.NEXT_PUBLIC_DEMO_VIDEO_URL) ||
    DEFAULT_DEMO_VIDEO_URL
  );
}

/**
 * Single source of truth for `/api/health` capabilities (`voiceEngine`, `engineMode`,
 * `engineLabel`, and `demoVideoUrl`). Treats both `"sarvam-cloud"` and
 * `"sarvam-gemini-cloud"` as Sarvam cloud voice engines and aborts cleanly on unmount.
 */
export function useSystemHealth(
  initialDemoVideoUrl?: string
): SystemHealthState {
  const fallbackDemoUrl = resolveFallbackDemoUrl(initialDemoVideoUrl);

  const [state, setState] = useState<SystemHealthState>({
    voiceEngine: "local-zero-key",
    engineMode: "local-zero-key",
    engineLabel: DEFAULT_ENGINE_LABEL,
    demoVideoUrl: fallbackDemoUrl,
    loaded: false,
  });

  useEffect(() => {
    const controller = new AbortController();

    fetch("/api/health", { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            engine?: string;
            voiceEngine?: string;
            label?: string;
            demoVideoUrl?: string;
          } | null
        ) => {
          if (controller.signal.aborted) return;

          if (!data) {
            setState({
              voiceEngine: "local-zero-key",
              engineMode: "local-zero-key",
              engineLabel: DEFAULT_ENGINE_LABEL,
              demoVideoUrl: fallbackDemoUrl,
              loaded: true,
            });
            return;
          }

          const isSarvamCloud =
            data.voiceEngine === "sarvam-cloud" ||
            data.engine === "sarvam-cloud" ||
            data.engine === "sarvam-gemini-cloud";

          const voiceEngine: VoiceEngineMode = isSarvamCloud
            ? "sarvam-cloud"
            : "local-zero-key";

          const engineMode: EngineMode =
            data.engine === "sarvam-gemini-cloud" ||
            data.engine === "sarvam-cloud" ||
            data.engine === "gemini-cloud"
              ? data.engine
              : "local-zero-key";

          const engineLabel = data.label?.trim() || DEFAULT_ENGINE_LABEL;
          const demoVideoUrl =
            normalizeDemoVideoUrl(data.demoVideoUrl) || fallbackDemoUrl;

          setState({
            voiceEngine,
            engineMode,
            engineLabel,
            demoVideoUrl,
            loaded: true,
          });
        }
      )
      .catch(() => {
        if (controller.signal.aborted) return;
        setState({
          voiceEngine: "local-zero-key",
          engineMode: "local-zero-key",
          engineLabel: DEFAULT_ENGINE_LABEL,
          demoVideoUrl: fallbackDemoUrl,
          loaded: true,
        });
      });

    return () => {
      controller.abort();
    };
  }, [fallbackDemoUrl]);

  return state;
}
