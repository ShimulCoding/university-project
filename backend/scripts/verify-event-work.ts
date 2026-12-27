// What waits for each role, the money so far, budgets in the Approver's queue and
// complaints sorted by who has to answer them.
// Run on the isolated fixture database (scripts/production/verify-backend-suites.sh).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { EventStatus, RoleCode, type Prisma } from "@prisma/client";

import { createApp } from "../src/app";
import { prisma } from "../src/config/prisma";
import { approvalsService } from "../src/modules/approvals/services/approvals.service";
import { budgetsService } from "../src/modules/budgets/services/budgets.service";
import { updateBudgetStateSchema } from "../src/modules/budgets/validations/budgets.validation";
import { complaintsService } from "../src/modules/complaints/services/complaints.service";
import { eventsService } from "../src/modules/events/services/events.service";
import { reconciliationService } from "../src/modules/reconciliation/services/reconciliation.service";
import { rolesService } from "../src/modules/roles/services/roles.service";
import type { AuthenticatedUser } from "../src/types/auth";
import { disconnectFixtureDatabase, fixtureFailureDiagnostics, fixturePrisma, verifyFixtureDatabase } from "./helpers/fixture-database";

const run = randomUUID().replaceAll("-", "").slice(0, 10);
const users: string[] = [], events: string[] = [];
let checks = 0;
function check(value: unknown, message: string) { assert(value, message); checks++; }
async function refused(action: Promise<unknown>, status: number) {
  return action.then(() => false, (error: { statusCode?: number }) => error.statusCode === status);
}
async function person(name: string, options: { eventId?: string; roles?: RoleCode[]; global?: RoleCode } = {}): Promise<AuthenticatedUser> {
  const account = await prisma.user.create({ data: { fullName: `Work ${name}`, email: `work-${name.toLowerCase()}-${run}@example.com`, passwordHash: "not-a-login" } });
  users.push(account.id);
  if (options.global) await prisma.userRole.create({ data: { userId: account.id, roleId: (await prisma.role.findUniqueOrThrow({ where: { code: options.global } })).id } });
  for (const roleCode of options.roles ?? []) await prisma.eventTeamMember.create({ data: { eventId: options.eventId!, userId: account.id, roleCode } });
  return {
    id: account.id, fullName: account.fullName, email: account.email, status: "ACTIVE", roles: options.global ? [options.global] : [],
    eventRoles: (options.roles ?? []).map((roleCode) => ({ eventId: options.eventId!, roleCode })),
  } as unknown as AuthenticatedUser;
}
/** "PAYMENTS_TO_CHECK:1, ..." */
const work = async (who: AuthenticatedUser, eventId: string) =>
  (await eventsService.getEventWork(who, eventId)).tasks.map((task) => `${task.code}:${task.count}`).join(", ");

