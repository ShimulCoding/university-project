import rateLimit from "express-rate-limit";
import type { Request } from "express";
import { createWorkAdmission } from "./resource-admission";
import { delegateQuota, quotaPolicyLogger, type QuotaStoreFactory } from "../security/quota-context";
import { withQuotaRequestWork } from "../utils/quota-request-work";

// Factories permit isolated, short-window verification. Runtime allowances are
// fixed below, keyed by the authenticated identity rather than a claimed header.
export function createSensitiveActionLimits(windowMs = 15 * 60 * 1000, limits = { mutations: 240, documents: 120, reports: 5 }, store?: QuotaStoreFactory) {
  const shared = { windowMs, standardHeaders: "draft-7" as const, legacyHeaders: false, logger: quotaPolicyLogger,
    keyGenerator: (request: Request) => request.auth!.userId };
  return {
    mutation: withQuotaRequestWork(rateLimit({ ...shared, limit: limits.mutations, ...(store ? { store: store("mutation", windowMs) } : {}),
      skip: (request) => !["POST", "PATCH", "PUT", "DELETE"].includes(request.method) || request.baseUrl.toLowerCase() === "/api/auth",
      message: { message: "Too many account actions. Please retry after the indicated time." },
    })),
    documents: withQuotaRequestWork(rateLimit({ ...shared, limit: limits.documents, ...(store ? { store: store("documents", windowMs) } : {}), message: { message: "Too many protected file requests. Please retry after the indicated time." } })),
    reports: withQuotaRequestWork(rateLimit({ ...shared, limit: limits.reports, ...(store ? { store: store("reports", windowMs) } : {}), message: { message: "Report generation limit reached. Please retry after the indicated time." } })),
  };
}

export const sensitiveActionLimits = { mutation: delegateQuota("mutation"), documents: delegateQuota("documents"), reports: delegateQuota("reports") };
export const admitReport = createWorkAdmission(1, "Report generation is busy. Please retry shortly.");
