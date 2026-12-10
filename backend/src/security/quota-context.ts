import type { RequestHandler, Response } from "express";
import type { Store } from "express-rate-limit";
import { QuotaUnavailable, type QuotaPolicy } from "./quota-adapter";
import { logInternalFailure } from "../utils/security-logging";

// ERL validation errors can include raw IP/header values. Keep its validators
// active while replacing only the logger's output with fixed event names.
export const quotaPolicyLogger = Object.freeze({
  error: () => logInternalFailure("quota.policy.failure"),
  warn: () => logInternalFailure("quota.policy.warning"),
});

export type QuotaStoreFactory = (policy: QuotaPolicy, windowMs: number, refundable?: boolean) => Store;
export interface QuotaRuntime {
  readonly mode: "memory" | "valkey";
  readonly isReady: boolean;
  readonly middleware: Readonly<Record<QuotaPolicy, RequestHandler>>;
  start(): Promise<void>;
  close(): Promise<void>;
  destroy(): void;
}

// Router imports stay stable; every response resolves only its own app's quota
// runtime. A second createApp cannot replace another app's store or policy.
const responseQuota = new WeakMap<Response, QuotaRuntime>();

export function bindQuotaRuntime(runtime: QuotaRuntime): RequestHandler {
  return (_request, response, next) => {
    responseQuota.set(response, runtime);
    next();
  };
}

export function delegateQuota(policy: QuotaPolicy): RequestHandler {
  return (request, response, next) => {
    const runtime = responseQuota.get(response);
    // The real middleware evaluates its existing route/read skips first. Store
    // increment denies unavailable state for every action that consumes quota.
    if (!runtime) return next(new QuotaUnavailable("missing-runtime"));
    return runtime.middleware[policy](request, response, next);
  };
}

export const quotaErrorHandler: import("express").ErrorRequestHandler = (error: unknown, _request, response, next) => {
  if (!(error instanceof QuotaUnavailable)) return next(error);
  if (response.headersSent) return next(error);
  response.setHeader("Cache-Control", "private, no-store");
  response.setHeader("Retry-After", "1");
  response.status(503).json({ message: "Request protection is temporarily unavailable. Please retry shortly." });
};
