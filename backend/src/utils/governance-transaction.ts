import { AccountStatus, Prisma } from "@prisma/client";

import { prisma } from "../config/prisma";
import { AppError } from "./app-error";
import type { AuthenticatedUser } from "../types/auth";
import { assertCurrentRequestSession } from "./authenticated-session-context";

// Governance and operational mutations must validate and write on one snapshot.
// Serializable transactions prevent two concurrent removals from each seeing
// the other assignment as a replacement and leaving a role without an owner.
export async function governanceTransaction<T>(
  action: (tx: Prisma.TransactionClient) => Promise<T>,
  actor?: Pick<AuthenticatedUser, "id" | "roles" | "eventRoles">,
): Promise<T> {
  return transactionWithRetries(async (tx) => {
    await assertCurrentRequestSession(tx, actor?.id);
    if (actor) await assertActorStillCurrent(tx, actor);
    return action(tx);
  }, Prisma.TransactionIsolationLevel.Serializable);
}

async function assertActorStillCurrent(tx: Prisma.TransactionClient, actor: Pick<AuthenticatedUser, "id" | "roles" | "eventRoles">) {
  const current = await tx.user.count({ where: {
    id: actor.id,
    status: AccountStatus.ACTIVE,
    AND: [
      ...actor.roles.map((code) => ({ roles: { some: { revokedAt: null, role: { code } } } })),
      ...(actor.eventRoles ?? []).map(({ eventId, roleCode }) => ({ eventTeamMemberships: { some: { eventId, roleCode, revokedAt: null } } })),
    ],
  } });
  if (current !== 1) throw new AppError(403, "Your account or permissions changed. Reload before trying again.");
}

// Owner-approved (2026-12-12): registrations for one event take turns on that
// event's row. The row lock comes first and READ COMMITTED gives every later
// statement a fresh snapshot, so each registration sees all committed ones:
// capacity and duplicate checks stay exact, and a rush of students no longer
// cancels each other with serialization failures. NO KEY UPDATE is enough for
// that and does not block rows that only reference the event (audit entries).
// A missing event locks nothing and the action reports it.
//
// The student's account and live sessions are then share-locked, so a suspension
// or sign-out either commits first (and the checks below refuse) or waits until
// this registration is done. Order is always event, account, sessions.
export async function eventRegistrationTransaction<T>(
  eventId: string,
  action: (tx: Prisma.TransactionClient) => Promise<T>,
  actor: Pick<AuthenticatedUser, "id" | "roles" | "eventRoles">,
): Promise<T> {
  return transactionWithRetries(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "Event" WHERE "id" = ${eventId} FOR NO KEY UPDATE`;
    await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${actor.id} FOR SHARE`;
    await tx.$queryRaw`SELECT 1 FROM "RefreshToken" WHERE "userId" = ${actor.id} AND "revokedAt" IS NULL ORDER BY "id" FOR SHARE`;
    await assertCurrentRequestSession(tx, actor.id);
    await assertActorStillCurrent(tx, actor);
    return action(tx);
  }, Prisma.TransactionIsolationLevel.ReadCommitted);
}

// Sign-in reads one coherent account/permission snapshot and atomically writes
// its session and audit. RepeatableRead avoids predicate-lock conflicts between
// unrelated logins; writes to the same account still conflict and retry.
// Access tokens carry no operational permissions: every API checks live roles.
export function sessionTransaction<T>(action: (tx: Prisma.TransactionClient) => Promise<T>) {
  return transactionWithRetries(action, Prisma.TransactionIsolationLevel.RepeatableRead);
}

async function transactionWithRetries<T>(
  action: (tx: Prisma.TransactionClient) => Promise<T>,
  isolationLevel: Prisma.TransactionIsolationLevel,
): Promise<T> {
  const maxAttempts = 5;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      return await prisma.$transaction(action, {
        isolationLevel,
        maxWait: 10_000,
        timeout: 30_000,
      });
    } catch (error) {
      const retryable = error instanceof Prisma.PrismaClientKnownRequestError && (
        error.code === "P2034" ||
        (error.code === "P2010" && ["40001", "40P01"].includes(String(error.meta?.code)))
      );
      if (!retryable) {
        throw error;
      }
      // Avoid synchronized retries when independent requests contend on index pages.
      if (attempt < maxAttempts - 1) {
        const delay = (25 + Math.floor(Math.random() * 50)) * 2 ** attempt;
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }

  throw new AppError(409, "The record changed concurrently. Please try again.");
}
