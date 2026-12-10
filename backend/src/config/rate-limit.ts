import rateLimit from "express-rate-limit";
import { delegateQuota, quotaPolicyLogger, type QuotaStoreFactory } from "../security/quota-context";
import { withQuotaRequestWork } from "../utils/quota-request-work";

export function createAuthRateLimiters(store: QuotaStoreFactory) {
  const windowMs = 15 * 60 * 1000;
  const headers = { windowMs, standardHeaders: "draft-7" as const, legacyHeaders: false, logger: quotaPolicyLogger };
  // Preserve the default IP/proxy validators and IPv6 normalization. The store
  // receives that trusted key and HMACs it after middleware validation.
  return {
    auth: withQuotaRequestWork(rateLimit({
      ...headers, store: store("auth", windowMs), limit: 10,
      message: { message: "Too many authentication attempts. Please try again later." },
    })),
    // Successful sign-ins must not exhaust the shared campus IP failure budget.
    login: withQuotaRequestWork(rateLimit({
      ...headers, store: store("login", windowMs, true), limit: 10,
      skipSuccessfulRequests: true,
      message: { message: "Too many failed sign-in attempts. Please try again later." },
    })),
    session: withQuotaRequestWork(rateLimit({
      ...headers, store: store("session", windowMs), limit: 30,
      message: { message: "Too many session requests. Please try again later." },
    })),
    // PostgreSQL separately owns MFA ticket/identity budgets and consumption.
    mfa: withQuotaRequestWork(rateLimit({
      ...headers, store: store("mfa", windowMs), limit: 200,
      message: { message: "Too many verification requests. Please try again later." },
    })),
  };
}

// Keep quota construction independent of operational upload authorization.
export function createUploadRateLimiter(store: QuotaStoreFactory) {
  const windowMs = 15 * 60 * 1000;
  return withQuotaRequestWork(rateLimit({
    windowMs,
    store: store("upload", windowMs),
    limit: 30,
    keyGenerator: (request) => request.auth!.userId,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    logger: quotaPolicyLogger,
    message: { message: "Too many upload submissions. Please try again later." },
  }));
}

export const authRateLimiter = delegateQuota("auth");
export const loginRateLimiter = delegateQuota("login");
export const sessionRateLimiter = delegateQuota("session");
export const mfaRateLimiter = delegateQuota("mfa");
