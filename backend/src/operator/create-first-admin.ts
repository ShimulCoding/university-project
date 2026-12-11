import { RoleCode } from "@prisma/client";

import { auditService } from "../modules/audit/services/audit.service";
import { createEnrollmentGrant } from "../modules/auth/services/mfa.service";
import { rolesRepository } from "../modules/roles/repositories/roles.repository";
import { governanceTransaction } from "../utils/governance-transaction";
import { hashPassword } from "../utils/password";
import { firstAdminInput } from "./first-admin-policy";

/** An expected refusal whose message is fixed text and safe to show the operator. */
export class FirstAdminRefused extends Error {}

/**
 * Owner-approved bootstrap for an empty production database: creates exactly one
 * System Admin and issues that account's single one-use MFA enrollment code
 * (24 hours, existing grant rules). Refuses whenever any account already exists,
 * so it can never add administrators or issue codes later.
 */
export async function createFirstAdmin(env: NodeJS.ProcessEnv, password: string) {
  let input: ReturnType<typeof firstAdminInput>;
  try {
    input = firstAdminInput(env, password);
  } catch (error) {
    throw new FirstAdminRefused((error as Error).message);
  }
  const passwordHash = await hashPassword(input.password);

  const adminId = await governanceTransaction(async (tx) => {
    if (await tx.user.count()) {
      throw new FirstAdminRefused("Accounts already exist. The first admin can only be created on an empty database; use account management in the app.");
    }
    await rolesRepository.syncCatalog(tx);
    const admin = await tx.user.create({ data: {
      fullName: input.fullName, email: input.email, passwordHash,
      roles: { create: { role: { connect: { code: RoleCode.SYSTEM_ADMIN } } } },
    } });
    await auditService.record({ actorId: admin.id, action: "operator.first_admin_created", entityType: "User", entityId: admin.id,
      summary: "Server operator created the first System Admin on an empty database." }, tx);
    return admin.id;
  });

  const grant = await createEnrollmentGrant(adminId, undefined);
  return { adminId, enrollmentCode: grant.code, expiresAt: grant.expiresAt };
}
