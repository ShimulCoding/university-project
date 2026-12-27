// Event details and fees, reopening registration, removing unpaid students,
// taking back payment decisions and finding reused transaction numbers.
// Run on the isolated fixture database (scripts/production/verify-backend-suites.sh).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { EventStatus, RoleCode } from "@prisma/client";

import { createApp } from "../src/app";
import { prisma } from "../src/config/prisma";
import { authService } from "../src/modules/auth/services/auth.service";
import { eventsService } from "../src/modules/events/services/events.service";
import { updateEventSchema } from "../src/modules/events/validations/events.validation";
import { paymentsService } from "../src/modules/payments/services/payments.service";
import { registrationsService } from "../src/modules/registrations/services/registrations.service";
import { rolesService } from "../src/modules/roles/services/roles.service";
import type { AuthenticatedUser } from "../src/types/auth";
import { hashPassword } from "../src/utils/password";
import { disconnectFixtureDatabase, fixtureFailureDiagnostics, fixturePrisma, verifyFixtureDatabase } from "./helpers/fixture-database";

const run = randomUUID().replaceAll("-", "").slice(0, 10);
const password = `Events-${run}!`;
const users: string[] = [], events: string[] = [];
let checks = 0;
function check(value: unknown, message: string) { assert(value, message); checks++; }
async function refused(action: Promise<unknown>, status: number) {
  return action.then(() => false, (error: { statusCode?: number }) => error.statusCode === status);
}

async function student(index: number) {
  const studentId = `E${run}-${index}`, fullName = `Events student ${index}`;
  const session = await authService.register({ fullName, email: `events-${index}-${run}@example.com`, password, studentId, batch: "2026", department: "CSE", section: "A" });
  users.push(session.user.id);
  const actor: AuthenticatedUser = { id: session.user.id, fullName, email: session.user.email, status: "ACTIVE", roles: [RoleCode.GENERAL_STUDENT], eventRoles: [] };
  return { actor, studentId, cookie: `mu_access_token=${session.accessToken}` };
}
type Student = Awaited<ReturnType<typeof student>>;
async function account(name: string, roles: RoleCode[] = []) {
  const created = await prisma.user.create({ data: { fullName: `Events ${name}`, email: `events-${name.toLowerCase()}-${run}@example.com`, passwordHash: await hashPassword(password) } });
  users.push(created.id);
  for (const code of roles) await prisma.userRole.create({ data: { userId: created.id, roleId: (await prisma.role.findUniqueOrThrow({ where: { code } })).id } });
  return { id: created.id, fullName: created.fullName, email: created.email, status: "ACTIVE", roles, eventRoles: [] } as unknown as AuthenticatedUser;
}
async function assign(user: AuthenticatedUser, eventId: string, roleCode: RoleCode): Promise<AuthenticatedUser> {
  await prisma.eventTeamMember.create({ data: { eventId, userId: user.id, roleCode } });
  return { ...user, eventRoles: [...user.eventRoles, { eventId, roleCode }] } as unknown as AuthenticatedUser;
}
async function event(name: string, data: Record<string, unknown> = {}) {
  const created = await prisma.event.create({ data: { title: `Operations ${name}`, slug: `operations-${name}-${run}`, status: EventStatus.PUBLISHED, ...data } });
  events.push(created.id);
  return created;
}
const join = (who: Student, eventId: string) => registrationsService.createRegistration(who.actor, { eventId, studentId: who.studentId });
const pay = (who: Student, registrationId: string, transactionReference: string, amount?: string) =>
  paymentsService.submitPaymentProof(who.actor, registrationId, { externalChannel: "bKash", transactionReference, ...(amount ? { amount } : {}) } as never, undefined);
/** An edit as the browser sends it, through the same checks. */
const edit = (who: AuthenticatedUser, eventId: string, body: Record<string, unknown>) =>
  eventsService.updateEvent(who, eventId, updateEventSchema.parse({ params: { eventLookupKey: eventId }, body }).body as never);

