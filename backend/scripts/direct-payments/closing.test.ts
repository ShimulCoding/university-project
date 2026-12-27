import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after, before } from "node:test";
import { Prisma } from "@prisma/client";
import { prisma } from "../../src/config/prisma";
import { api, cleanupFixtures, createControlledEvent, startFixtureServer, stopFixtureServer, type Team } from "./fixtures";

before(startFixtureServer);
after(async () => {
  await stopFixtureServer();
  await cleanupFixtures();
  await prisma.$disconnect();
});

const completed = () => createControlledEvent("COMPLETED");
const phone = () => `017${randomUUID().replace(/\D/g, "").padEnd(8, "3").slice(0, 8)}`;

const request = (team: Team, overrides: Partial<Prisma.ExpenseRequestUncheckedCreateInput> = {}) =>
  prisma.expenseRequest.create({ data: {
    eventId: team.eventId, requestedById: team.manager.id, amount: "1000.00", category: "Stage", purpose: "Stage hire",
    state: "APPROVED", route: "VENDOR", ...overrides,
  } });

const payment = (team: Team, expenseRequestId: string, state: "RECORDED" | "SETTLED", amount = "1000.00") =>
  prisma.expenseRecord.create({ data: {
    eventId: team.eventId, expenseRequestId, recordedById: team.finance.id, amount, category: "Stage", description: "Stage hire",
    state, paymentMethod: "BANK_TRANSFER",
  } });

const advance = (team: Team, expenseRequestId: string, state: "ISSUED" | "SETTLED") =>
  prisma.cashAdvance.create({ data: {
    eventId: team.eventId, expenseRequestId, custodianId: team.manager.id, amount: "1000.00", state, issueReference: `ISS-${randomUUID()}`,
  } });

const line = (cashAdvanceId: string, merchant: string, amount: string, receiptDate: string, state: "SUBMITTED" | "ACCEPTED" | "REJECTED" = "ACCEPTED") =>
  prisma.cashAdvanceLine.create({ data: {
    cashAdvanceId, description: "Tea", merchantName: "Corner Shop", merchantPhone: merchant, normalizedMerchantPhone: merchant,
    receiptDate: new Date(`${receiptDate}T00:00:00.000Z`), amount, state,
  } });

const generate = (team: Team) => api(team.finance, "POST", "/reconciliation/generate", { eventId: team.eventId });
const closeOut = (team: Team, id: string) =>
  api(team.finance, "POST", `/direct-payments/expense-requests/${id}/close-out`, { reason: "The activity was cancelled" });
const close = (team: Team) => api(team.manager, "PATCH", `/events/${team.eventId}`, { status: "CLOSED" });

async function finalize(team: Team) {
  const generated = await generate(team);
  assert.equal(generated.status, 201, JSON.stringify(generated.body));
  const id = generated.body.report.id as string;
  const reviewed = await api(team.finance, "POST", `/reconciliation/${id}/review`);
  assert.equal(reviewed.status, 200, JSON.stringify(reviewed.body));
  return api(team.approver, "POST", `/reconciliation/${id}/finalize`);
}

const warnings = (res: { body: any }) => res.body.report.warnings as Array<{ code: string; severity: string; count?: number }>;

test("a report lists each blocker", async () => {
  const team = await completed();
  const paid = await request(team);
  await payment(team, paid.id, "RECORDED");
  const cash = await request(team, { route: "CASH_ADVANCE" });
  await advance(team, cash.id, "ISSUED");
  await request(team, { state: "SUBMITTED", route: null });
  await request(team, { state: "PENDING_REVIEW", route: null });
  const res = await generate(team);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const blocking = warnings(res).filter((w) => w.severity === "blocking");
  assert.deepEqual(blocking.map((w) => [w.code, w.count]), [
    ["PAYMENT_AWAITING_CONFIRMATION", 1],
    ["CASH_ADVANCE_OPEN", 1],
    ["EXPENSE_REQUEST_AWAITING_DECISION", 2],
    ["APPROVED_REQUEST_UNRESOLVED", 2],
  ]);
});

test("finalizing is refused while a payment is unconfirmed", async () => {
  const team = await completed();
  const { id } = await request(team);
  await payment(team, id, "RECORDED");
  await prisma.expenseRequest.update({ where: { id }, data: { closedOutAt: new Date(), closedOutReason: "Settled elsewhere" } });
  const res = await finalize(team);
  assert.equal(res.status, 409, JSON.stringify(res.body));
  assert.match(JSON.stringify(res.body), /PAYMENT_AWAITING_CONFIRMATION/);
});

test("finalizing is refused while an advance is open", async () => {
  const team = await completed();
  const { id } = await request(team, { route: "CASH_ADVANCE" });
  await advance(team, id, "ISSUED");
  const res = await finalize(team);
  assert.equal(res.status, 409, JSON.stringify(res.body));
  assert.match(JSON.stringify(res.body), /CASH_ADVANCE_OPEN/);
});

