import { z } from "zod";

import { seedPassword } from "../utils/local-seed-policy";

export type FirstAdminInput = { fullName: string; email: string; password: string };

/**
 * Validates operator input for the one-time first System Admin. The name and
 * email come from the environment; the password arrives separately (stdin) so it
 * never sits in process arguments or container environment. Error messages are
 * fixed text and never echo the supplied values.
 */
export function firstAdminInput(env: NodeJS.ProcessEnv, password: string): FirstAdminInput {
  const fullName = z.string().trim().min(2).max(120).safeParse(env.FIRST_ADMIN_FULL_NAME ?? "");
  if (!fullName.success) throw new Error("FIRST_ADMIN_FULL_NAME must be 2-120 characters.");
  const email = z.string().trim().toLowerCase().email().max(255).safeParse(env.FIRST_ADMIN_EMAIL ?? "");
  if (!email.success) throw new Error("FIRST_ADMIN_EMAIL must be a valid email address.");
  return { fullName: fullName.data, email: email.data, password: seedPassword(password) };
}