async function main() {
  await verifyFixtureDatabase();
  await rolesService.ensureRoleCatalog();
  const server = createApp().listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address(); assert(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}/api`;
  try {
    const [first, second, third] = [await student(0), await student(1), await student(2)];
    const admin = await account("Admin", [RoleCode.SYSTEM_ADMIN]);
    const main = await event("main", { capacity: 3 });
    const other = await event("other", { registrationFee: "500", paymentInstructions: "bKash 01700000000" });
    const manager = await assign(await account("Manager"), main.id, RoleCode.EVENT_MANAGEMENT_USER);
    const organizer = await assign(await account("Organizer"), main.id, RoleCode.EVENT_ADMIN);
    const finance = await assign(await account("Finance"), main.id, RoleCode.FINANCIAL_CONTROLLER);
    const otherFinance = await assign(await account("OtherFinance"), other.id, RoleCode.FINANCIAL_CONTROLLER);
    const bothFinance = await assign(await assign(await account("BothFinance"), main.id, RoleCode.FINANCIAL_CONTROLLER), other.id, RoleCode.FINANCIAL_CONTROLLER);

    // Details: a fee needs instructions, and only students who registered read them.
    check(await refused(edit(manager, main.id, { registrationFee: "500" }), 400), "A fee without payment instructions must be refused");
    await edit(manager, main.id, { registrationFee: "500", paymentInstructions: "bKash 01711111111", venue: "Gallery 1", contactInfo: "Rahim 017" });
    check(await refused(edit(manager, main.id, { venue: "Gallery 1" }), 400), "Saving without a change must say so");
    check(await refused(edit(finance, main.id, { venue: "Elsewhere" }), 403), "Finance must not edit the event");
    check(await refused(edit(admin, main.id, { venue: "Elsewhere" }), 403), "The System Admin must not edit a published event");
    const publicText = await (await fetch(`${base}/events/${main.slug}`)).text();
    check(publicText.includes("Gallery 1") && publicText.includes("500.00") && !publicText.includes("01711111111"), "The public page shows venue and fee but not the payment number");
    const mine = await join(first, main.id);
    check(mine.event.paymentInstructions === "bKash 01711111111" && mine.paymentRequired, "A registered student reads how to pay");
    await edit(organizer, main.id, { contactInfo: null });
    check((await eventsService.getManageEvent(organizer, main.id)).contactInfo === null, "A detail can be emptied again");

    // Seats, dates and reopening.
    const twice = await join(second, main.id);
    check(await refused(edit(manager, main.id, { capacity: 1 }), 409), "The seat limit cannot fall below the registered students");
    await edit(manager, main.id, { status: "REGISTRATION_CLOSED" });
    check(await refused(join(third, main.id), 409), "Closed registration refuses students");
    await edit(manager, main.id, { registrationClosesAt: new Date(Date.now() - 60_000).toISOString() });
    check(await refused(edit(manager, main.id, { status: "PUBLISHED" }), 409), "Reopening needs a closing time in the future");
    await edit(manager, main.id, { status: "PUBLISHED", registrationClosesAt: null });
    check(Boolean(await join(third, main.id)), "Reopened registration accepts students");

    // Fees and proofs.
    check(await refused(pay(first, mine.id, "TX-1"), 400), "The amount is needed when the event has a fee");
    const proof = await pay(first, mine.id, "TX-Alpha", "450");
    check(await refused(edit(manager, main.id, { registrationFee: "600" }), 409), "The fee is fixed once students have paid");
    check(await refused(edit(manager, main.id, { registrationFee: "0" }), 409), "A paid event cannot turn free after payments");
    const free = await event("free", { registrationFee: "0" });
    const freeSeat = await join(first, free.id);
    check(!freeSeat.paymentRequired && await refused(pay(first, freeSeat.id, "TX-9", "10"), 409), "A free event asks for and accepts no payment");

    // The same transaction number for two registrations is pointed out.
    await pay(second, twice.id, " tx-alpha ", "500");
    const [queued] = (await paymentsService.listVerificationQueue(finance, { eventId: main.id, search: mine.registrationCode })).queue;
    check(Number(queued?.expectedAmount) === 500 && Number(queued?.amount) === 450, "Finance sees the fee next to the amount");
    check(queued?.sameReference.length === 1 && queued.sameReference[0]?.registrationCode === twice.registrationCode, "A reused transaction number names the other registration");
    const elsewhere = await join(third, other.id);
    await pay(third, elsewhere.id, "TX-ALPHA", "500");
    const [hidden] = (await paymentsService.listVerificationQueue(otherFinance, { eventId: other.id })).queue;
    check(hidden?.sameReference.length === 2 && hidden.sameReference.every((use) => use === null), "Another event's students are not named to its outsiders");
    const [named] = (await paymentsService.listVerificationQueue(bothFinance, { eventId: other.id })).queue;
    check(named?.sameReference.every((use) => use !== null), "Somebody who works on both events may see both");
    await pay(third, (await join(third, (await event("wildcard")).id)).id, "TX_ALPHA", "1");
    check((await paymentsService.listVerificationQueue(finance, { eventId: main.id, search: mine.registrationCode })).queue[0]?.sameReference.length === 2, "An underscore in a number is no wildcard");

    // History and taking a decision back.
    await paymentsService.decidePaymentProof(finance, proof.id, { decision: "APPROVE" });
    const lists = await Promise.all((["PENDING_VERIFICATION", "VERIFIED", "REJECTED", "ALL"] as const).map(async (state) => (await paymentsService.listVerificationQueue(finance, { eventId: main.id, state })).pagination.totalItems));
    check(lists.join() === "1,1,0,2", `Decided payments stay findable (${lists.join()})`);
    check(await refused(paymentsService.reopenPaymentProof(organizer, proof.id, { reason: "Wrong person" }), 403), "Only finance may take a decision back");
    await paymentsService.reopenPaymentProof(finance, proof.id, { reason: "Approved the wrong student" });
    check(await refused(paymentsService.reopenPaymentProof(finance, proof.id, { reason: "Again" }), 409), "A waiting payment cannot be reopened");
    const reopened = await prisma.registration.findUniqueOrThrow({ where: { id: mine.id }, include: { paymentProofs: true } });
    check(reopened.paymentState === "PENDING_VERIFICATION" && reopened.paymentProofs[0]?.reviewedById === null, "The payment waits for a new decision");
    const trail = await prisma.auditLog.findFirstOrThrow({ where: { action: "payments.proof.reopen", entityId: proof.id } });
    check(JSON.stringify(trail.context).includes("Approved the wrong student") && JSON.stringify(trail.context).includes(finance.id), "The audit log keeps the old decision and the reason");
    await paymentsService.decidePaymentProof(finance, proof.id, { decision: "REJECT", remark: "Too little" });
    const newer = await pay(first, mine.id, "TX-Beta", "500");
    check(await refused(paymentsService.reopenPaymentProof(finance, proof.id, { reason: "Look again" }), 409), "An old proof stays closed once a newer one was sent");
    await paymentsService.decidePaymentProof(finance, newer.id, { decision: "REJECT", remark: "Not received" });

    // Registration list, and freeing a seat.
    const list = await registrationsService.listEventRegistrations(manager, main.id, { search: second.studentId });
    check(list.registrations.length === 1 && list.registrations[0]?.canRemove === false && list.registrations[0].latestPaymentProof?.amount === null, "The manager finds a student but not the payment amount");
    check(list.countsByPaymentState.REJECTED === 1 && list.countsByPaymentState.PENDING_VERIFICATION === 1 && list.countsByPaymentState.PAYMENT_PENDING === 1, "Every payment state is counted");
    check((await registrationsService.listEventRegistrations(finance, main.id, { paymentState: "REJECTED" })).registrations[0]?.latestPaymentProof?.amount?.startsWith("500"), "Finance filters by state and sees the amount");
    check(await refused(registrationsService.removeRegistration(manager, twice.id, { reason: "No payment" }), 409), "A student with a payment under review cannot be removed");
    check(await refused(registrationsService.removeRegistration(finance, mine.id, { reason: "No payment" }), 403), "Finance cannot remove a registration");
    await registrationsService.removeRegistration(manager, mine.id, { reason: "No payment by Friday" });
    const own = await registrationsService.listMyRegistrations(first.actor.id, {});
    check(!own.registrations.some((item) => item.id === mine.id) && own.removed[0]?.cancelReason === "No payment by Friday", "The student sees why the registration was removed");
    check(Boolean(await join(first, main.id)), "The freed seat can be taken again");
    await prisma.event.update({ where: { id: main.id }, data: { status: EventStatus.IN_PROGRESS } });
    const unpaid = await prisma.registration.findFirstOrThrow({ where: { eventId: main.id, participantId: third.actor.id } });
    check(await refused(registrationsService.removeRegistration(manager, unpaid.id, { reason: "Too late" }), 409), "Nobody is removed from a running event");

    for (const path of [`/registrations/${unpaid.id}/remove`, `/payments/proofs/${proof.id}/reopen`]) {
      const send = (headers: Record<string, string>) => fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify({ reason: "Because" }) });
      check((await send({})).status === 401 && (await send({ Cookie: first.cookie })).status === 403, `${path} is only for the event team`);
    }
    // The public directory starts with what students can still join.
    await prisma.event.update({ where: { id: other.id }, data: { status: EventStatus.COMPLETED } });
    const directory = (await eventsService.listPublicEvents({ search: "Operations" })).events.map((item) => item.status);
    check(directory.at(-1) === "COMPLETED" && directory[0] === "PUBLISHED", "Finished events come last in the directory");
    console.log(`Event operations verification passed (${checks} checks).`);
  } finally {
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
  if (error instanceof assert.AssertionError) console.error(`Event operations verification failed: ${error.message}`);
  console.error(JSON.stringify(fixtureFailureDiagnostics(error))); process.exitCode = 1;
});