test("finalizing is refused while a request awaits a decision", async () => {
  const team = await completed();
  await request(team, { state: "PENDING_REVIEW", route: null });
  const res = await finalize(team);
  assert.equal(res.status, 409, JSON.stringify(res.body));
  assert.match(JSON.stringify(res.body), /EXPENSE_REQUEST_AWAITING_DECISION/);
});

test("finalizing is refused for an unresolved approval", async () => {
  const team = await completed();
  const { id } = await request(team);
  await payment(team, id, "SETTLED", "400.00");
  const res = await finalize(team);
  assert.equal(res.status, 409, JSON.stringify(res.body));
  assert.match(JSON.stringify(res.body), /APPROVED_REQUEST_UNRESOLVED/);
  const nullRoute = await completed();
  await request(nullRoute, { route: null });
  assert.equal((await finalize(nullRoute)).status, 409, "an approved request with no route is unresolved");
});

test("the blockers are read live, not from the stored report", async () => {
  const team = await completed();
  const generated = await generate(team);
  const id = generated.body.report.id as string;
  assert.equal((await api(team.finance, "POST", `/reconciliation/${id}/review`)).status, 200);
  await request(team, { state: "SUBMITTED", route: null });
  const res = await api(team.approver, "POST", `/reconciliation/${id}/finalize`);
  assert.equal(res.status, 409, JSON.stringify(res.body));
  assert.match(JSON.stringify(res.body), /EXPENSE_REQUEST_AWAITING_DECISION/);
});

test("a closed-out underspend no longer blocks", async () => {
  const team = await completed();
  const { id } = await request(team);
  await payment(team, id, "SETTLED", "400.00");
  assert.equal((await finalize(team)).status, 409);
  await prisma.expenseRequest.update({ where: { id }, data: { closedOutAt: new Date(), closedOutReason: "Vendor delivered less" } });
  const res = await finalize(team);
  assert.equal(res.status, 200, JSON.stringify(res.body));
});

test("fully paid vendor requests and settled advances resolve", async () => {
  const team = await completed();
  const paid = await request(team);
  await payment(team, paid.id, "SETTLED", "600.00");
  await payment(team, paid.id, "SETTLED", "400.00");
  const cash = await request(team, { route: "CASH_ADVANCE" });
  await advance(team, cash.id, "SETTLED");
  const res = await finalize(team);
  assert.equal(res.status, 200, JSON.stringify(res.body));
});

test("the event cannot move to CLOSED with blockers", async () => {
  const team = await completed();
  const { id } = await request(team);
  const recorded = await payment(team, id, "RECORDED");
  const refused = await close(team);
  assert.equal(refused.status, 409, JSON.stringify(refused.body));
  assert.match(JSON.stringify(refused.body), /PAYMENT_AWAITING_CONFIRMATION/);
  assert.equal((await prisma.event.findUniqueOrThrow({ where: { id: team.eventId } })).status, "COMPLETED");
  await prisma.expenseRecord.update({ where: { id: recorded.id }, data: { state: "SETTLED" } });
  const closed = await close(team);
  assert.equal(closed.status, 200, JSON.stringify(closed.body));
});

test("archiving is refused with blockers, including the direct path", async () => {
  const team = await createControlledEvent("PUBLISHED");
  await request(team, { state: "SUBMITTED", route: null });
  const res = await api(team.manager, "PATCH", `/events/${team.eventId}`, { status: "ARCHIVED" });
  assert.equal(res.status, 409, JSON.stringify(res.body));
  assert.match(JSON.stringify(res.body), /EXPENSE_REQUEST_AWAITING_DECISION/);
});

test("matching receipts raise a warning without blocking", async () => {
  const team = await completed();
  const other = await completed();
  const merchant = phone();
  const first = await request(team, { route: "CASH_ADVANCE" });
  const second = await request(other, { route: "CASH_ADVANCE" });
  const a = await advance(team, first.id, "SETTLED");
  const b = await advance(other, second.id, "SETTLED");
  await line(a.id, merchant, "100.00", "2026-03-01");
  await line(b.id, merchant, "100.00", "2026-03-01");
  await line(a.id, phone(), "100.00", "2026-03-01");
  await line(a.id, merchant, "100.00", "2026-03-01", "REJECTED");
  const generated = await generate(team);
  const dup = warnings(generated).find((w) => w.code === "POSSIBLE_DUPLICATE_RECEIPT");
  assert.deepEqual([dup?.severity, dup?.count], ["warning", 1]);
  const res = await finalize(team);
  assert.equal(res.status, 200, JSON.stringify(res.body));
});

