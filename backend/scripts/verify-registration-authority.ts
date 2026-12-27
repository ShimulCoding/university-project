// Authority races on event registration: while another transaction is suspending
// the student or signing the session out (not yet committed), a registration must
// wait for it and then be refused. Also proves an undisturbed registration works.
// Run on the isolated fixture database (scripts/production/verify-backend-suites.sh).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { AccountStatus, EventStatus, type Prisma } from "@prisma/client";

import { prisma } from "../src/config/prisma";
import { authService } from "../src/modules/auth/services/auth.service";
import { registrationsService } from "../src/modules/registrations/services/registrations.service";
import type { AuthenticatedUser } from "../src/types/auth";
import { authenticatedSessionContext } from "../src/utils/authenticated-session-context";
import { disconnectFixtureDatabase, fixtureFailureDiagnostics, fixturePrisma, verifyFixtureDatabase } from "./helpers/fixture-database";

const run = randomUUID().replaceAll("-", "").slice(0, 12);
const users: string[] = [];
const events: string[] = [];
let checks = 0;
function check(value: unknown, message: string) { assert(value, message); checks++; }
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function student(index: number) {
  const studentId = `R${run}-${index}`;
  const session = await authService.register({
    fullName: `Authority student ${index}`, email: `authority-${index}-${run}@example.com`, password: `Authority-${run}!`,
    studentId, batch: "2026", department: "CSE", section: "A",
  });
  users.push(session.user.id);
  const token = await prisma.refreshToken.findFirstOrThrow({ where: { userId: session.user.id, revokedAt: null } });
  const actor: AuthenticatedUser = { id: session.user.id, fullName: session.user.fullName, email: session.user.email, status: AccountStatus.ACTIVE, roles: ["GENERAL_STUDENT"], eventRoles: [] };
  const { sessionVersion } = await prisma.user.findUniqueOrThrow({ where: { id: session.user.id }, select: { sessionVersion: true } });
  return { actor, studentId, context: { userId: session.user.id, sessionId: token.id, sessionVersion } };
}

/** Registers while `change` is applied but uncommitted; returns the registration outcome. */
async function registerDuring(eventId: string, who: Awaited<ReturnType<typeof student>>, change: (tx: Prisma.TransactionClient) => Promise<unknown>) {
  let outcome!: Promise<PromiseSettledResult<unknown>[]>;
  await prisma.$transaction(async (tx) => {
    await change(tx);
    outcome = Promise.allSettled([authenticatedSessionContext.run(who.context, () => registrationsService.createRegistration(who.actor, { eventId, studentId: who.studentId }))]);
    await pause(700); // long enough for the registration to reach its authority check
  }, { timeout: 10_000 });
  return (await outcome)[0]!;
}

function refused(result: PromiseSettledResult<unknown>) {
  return result.status === "rejected" && (result.reason as { statusCode?: number }).statusCode === 403;
}

async function main() {
  await verifyFixtureDatabase();
  try {
    const event = await prisma.event.create({ data: { title: `Authority ${run}`, slug: `authority-${run}`, status: EventStatus.PUBLISHED, capacity: 10 } });
    events.push(event.id);
    const [suspended, signedOut, normal] = [await student(0), await student(1), await student(2)];

    const duringSuspension = await registerDuring(event.id, suspended, (tx) =>
      tx.user.update({ where: { id: suspended.actor.id }, data: { status: AccountStatus.SUSPENDED, sessionVersion: { increment: 1 } } }));
    check(refused(duringSuspension), "A registration racing a suspension must be refused");

    const duringLogout = await registerDuring(event.id, signedOut, (tx) =>
      tx.refreshToken.update({ where: { id: signedOut.context.sessionId }, data: { revokedAt: new Date() } }));
    check(refused(duringLogout), "A registration racing a sign-out must be refused");

    const undisturbed = await registerDuring(event.id, normal, () => Promise.resolve());
    check(undisturbed.status === "fulfilled", "An undisturbed registration must succeed");
    check(await prisma.registration.count({ where: { eventId: event.id } }) === 1, "Only the undisturbed registration may be stored");
    console.log(`Registration authority verification passed (${checks} checks).`);
  } finally {
    await fixturePrisma.$transaction(async (tx) => {
      await tx.auditLog.deleteMany({ where: { OR: [{ actorId: { in: users } }, { eventId: { in: events } }] } });
      await tx.event.deleteMany({ where: { id: { in: events } } });
      await tx.user.deleteMany({ where: { id: { in: users } } });
    });
    await prisma.$disconnect(); await disconnectFixtureDatabase();
  }
}

void main().catch((error: unknown) => {
  // Assertion messages here are fixed text (no account data), so print them.
  if (error instanceof assert.AssertionError) console.error(`Registration authority verification failed: ${error.message}`);
  console.error(JSON.stringify(fixtureFailureDiagnostics(error))); process.exitCode = 1;
});
