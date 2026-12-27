// Complaints: both sides can write, the right people read, and nothing gets stuck.
// Run on the isolated fixture database (scripts/production/verify-backend-suites.sh).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { EventStatus, RoleCode } from "@prisma/client";

import { createApp } from "../src/app";
import { env } from "../src/config/env";
import { mailer, type NotificationEmail } from "../src/config/mailer";
import { prisma } from "../src/config/prisma";
import { complaintsService } from "../src/modules/complaints/services/complaints.service";
import { documentsService } from "../src/modules/documents/services/documents.service";
import { rolesService } from "../src/modules/roles/services/roles.service";
import { authService } from "../src/modules/auth/services/auth.service";
import type { AuthenticatedUser } from "../src/types/auth";
import { hashPassword } from "../src/utils/password";
import { disconnectFixtureDatabase, fixtureFailureDiagnostics, fixturePrisma, verifyFixtureDatabase } from "./helpers/fixture-database";

const run = randomUUID().replaceAll("-", "").slice(0, 10);
const password = `Complaint-${run}!`;
const users: string[] = [], events: string[] = [];
let checks = 0;
function check(value: unknown, message: string) { assert(value, message); checks++; }
async function refused(action: Promise<unknown>, status: number) {
  return action.then(() => false, (error: { statusCode?: number }) => error.statusCode === status);
}
async function student(index: number) {
  const session = await authService.register({ fullName: `Complaint student ${index}`, email: `complaint-${index}-${run}@example.com`, password, studentId: `C${run}-${index}`, batch: "2026", department: "CSE", section: "A" });
  users.push(session.user.id);
  const actor = { id: session.user.id, fullName: session.user.fullName, email: session.user.email, status: "ACTIVE", roles: [RoleCode.GENERAL_STUDENT], eventRoles: [] } as unknown as AuthenticatedUser;
  return { actor, cookie: `mu_access_token=${session.accessToken}` };
}
async function staff(name: string, eventId: string | null, roleCode: RoleCode): Promise<AuthenticatedUser> {
  const account = await prisma.user.create({ data: { fullName: `Complaint ${name}`, email: `complaint-${name.toLowerCase()}-${run}@example.com`, passwordHash: await hashPassword(password) } });
  users.push(account.id);
  if (eventId) await prisma.eventTeamMember.create({ data: { eventId, userId: account.id, roleCode } });
  else await prisma.userRole.create({ data: { userId: account.id, roleId: (await prisma.role.findUniqueOrThrow({ where: { code: roleCode } })).id } });
  return { id: account.id, fullName: account.fullName, email: account.email, status: "ACTIVE", roles: eventId ? [] : [roleCode], eventRoles: eventId ? [{ eventId, roleCode }] : [] } as unknown as AuthenticatedUser;
}
const pdf = (name: string) => { const buffer = Buffer.from("%PDF-1.4\n%%EOF\n"); return { buffer, size: buffer.length, originalname: name, mimetype: "application/pdf" } as Express.Multer.File; };
const file = (who: { actor: AuthenticatedUser }, input: { eventId?: string; aboutEventTeam?: boolean; subject?: string }, files?: Express.Multer.File[]) =>
  complaintsService.createComplaint(who.actor, { subject: "Refund not received", description: "I paid twice and got nothing back.", ...input }, files);
const review = (complaint: unknown) => (complaint as { review?: { canAct: boolean; passTo: RoleCode[] } }).review;

