import { randomBytes } from "node:crypto";

import { env } from "../../../config/env";
import type { DbClient } from "../../../types/database";
import { hashValue } from "../../../utils/hash";
import { hashPassword } from "../../../utils/password";
import { authRepository } from "../repositories/auth.repository";

const hour = 60 * 60 * 1000;
/** Asked for on the sign-in page and sent by email. */
export const RESET_LINK_MS = hour;
/** Handed over by a System Admin: the person may only read it tomorrow. */
export const INVITATION_LINK_MS = 48 * hour;

export type PasswordLink = { link: string; expiresAt: Date };

/** Only the hash is stored, so the link can be shown or sent once and never read again. */
export async function createPasswordLink(userId: string, lifetimeMs: number, db: DbClient): Promise<PasswordLink> {
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + lifetimeMs);
  await authRepository.createPasswordResetToken({ userId, tokenHash: hashValue(token), expiresAt }, db);
  const link = new URL("/reset-password", env.corsOrigins[0]);
  // What follows the # stays in the browser: it never reaches a server or its logs.
  link.hash = new URLSearchParams({ token }).toString();
  return { link: link.toString(), expiresAt };
}

/** For a new account whose owner chooses the password with a link: nobody knows this one. */
export const unknownPasswordHash = () => hashPassword(randomBytes(32).toString("hex"));
