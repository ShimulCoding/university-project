// Student list rules on sign-up and who may change the list; and that students
// sharing one network address do not lock each other out.
// Run on the isolated fixture database (scripts/production/verify-backend-suites.sh).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { RoleCode } from "@prisma/client";

import { createApp } from "../src/app";
import { prisma } from "../src/config/prisma";
import { authService } from "../src/modules/auth/services/auth.service";
import { rolesService } from "../src/modules/roles/services/roles.service";
import { studentRosterService } from "../src/modules/student-roster/student-roster.service";
import { usersService } from "../src/modules/users/services/users.service";
import type { AuthenticatedUser } from "../src/types/auth";
import { hashPassword } from "../src/utils/password";
import { disconnectFixtureDatabase, fixtureFailureDiagnostics, fixturePrisma, verifyFixtureDatabase } from "./helpers/fixture-database";

const run = randomUUID().replaceAll("-", "").slice(0, 10);
const users: string[] = [];
let checks = 0;
function check(value: unknown, message: string) { assert(value, message); checks++; }
const id = (n: number) => `Q${run}-${n}`;
const mail = (n: number) => `roster-${n}-${run}@example.com`;
const password = `Roster-${run}!`;
const signUp = (studentId: string, email: string) => authService.register({ fullName: "Roster student", email, password, studentId, batch: "2026", department: "CSE", section: "A" })
  .then((session) => { users.push(session.user.id); return session; });
async function refused(action: Promise<unknown>, status: number, text?: RegExp) {
  const result = await action.then(() => null, (error: { statusCode?: number; message?: string }) => error);
  return result?.statusCode === status && (!text || text.test(result.message ?? ""));
}

