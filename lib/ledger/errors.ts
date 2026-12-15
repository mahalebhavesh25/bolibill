import type { LedgerConflictCode } from "../types";

export class LedgerConflictError extends Error {
  readonly statusCode = 409;
  readonly code: LedgerConflictCode;
  readonly meta?: Record<string, unknown>;

  constructor(
    code: LedgerConflictCode,
    message: string,
    meta?: Record<string, unknown>
  ) {
    super(message);
    this.name = "LedgerConflictError";
    this.code = code;
    this.meta = meta;
  }
}

export class LedgerNotFoundError extends Error {
  readonly statusCode = 404;
  readonly code = "NOT_FOUND" as const;
  readonly meta?: Record<string, unknown>;

  constructor(message: string, meta?: Record<string, unknown>) {
    super(message);
    this.name = "LedgerNotFoundError";
    this.meta = meta;
  }
}
