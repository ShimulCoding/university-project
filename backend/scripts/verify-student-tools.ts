// Cancelling a registration, the two spreadsheet downloads, and courtesy emails.
// Run on the isolated fixture database (scripts/production/verify-backend-suites.sh).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { EventStatus, ExpenseRecordState, IncomeSourceType, IncomeState, Prisma, RoleCode } from "@prisma/client";

import { createApp } from "../src/app";
import { env } from "../src/config/env";
import { buildNotificationEmail, mailer, type NotificationEmail } from "../src/config/mailer";
import { prisma } from "../src/config/prisma";
import { authService } from "../src/modules/auth/services/auth.service";
import { paymentsService } from "../src/modules/payments/services/payments.service";
import { registrationsService } from "../src/modules/registrations/services/registrations.service";
import { rolesService } from "../src/modules/roles/services/roles.service";
import type { AuthenticatedUser } from "../src/types/auth";
import { hashPassword } from "../src/utils/password";
import { disconnectFixtureDatabase, fixtureFailureDiagnostics, fixturePrisma, verifyFixtureDatabase } from "./helpers/fixture-database";

const run = randomUUID().replaceAll("-", "").slice(0, 10);
const password = `Tools-${run}!`;
const users: string[] = [], events: string[] = [];
let checks = 0;
function check(value: unknown, message: string) { assert(value, message); checks++; }

async function student(index: number, fullName = `Tools student ${index}`) {
  const studentId = `T${run}-${index}`;
  const session = await authService.register({ fullName, email: `tools-${index}-${run}@example.com`, password, studentId, batch: "2026", department: "CSE", section: "A" });
  users.push(session.user.id);
  const actor: AuthenticatedUser = { id: session.user.id, fullName, email: session.user.email, status: "ACTIVE", roles: [RoleCode.GENERAL_STUDENT], eventRoles: [] };
  return { actor, studentId, cookie: `mu_access_token=${session.accessToken}` };
}
type Student = Awaited<ReturnType<typeof student>>;

async function event(name: string, data: { capacity?: number } = {}) {
  const created = await prisma.event.create({ data: { title: `Tools ${name}`, slug: `tools-${name}-${run}`, status: EventStatus.PUBLISHED, ...data } });
  events.push(created.id);
  return created;
}
async function staff(roleCode: RoleCode, eventId: string): Promise<AuthenticatedUser> {
  const account = await prisma.user.create({ data: { fullName: `Tools ${roleCode}`, email: `tools-${roleCode.toLowerCase()}-${eventId}@example.com`, passwordHash: await hashPassword(password) } });
  users.push(account.id);
  await prisma.eventTeamMember.create({ data: { eventId, userId: account.id, roleCode } });
  return { id: account.id, fullName: account.fullName, email: account.email, status: "ACTIVE", roles: [], eventRoles: [{ eventId, roleCode }] } as unknown as AuthenticatedUser;
}
const join = (who: Student, eventId: string, phone?: string) => registrationsService.createRegistration(who.actor, { eventId, studentId: who.studentId, ...(phone ? { phone } : {}) });
const cancel = (who: Student, registrationId: string) => registrationsService.cancelOwnRegistration(who.actor, registrationId);
const pay = (who: Student, registrationId: string, amount = "150.50") => paymentsService.submitPaymentProof(who.actor, registrationId, { externalChannel: "bKash", transactionReference: "0123456789", amount } as never, undefined);
async function refused(action: Promise<unknown>, status: number) {
  return action.then(() => false, (error: { statusCode?: number }) => error.statusCode === status);
}
/** Reads our own CSV back, so the checks see what a spreadsheet sees. */
function readCsv(csv: string) {
  assert(csv.startsWith("\uFEFF"), "The file must start with the mark that makes Excel read Bengali");
  const [header, ...rows] = csv.slice(1).trimEnd().split("\r\n").map((line) => [...line.matchAll(/"((?:[^"]|"")*)"/g)].map((cell) => cell[1]!.replaceAll('""', '"')));
  return rows.map((row) => Object.fromEntries(header!.map((name, index) => [name, row[index]])));
}

