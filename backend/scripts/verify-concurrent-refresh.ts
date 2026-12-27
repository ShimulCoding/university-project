// Many students' sessions renewing at the same moment, as during a registration
// rush: every renewal must succeed, one token works exactly once even when it is
// sent twice at the same instant, and a suspension always wins.
// Run on the isolated fixture database (scripts/production/verify-backend-suites.sh).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { prisma } from "../src/config/prisma";
import { issueSession } from "../src/modules/auth/services/auth-session";
import { authService } from "../src/modules/auth/services/auth.service";
import { disconnectFixtureDatabase, fixtureFailureDiagnostics, fixturePrisma, verifyFixtureDatabase } from "./helpers/fixture-database";

const run = randomUUID().replaceAll("-", "").slice(0, 12);
const users: string[] = [];
let checks = 0;
function check(value: unknown, message: string) { assert(value, message); checks++; }
const outcome = (action: Promise<unknown>) => action.then(() => 200, (error: { statusCode?: number }) => error.statusCode ?? 500);
function counts(statuses: number[]) { return [...new Set(statuses)].sort().map((status) => `${status}x${statuses.filter((item) => item === status).length}`).join(", "); }

async function main() {
  await verifyFixtureDatabase();
  try {
    const students = await Promise.all(Array.from({ length: 40 }, (_, i) => prisma.user.create({ data: { fullName: `Refresh ${i}`, email: `refresh-${i}-${run}@example.com`, studentId: `F${run}-${i}`, passwordHash: "not-a-password" } })));
    users.push(...students.map((student) => student.id));
    let tokens = await Promise.all(students.map(async (student) => (await issueSession(student.id)).refreshToken));

    for (let round = 1; round <= 4; round++) {
      const results = await Promise.allSettled(tokens.map((token) => authService.refreshSession(token)));
      const statuses = results.map((result) => result.status === "fulfilled" ? 200 : (result.reason as { statusCode?: number }).statusCode ?? 500);
      check(statuses.every((status) => status === 200), `40 sessions renewing together must all succeed (round ${round}: ${counts(statuses)})`);
      tokens = results.map((result) => (result as PromiseFulfilledResult<{ refreshToken: string }>).value.refreshToken);
    }

    const twice = (await Promise.all(tokens.slice(0, 20).flatMap((token) => [outcome(authService.refreshSession(token)), outcome(authService.refreshSession(token))])));
    for (let i = 0; i < twice.length; i += 2) assert.deepEqual([twice[i], twice[i + 1]].sort(), [200, 401], `A token sent twice must work exactly once (${counts(twice)})`);
    checks++;
    const active = await prisma.refreshToken.groupBy({ by: ["userId"], where: { userId: { in: users.slice(0, 20) }, revokedAt: null }, _count: true });
    check(active.length === 20 && active.every((row) => row._count === 1), "Each account must end with exactly one live session");

    // A suspension that is committing while the session renews must win.
    const suspended = students[30]!;
    let renewal!: Promise<number>;
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: suspended.id }, data: { status: "SUSPENDED", sessionVersion: { increment: 1 } } });
      renewal = outcome(authService.refreshSession(tokens[30]!));
      await new Promise((resolve) => setTimeout(resolve, 500));
    }, { timeout: 10_000 });
    check(await renewal === 403, "A session renewing during a suspension must be refused");
    console.log(`Concurrent refresh verification passed (${checks} checks).`);
  } finally {
    await fixturePrisma.$transaction(async (tx) => {
      await tx.auditLog.deleteMany({ where: { actorId: { in: users } } });
      await tx.user.deleteMany({ where: { id: { in: users } } });
    });
    await prisma.$disconnect(); await disconnectFixtureDatabase();
  }
}

void main().catch((error: unknown) => {
  if (error instanceof assert.AssertionError) console.error(`Concurrent refresh verification failed: ${error.message}`);
  console.error(JSON.stringify(fixtureFailureDiagnostics(error))); process.exitCode = 1;
});