test("uncontrolled events are not gated", async () => {
  const team = await completed();
  await prisma.event.update({ where: { id: team.eventId }, data: { directPaymentRequired: false } });
  const { id } = await request(team);
  await payment(team, id, "RECORDED");
  const generated = await generate(team);
  assert.equal(warnings(generated).some((w) => w.severity === "blocking" || w.code === "POSSIBLE_DUPLICATE_RECEIPT"), false);
  const res = await finalize(team);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const closed = await close(team);
  assert.equal(closed.status, 200, JSON.stringify(closed.body));
});

test("an approved cash request with no advance can be closed out", async () => {
  const team = await completed();
  const { id } = await request(team, { route: "CASH_ADVANCE" });
  const blocked = await finalize(team);
  assert.equal(blocked.status, 409, "an unfunded cash approval holds the event open");
  assert.match(JSON.stringify(blocked.body), /APPROVED_REQUEST_UNRESOLVED/);
  const closed = await closeOut(team, id);
  assert.equal(closed.status, 200, JSON.stringify(closed.body));
  assert.equal(closed.body.expenseRequest.closedOutReason, "The activity was cancelled");
  const view = (await api(team.manager, "GET", `/requests/expense-requests/${id}`)).body.expenseRequest;
  assert.ok(view.closedOutAt, "the request response says it was closed out");
  assert.equal(view.cashAdvance, null, "and that no advance was issued");
  const issued = await api(team.finance, "POST", "/direct-payments/cash-advances", { expenseRequestId: id, custodianId: team.manager.id, issueReference: `ISS-${randomUUID()}` });
  assert.equal(issued.status, 409, "a closed-out cash request funds no advance");
  const res = await finalize(team);
  assert.equal(res.status, 200, JSON.stringify(res.body));
});

test("a cash request cannot be closed out once an advance exists", async () => {
  const team = await completed();
  const open = await request(team, { route: "CASH_ADVANCE" });
  await advance(team, open.id, "ISSUED");
  const settled = await request(team, { route: "CASH_ADVANCE" });
  await advance(team, settled.id, "SETTLED");
  const view = (await api(team.manager, "GET", `/requests/expense-requests/${open.id}`)).body.expenseRequest;
  assert.deepEqual([view.closedOutAt, view.cashAdvance], [null, { state: "ISSUED" }], "the request response names the advance state only");
  for (const { id } of [open, settled]) {
    const res = await closeOut(team, id);
    assert.equal(res.status, 409, JSON.stringify(res.body));
    assert.equal((await prisma.expenseRequest.findUniqueOrThrow({ where: { id } })).closedOutAt, null);
  }
});

test("close-out needs open books and marks reports stale", async () => {
  const team = await completed();
  const { id } = await request(team, { route: "CASH_ADVANCE" });
  const generated = await generate(team);
  assert.equal(generated.status, 201, JSON.stringify(generated.body));
  assert.equal((await closeOut(team, id)).status, 200);
  const report = await prisma.reconciliationReport.findUniqueOrThrow({ where: { id: generated.body.report.id } });
  assert.equal(report.isStale, true, "close-out changes what the report must show");

  const closedBooks = await completed();
  const unpaid = await request(closedBooks);
  await prisma.event.update({ where: { id: closedBooks.eventId }, data: { status: "CLOSED" } });
  const refused = await closeOut(closedBooks, unpaid.id);
  assert.equal(refused.status, 409, JSON.stringify(refused.body));
  assert.equal((await prisma.expenseRequest.findUniqueOrThrow({ where: { id: unpaid.id } })).closedOutAt, null);
});

test("a confirmed payment that was voided raises a warning without blocking", async () => {
  const team = await completed();
  const { id } = await request(team);
  const confirmedThenVoided = await payment(team, id, "SETTLED");
  await prisma.expenseRecord.update({ where: { id: confirmedThenVoided.id }, data: { state: "VOIDED", confirmedAt: new Date(), confirmedById: team.approver.id, voidReason: "Bank reversed it" } });
  const neverConfirmed = await payment(team, id, "RECORDED");
  await prisma.expenseRecord.update({ where: { id: neverConfirmed.id }, data: { state: "VOIDED", voidReason: "Wrong account" } });
  await payment(team, id, "SETTLED");
  const generated = await generate(team);
  const voided = warnings(generated).find((w) => w.code === "CONFIRMED_PAYMENT_VOIDED");
  assert.deepEqual([voided?.severity, voided?.count], ["warning", 1]);
  const res = await finalize(team);
  assert.equal(res.status, 200, JSON.stringify(res.body));

  const uncontrolled = await completed();
  await prisma.event.update({ where: { id: uncontrolled.eventId }, data: { directPaymentRequired: false } });
  const legacy = await request(uncontrolled);
  const old = await payment(uncontrolled, legacy.id, "SETTLED");
  await prisma.expenseRecord.update({ where: { id: old.id }, data: { state: "VOIDED", confirmedAt: new Date() } });
  assert.equal(warnings(await generate(uncontrolled)).some((w) => w.code === "CONFIRMED_PAYMENT_VOIDED"), false, "only controlled events");
});