async function main() {
  await verifyFixtureDatabase();
  await rolesService.ensureRoleCatalog();
  const sent: NotificationEmail[] = [];
  const originalSend = mailer.sendNotificationEmail;
  const originalError = console.error;
  const setting = env as { EMAIL_NOTIFICATIONS: string };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
  mailer.sendNotificationEmail = async (message) => { sent.push(message); };
  const server = createApp().listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address(); assert(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}/api`;
  try {
    const [first, second, third] = [await student(0), await student(1, `=HYPERLINK("http://bad.example","x")`), await student(2, "রহিম, উদ্দিন")];

    // Cancelling gives the seat back and leaves history behind.
    const small = await event("small", { capacity: 1 });
    const seat = await join(first, small.id);
    check(seat.canCancel === true, "An unpaid registration can be cancelled");
    check(await refused(join(second, small.id), 409), "The event is full");
    check(await refused(cancel(second, seat.id), 404), "Another student's registration must look missing");
    await cancel(first, seat.id);
    check(await refused(cancel(first, seat.id), 404), "Cancelling twice must be refused");
    check(await refused(registrationsService.getRegistrationById(first.actor, seat.id), 404), "A cancelled registration is gone for the student");
    check((await registrationsService.listMyRegistrations(first.actor.id, {})).registrations.length === 0, "It must leave the student's list");
    check(await refused(pay(first, seat.id), 404), "A cancelled registration cannot be paid");
    const taken = await join(second, small.id);
    check(await refused(join(first, small.id), 409), "The freed seat went to someone else");
    const kept = await prisma.registration.findUniqueOrThrow({ where: { id: seat.id } });
    check(kept.cancelledAt !== null, "The cancelled row must stay as history");
    check(await prisma.auditLog.count({ where: { action: "registrations.cancel", entityId: seat.id } }) === 1, "Cancelling must be audited once");
    await cancel(second, taken.id);
    const again = await join(first, small.id);
    check(again.id !== seat.id && again.registrationCode !== seat.registrationCode, "Registering again gives a new registration");
    const copy = { eventId: small.id, participantId: first.actor.id, participantName: "copy", studentId: first.studentId, email: first.actor.email, registrationCode: `COPY-${run}` };
    check(await prisma.registration.create({ data: copy }).then(() => false, (error: { code?: string }) => error.code === "P2002"), "The database allows one live registration per student");

    // Money or a started event ends self-service.
    const main = await event("main");
    const paid = await join(first, main.id, "01711000000");
    const proof = await pay(first, paid.id);
    check(await refused(cancel(first, paid.id), 409), "A registration with a payment proof cannot be cancelled");
    check((await registrationsService.getRegistrationById(first.actor, paid.id) as { canCancel?: boolean }).canCancel === false, "The page must know that");
    const started = await event("started");
    const late = await join(first, started.id);
    await prisma.event.update({ where: { id: started.id }, data: { startsAt: new Date(Date.now() - 60_000) } });
    check(await refused(cancel(first, late.id), 409), "Cancelling after the start must be refused");
    await prisma.event.update({ where: { id: started.id }, data: { startsAt: null, status: EventStatus.IN_PROGRESS } });
    check(await refused(cancel(first, late.id), 409), "Cancelling a running event must be refused");

    // Cancel and pay at the same moment: exactly one of them may win.
    const winners = new Set<string>();
    for (let round = 0; round < 8; round++) {
      const race = await event(`race-${round}`);
      const mine = await join(third, race.id);
      const late = round % 2 ? 0 : 6; // let each side start first
      const [cancelled, submitted] = await Promise.allSettled([
        new Promise((resolve) => setTimeout(resolve, late)).then(() => cancel(third, mine.id)),
        new Promise((resolve) => setTimeout(resolve, 6 - late)).then(() => pay(third, mine.id)),
      ]);
      const row = await prisma.registration.findUniqueOrThrow({ where: { id: mine.id }, include: { paymentProofs: true } });
      check((cancelled.status === "fulfilled") !== (submitted.status === "fulfilled"), `Round ${round}: exactly one of cancel and payment must win`);
      check(row.cancelledAt ? row.paymentProofs.length === 0 : row.paymentProofs.length === 1, `Round ${round}: a cancelled registration must never hold a payment`);
      winners.add(cancelled.status);
    }

    // Registration list for a spreadsheet.
    await join(second, main.id, "+8801711000001");
    const bengali = await join(third, main.id);
    const [finance, organizer, approver, outsider] = [await staff(RoleCode.FINANCIAL_CONTROLLER, main.id), await staff(RoleCode.EVENT_MANAGEMENT_USER, main.id), await staff(RoleCode.ORGANIZATIONAL_APPROVER, main.id), await staff(RoleCode.FINANCIAL_CONTROLLER, small.id)];
    await paymentsService.decidePaymentProof(finance, proof.id, { decision: "APPROVE" });
    const file = await registrationsService.exportEventRegistrations(finance, main.id);
    const rows = readCsv(file.csv);
    check(rows.length === 3 && /^registrations-tools-main-[a-z0-9]+-\d{4}-\d\d-\d\d\.csv$/.test(file.fileName), "Every live registration must be in the file");
    check(rows[0]!["Verified amount (BDT)"] === "150.50" && rows[0]!["Transaction reference"] === "\t0123456789" && rows[0]!.Phone === "\t01711000000", "Finance sees amounts, and leading zeros survive Excel");
    check(rows[1]!.Name === `'=HYPERLINK("http://bad.example","x")` && rows[1]!.Phone === "'+8801711000001", "Text from students must never run as a formula");
    check(rows[2]!.Name === "রহিম, উদ্দিন" && rows[2]!["Registration code"] === bengali.registrationCode, "Bengali names and commas must survive");
    const organizerRows = readCsv((await registrationsService.exportEventRegistrations(organizer, main.id)).csv);
    check(organizerRows.length === 3 && !("Verified amount (BDT)" in organizerRows[0]!) && !("Transaction reference" in organizerRows[0]!), "Organizers get the list without payment references");
    const emptied = readCsv((await registrationsService.exportEventRegistrations(outsider, small.id)).csv);
    check(emptied.length === 1 && emptied[0]!["Registration code"] === again.registrationCode, "Cancelled registrations must not be in the file");
    for (const who of [approver, outsider, first.actor]) check(await refused(registrationsService.exportEventRegistrations(who, main.id), 403), "Only the event's own organizers and finance may download it");

    // Accounts file.
    const income = { eventId: main.id, sourceType: IncomeSourceType.SPONSOR, sourceLabel: "Sponsor" };
    await prisma.incomeRecord.createMany({ data: [{ ...income, amount: "1000.00", state: IncomeState.VERIFIED }, { ...income, amount: "77.00", state: IncomeState.RECORDED }] });
    const expense = { eventId: main.id, category: "Food", description: "@lunch" };
    await prisma.expenseRecord.createMany({ data: [{ ...expense, amount: "400.25", state: ExpenseRecordState.SETTLED }, { ...expense, amount: "33.00", state: ExpenseRecordState.VOIDED }] });
    const ledger = readCsv((await paymentsService.exportEventLedger(finance, main.id)).csv);
    const total = (column: string) => ledger.filter((row) => row["Counted in totals"] === "Yes").reduce((sum, row) => sum.plus(row[column] || 0), new Prisma.Decimal(0)).toFixed(2);
    check(ledger.length === 5 && total("Money in (BDT)") === "1150.50" && total("Money out (BDT)") === "400.25", "Counted rows must add up to the event's totals");
    check(ledger.some((row) => row.Status === "VOIDED" && row["Counted in totals"] === "No") && ledger.every((row) => !row.Details!.startsWith("@")), "Voided entries stay visible but uncounted, and text stays text");
    for (const who of [outsider, first.actor]) check(await refused(paymentsService.exportEventLedger(who, main.id), 403), "The accounts file is for the event's finance readers");
    check(await prisma.auditLog.count({ where: { eventId: main.id, action: { in: ["registrations.export", "accounts.export"] } } }) === 3, "Every download must be audited");

    for (const path of [`/registrations/event/${main.id}/export`, `/payments/event/${main.id}/ledger-export`]) {
      check((await fetch(base + path)).status === 401, `${path} needs a signed-in user`);
      check((await fetch(base + path, { headers: { Cookie: first.cookie } })).status === 403, `${path} must refuse students`);
    }
    const open = await join(first, (await event("http")).id);
    check((await fetch(`${base}/registrations/${open.id}/cancel`, { method: "POST" })).status === 401, "Cancelling needs a signed-in user");
    check((await fetch(`${base}/registrations/${open.id}/cancel`, { method: "POST", headers: { Cookie: second.cookie } })).status === 404, "Cancelling someone else's registration must be refused");
    check((await fetch(`${base}/registrations/${open.id}/cancel`, { method: "POST", headers: { Cookie: first.cookie } })).status === 200, "The owner can cancel over the API");

    // Courtesy emails.
    check(sent.length === 0, "Nothing is sent while the setting is off");
    setting.EMAIL_NOTIFICATIONS = "payments";
    const mailEvent = await event("mail");
    const mailed = await join(second, mailEvent.id);
    const mailFinance = await staff(RoleCode.FINANCIAL_CONTROLLER, mailEvent.id);
    const unclear = await pay(second, mailed.id);
    await settle();
    check(sent.length === 0, "The payments setting does not mail registrations");
    await paymentsService.decidePaymentProof(mailFinance, unclear.id, { decision: "REJECT", remark: "<b>Photo is not clear</b>" });
    await settle();
    check(sent.length === 1 && sent[0]!.to === second.actor.email && sent[0]!.link.endsWith(`/registrations/${mailed.id}`) && sent[0]!.paragraphs.some((text) => text.includes("Photo is not clear")), "A refused payment must be mailed with the reason");
    check(await refused(paymentsService.decidePaymentProof(mailFinance, unclear.id, { decision: "APPROVE" }), 409), "A second decision is refused");
    await settle();
    check(sent.length === 1, "A refused decision sends nothing");
    setting.EMAIL_NOTIFICATIONS = "all";
    await join(third, mailEvent.id); await settle();
    check(Number(sent.length) === 2 && sent[1]!.to === third.actor.email, "The all setting also mails registrations");
    const failures: string[] = [];
    mailer.sendNotificationEmail = async () => { throw new Error(`secret ${first.actor.email}`); };
    console.error = (...parts: unknown[]) => { failures.push(parts.join(" ")); };
    check(Boolean(await join(first, mailEvent.id)), "A mail failure must not fail the registration");
    await settle();
    console.error = originalError;
    check(failures.length === 1 && !failures[0]!.includes("@"), "The failure log must not contain the address");
    const built = buildNotificationEmail({ to: "a@example.com", subject: "Hi\r\nBcc: x@example.com", heading: "<script>", paragraphs: [`"quoted" & <img>`], link: "https://example.com/registrations/1", linkLabel: "Open" });
    check(!/[\r\n]/.test(built.subject) && !built.html.includes("<script>") && !built.html.includes("<img>") && built.html.includes("&lt;img&gt;"), "Event names and remarks must not change the email");
    console.log(`Student tools verification passed (${checks} checks; race winners: ${[...winners].map((status) => status === "fulfilled" ? "cancel" : "payment").join(", ")}).`);
  } finally {
    mailer.sendNotificationEmail = originalSend; console.error = originalError;
    await new Promise<void>((resolve) => server.close(() => resolve()));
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
  if (error instanceof assert.AssertionError) console.error(`Student tools verification failed: ${error.message}`);
  console.error(JSON.stringify(fixtureFailureDiagnostics(error))); process.exitCode = 1;
});