async function main() {
  await verifyFixtureDatabase();
  await rolesService.ensureRoleCatalog();
  const sent: NotificationEmail[] = [];
  const originalSend = mailer.sendNotificationEmail;
  const setting = env as { EMAIL_NOTIFICATIONS: string };
  mailer.sendNotificationEmail = async (message) => { sent.push(message); };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
  const server = createApp().listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address(); assert(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}/api`;
  try {
    const [first, second] = [await student(0), await student(1)];
    const event = await prisma.event.create({ data: { title: "Complaint event", slug: `complaint-event-${run}`, status: EventStatus.PUBLISHED } }); events.push(event.id);
    const admin = await staff("Admin", null, RoleCode.SYSTEM_ADMIN);
    const eventAdmin = await staff("EventAdmin", event.id, RoleCode.EVENT_ADMIN);
    const approver = await staff("Approver", event.id, RoleCode.ORGANIZATIONAL_APPROVER);
    const manager = await staff("Manager", event.id, RoleCode.EVENT_MANAGEMENT_USER);
    const complaints = complaintsService;

    // Both sides write to each other.
    const own = await file(first, { eventId: event.id }, [pdf("receipt.pdf")]);
    check(/^CMP-[A-Z0-9]{8}$/.test(own.reference) && own.evidence.length === 1, "The student gets a short number and the file is saved");
    let seen = await complaints.getComplaintById(eventAdmin, own.id);
    check(seen.reference === own.reference && review(seen)?.canAct, "The Event Admin reads the same number and may answer");
    check(review(seen)?.passTo.join() === "ORGANIZATIONAL_APPROVER,SYSTEM_ADMIN", "It can only be passed to roles somebody holds, and not to oneself");
    await complaints.addMessage(eventAdmin, own.id, { body: "Which number did you pay to?" }, undefined);
    let mine = await complaints.getComplaintById(first.actor, own.id);
    check(mine.state === "UNDER_REVIEW" && mine.messages[0]?.body === "Which number did you pay to?" && mine.messages[0].authorRole === "EVENT_ADMIN", "An answer starts the review and the student reads it");
    check(mine.messages[0]?.author === null && mine.routingHistory.every((step) => step.routedBy === null && step.note === null) && !review(mine), "The student sees the role, not the colleague's name, notes or tools");
    await complaints.addMessage(first.actor, own.id, { body: "To 01711." }, [pdf("second.pdf")]);
    seen = await complaints.getComplaintById(eventAdmin, own.id);
    check(seen.messages.length === 2 && seen.messages[1]?.authorRole === null && seen.evidence.length === 2, "The student writes back and adds a file");
    check(await refused(complaints.addMessage(eventAdmin, own.id, { body: "With a file" }, [pdf("no.pdf")]), 400), "Reviewers do not add evidence");
    check((await prisma.supportingDocument.count({ where: { complaintId: own.id } })) === 2, "A refused message leaves no file record");

    // Solving needs an answer; writing again reopens; closing ends it.
    await complaints.resolveComplaint(eventAdmin, own.id, { reply: "The refund was sent today.", note: "Paid from cash box" });
    mine = await complaints.getComplaintById(first.actor, own.id);
    check(mine.state === "RESOLVED" && mine.messages.at(-1)?.body === "The refund was sent today.", "The final answer reaches the student");
    check(!JSON.stringify(mine).includes("Paid from cash box"), "The internal note does not");
    check((await complaints.listReviewQueue(eventAdmin, {})).complaints.length === 0 && (await complaints.listReviewQueue(eventAdmin, { state: "ALL" })).complaints.length === 1, "All really means all");
    await complaints.addMessage(first.actor, own.id, { body: "It has not arrived." }, undefined);
    check((await complaints.listReviewQueue(eventAdmin, {})).complaints[0]?.lastMessage?.fromReviewer === false, "Writing after a solution opens the complaint again");
    check(await refused(complaints.closeComplaint(eventAdmin, own.id, {}), 409), "An open complaint cannot be closed without an answer");
    await complaints.resolveComplaint(eventAdmin, own.id, { reply: "Now it has." });
    await complaints.closeComplaint(eventAdmin, own.id, {});
    check(await refused(complaints.addMessage(first.actor, own.id, { body: "One more" }, undefined), 409) && await refused(complaints.addMessage(eventAdmin, own.id, { body: "One more" }, undefined), 409), "A closed complaint takes no messages");

    // Handing over to the System Admin and back.
    const passed = await file(second, { eventId: event.id, subject: "Rude at the gate" });
    check(!review(await complaints.getComplaintById(admin, passed.id))?.canAct && await refused(complaints.startReview(admin, passed.id, {}), 403), "The System Admin only reads what the event team handles");
    check(await refused(complaints.routeComplaint(eventAdmin, passed.id, { toRoleCode: RoleCode.COMPLAINT_REVIEW_AUTHORITY }), 409), "It cannot be passed to a role nobody holds");
    await complaints.escalateComplaint(eventAdmin, passed.id, { note: "Needs the department" });
    check(await refused(complaints.addMessage(eventAdmin, passed.id, { body: "Still me" }, undefined), 403), "After the handover the event team reads but does not answer");
    const withAdmin = await complaints.addMessage(admin, passed.id, { body: "I am looking into it." }, undefined);
    check(withAdmin.messages[0]?.authorRole === "SYSTEM_ADMIN" && !review(withAdmin)?.passTo.includes(RoleCode.SYSTEM_ADMIN), "The System Admin can answer it");
    await complaints.startReview(admin, passed.id, {});
    check(review(await complaints.getComplaintById(admin, passed.id))?.canAct, "Reviewing does not take it away from the System Admin");
    await complaints.routeComplaint(admin, passed.id, { toRoleCode: RoleCode.ORGANIZATIONAL_APPROVER, note: "Please apologise" });
    check(review(await complaints.getComplaintById(approver, passed.id))?.canAct && await refused(complaints.addMessage(admin, passed.id, { body: "Me again" }, undefined), 403), "Handed back, the event team answers again");

    // About the event's own team: that team never learns of it.
    const about = await file(first, { eventId: event.id, aboutEventTeam: true, subject: "The cashier kept my money" }, [pdf("photo.pdf")]);
    for (const who of [eventAdmin, approver, manager]) check(await refused(complaints.getComplaintById(who, about.id), 403), "The team must not open a complaint about itself");
    check(!(await complaints.listReviewQueue(eventAdmin, { state: "ALL" })).complaints.some((item) => item.id === about.id), "Nor see it in the list");
    check((await complaints.listReviewQueue(eventAdmin, { state: "ALL", search: about.reference })).pagination.totalItems === 0, "Nor find it by number");
    check(await refused(documentsService.getProtectedDocument(eventAdmin, about.evidence[0]!.id), 403) && await refused(complaints.addMessage(eventAdmin, about.id, { body: "What?" }, undefined), 403), "Nor open its files or answer");
    const adminView = await complaints.getComplaintById(admin, about.id);
    check(review(adminView)?.canAct && review(adminView)?.passTo.length === 0 && Boolean(await documentsService.getProtectedDocument(admin, about.evidence[0]!.id)), "The System Admin answers it and cannot pass it to that team");
    check(await refused(complaints.routeComplaint(admin, about.id, { toRoleCode: RoleCode.EVENT_ADMIN }), 409), "Not even by calling the address directly");

    // Others stay out, and nobody judges their own complaint.
    for (const who of [second.actor, manager]) check(await refused(complaints.getComplaintById(who, own.id), 403) && await refused(complaints.addMessage(who, own.id, { body: "Hello" }, undefined), 403), "Strangers can neither read nor write");
    const self = await complaints.createComplaint(eventAdmin, { eventId: event.id, subject: "Hall was locked", description: "We waited an hour outside." }, undefined);
    check(!review(await complaints.getComplaintById(eventAdmin, self.id)) && await refused(complaints.resolveComplaint(eventAdmin, self.id, { reply: "All good" }), 403), "Reviewers cannot settle their own complaint");
    const general = await file(first, { subject: "Website problem" });
    check(await refused(complaints.getComplaintById(eventAdmin, general.id), 403) && review(await complaints.getComplaintById(admin, general.id))?.canAct, "General complaints belong to the System Admin");
    check(review(await complaints.getComplaintById(admin, general.id))?.passTo.length === 0, "And have no event team to go to");
    check((await complaints.listReviewQueue(admin, { search: general.reference.toLowerCase() })).complaints[0]?.id === general.id, "The number the student has finds the complaint");
    check((await complaints.listMyComplaints(first.actor, {})).complaints.length === 3 && (await complaints.listMyComplaints(second.actor, {})).complaints.length === 1, "Everybody lists only their own complaints");

    // Two reviewers at once: one step, one entry.
    const race = await file(second, { eventId: event.id });
    const results = await Promise.allSettled([eventAdmin, approver].map((who) => complaints.resolveComplaint(who, race.id, { reply: "Solved" })));
    check(results.filter((result) => result.status === "fulfilled").length === 1 && (await prisma.complaintMessage.count({ where: { complaintId: race.id } })) === 1, "Two final answers at once: only one is saved");

    // Over the network, with files, as the browser sends it.
    const form = (values: Record<string, string>) => { const body = new FormData(); for (const [name, value] of Object.entries(values)) body.set(name, value); body.append("evidence", new Blob(["%PDF-1.4\n%%EOF\n"], { type: "application/pdf" }), "net.pdf"); return body; };
    const post = (path: string, cookie: string | null, body: FormData) => fetch(base + path, { method: "POST", body, ...(cookie ? { headers: { Cookie: cookie } } : {}) });
    check((await post("/complaints", first.cookie, form({ subject: "About the team", description: "No event was chosen here.", aboutEventTeam: "true" }))).status === 400, "A complaint about a team needs the event");
    const created = await post("/complaints", first.cookie, form({ eventId: event.id, subject: "Over the network", description: "Sent like a browser does.", aboutEventTeam: "true" }));
    const { complaint: net } = await created.json() as { complaint: { id: string; aboutEventTeam: boolean } };
    check(created.status === 201 && net.aboutEventTeam === true, "The checkbox arrives");
    check((await post(`/complaints/${net.id}/messages`, null, form({ body: "Hello there" }))).status === 401 && (await post(`/complaints/${net.id}/messages`, second.cookie, form({ body: "Hello there" }))).status === 403, "Messages need the right person");
    check((await post(`/complaints/${net.id}/messages`, first.cookie, form({ body: "One more photo" }))).status === 201, "The student's message with a file is saved");

    // Emails say that something happened, never what.
    check(sent.length === 0, "Nothing is sent while the setting is off");
    setting.EMAIL_NOTIFICATIONS = "payments";
    const mailed = await file(second, { eventId: event.id, subject: "Secret subject" });
    await settle();
    check(sent.map((message) => message.to).join() === approver.email, "The most specific reviewer hears of a new complaint");
    await complaints.resolveComplaint(approver, mailed.id, { reply: "Secret answer" }); await settle();
    check(sent.at(-1)?.to === second.actor.email && sent.at(-1)!.link.endsWith(`/complaints/${mailed.id}`), "The student hears that there is an answer");
    await file(first, { eventId: event.id, aboutEventTeam: true, subject: "Secret about the team" }); await settle();
    const about2 = sent.slice(2).map((message) => message.to);
    check(about2.includes(admin.email) && !about2.includes(eventAdmin.email) && !about2.includes(approver.email), "A complaint about the team is announced only to the System Admin");
    check(!JSON.stringify(sent).includes("Secret"), "No email carries the subject or the text");
    check(await prisma.auditLog.count({ where: { action: "complaints.message", entityId: own.id } }) === 3, "Every message is audited, without its text");
    console.log(`Complaints verification passed (${checks} checks).`);
  } finally {
    mailer.sendNotificationEmail = originalSend; setting.EMAIL_NOTIFICATIONS = "off";
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fixturePrisma.$transaction(async (tx) => {
      await tx.auditLog.deleteMany({ where: { OR: [{ actorId: { in: users } }, { eventId: { in: events } }] } });
      await tx.complaint.deleteMany({ where: { submittedById: { in: users } } });
      await tx.event.deleteMany({ where: { id: { in: events } } });
      await tx.user.deleteMany({ where: { id: { in: users } } });
    });
    await prisma.$disconnect(); await disconnectFixtureDatabase();
  }
}

void main().catch((error: unknown) => {
  // Assertion messages here are fixed text (no account data), so print them.
  if (error instanceof assert.AssertionError) console.error(`Complaints verification failed: ${error.message}`);
  console.error(JSON.stringify(fixtureFailureDiagnostics(error))); process.exitCode = 1;
});
