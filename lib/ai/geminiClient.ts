import { getConfiguredApiKey } from "../env";

export const GEMINI_PRIMARY_MODEL = "gemini-3.5-flash-lite";
export const GEMINI_FALLBACK_MODEL = "gemini-3.1-flash-lite";
export const GEMINI_DEFAULT_MODELS: readonly string[] = [
  GEMINI_PRIMARY_MODEL,
  GEMINI_FALLBACK_MODEL,
];
export const GEMINI_DEFAULT_TIMEOUT_MS = 8000;

export interface GeminiJsonRequest<T = unknown> {
  apiKey?: string;
  userPrompt: string;
  systemPrompt?: string;
  models?: readonly string[];
  temperature?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  validate?: (parsed: unknown) => parsed is T;
}

export type GeminiJsonResult<T> =
  | {
      ok: true;
      status: number;
      model: string;
      data: T;
    }
  | {
      ok: false;
      status: number;
      model?: string;
      error: string;
    };

interface GeminiApiResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
  }>;
}

export function cleanGeminiJsonText(rawText: string): string {
  return rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
}

function buildAbortSignal(timeoutMs: number, externalSignal?: AbortSignal): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!externalSignal) return timeoutSignal;
  if (typeof AbortSignal.any === "function") {
    return AbortSignal.any([externalSignal, timeoutSignal]);
  }
  const controller = new AbortController();
  const abortFrom = (sig: AbortSignal): void => {
    if (!controller.signal.aborted) {
      controller.abort(sig.reason);
    }
  };
  if (externalSignal.aborted) {
    abortFrom(externalSignal);
  } else {
    externalSignal.addEventListener("abort", () => abortFrom(externalSignal), { once: true });
    timeoutSignal.addEventListener("abort", () => abortFrom(timeoutSignal), { once: true });
  }
  return controller.signal;
}

/**
 * Unified Gemini JSON REST client with lazy API key lookup, timeout/abort guard,
 * and automatic `gemini-3.5-flash-lite` -> `gemini-3.1-flash-lite` model fallback.
 * Never throws on missing keys or upstream failures.
 */
export async function generateGeminiJson<T = unknown>(
  request: GeminiJsonRequest<T>
): Promise<GeminiJsonResult<T>> {
  const apiKey = request.apiKey ?? getConfiguredApiKey("GEMINI_API_KEY");
  if (!apiKey) {
    return { ok: false, status: 0, error: "GEMINI_API_KEY is not configured." };
  }

  const models =
    request.models && request.models.length > 0
      ? request.models
      : GEMINI_DEFAULT_MODELS;
  const timeoutMs =
    typeof request.timeoutMs === "number" && request.timeoutMs > 0
      ? request.timeoutMs
      : GEMINI_DEFAULT_TIMEOUT_MS;
  const temperature =
    typeof request.temperature === "number" && Number.isFinite(request.temperature)
      ? request.temperature
      : 0.1;

  let lastStatus = 500;
  let lastModel: string | undefined;
  let lastError = "Gemini request failed.";

  for (const model of models) {
    if (request.signal?.aborted) {
      return { ok: false, status: 499, model: lastModel, error: "Request aborted." };
    }
    lastModel = model;
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

    const body: Record<string, unknown> = {
      contents: [
        {
          role: "user",
          parts: [{ text: request.userPrompt }],
        },
      ],
      generationConfig: {
        responseMimeType: "application/json",
        temperature,
      },
    };
    if (request.systemPrompt) {
      body.systemInstruction = {
        parts: [{ text: request.systemPrompt }],
      };
    }

    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify(body),
        signal: buildAbortSignal(timeoutMs, request.signal),
      });

      if (!res.ok) {
        lastStatus = res.status;
        lastError = `Gemini HTTP ${res.status}`;
        if (res.status === 401 || res.status === 403) {
          return { ok: false, status: res.status, model, error: lastError };
        }
        continue;
      }

      const json = (await res.json()) as GeminiApiResponse;
      const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawText) {
        lastStatus = 502;
        lastError = "Empty Gemini response payload.";
        continue;
      }

      const parsed = JSON.parse(cleanGeminiJsonText(rawText)) as unknown;
      if (request.validate && !request.validate(parsed)) {
        lastStatus = 502;
        lastError = "Gemini response failed schema validation.";
        continue;
      }

      return {
        ok: true,
        status: 200,
        model,
        data: parsed as T,
      };
    } catch (err) {
      lastStatus = request.signal?.aborted ? 499 : 504;
      lastError = err instanceof Error ? err.message : "Gemini fetch error.";
      if (request.signal?.aborted) {
        return { ok: false, status: 499, model, error: "Request aborted." };
      }
      continue;
    }
  }

  return {
    ok: false,
    status: lastStatus,
    model: lastModel,
    error: lastError,
  };
}
