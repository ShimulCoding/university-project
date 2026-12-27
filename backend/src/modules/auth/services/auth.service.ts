import { governanceTransaction, sessionTransaction } from "../../../utils/governance-transaction";
import { AccountStatus, RoleCode } from "@prisma/client";

import { env } from "../../../config/env";
import { mailer } from "../../../config/mailer";
import type { DbClient } from "../../../types/database";
import type { AuthenticatedSession } from "../../../types/auth";
import { AppError } from "../../../utils/app-error";
import { hashValue } from "../../../utils/hash";
import { normalizeEmail } from "../../../utils/normalize-email";
import { hashPassword } from "../../../utils/password";
import { verifyRefreshToken } from "../../../utils/tokens";
import { issueSession, requiresPrivilegedMfa, hasCurrentMfaAssurance } from "./auth-session";
import { mfaService } from "./mfa.service";
import { eventScopedInternalRoles } from "../../../utils/event-scope";
import type { AuditMetadata } from "../../audit/types/audit.types";
import { auditService } from "../../audit/services/audit.service";
import { rolesRepository } from "../../roles/repositories/roles.repository";
import { studentRosterService } from "../../student-roster/student-roster.service";
import { mapUserProfile } from "../../users/users.mappers";
import { usersRepository } from "../../users/repositories/users.repository";
import type {
  AuthSessionResult,
  LoginResult,
  EventTeamLoginInput,
  ForgotPasswordInput,
  InternalLoginInput,
  LoginInput,
  RegisterInput,
  ResetPasswordInput,
} from "../types/auth.types";
import { authRepository } from "../repositories/auth.repository";
import { assertPasswordBudget, verifyAccountPassword } from "./password-security";

const passwordResetRequestMessage =
  "If the details are correct, a password reset link has been sent to your email.";

type LoginUser = NonNullable<Awaited<ReturnType<typeof usersRepository.findById>>>;

async function currentLoginUser(verified: LoginUser, db: DbClient, message: string) {
  await assertPasswordBudget(verified.id, db);
  const user = await usersRepository.findById(verified.id, db);
  if (!user || user.passwordHash !== verified.passwordHash || user.email !== verified.email || user.studentId !== verified.studentId) {
    throw new AppError(401, message);
  }
  if (user.status !== AccountStatus.ACTIVE) {
    throw new AppError(403, "This account is not active.");
  }
  return user;
}

// In-memory flag: once bootstrap has been attempted and users exist, skip the
// COUNT(*) query on every subsequent call.  Reset only on process restart.
let bootstrapCompleted = false;

