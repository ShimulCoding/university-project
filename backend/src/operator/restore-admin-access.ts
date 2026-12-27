import { AccountStatus, RoleCode } from "@prisma/client";

import { auditService } from "../modules/audit/services/audit.service";
import { authRepository } from "../modules/auth/repositories/auth.repository";
import { createEnrollmentGrant } from "../modules/auth/services/mfa.service";
import { createPasswordLink, INVITATION_LINK_MS } from "../modules/auth/services/password-links";
import { usersRepository } from "../modules/users/repositories/users.repository";
import { governanceTransaction } from "../utils/governance-transaction";
import { normalizeEmail } from "../utils/normalize-email";

/** An expected refusal whose message is fixed text and safe to show the operator. */
export class RestoreRefused extends Error {}

/**
 * For the person who runs the server, when no other System Admin can help: a new
 * password link and a new authenticator code for an existing, active System Admin.
 * It never creates an account and never gives anybody a role.
 */
export async function restoreAdminAccess(email: string) {
  const user = await usersRepository.findByEmail(normalizeEmail(email));
  if (user?.status !== AccountStatus.ACTIVE || !user.roles.some(({ role }) => role.code === RoleCode.SYSTEM_ADMIN)) {
    throw new RestoreRefused("There is no active System Admin with this email address.");
  }
  // First the authenticator: it raises the session version, which would end a link's code.
  const { code, expiresAt: codeExpiresAt } = await createEnrollmentGrant(user.id, undefined, undefined, undefined, true);
  const { link, expiresAt } = await governanceTransaction(async (tx) => {
    await authRepository.invalidatePasswordResetTokensForUser(user.id, tx);
    await auditService.record({ action: "operator.admin_access_restored", entityType: "User", entityId: user.id,
      summary: "Server operator made a new password link and authenticator code for a System Admin." }, tx);
    return createPasswordLink(user.id, INVITATION_LINK_MS, tx);
  });
  return { link, expiresAt, code, codeExpiresAt };
}
