import type { Request } from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";

import { verifyRefreshToken } from "../utils/tokens";
import { authCookieNames } from "./auth";

/**
 * Strict rate limiter for sensitive auth endpoints (bootstrap-admin).
 * Limits each IP to 10 requests per 15 minutes to prevent brute-force attacks.
 */
export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { message: "Too many authentication attempts. Please try again later." },
});

/**
 * Student sign-up. Mobile operators put many phones behind one address, so a
 * registration rush needs more room than the strict limit above. The student
 * list, unique Student IDs and emails, and password hashing still apply.
 */
export const signUpRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { message: "Too many sign-ups from this network. Please try again in a few minutes." },
});

// Successful sign-ins must not exhaust the shared campus IP's failure budget.
export const loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { message: "Too many failed sign-in attempts. Please try again later." },
});

/**
 * Counts session refreshes per account when the token was really issued by this
 * server, so students sharing one network address cannot sign each other out.
 * Missing, expired or made-up tokens share the allowance of their address.
 */
export function sessionLimitKey(request: Request) {
  const token: unknown = request.cookies?.[authCookieNames.refreshToken];
  if (typeof token === "string") {
    try {
      const payload = verifyRefreshToken(token);
      if (payload.type === "refresh") return `account:${payload.sub}`;
    } catch {
      // Not one of ours: fall through to the address.
    }
  }
  return ipKeyGenerator(request.ip ?? "");
}

/** Session refresh and logout: 30 requests per 15 minutes. */
export const sessionRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  keyGenerator: sessionLimitKey,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { message: "Too many session requests. Please try again later." },
});

/** Forgotten passwords. A phone company puts many students behind one address, so
 * this is wider than one person needs; the mails are also limited per account. */
export const recoveryRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { message: "Too many attempts from this network. Please try again in a few minutes." },
});

/** Changing the own password or email: counted per account, because many phones share one address. */
export const ownAccountRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  keyGenerator: (request) => `account:${request.auth!.userId}`,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { message: "Too many changes. Please try again in a few minutes." },
});

// Identity/ticket failure budgets are enforced transactionally by the MFA
// service. This outer IP budget bounds invalid-ticket flooding without sharing
// a tiny code allowance across everyone on a campus network.
export const mfaRateLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 200, standardHeaders: "draft-7", legacyHeaders: false, message: { message: "Too many verification requests. Please try again later." } });
