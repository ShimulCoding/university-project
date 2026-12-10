import { AsyncLocalStorage } from "node:async_hooks";
import type { RequestHandler } from "express";
import { beginTrackedWork } from "./request-work";

export type QuotaGenerationLease = { key: string; token: string; refunded: boolean };

export interface QuotaRequestContext {
  readonly leases: Map<string, QuotaGenerationLease>;
  // Call synchronously before starting a refund; settle in finally. Reserving
  // request work here would be too late after finish or shutdown admission.
  beginRefund(): () => void;
}

export const quotaRequestContext = new AsyncLocalStorage<QuotaRequestContext>();

export function getQuotaRequestContext(): QuotaRequestContext | undefined {
  return quotaRequestContext.getStore();
}

export function requireQuotaRequestContext(): QuotaRequestContext {
  const context = getQuotaRequestContext();
  if (!context) throw new Error("Quota request context is unavailable.");
  return context;
}

// express-rate-limit 8.7.1 returns its middleware promise, but does not await
// its finish-triggered successful-request refund. Keep a pre-reserved lease
// through that detached chain, including when finish precedes increment reply.
export function withQuotaRequestWork(limiter: RequestHandler): RequestHandler {
  return async (request, response, next) => {
    const release = beginTrackedWork(response);
    if (!release) return;

    let limiterSettled = false;
    let terminal = false;
    let boundaryScheduled = false;
    let boundaryPassed = false;
    let pendingRefunds = 0;
    let released = false;

    const maybeRelease = () => {
      if (released || !limiterSettled || !terminal || !boundaryPassed || pendingRefunds !== 0) return;
      released = true;
      response.off("finish", observedTerminal);
      response.off("close", observedTerminal);
      context.leases.clear();
      release();
    };
    const scheduleBoundary = () => {
      if (!limiterSettled || !terminal || boundaryScheduled) return;
      boundaryScheduled = true;
      // ERL's default synchronous success predicate has one await continuation
      // before decrement. Both promise reactions run before this immediate.
      // Review this ordering if its version or success predicate changes.
      setImmediate(() => { boundaryPassed = true; maybeRelease(); });
    };
    const observedTerminal = () => { terminal = true; scheduleBoundary(); };
    const context: QuotaRequestContext = {
      leases: new Map(),
      beginRefund() {
        if (released) throw new Error("Quota request context has closed.");
        pendingRefunds++;
        let settled = false;
        return () => {
          if (settled) return;
          settled = true;
          pendingRefunds--;
          maybeRelease();
        };
      },
    };

    response.once("finish", observedTerminal);
    response.once("close", observedTerminal);
    await quotaRequestContext.run(context, async () => {
      try { await limiter(request, response, next); }
      finally { limiterSettled = true; scheduleBoundary(); maybeRelease(); }
    });
  };
}
