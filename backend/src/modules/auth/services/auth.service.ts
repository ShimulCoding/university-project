import { governanceTransaction, sessionTransaction } from "../../../utils/governance-transaction";
import { AccountStatus, RoleCode } from "@prisma/client";

import { env } from "../../../config/env";
import { mailer } from "../../../config/mailer";
import type { DbClient } from "../../../types/database";
import type { AuthenticatedSession, AuthenticatedUser } from "../../../types/auth";
import { AppError } from "../../../utils/app-error";
import { hashValue } from "../../../utils/hash";
import { createPasswordLink, INVITATION_LINK_MS, RESET_LINK_MS } from "./password-links";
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
import { notificationsService } from "../../notifications/notifications.service";
import { hasAuthenticator, mapUserProfile } from "../../users/users.mappers";
import { usersRepository } from "../../users/repositories/users.repository";
import type {
  AuthSessionResult,
  ChangePasswordInput,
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
  "If there is an account with this email address, we have sent it a link to choose a new password. It works for one hour. Also look in the spam folder.";
/** Per account and hour, so nobody can flood another person's mailbox. */
const MAX_RESET_REQUESTS = 3;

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

/** Checks inside the transaction that the person who typed the password still holds this same sign-in. */
async function requireSameSession(session: AuthenticatedSession, verified: LoginUser, db: DbClient) {
  await assertPasswordBudget(session.userId, db);
  const user = await usersRepository.findById(session.userId, db);
  const boundSession = await db.refreshToken.findUnique({ where: { id: session.sessionId } });
  if (!user || user.status !== AccountStatus.ACTIVE || user.passwordHash !== verified.passwordHash ||
      user.sessionVersion !== session.sessionVersion || !boundSession || boundSession.userId !== user.id ||
      boundSession.revokedAt || boundSession.expiresAt <= new Date() ||
      (requiresPrivilegedMfa(user) && (!hasAuthenticator(user) || !hasCurrentMfaAssurance(boundSession.mfaVerifiedAt)))) {
    throw new AppError(403, "Sign in again before you change this.");
  }
  return { user, boundSession };
}

/** Ends every sign-in and every unfinished one. The caller also raises the session version. */
async function endOpenSignIns(userId: string, db: DbClient) {
  await authRepository.revokeActiveRefreshTokensForUser(userId, db);
  await authRepository.invalidatePasswordResetTokensForUser(userId, db);
  await db.mfaChallenge.updateMany({ where: { userId, consumedAt: null }, data: { consumedAt: new Date(), pendingEncryptedSecret: null } });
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
        throw new AppError(403, "Only the System Admin signs in here. Event teams use the event team sign-in.");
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
      const key = input.eventLookupKey;
      const event = key ? await tx.event.findFirst({ where: { OR: [{ id: key }, { slug: key }] }, select: { id: true } }) : null;
      if (key && !event) {
        throw new AppError(404, "Event not found.");
      }
      if (user.roles.some((assignment) => assignment.role.code === RoleCode.SYSTEM_ADMIN)) {
        throw new AppError(403, "System Admin accounts must use the System Admin sign-in.");
      }
      // Without a chosen event, a role on any event is enough: "My events" lists them.
      const isOnTeam = user.eventTeamMemberships.some((membership) => (!event || membership.eventId === event.id) &&
        eventScopedInternalRoles.some((roleCode) => roleCode === membership.roleCode));
      if (!isOnTeam) {
        throw new AppError(403, event
          ? "This account is not on the team of this event. Ask the System Admin to add you."
          : "This account is not on an event team. Ask the System Admin to add you.");
      }
      return mfaService.beginChallenge(user, "event", event?.id, auditMetadata, tx);
    });
  },

  async forgotPassword(input: ForgotPasswordInput, auditMetadata?: AuditMetadata) {
    const email = normalizeEmail(input.email);
    const studentId = input.studentId?.trim();
    const findAccount = async (db?: DbClient) => {
      const user = await usersRepository.findByEmail(email, db);
      return user?.status === AccountStatus.ACTIVE && (!studentId || user.studentId === studentId) ? user : null;
    };
    if (!(await findAccount())) return { message: passwordResetRequestMessage };

    try {
      const message = await governanceTransaction(async (tx) => {
        const user = await findAccount(tx);
        if (!user) return null;
        const action = "auth.forgot_password_request";
        const recent = await tx.auditLog.count({ where: { actorId: user.id, action, createdAt: { gt: new Date(Date.now() - 60 * 60 * 1000) } } });
        if (recent >= MAX_RESET_REQUESTS) return null;
        const { link } = await createPasswordLink(user.id, RESET_LINK_MS, tx);
        await auditService.record({
          actorId: user.id,
          action,
          entityType: "User",
          entityId: user.id,
          summary: "Asked for a link to choose a new password",
          ...auditMetadata,
        }, tx);
        return { to: user.email, link };
      });
      if (message) void mailer.sendPasswordResetEmail(message.to, message.link).catch(() => {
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
      const consumedToken = await authRepository.consumeActivePasswordResetToken(tokenRecord.id, tx);
      if (consumedToken.count !== 1) {
        throw new AppError(400, "This reset token has already been used or expired.");
      }
      const user = await usersRepository.updatePassword(tokenRecord.userId, newPasswordHash, tx);
      const { sessionVersion } = user;
      await authRepository.invalidatePasswordResetTokensForUser(tokenRecord.userId, tx);
      await authRepository.revokeActiveRefreshTokensForUser(tokenRecord.userId, tx);
      // New team members get a password link and an authenticator code together.
      // Choosing the password must not spoil the code they already hold.
      await tx.mfaEnrollmentGrant.updateMany({
        where: { userId: tokenRecord.userId, usedAt: null, revokedAt: null, sessionVersion: sessionVersion - 1 },
        data: { sessionVersion },
      });
      await auditService.record({
        actorId: tokenRecord.userId,
        action: "auth.reset_password",
        entityType: "User",
        entityId: tokenRecord.userId,
        summary: `Password reset completed using token`,
        ...auditMetadata,
      }, tx);
      const signInPath = user.roles.some(({ role }) => role.code === RoleCode.SYSTEM_ADMIN) ? "/dashboard" : user.studentId ? "/my" : "/dashboard/my-events";
      return { message: "Your password is saved. You can sign in with it now.", signInPath };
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
    const updated = await governanceTransaction(async (tx) => {
      const userId = session.userId;
      await requireSameSession(session, verified, tx);
      const email = normalizeEmail(newEmail);
      const existingUser = await usersRepository.findByEmail(email, tx);
      if (existingUser && existingUser.id !== userId) {
        throw new AppError(409, "This email is already in use by another account.");
      }
      const updatedUser = await usersRepository.updateEmail(userId, email, tx);
      await tx.user.update({ where: { id: userId }, data: { sessionVersion: { increment: 1 } } });
      await endOpenSignIns(userId, tx);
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
    // To the old address: its owner has to notice if somebody else did this.
    notificationsService.accountChanged(verified.email, "email");
    return updated;
  },

  /** The person stays signed in here; every other device is signed out. */
  async changePassword(session: AuthenticatedSession, input: ChangePasswordInput, auditMetadata?: AuditMetadata): Promise<AuthSessionResult> {
    const { userId } = session;
    const verified = await verifyAccountPassword(await usersRepository.findById(userId), input.currentPassword, "The current password is incorrect.", auditMetadata, 403);
    if (input.newPassword === input.currentPassword) {
      throw new AppError(400, "The new password is the same as the current one. Choose another.");
    }
    const passwordHash = await hashPassword(input.newPassword);
    const result = await governanceTransaction(async (tx) => {
      const { boundSession } = await requireSameSession(session, verified, tx);
      const user = await usersRepository.updatePassword(userId, passwordHash, tx);
      await endOpenSignIns(userId, tx);
      const tokens = await issueSession(userId, auditMetadata, tx, boundSession.mfaVerifiedAt);
      await auditService.record({
        actorId: userId,
        action: "auth.change_password",
        entityType: "User",
        entityId: userId,
        summary: "Changed the own password",
        ...auditMetadata,
      }, tx);
      return { user: mapUserProfile(user), ...tokens };
    });
    notificationsService.accountChanged(verified.email, "password");
    return result;
  },

  /** For somebody who cannot get in and whose identity the System Admin has checked. */
  async issuePasswordLink(actor: AuthenticatedUser, userId: string, currentPassword: string, auditMetadata?: AuditMetadata) {
    if (userId === actor.id) throw new AppError(400, "Change your own password under My account.");
    const issuer = await verifyAccountPassword(await usersRepository.findById(actor.id), currentPassword, "Your current password is incorrect.", auditMetadata, 403);
    const { user, ...passwordLink } = await governanceTransaction(async (tx) => {
      await assertPasswordBudget(actor.id, tx);
      const currentIssuer = await usersRepository.findById(actor.id, tx);
      if (currentIssuer?.passwordHash !== issuer.passwordHash) throw new AppError(403, "Sign in again before you change this.");
      const user = await usersRepository.findById(userId, tx);
      if (!user) throw new AppError(404, "User not found.");
      if (user.status !== AccountStatus.ACTIVE) throw new AppError(409, "This account cannot sign in. Make it active first.");
      await authRepository.invalidatePasswordResetTokensForUser(userId, tx);
      const passwordLink = await createPasswordLink(userId, INVITATION_LINK_MS, tx);
      await auditService.record({
        actorId: actor.id,
        action: "auth.password_link",
        entityType: "User",
        entityId: userId,
        summary: `Made a link for a new password for ${user.email} after checking the person's identity`,
        ...auditMetadata,
      }, tx);
      return { user, ...passwordLink };
    }, actor);
    return { ...passwordLink, emailed: notificationsService.passwordLink(user.email, passwordLink.link) };
  },
};
