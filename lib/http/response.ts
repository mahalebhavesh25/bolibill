import { NextResponse } from "next/server";
import { getConfiguredApiKey } from "@/lib/env";
import { LedgerConflictError, LedgerNotFoundError } from "@/lib/ledgerService";
import { HttpValidationError } from "./validation";

export function resolveAiMode(): "cloud" | "local-zero-key" {
  return getConfiguredApiKey("GEMINI_API_KEY") ||
    getConfiguredApiKey("SARVAM_API_KEY")
    ? "cloud"
    : "local-zero-key";
}

export function apiOk<T extends object>(
  data: T,
  status = 200,
  headers?: HeadersInit
): NextResponse {
  return NextResponse.json({ ok: true, ...data }, { status, headers });
}

export function apiError(
  status: number,
  error: string,
  code: string,
  extra?: Record<string, unknown>,
  headers?: HeadersInit
): NextResponse {
  return NextResponse.json(
    {
      ok: false,
      error,
      code,
      ...(extra || {}),
    },
    { status, headers }
  );
}

/**
 * Maps typed validation, ledger conflict (409), and not-found (404) errors to
 * consistent `{ ok: false, error, code }` JSON envelopes without leaking raw
 * internal stack traces or database details on unexpected 500 errors.
 */
export function handleRouteError(
  err: unknown,
  fallbackMessage = "Internal server error."
): NextResponse {
  if (err instanceof HttpValidationError) {
    return apiError(
      err.statusCode,
      err.message,
      err.code,
      err.issues?.length ? { issues: err.issues } : undefined
    );
  }

  if (err instanceof LedgerConflictError) {
    return apiError(err.statusCode, err.message, err.code, err.meta);
  }

  if (err instanceof LedgerNotFoundError) {
    return apiError(err.statusCode, err.message, err.code, err.meta);
  }

  if (process.env.NODE_ENV !== "test") {
    const label = err instanceof Error ? err.name : "UnknownError";
    console.error(`[BoliBill API Error] ${label}`);
  }

  return apiError(500, fallbackMessage, "INTERNAL_ERROR");
}
