// Passwords, one-time links, lost authenticators, own details and the one sign-in
// for all event teams, mostly over HTTP as each person would do it.
// Run on the isolated fixture database (scripts/production/verify-backend-suites.sh).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { generate } from "otplib";
import { EventStatus, RoleCode } from "@prisma/client";

import { createApp } from "../src/app";
import { mailer } from "../src/config/mailer";
import { prisma } from "../src/config/prisma";
import { rolesService } from "../src/modules/roles/services/roles.service";
import { restoreAdminAccess, RestoreRefused } from "../src/operator/restore-admin-access";
import { hashPassword } from "../src/utils/password";
import { disconnectFixtureDatabase, fixtureFailureDiagnostics, fixturePrisma, verifyFixtureDatabase } from "./helpers/fixture-database";
import { createFixtureMfa } from "./helpers/mfa-fixtures";

const run = randomUUID();
const password = `First-${run}!`;
const email = (name: string) => `accounts-${name}-${run}@example.com`;
let checks = 0;
function check(value: unknown, message: string) { assert(value, message); checks++; }

type Json = Record<string, any>;

async function main() {
  await verifyFixtureDatabase();
  await rolesService.ensureRoleCatalog();
  const server = createApp().listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address(); assert(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}/api`;
  const originalMailer = mailer.sendPasswordResetEmail;
  const mails: Array<{ to: string; link: string }> = [];
  mailer.sendPasswordResetEmail = async (to, link) => { mails.push({ to, link }); };

  /** One browser: keeps its cookies between requests. */
  function browser() {
    const jar = new Map<string, string>();
    return async (method: string, path: string, body?: unknown, expected = 200): Promise<Json> => {
      const response = await fetch(base + path, {
        method,
        headers: { Cookie: [...jar].map(([name, value]) => `${name}=${value}`).join("; "), ...(body ? { "Content-Type": "application/json" } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      for (const cookie of response.headers.getSetCookie()) {
        const [, name, value] = /^([^=]+)=([^;]*)/.exec(cookie)!;
        if (value && !/Expires=Thu, 01 Jan 1970/i.test(cookie)) jar.set(name!, value); else jar.delete(name!);
      }
      const text = await response.text();
      check(response.status === expected, `${method} ${path}: expected ${expected}, got ${response.status} ${text.slice(0, 200)}`);
      return text ? JSON.parse(text) : {};
    };
  }
  const tokenOf = (link: string) => {
    const url = new URL(link);
    check(url.pathname === "/reset-password" && !url.search, "The secret of a link stays behind the #");
    return new URLSearchParams(url.hash.slice(1)).get("token")!;
  };
  const choosePassword = (link: string, newPassword: string, expected = 200) => browser()("POST", "/auth/reset-password", { token: tokenOf(link), newPassword }, expected);

  try {
    const passwordHash = await hashPassword(password);
    const adminRole = await prisma.role.findUniqueOrThrow({ where: { code: RoleCode.SYSTEM_ADMIN } });
    const studentRole = await prisma.role.findUniqueOrThrow({ where: { code: RoleCode.GENERAL_STUDENT } });
    const adminUser = await prisma.user.create({ data: { fullName: "Accounts Admin", email: email("admin"), passwordHash, roles: { create: { roleId: adminRole.id } } } });
    const studentUser = await prisma.user.create({ data: { fullName: "Accounts Student", email: email("student"), studentId: `A${run.slice(0, 20)}`, batch: "60", department: "CSE", section: "A", passwordHash, roles: { create: { roleId: studentRole.id } } } });
    const codes = await createFixtureMfa(adminUser, run);
    const admin = browser();
    check((await admin("POST", "/auth/internal-login", { email: adminUser.email, password })).mode === "VERIFY", "The admin needs the second step");
    await admin("POST", "/auth/mfa/verify", { code: codes[0] });
    const phone = browser(), laptop = browser();
    for (const device of [phone, laptop]) await device("POST", "/auth/login", { studentId: studentUser.studentId, password });

    // Own details and own password.
    const changed = await phone("PATCH", "/users/me", { batch: "61", section: "B", fullName: "Somebody Else", studentId: "X-1" });
    check(changed.user.batch === "61" && changed.user.section === "B" && changed.user.department === "CSE", "A student corrects batch and section");
    check(changed.user.fullName === "Accounts Student" && changed.user.studentId === studentUser.studentId, "Name and Student ID stay with the System Admin");
    await phone("PATCH", "/users/me", { fullName: "Somebody Else" }, 400);
    await admin("PATCH", "/users/me", { batch: "61" }, 403);
    await browser()("PATCH", "/users/me", { batch: "61" }, 401);
    const second = `Second-${run}!`;
    await phone("POST", "/auth/change-password", { currentPassword: "Not-the-password", newPassword: second }, 403);
    await phone("POST", "/auth/change-password", { currentPassword: password, newPassword: password }, 400);
    await phone("POST", "/auth/change-password", { currentPassword: password, newPassword: "short" }, 400);
    await browser()("POST", "/auth/change-password", { currentPassword: password, newPassword: second }, 401);
    await phone("POST", "/auth/change-password", { currentPassword: password, newPassword: second });
    await phone("GET", "/auth/me");
    await phone("POST", "/auth/refresh");
    await laptop("GET", "/auth/me", undefined, 401);
    await laptop("POST", "/auth/refresh", undefined, 401);
    await browser()("POST", "/auth/login", { studentId: studentUser.studentId, password }, 401);
    await browser()("POST", "/auth/login", { studentId: studentUser.studentId, password: second });

    // Forgotten password: the email address is enough, and tells nothing to strangers.
    const strangers = await browser()("POST", "/auth/forgot-password", { email: email("nobody") });
    const wrongId = await browser()("POST", "/auth/forgot-password", { email: studentUser.email, studentId: "SOMEBODY-ELSE" });
    check(mails.length === 0, "No email without an exact match");
    for (let i = 0; i < 4; i++) check((await browser()("POST", "/auth/forgot-password", { email: studentUser.email.toUpperCase() })).message === strangers.message, "The answer never shows whether the account exists");
    check(wrongId.message === strangers.message && mails.length === 3 && mails.every((mail) => mail.to === studentUser.email), `Three emails in an hour, then no more (${mails.length})`);
    const third = `Third-${run}!`;
    check((await choosePassword(mails[2]!.link, third)).signInPath === "/my", "A student goes back to the student sign-in");
    await choosePassword(mails[1]!.link, `Stolen-${run}!`, 400);
    await phone("GET", "/auth/me", undefined, 401);

    // A System Admin helps somebody who cannot get in.
    const help = { userId: studentUser.id, currentPassword: password, identityConfirmed: true };
    const student = browser(); await student("POST", "/auth/login", { studentId: studentUser.studentId, password: third });
    await student("POST", "/auth/password-links", { ...help, currentPassword: third }, 403);
    await admin("POST", "/auth/password-links", { ...help, currentPassword: "Not-the-password" }, 403);
    await admin("POST", "/auth/password-links", { userId: studentUser.id, currentPassword: password }, 400);
    await admin("POST", "/auth/password-links", { ...help, userId: adminUser.id }, 400);
    const older = await admin("POST", "/auth/password-links", help, 201);
    const newer = await admin("POST", "/auth/password-links", help, 201);
    check(newer.emailed === false && new Date(newer.expiresAt).getTime() > Date.now() + 47 * 3600_000, "The link is for two days and says that no email was sent");
    await choosePassword(older.link, `Older-${run}!`, 400);
    await student("GET", "/auth/me"); // Making a link signs nobody out; using it does.
    const fourth = `Fourth-${run}!`;
    await choosePassword(newer.link, fourth);
    await student("GET", "/auth/me", undefined, 401);
    await prisma.user.update({ where: { id: studentUser.id }, data: { status: "SUSPENDED" } });
    await admin("POST", "/auth/password-links", help, 409);
    await prisma.user.update({ where: { id: studentUser.id }, data: { status: "ACTIVE" } });

    // New accounts get a link; nobody types a password for somebody else.
    const created = await admin("POST", "/users", { fullName: "Accounts Created", email: email("created"), studentId: `C${run.slice(0, 20)}`, roleCodes: ["GENERAL_STUDENT"] }, 201);
    check(created.passwordLink.link && !JSON.stringify(created.user).includes("passwordHash"), "A new account comes with a link and without secrets");
    await choosePassword(created.passwordLink.link, password);
    await browser()("POST", "/auth/login", { studentId: `C${run.slice(0, 20)}`, password });
    const roles = ["EVENT_ADMIN", "EVENT_MANAGEMENT_USER", "FINANCIAL_CONTROLLER", "ORGANIZATIONAL_APPROVER"];
    const draft = await admin("POST", "/events", {
      title: `Accounts ${run}`, description: "An event with a new team", startsAt: new Date(Date.now() + 86400_000).toISOString(), endsAt: new Date(Date.now() + 90000_000).toISOString(),
      status: "DRAFT", teamMembers: roles.map((roleCode, i) => ({ roleCode, email: email(`team${i}`), fullName: `Accounts Team ${i}` })),
    }, 201);
    check(draft.newAccounts.length === 4 && draft.newAccounts.every((account: Json) => account.link && account.fullName), "Four new people, four links");
    const reviewer = { roleCode: "COMPLAINT_REVIEW_AUTHORITY", email: email("reviewer") };
    await admin("POST", `/events/${draft.event.slug}/team-members`, reviewer, 400);
    check((await admin("POST", `/events/${draft.event.slug}/team-members`, { ...reviewer, fullName: "Accounts Reviewer" })).newAccounts.length === 1, "A new team member gets a link too");
    const next = await admin("POST", "/events", { title: `Accounts next ${run}`, description: "The same team again", status: "DRAFT", teamMembers: roles.map((roleCode, i) => ({ roleCode, email: email(`team${i}`) })) }, 201);
    check(next.newAccounts.length === 0, "People who have an account need no link");

    // The first sign-in of a team member: link and code come together, no event is chosen.
    const finance = await prisma.user.findUniqueOrThrow({ where: { email: email("team2") } });
    const forFinance = { userId: finance.id, currentPassword: password, identityConfirmed: true };
    const setup = await admin("POST", "/auth/mfa/enrollment-grants", forFinance, 201);
    check((await choosePassword(draft.newAccounts[2].link, password)).signInPath === "/dashboard/my-events", "Team members go to the team sign-in");
    async function enroll(code: string) {
      const device = browser();
      check((await device("POST", "/auth/event-team-login", { email: finance.email, password })).mode === "ENROLL", "Without an authenticator the setup starts");
      const { secret, uri } = await device("POST", "/auth/mfa/start-enrollment", { enrollmentCode: code });
      check(uri.startsWith("otpauth://totp/") && uri.includes(secret), "The picture holds the same key");
      const { recoveryCodes } = await device("POST", "/auth/mfa/verify", { code: await generate({ secret }) });
      check(recoveryCodes.length === 8, "Eight recovery codes");
      return { device, recoveryCodes };
    }
    const first = await enroll(setup.code);
    const me = await first.device("GET", "/auth/me");
    check(me.user.eventRoles.length === 2 && me.user.mfaEnrolled, "One sign-in shows both events, also drafts");
    await browser()("POST", "/auth/event-team-login", { email: finance.email, password, eventLookupKey: "no-such-event" }, 404);
    await browser()("POST", "/auth/event-team-login", { email: studentUser.email, password: fourth }, 403);
    await browser()("POST", "/auth/event-team-login", { email: adminUser.email, password }, 403);
    await first.device("PATCH", "/users/me", { batch: "61" }, 403);

    // The phone is lost, together with the recovery codes.
    await admin("POST", "/auth/mfa/enrollment-grants", forFinance, 409);
    await first.device("POST", "/auth/mfa/enrollment-grants", { ...forFinance, replaceExisting: true }, 403);
    await admin("POST", "/auth/mfa/enrollment-grants", { ...forFinance, currentPassword: "Not-the-password", replaceExisting: true }, 403);
    await first.device("GET", "/auth/me");
    const waiting = browser();
    check((await waiting("POST", "/auth/event-team-login", { email: finance.email, password })).mode === "VERIFY", "The old authenticator still counts");
    const replacement = await admin("POST", "/auth/mfa/enrollment-grants", { ...forFinance, replaceExisting: true }, 201);
    check(replacement.replaced && !replacement.email, "The old authenticator is replaced");
    await first.device("GET", "/auth/me", undefined, 401);
    await waiting("POST", "/auth/mfa/verify", { code: first.recoveryCodes[0] }, 401);
    const again = browser();
    await again("POST", "/auth/event-team-login", { email: finance.email, password });
    await again("POST", "/auth/mfa/verify", { code: first.recoveryCodes[1] }, 401);
    await again("GET", "/auth/me", undefined, 401);
    const renewed = await enroll(replacement.code);
    check(first.recoveryCodes.every((code: string) => !renewed.recoveryCodes.includes(code)), "New recovery codes");
    const factor = await prisma.mfaFactor.findUniqueOrThrow({ where: { userId: finance.id } });
    check(!factor.resetAt && await prisma.mfaRecoveryCode.count({ where: { userId: finance.id, usedAt: null } }) === 8, "Only the new authenticator and its codes work");
    const history = (await prisma.auditLog.findMany({ where: { entityId: finance.id, action: { startsWith: "auth.mfa." } } })).map((entry) => entry.action);
    check(["auth.mfa.enrollment_grant", "auth.mfa.enrolled", "auth.mfa.reset"].every((action) => history.includes(action)), "Every step is in the audit log");

    // The person who runs the server helps a System Admin whom nobody else can help.
    for (const wrong of [studentUser.email, email("nobody"), ""]) await assert.rejects(() => restoreAdminAccess(wrong), RestoreRefused);
    const restored = await restoreAdminAccess(adminUser.email);
    await admin("GET", "/auth/me", undefined, 401);
    await browser()("POST", "/auth/internal-login", { email: adminUser.email, password });
    const adminPassword = `Restored-${run}!`;
    check((await choosePassword(restored.link, adminPassword)).signInPath === "/dashboard", "A System Admin goes to the System Admin sign-in");
    const back = browser();
    check((await back("POST", "/auth/internal-login", { email: adminUser.email, password: adminPassword })).mode === "ENROLL", "The old authenticator is gone");
    const { secret } = await back("POST", "/auth/mfa/start-enrollment", { enrollmentCode: restored.code });
    await back("POST", "/auth/mfa/verify", { code: await generate({ secret }) });
    await back("GET", "/users");
    check(await prisma.event.count({ where: { title: { contains: run }, status: EventStatus.DRAFT } }) === 2, "Both events are drafts");
    console.log(`Accounts verification passed (${checks} checks).`);
  } finally {
    mailer.sendPasswordResetEmail = originalMailer;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fixturePrisma.$transaction(async (tx) => {
      const users = (await tx.user.findMany({ where: { email: { contains: run } }, select: { id: true } })).map((user) => user.id);
      const events = (await tx.event.findMany({ where: { title: { contains: run } }, select: { id: true } })).map((event) => event.id);
      await tx.auditLog.deleteMany({ where: { OR: [{ actorId: { in: users } }, { entityId: { in: users } }, { eventId: { in: events } }] } });
      await tx.event.deleteMany({ where: { id: { in: events } } });
      await tx.user.deleteMany({ where: { id: { in: users } } });
    });
    await prisma.$disconnect(); await disconnectFixtureDatabase();
  }
}

void main().catch((error: unknown) => {
  if (error instanceof assert.AssertionError) console.error(`Accounts verification failed: ${error.message}`);
  console.error(JSON.stringify(fixtureFailureDiagnostics(error))); process.exitCode = 1;
});