async function main() {
  await verifyFixtureDatabase();
  await rolesService.ensureRoleCatalog();
  const server = createApp().listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address(); assert(address && typeof address !== "string");
  try {
    const [event, other] = [
      await prisma.event.create({ data: { title: "Work event", slug: `work-${run}`, status: EventStatus.PUBLISHED, registrationFee: "500", paymentInstructions: "bKash" } }),
      await prisma.event.create({ data: { title: "Other event", slug: `work-other-${run}`, status: EventStatus.PUBLISHED } }),
    ];
    events.push(event.id, other.id);
    const at = { eventId: event.id };
    const eventAdmin = await person("EventAdmin", { ...at, roles: [RoleCode.EVENT_ADMIN] });
    const manager = await person("Manager", { ...at, roles: [RoleCode.EVENT_MANAGEMENT_USER] });
    const finance = await person("Finance", { ...at, roles: [RoleCode.FINANCIAL_CONTROLLER] });
    const approver = await person("Approver", { ...at, roles: [RoleCode.ORGANIZATIONAL_APPROVER] });
    const reviewer = await person("Reviewer", { ...at, roles: [RoleCode.COMPLAINT_REVIEW_AUTHORITY] });
    const outsider = await person("Outsider", { eventId: other.id, roles: [RoleCode.FINANCIAL_CONTROLLER] });
    const admin = await person("Admin", { global: RoleCode.SYSTEM_ADMIN });
    const student = await person("Student", { global: RoleCode.GENERAL_STUDENT });
    const everybody = [eventAdmin, manager, finance, approver, reviewer];

    check((await Promise.all(everybody.map((who) => work(who, event.id)))).join("|") === "BUDGET_TO_MAKE:1|BUDGET_TO_MAKE:1|||", "A new event starts with the organizers' budget");
    check(await refused(eventsService.getEventWork(outsider, event.id), 403) && await refused(eventsService.getEventWork(student, event.id), 403), "Only this event's team reads its work");
    check((await fetch(`http://127.0.0.1:${address.port}/api/events/manage/${event.slug}/work`)).status === 401, "Signed-out visitors get nothing");

    // Budgets reach the Approver and come back with a reason.
    const items = [{ category: "Venue", label: "Hall", amount: "3000" }];
    const draft = await budgetsService.createBudget(manager, { eventId: event.id, title: "Main plan", items });
    check(await work(approver, event.id) === "" && await work(manager, event.id) === "BUDGET_TO_SEND:1", "A draft budget still has to be sent");
    await budgetsService.updateBudgetState(manager, draft.id, { state: "SUBMITTED" });
    check(await work(approver, event.id) === "DECISIONS_TO_MAKE:1", "A submitted budget waits for the Approver");
    const queue = await approvalsService.listApprovalQueue(approver, at);
    check(queue.queue.length === 1 && queue.queue[0]?.entityType === "BUDGET" && queue.queue[0].amount === "3000" && queue.queue[0].summary.purpose === "Main plan", "It is in the Approver's queue");
    check((await approvalsService.listApprovalQueue(approver, { ...at, entityType: "EXPENSE_REQUEST" })).queue.length === 0 && (await approvalsService.listApprovalQueue(approver, { ...at, entityType: "BUDGET" })).pagination.totalItems === 1, "The queue can be narrowed to budgets");
    const parse = (body: Record<string, unknown>) => updateBudgetStateSchema.safeParse({ params: { budgetId: draft.id }, body }).success;
    check(!parse({ state: "REVISED" }) && !parse({ state: "REVISED", comment: "  " }) && parse({ state: "REVISED", comment: "Too high" }) && parse({ state: "APPROVED" }), "Sending a budget back needs a reason");
    await budgetsService.updateBudgetState(approver, draft.id, { state: "REVISED", comment: "The hall costs too much." });
    check(await work(manager, event.id) === "BUDGET_TO_CORRECT:1" && await work(eventAdmin, event.id) === "BUDGET_TO_CORRECT:1" && await work(approver, event.id) === "", "The returned budget waits for the organizers");
    const returned = await budgetsService.getBudgetById(manager, draft.id);
    check(returned.decision?.state === "REVISED" && returned.decision.comment === "The hall costs too much." && returned.decision.decidedBy?.id === approver.id && returned.approvedAt === null, "The organizers read why and from whom");
    const second = await budgetsService.createBudgetRevision(manager, draft.id, { items: [{ ...items[0]!, amount: "2500.50" }], submit: true });
    check(await work(manager, event.id) === "", "A new version settles the returned one");
    await budgetsService.updateBudgetState(approver, second.id, { state: "APPROVED" });
    const approved = await budgetsService.getBudgetById(finance, second.id);
    check(approved.decision?.state === "APPROVED" && approved.approvedBy?.id === approver.id && approved.isActive, "An approval is remembered the same way");
    check((await budgetsService.listBudgets(manager, at)).budgets.map((budget) => budget.decision?.state).join() === "APPROVED,REVISED", "The list shows the decisions too");

    // A new plan never takes the approved budget away before it is approved itself.
    const inForce = async () => (await prisma.budget.findMany({ where: { eventId: event.id, isActive: true }, select: { id: true, state: true } })).map((budget) => `${budget.id}:${budget.state}`).join();
    const third = await budgetsService.createBudgetRevision(manager, second.id, { items: [{ ...items[0]!, amount: "9000" }], submit: true });
    check(await inForce() === `${second.id}:APPROVED`, "The approved budget stays in force while a new one is decided");
    await budgetsService.updateBudgetState(approver, third.id, { state: "REVISED", comment: "Keep the earlier plan." });
    check(await inForce() === `${second.id}:APPROVED`, "Sending the new one back changes nothing");
    const fourth = await budgetsService.createBudgetRevision(manager, third.id, { items: [{ ...items[0]!, amount: "2500.50" }], submit: true });
    await budgetsService.updateBudgetState(approver, fourth.id, { state: "APPROVED" });
    check(await inForce() === `${fourth.id}:APPROVED`, "Approving the new one replaces it");

    // Requests, records and money.
    const request = (state: string, who: AuthenticatedUser, amount = "100") => ({ eventId: event.id, requestedById: who.id, amount, purpose: `Work ${state}`, state }) as never;
    await prisma.budgetRequest.create({ data: request("SUBMITTED", manager) });
    await prisma.budgetRequest.create({ data: request("RETURNED", manager) });
    const expense = (state: string, who: AuthenticatedUser, amount: string) => prisma.expenseRequest.create({ data: { ...(request(state, who, amount) as object), category: "Food" } as never });
    await expense("PENDING_REVIEW", eventAdmin, "10");
    await expense("RETURNED", eventAdmin, "10");
    const open = await expense("APPROVED", manager, "300");
    check(await work(approver, event.id) === "DECISIONS_TO_MAKE:2", "Both kinds of request wait for the Approver");
    check(await work(manager, event.id) === "FUNDING_REQUESTS_TO_CORRECT:1" && await work(eventAdmin, event.id) === "EXPENSE_REQUESTS_TO_CORRECT:1", "A returned request waits only for the person who asked");
    check(await work(finance, event.id) === "EXPENSES_TO_RECORD:1", "An approved expense waits for Finance");

    const registration = (index: number, state: string, extra: object = {}) => prisma.registration.create({ data: { eventId: event.id, registrationCode: `W${index}-${run}`, participantName: `Work ${index}`, studentId: `W${run}-${index}`, email: `w${index}-${run}@example.com`, paymentState: state, ...extra } as never });
    const proof = async (index: number, state: string, amount: string, extra: object = {}) =>
      prisma.paymentProof.create({ data: { registrationId: (await registration(index, state, extra)).id, externalChannel: "bKash", state, amount } as Prisma.PaymentProofUncheckedCreateInput });
    await proof(1, "PENDING_VERIFICATION", "500");
    await proof(2, "VERIFIED", "500");
    await proof(3, "REJECTED", "900");
    await prisma.incomeRecord.createMany({ data: [
      { eventId: event.id, sourceType: "SPONSOR", sourceLabel: "A", amount: "1000.25", state: "VERIFIED" },
      { eventId: event.id, sourceType: "SPONSOR", sourceLabel: "B", amount: "70", state: "RECORDED" },
    ] });
    const recorded = await prisma.expenseRecord.create({ data: { eventId: event.id, amount: "40", category: "Food", description: "Tea", state: "RECORDED" } });
    await prisma.expenseRecord.createMany({ data: [
      { eventId: event.id, amount: "200", category: "Venue", description: "Hall", state: "SETTLED" },
      { eventId: event.id, amount: "999", category: "Venue", description: "Mistake", state: "VOIDED", expenseRequestId: open.id },
    ] });
    check(await work(finance, event.id) === "PAYMENTS_TO_CHECK:1, INCOME_TO_CONFIRM:1, EXPENSES_TO_RECORD:1, EXPENSES_TO_SETTLE:1", "Finance sees every step; a voided record does not count");
    const money = async (who: AuthenticatedUser) => (await eventsService.getEventWork(who, event.id)).money;
    const totals = await money(manager);
    check(JSON.stringify(totals) === JSON.stringify({ budget: "2500.50", income: "1500.25", spent: "200.00", committed: "340.00" }), `Money so far (${JSON.stringify(totals)})`);
    check(await money(reviewer) === null && (await money(admin))?.income === "1500.25" && await work(admin, event.id) === "", "The complaint reviewer sees no money; the System Admin reads it and has no tasks");

    // Closing the event: one step after the other, from Finance to the Approver.
    await prisma.expenseRecord.update({ where: { id: recorded.id }, data: { state: "SETTLED" } });
    await prisma.event.update({ where: { id: event.id }, data: { status: EventStatus.COMPLETED } });
    check((await work(finance, event.id)).endsWith("REPORT_TO_MAKE:1"), "After the event Finance prepares the final accounts");
    const report = await reconciliationService.generateReport(finance, { eventId: event.id });
    check(report.totalIncome === "1500.25" && report.totalExpense === "240", "The final accounts count money the same way");
    check((await work(finance, event.id)).endsWith("REPORT_TO_REVIEW:1") && !(await work(approver, event.id)).includes("REPORT"), "Then Finance checks them");
    await reconciliationService.reviewReport(finance, report.id);
    check((await work(approver, event.id)).endsWith("REPORT_TO_FINALIZE:1") && !(await work(finance, event.id)).includes("REPORT"), "Then the Approver confirms them");
    await reconciliationService.finalizeReport(approver, report.id);
    check((await work(approver, event.id)).endsWith("REPORT_TO_PUBLISH:1"), "Then they can be published");
    await prisma.reconciliationReport.update({ where: { id: report.id }, data: { isStale: true } });
    check((await work(finance, event.id)).endsWith("REPORT_TO_MAKE:1") && !(await work(approver, event.id)).includes("REPORT"), "Outdated accounts have to be made again");

    // Complaints: only those the reader has to answer.
    const complain = (input: { eventId?: string; aboutEventTeam?: boolean }) => complaintsService.createComplaint(student, { subject: "Something is wrong", description: "Please look into this for me.", ...input }, undefined);
    const own = await complain(at);
    await complain({ ...at, aboutEventTeam: true });
    await complain({});
    const count = async (who: AuthenticatedUser, state: "MINE" | "OPEN") => (await complaintsService.listReviewQueue(who, { state })).pagination.totalItems;
    check((await Promise.all([reviewer, approver, eventAdmin].map((who) => work(who, event.id)))).every((tasks) => tasks.includes("COMPLAINTS_TO_ANSWER:1")), "Every reviewer of the event sees the one complaint they may read");
    check(!(await work(manager, event.id)).includes("COMPLAINTS") && !(await work(finance, event.id)).includes("COMPLAINTS"), "Others do not");
    check(await count(reviewer, "MINE") === 1 && await count(admin, "MINE") === 2 && await count(admin, "OPEN") >= 3, "Each side's own list holds what it decides");
    await complaintsService.addMessage(reviewer, own.id, { body: "Which day was it?" }, undefined);
    check(!(await work(reviewer, event.id)).includes("COMPLAINTS") && await count(reviewer, "MINE") === 1, "After an answer it waits for the student but stays in the list");
    await complaintsService.addMessage(student, own.id, { body: "On Monday." }, undefined);
    check((await work(reviewer, event.id)).includes("COMPLAINTS_TO_ANSWER:1"), "The student's reply brings it back");
    await complaintsService.escalateComplaint(reviewer, own.id, { note: "Needs a refund decision" });
    check(!(await work(reviewer, event.id)).includes("COMPLAINTS") && await count(reviewer, "MINE") === 0 && await count(reviewer, "OPEN") === 1 && await count(admin, "MINE") === 3, "Handed over, it waits for the System Admin");

    console.log(`Event work verification passed (${checks} checks).`);
  } finally {
    server.close();
    const inEvent = { eventId: { in: events } };
    await fixturePrisma.complaint.deleteMany({ where: { submittedById: { in: users } } });
    await fixturePrisma.expenseRecord.deleteMany({ where: inEvent });
    await fixturePrisma.event.deleteMany({ where: { id: { in: events } } });
    await fixturePrisma.auditLog.deleteMany({ where: { actorId: { in: users } } });
    await fixturePrisma.user.deleteMany({ where: { id: { in: users } } });
    await disconnectFixtureDatabase();
  }
}

void main().catch((error: unknown) => {
  // Assertion messages here are fixed text (no account data), so print them.
  if (error instanceof assert.AssertionError) console.error(`Event work verification failed: ${error.message}`);
  console.error(JSON.stringify(fixtureFailureDiagnostics(error))); process.exitCode = 1;
});