export const authService = {
  async bootstrapAdmin(input: RegisterInput, auditMetadata?: AuditMetadata): Promise<LoginResult> {
    if (env.NODE_ENV === "production" || env.ENABLE_LOCAL_ADMIN_BOOTSTRAP !== "true") {
      throw new AppError(404, "Not found.");
    }
    return governanceTransaction(async (tx) => {
      // Fast reject once we know the system has already been bootstrapped.
      if (bootstrapCompleted) {
        throw new AppError(404, "Not found.");
      }
      const totalUsers = await usersRepository.countUsers({}, tx);
      if (totalUsers > 0) {
        bootstrapCompleted = true;
        throw new AppError(404, "Not found.");
      }
      const email = normalizeEmail(input.email);
      const passwordHash = await hashPassword(input.password);
      const session = await (async () => {
        await rolesRepository.syncCatalog(tx);
        const user = await usersRepository.createUser({
          fullName: input.fullName.trim(),
          email,
          passwordHash,
          status: AccountStatus.ACTIVE,
        }, tx);
        const systemAdminRole = await rolesRepository.findByCode(RoleCode.SYSTEM_ADMIN, tx);
        if (!systemAdminRole) {
          throw new AppError(500, "System administrator role is unavailable.");
        }
        await rolesRepository.createAssignment({
          userId: user.id,
          roleId: systemAdminRole.id,
        }, tx);
        await usersRepository.updateLastLogin(user.id, tx);
        const freshUser = await usersRepository.findById(user.id, tx);
        if (!freshUser) {
          throw new AppError(500, "Failed to load the bootstrap admin user.");
        }
        return mfaService.beginChallenge(freshUser, "system", undefined, auditMetadata, tx);
      })();
      await auditService.record({
        actorId: session.user.id,
        action: "auth.bootstrap_admin",
        entityType: "User",
        entityId: session.user.id,
        summary: `Bootstrapped initial system admin ${session.user.email}`,
        ...auditMetadata,
      }, tx);
      return session;
    });
  },

  async register(input: RegisterInput, auditMetadata?: AuditMetadata): Promise<AuthSessionResult> {
    const studentId = input.studentId.trim();
    await studentRosterService.assertMaySignUp(studentId, normalizeEmail(input.email));
    // Friendly preflight outside the transaction; unique indexes remain the
    // authoritative check for concurrent email/Student ID registration.
    const existingStudent = await usersRepository.findByStudentId(studentId);
    if (existingStudent) {
      throw new AppError(409, "An account with this Student ID already exists.");
    }
    const passwordHash = await hashPassword(input.password);
    // Owner-approved exception (2026-12-12): self sign-up creates only a brand-new
    // account with its own GENERAL_STUDENT role, so it uses the sign-in snapshot
    // (RepeatableRead) instead of the serializable governance transaction. Under a
    // registration rush the serializable version was cancelled by unrelated
    // registrations/uploads until retries ran out (409). Unique indexes on Student
    // ID and email stay authoritative for concurrent duplicates. Role changes by
    // administrators, event teams and account status keep governanceTransaction.
    //
    // The role catalog is created or repaired first, in its own serializable
    // governance transaction: there PostgreSQL reports simultaneous catalog
    // inserts as retryable serialization failures. Inside the sign-up snapshot
    // the same inserts raised non-retryable unique violations on Role.name.
    await governanceTransaction((tx) => rolesRepository.syncCatalog(tx));
    return sessionTransaction(async (tx) => {
      const email = normalizeEmail(input.email);
      const session = await (async () => {
        const user = await usersRepository.createUser({
          fullName: input.fullName.trim(),
          email,
          passwordHash,
          studentId,
          batch: input.batch.trim(),
          department: input.department.trim(),
          section: input.section.trim(),
          status: AccountStatus.ACTIVE,
        }, tx);
        const studentRole = await rolesRepository.findByCode(RoleCode.GENERAL_STUDENT, tx);
        if (!studentRole) {
          throw new AppError(500, "General student role is unavailable.");
        }
        await rolesRepository.createAssignment({
          userId: user.id,
          roleId: studentRole.id,
        }, tx);
        await usersRepository.updateLastLogin(user.id, tx);
        const freshUser = await usersRepository.findById(user.id, tx);
        if (!freshUser) {
          throw new AppError(500, "Failed to load the newly registered user.");
        }
        const tokens = await issueSession(user.id, auditMetadata, tx);
        return {
          user: mapUserProfile(freshUser),
          ...tokens,
        };
      })();
      await auditService.record({
        actorId: session.user.id,
        action: "auth.register",
        entityType: "User",
        entityId: session.user.id,
        summary: `Registered user ${session.user.email}`,
        ...auditMetadata,
      }, tx);
      return session;
    });
  },

  async login(input: LoginInput, auditMetadata?: AuditMetadata): Promise<LoginResult> {
    // Keep expensive bcrypt work outside the write transaction.
    // Credentials and current permissions are rechecked on its snapshot.
    const message = "Invalid Student ID or password.";
    const verified = await verifyAccountPassword(await usersRepository.findByStudentId(input.studentId.trim()), input.password, message, auditMetadata);
    return sessionTransaction(async (tx) => {
      const user = await currentLoginUser(verified, tx, message);
      if (requiresPrivilegedMfa(user)) return mfaService.beginChallenge(user, "student", undefined, auditMetadata, tx);
      const updatedUser = await usersRepository.updateLastLogin(user.id, tx);
      const tokens = await issueSession(user.id, auditMetadata, tx);
      await auditService.record({
        actorId: user.id,
        action: "auth.login",
        entityType: "User",
        entityId: user.id,
        summary: `Student login via ID ${input.studentId}`,
        ...auditMetadata,
      }, tx);
      return {
        user: mapUserProfile(updatedUser),
        ...tokens,
      };
    });
  },

  async internalLogin(input: InternalLoginInput, auditMetadata?: AuditMetadata): Promise<LoginResult> {
    const message = "Invalid email or password.";
    const verified = await verifyAccountPassword(await usersRepository.findByEmail(normalizeEmail(input.email)), input.password, message, auditMetadata);
    return sessionTransaction(async (tx) => {
      const user = await currentLoginUser(verified, tx, message);
      const isSystemAdmin = user.roles.some((assignment) => assignment.role.code === RoleCode.SYSTEM_ADMIN);
      if (!isSystemAdmin) {
        throw new AppError(403, "This sign-in is reserved for the System Admin. Use the sign-in link for your assigned event.");
      }
      return mfaService.beginChallenge(user, "system", undefined, auditMetadata, tx);
    });
  },

  async eventTeamLogin(
    input: EventTeamLoginInput,
    auditMetadata?: AuditMetadata,
  ): Promise<LoginResult> {
    const message = "Invalid email or password.";
    const verified = await verifyAccountPassword(await usersRepository.findByEmail(normalizeEmail(input.email)), input.password, message, auditMetadata);
    return sessionTransaction(async (tx) => {
      const user = await currentLoginUser(verified, tx, message);
      const event = await tx.event.findFirst({
        where: {
          OR: [{ id: input.eventLookupKey }, { slug: input.eventLookupKey }],
        },
        select: {
          id: true,
          title: true,
          slug: true,
        },
      });
      if (!event) {
        throw new AppError(404, "Event not found.");
      }
      const hasActiveEventAssignment = user.eventTeamMemberships.some((membership) => membership.eventId === event.id &&
        eventScopedInternalRoles.some((roleCode) => roleCode === membership.roleCode));
      if (user.roles.some((assignment) => assignment.role.code === RoleCode.SYSTEM_ADMIN)) {
        throw new AppError(403, "System Admin accounts must use the System Admin sign-in.");
      }
      if (!hasActiveEventAssignment) {
        throw new AppError(403, "This account is not assigned to the selected event.");
      }
      return mfaService.beginChallenge(user, "event", event.id, auditMetadata, tx);
    });
  },

  async forgotPassword(input: ForgotPasswordInput, auditMetadata?: AuditMetadata) {
    const user = await usersRepository.findByStudentId(input.studentId.trim());
    const normalizedInputEmail = normalizeEmail(input.email);

    if (
      !user ||
      user.email !== normalizedInputEmail ||
      user.status !== AccountStatus.ACTIVE
    ) {
      return { message: passwordResetRequestMessage };
    }

    // Generate token
    const { randomBytes } = await import("crypto");
    const rawToken = randomBytes(32).toString("hex");
    const tokenHash = hashValue(rawToken);

    // Set expiry to 1 hour from now
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

    const resetLink = new URL("/reset-password", env.corsOrigins[0]);
    // Fragments stay in the browser; request URLs and proxy/framework URL logs
    // must not carry newly issued recovery capabilities.
    resetLink.hash = new URLSearchParams({ token: rawToken }).toString();

    try {
      const created = await governanceTransaction(async (tx) => {
        const currentUser = await usersRepository.findByStudentId(input.studentId.trim(), tx);
        if (!currentUser || currentUser.id !== user.id || currentUser.email !== normalizedInputEmail || currentUser.status !== AccountStatus.ACTIVE) return false;
        await authRepository.createPasswordResetToken({ userId: user.id, tokenHash, expiresAt }, tx);
        await auditService.record({
          actorId: user.id,
          action: "auth.forgot_password_request",
          entityType: "User",
          entityId: user.id,
          summary: `Password reset requested for Student ID ${input.studentId}`,
          ...auditMetadata,
        }, tx);
        return true;
      });
      if (created) void mailer.sendPasswordResetEmail(user.email, resetLink.toString()).catch(() => {
        console.error("Password recovery email delivery failed.");
      });
    } catch {
      // Recovery responses must not reveal whether matching account details exist.
      console.error("Password recovery request could not be completed.");
    }

    return { message: passwordResetRequestMessage };
  },

  async resetPassword(input: ResetPasswordInput, auditMetadata?: AuditMetadata) {
    return governanceTransaction(async (tx) => {
      const tokenHash = hashValue(input.token);
      const tokenRecord = await authRepository.findPasswordResetTokenByHash(tokenHash, tx);
      if (!tokenRecord) {
        throw new AppError(400, "Invalid or expired reset token.");
      }
      if (tokenRecord.usedAt) {
        throw new AppError(400, "This reset token has already been used.");
      }
      if (tokenRecord.expiresAt < new Date()) {
        throw new AppError(400, "This reset token has expired.");
      }
      const newPasswordHash = await hashPassword(input.newPassword);
      await (async () => {
        const consumedToken = await authRepository.consumeActivePasswordResetToken(tokenRecord.id, tx);
        if (consumedToken.count !== 1) {
          throw new AppError(400, "This reset token has already been used or expired.");
        }
        await usersRepository.updatePassword(tokenRecord.userId, newPasswordHash, tx);
        await authRepository.invalidatePasswordResetTokensForUser(tokenRecord.userId, tx);
        await authRepository.revokeActiveRefreshTokensForUser(tokenRecord.userId, tx);
      })();
      await auditService.record({
        actorId: tokenRecord.userId,
        action: "auth.reset_password",
        entityType: "User",
        entityId: tokenRecord.userId,
        summary: `Password reset completed using token`,
        ...auditMetadata,
      }, tx);
      return { message: "Password has been reset successfully. You can now sign in with your new password." };
    });
  },

  async refreshSession(refreshToken: string | undefined, auditMetadata?: AuditMetadata): Promise<AuthSessionResult> {
    // One account renewing its own session, so it uses the sign-in snapshot: the
    // serializable version was cancelled by other students' unrelated renewals.
    // Both writes below hit this account's own rows, so a second use of the same
    // token or a suspension conflicts, retries and is then refused.
    return sessionTransaction(async (tx) => {
      if (!refreshToken) {
        throw new AppError(401, "Refresh token is required.");
      }
      let payload;
      try {
        payload = verifyRefreshToken(refreshToken);
      }
      catch {
        throw new AppError(401, "Refresh token is invalid or expired.");
      }
      if (payload.type !== "refresh") {
        throw new AppError(401, "Invalid refresh token.");
      }
      const tokenHash = hashValue(refreshToken);
      const storedToken = await authRepository.findRefreshTokenByHash(tokenHash, tx);
      if (!storedToken ||
        storedToken.revokedAt ||
        storedToken.expiresAt <= new Date() ||
        storedToken.userId !== payload.sub) {
        throw new AppError(401, "Refresh token is invalid or expired.");
      }
      if (storedToken.user.status !== AccountStatus.ACTIVE) {
        throw new AppError(403, "This account is not active.");
      }
      const result = await (async () => {
        const revokedToken = await authRepository.revokeActiveRefreshToken(storedToken.id, tx);
        if (revokedToken.count !== 1) {
          throw new AppError(401, "Refresh token has already been used or expired.");
        }
        await usersRepository.updateLastLogin(storedToken.userId, tx);
        const refreshedUser = await usersRepository.findById(storedToken.userId, tx);
        if (!refreshedUser) {
          throw new AppError(404, "User not found for refresh session.");
        }
        const tokens = await issueSession(refreshedUser.id, auditMetadata, tx, storedToken.mfaVerifiedAt);
        return {
          user: mapUserProfile(refreshedUser),
          ...tokens,
        };
      })();
      await auditService.record({
        actorId: result.user.id,
        action: "auth.refresh",
        entityType: "User",
        entityId: result.user.id,
        summary: `Refreshed session for ${result.user.email}`,
        ...auditMetadata,
      }, tx);
      return result;
    });
  },

  async logout(
    refreshToken: string | undefined,
    actorId?: string,
    auditMetadata?: AuditMetadata,
  ) {
    return governanceTransaction(async (tx) => {
      if (!refreshToken) {
        return;
      }
      let payload;
      try {
        payload = verifyRefreshToken(refreshToken);
      }
      catch {
        return;
      }
      if (payload.type !== "refresh") {
        return;
      }
      const tokenHash = hashValue(refreshToken);
      const storedToken = await authRepository.findRefreshTokenByHash(tokenHash, tx);
      if (!storedToken || storedToken.revokedAt || storedToken.userId !== payload.sub) {
        return;
      }
      const revokedToken = await authRepository.revokeActiveRefreshToken(storedToken.id, tx);
      if (revokedToken.count !== 1) {
        return;
      }
      await auditService.record({
        actorId: actorId ?? storedToken.userId,
        action: "auth.logout",
        entityType: "RefreshToken",
        entityId: storedToken.id,
        summary: `Logged out refresh session for ${storedToken.user.email}`,
        ...auditMetadata,
      }, tx);
    });
  },

  async getCurrentUser(userId: string) {
    const user = await usersRepository.findById(userId);

    if (!user) {
      throw new AppError(404, "Authenticated user not found.");
    }

    return mapUserProfile(user);
  },

  async updateEmail(session: AuthenticatedSession, newEmail: string, currentPassword: string, auditMetadata?: AuditMetadata) {
    const verified = await verifyAccountPassword(await usersRepository.findById(session.userId), currentPassword, "The current password is incorrect.", auditMetadata, 403);
    return governanceTransaction(async (tx) => {
      const userId = session.userId;
      await assertPasswordBudget(userId, tx);
      const user = await usersRepository.findById(userId, tx);
      const boundSession = await tx.refreshToken.findUnique({ where: { id: session.sessionId } });
      if (!user || user.status !== AccountStatus.ACTIVE || user.passwordHash !== verified.passwordHash ||
          user.sessionVersion !== session.sessionVersion || !boundSession || boundSession.userId !== userId ||
          boundSession.revokedAt || boundSession.expiresAt <= new Date() ||
          (requiresPrivilegedMfa(user) && (!user.mfaFactor || !hasCurrentMfaAssurance(boundSession.mfaVerifiedAt)))) {
        throw new AppError(403, "Sign in again before changing the recovery email.");
      }
      const email = normalizeEmail(newEmail);
      const existingUser = await usersRepository.findByEmail(email, tx);
      if (existingUser && existingUser.id !== userId) {
        throw new AppError(409, "This email is already in use by another account.");
      }
      const updatedUser = await usersRepository.updateEmail(userId, email, tx);
      await tx.user.update({ where: { id: userId }, data: { sessionVersion: { increment: 1 } } });
      await authRepository.revokeActiveRefreshTokensForUser(userId, tx);
      await authRepository.invalidatePasswordResetTokensForUser(userId, tx);
      await tx.mfaChallenge.updateMany({ where: { userId, consumedAt: null }, data: { consumedAt: new Date(), pendingEncryptedSecret: null } });
      await tx.mfaEnrollmentGrant.updateMany({ where: { userId, usedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
      await auditService.record({
        actorId: userId,
        action: "auth.update_email",
        entityType: "User",
        entityId: userId,
        summary: `Updated email to ${email}`,
        ...auditMetadata,
      }, tx);
      return mapUserProfile(updatedUser);
    });
  },
};