async function main() {
  await verifyFixtureDatabase();
  await rolesService.ensureRoleCatalog();
  const server = createApp().listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address(); assert(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}/api`;
  try {
    const adminRole = await prisma.role.findUniqueOrThrow({ where: { code: RoleCode.SYSTEM_ADMIN } });
    const account = await prisma.user.create({ data: { fullName: "Roster admin", email: `roster-admin-${run}@example.com`, passwordHash: await hashPassword(password), roles: { create: { roleId: adminRole.id } } } });
    users.push(account.id);
    const admin: AuthenticatedUser = { id: account.id, fullName: account.fullName, email: account.email, status: "ACTIVE", roles: [RoleCode.SYSTEM_ADMIN], eventRoles: [] };

    // Without a list, sign-up works as before.
    check((await studentRosterService.summary()).entries === 0, "A new site must start without a list");
    const first = await signUp(id(0), mail(0));

    const imported = await studentRosterService.importRoster(admin, { text: `Student ID,Email\n${id(1)},${mail(1)}\n${id(2)},${mail(2)}\n${id(3)}`, mode: "replace" });
    check(imported.entries === 3 && imported.withoutEmail === 1, "The import must report what is on the list");
    check(await refused(signUp(id(1), mail(99)), 400, /student list/i), "Someone else's email must not claim a listed ID");
    check(await refused(signUp(id(50), mail(50)), 400, /student list/i), "An ID outside the list must be refused");
    const mismatch = await signUp(id(1), mail(99)).catch((error: Error) => error.message), unknown = await signUp(id(50), mail(50)).catch((error: Error) => error.message);
    check(mismatch === unknown && !String(mismatch).includes(mail(1)), "The refusal must not reveal which part was wrong or the listed email");
    check(Boolean(await signUp(id(1), mail(1).toUpperCase())), "The listed student must be able to sign up");
    check(Boolean(await signUp(id(3), mail(3))), "An entry without an email checks the ID only");
    check(Boolean(await authService.login({ studentId: id(0), password })), "Accounts made before the list must keep working");

    // Adding keeps earlier entries; replacing removes them; clearing turns the check off.
    await studentRosterService.importRoster(admin, { text: `${id(4)},${mail(4)}`, mode: "add" });
    check((await studentRosterService.summary()).entries === 4, "Adding must keep the earlier entries");
    await studentRosterService.importRoster(admin, { text: `${id(5)},${mail(5)}`, mode: "replace" });
    check(await refused(signUp(id(2), mail(2)), 400), "Replacing must remove entries that are not on the new list");
    await studentRosterService.importRoster(admin, { text: `${id(2)},${mail(2)}`, mode: "add" });
    check(Boolean(await signUp(id(2), mail(2))), "A removed entry can be added again");
    check(await refused(studentRosterService.importRoster(admin, { text: `${id(6)},${mail(6)}\nx,${mail(7)}`, mode: "replace" }), 400, /line 2/i), "A bad line must be named and nothing imported");
    check((await studentRosterService.summary()).entries === 2, "A refused import must change nothing");
    await studentRosterService.clear(admin);
    check(Boolean(await signUp(id(60), mail(60))), "Clearing the list must turn the check off");
    check(await prisma.auditLog.count({ where: { actorId: admin.id, action: { in: ["students.roster.import", "students.roster.clear"] } } }) === 5, "Every list change must be audited");

    // Administrators must be able to find one student among thousands.
    const found = async (search: string) => (await usersService.listUsers({ search })).users.map((user) => user.studentId);
    check((await found(id(2))).join() === id(2), "Accounts must be found by Student ID");
    check((await found(mail(1).toUpperCase())).join() === id(1), "Accounts must be found by email, ignoring case");
    check((await found(`%${run}%`)).length === 0 && (await found("no such person")).length === 0, "Search text must be literal");

    const cookie = `mu_access_token=${first.accessToken}; mu_refresh_token=${first.refreshToken}`;
    for (const [method, path, body] of [["GET", "/student-roster"], ["POST", "/student-roster/import", { text: id(9), mode: "replace" }], ["POST", "/student-roster/clear"]] as const) {
      const init = { method, headers: { "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) };
      check((await fetch(base + path, init)).status === 401, `Signed-out ${method} ${path} must be refused`);
      check((await fetch(base + path, { ...init, headers: { ...init.headers, Cookie: cookie } })).status === 403, `A student's ${method} ${path} must be refused`);
    }

    // Everything below arrives from one address, like phones behind one mobile network.
    const refresh = async (token: string) => {
      const response = await fetch(`${base}/auth/refresh`, { method: "POST", headers: { Cookie: `mu_refresh_token=${token}` } });
      const next = response.headers.getSetCookie().map((item) => /^mu_refresh_token=([^;]+)/.exec(item)?.[1]).find(Boolean);
      return { status: response.status, token: next ?? token };
    };
    const tokens = await Promise.all([0, 1, 2, 3].map(async (n) => { const session = await authService.login({ studentId: id(n), password }); assert("refreshToken" in session); return session.refreshToken; }));
    const statuses = (await Promise.all(tokens.map(async (token) => { const seen: number[] = []; for (let i = 0; i < 12; i++) { const result = await refresh(token); seen.push(result.status); token = result.token; } return seen; }))).flat();
    check(statuses.length === 48 && statuses.every((status) => status === 200), `Four students on one address must all keep their sessions (got ${[...new Set(statuses)].map((status) => `${status}x${statuses.filter((item) => item === status).length}`).join(", ")})`);
    let own = tokens[0]!; const session = await authService.login({ studentId: id(1), password }); assert("refreshToken" in session); own = session.refreshToken;
    let last = 200; for (let i = 0; i < 20 && last === 200; i++) { const result = await refresh(own); last = result.status; own = result.token; }
    check(last === 429, "One account must still be limited");
    const forged: number[] = []; for (let i = 0; i < 31; i++) forged.push((await refresh(`forged-${i}`)).status);
    check(forged.slice(0, 30).every((status) => status === 401) && forged[30] === 429, "Made-up sessions must share the address limit");

    const attempt = () => fetch(`${base}/auth/register`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }).then((response) => response.status);
    const attempts: number[] = []; for (let i = 0; i < 61; i++) attempts.push(await attempt());
    check(attempts.slice(0, 60).every((status) => status === 400) && attempts[60] === 429, "One address gets 60 sign-up attempts, then waits");
    const recovery: number[] = []; for (let i = 0; i < 31; i++) recovery.push(await fetch(`${base}/auth/forgot-password`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }).then((response) => response.status));
    check(recovery[29] === 400 && recovery[30] === 429, "One address gets 30 forgotten-password attempts, then waits");
    console.log(`Student roster verification passed (${checks} checks).`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fixturePrisma.$transaction(async (tx) => {
      await tx.auditLog.deleteMany({ where: { actorId: { in: users } } });
      await tx.studentRosterEntry.deleteMany({ where: { studentId: { startsWith: `Q${run}` } } });
      await tx.user.deleteMany({ where: { id: { in: users } } });
    });
    await prisma.$disconnect(); await disconnectFixtureDatabase();
  }
}

void main().catch((error: unknown) => {
  if (error instanceof assert.AssertionError) console.error(`Student roster verification failed: ${error.message}`);
  console.error(JSON.stringify(fixtureFailureDiagnostics(error))); process.exitCode = 1;
});
