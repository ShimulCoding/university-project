// Simultaneous student sign-ups, including the first sign-ups on a database whose
// role catalog is still empty. Every sign-up must succeed exactly once with one
// GENERAL_STUDENT role, and the catalog must end up complete with no duplicates.
// Run on the isolated fixture database (scripts/production/verify-backend-suites.sh).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { RoleCode } from "@prisma/client";

import { prisma } from "../src/config/prisma";
import { authService } from "../src/modules/auth/services/auth.service";
import { roleCatalog } from "../src/modules/roles/role-catalog";
import { disconnectFixtureDatabase, fixtureFailureDiagnostics, fixturePrisma, verifyFixtureDatabase } from "./helpers/fixture-database";

const COUNT = 8;
const ROUNDS = 5;
const run = randomUUID().replaceAll("-", "").slice(0, 12);
let checks = 0;
function check(value: unknown, message: string) { assert(value, message); checks++; }

async function main() {
  await verifyFixtureDatabase();
  const users: string[] = [];
  try {
    // Repeat the race several times on an empty role catalog: the first simultaneous
    // sign-ups on a new database must not fail while creating the catalog.
    for (let round = 0; round < ROUNDS; round++) {
      const emptied = await emptyRoleCatalog(users);
      const signups = await Promise.allSettled(Array.from({ length: COUNT }, (_, i) => authService.register({
        fullName: `Concurrent signup ${round}-${i}`, email: `concurrent-${round}-${i}-${run}@example.com`, password: `Concurrent-${run}!`,
        studentId: `K${run}-${round}-${i}`, batch: "2026", department: "CSE", section: "A",
      }).then((session) => { users.push(session.user.id); return session; })));
      check(signups.every((signup) => signup.status === "fulfilled"), `Simultaneous student sign-ups failed (round ${round + 1}, empty catalog: ${emptied})`);
      check(await prisma.role.count() === roleCatalog.length, "Role catalog is incomplete or duplicated");
      const studentRoles = await prisma.userRole.count({ where: { userId: { in: users }, revokedAt: null, role: { code: RoleCode.GENERAL_STUDENT } } });
      check(studentRoles === COUNT, "Each new student must hold exactly one GENERAL_STUDENT role");
    }
    console.log(`Concurrent sign-up verification passed (${checks} checks, ${ROUNDS} rounds of ${COUNT}).`);
  } finally {
    await removeUsers(users);
    await prisma.$disconnect(); await disconnectFixtureDatabase();
  }
}

/** Removes this run's users, then the role catalog if nothing else references it. Returns whether it is empty. */
async function emptyRoleCatalog(users: string[]) {
  await removeUsers(users);
  users.length = 0;
  if (await fixturePrisma.userRole.count() > 0 || await fixturePrisma.eventTeamMember.count() > 0) return false;
  await fixturePrisma.role.deleteMany({});
  return true;
}

async function removeUsers(users: string[]) {
  await fixturePrisma.$transaction(async (tx) => {
    await tx.auditLog.deleteMany({ where: { actorId: { in: users } } });
    await tx.user.deleteMany({ where: { id: { in: users } } });
  });
}

void main().catch((error: unknown) => {
  // Assertion messages here are fixed text (no account data), so print them.
  if (error instanceof assert.AssertionError) console.error(`Concurrent sign-up verification failed: ${error.message}`);
  console.error(JSON.stringify(fixtureFailureDiagnostics(error))); process.exitCode = 1;
});
