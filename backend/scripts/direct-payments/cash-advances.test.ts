import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import test, { after, before, mock } from "node:test";
import { Prisma, RoleCode } from "@prisma/client";
import { uploadsRoot } from "../../src/config/uploads";
import { prisma } from "../../src/config/prisma";
import { dhakaDate } from "../../src/modules/direct-payments/direct-payment-rules";
import { api, cleanupFixtures, createActor, createControlledEvent, pdf, startFixtureServer, stopFixtureServer, type Actor, type Team } from "./fixtures";

const BASE = "/direct-payments";
const DAY = 86_400_000;
const UNKNOWN_ID = "cmabcdefghijklmnopqrstuvw";
const unique = () => randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase();
const merchantPhone = () => `017${randomUUID().replace(/\D/g, "").padEnd(8, "3").slice(0, 8)}`;
const today = () => dhakaDate(new Date());
const shiftDay = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00.000Z`) + days * DAY).toISOString().slice(0, 10);

function storedFileCount(directory = uploadsRoot): number {
  if (!existsSync(directory)) return 0;
  return readdirSync(directory, { withFileTypes: true })
    .reduce((count, entry) => count + (entry.isDirectory() ? storedFileCount(`${directory}/${entry.name}`) : 1), 0);
}

before(startFixtureServer);
after(async () => {
  await stopFixtureServer();
  await cleanupFixtures();
  await prisma.$disconnect();
});

const cashRequest = (team: Team, amount = "1000.00", overrides: Partial<Prisma.ExpenseRequestUncheckedCreateInput> = {}) =>
  prisma.expenseRequest.create({ data: {
    eventId: team.eventId, requestedById: team.manager.id, amount, category: "Refreshments", purpose: "Volunteer snacks",
    state: "APPROVED", route: "CASH_ADVANCE", ...overrides,
  } });

const issue = (team: Team, expenseRequestId: string, custodianId: string = team.manager.id, actor: Actor = team.finance) =>
  api(actor, "POST", `${BASE}/cash-advances`, { expenseRequestId, custodianId, issueReference: `ISS-${unique()}` });

async function issued(team: Team, amount = "1000.00", custodian: Actor = team.manager) {
  const request = await cashRequest(team, amount);
  const res = await issue(team, request.id, custodian.id);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.cashAdvance as { id: string; state: string; amount: string; lines: Array<{ id: string }> };
}

type ReceiptFields = { description?: string; merchantName?: string; merchantPhone?: string; receiptNumber?: string | null; receiptDate?: string; amount?: string; receipt?: Blob | null };

function receiptForm(fields: ReceiptFields = {}) {
  const form = new FormData();
  form.set("description", fields.description ?? "Tea for volunteers");
  form.set("merchantName", fields.merchantName ?? "Corner Shop");
  form.set("merchantPhone", fields.merchantPhone ?? merchantPhone());
  if (fields.receiptNumber !== null) form.set("receiptNumber", fields.receiptNumber ?? `R-${unique()}`);
  form.set("receiptDate", fields.receiptDate ?? today());
  form.set("amount", fields.amount ?? "100.00");
  const receipt = fields.receipt === undefined ? pdf(`receipt-${randomUUID()}`) : fields.receipt;
  if (receipt) form.set("receipt", receipt, "receipt.pdf");
  return form;
}

const addLine = (actor: Actor, id: string, fields: ReceiptFields = {}) => api(actor, "POST", `${BASE}/cash-advances/${id}/lines`, receiptForm(fields));
const removeLine = (actor: Actor, lineId: string) => api(actor, "DELETE", `${BASE}/cash-advance-lines/${lineId}`);
const submit = (actor: Actor, id: string) => api(actor, "POST", `${BASE}/cash-advances/${id}/submit`);
const check = (actor: Actor, lineId: string, outcome = "CONFIRMED", note?: string) =>
  api(actor, "POST", `${BASE}/cash-advance-lines/${lineId}/check`, { outcome, ...(note ? { note } : {}) });
const recordReturn = (actor: Actor, id: string, returnedAmount: string) =>
  api(actor, "POST", `${BASE}/cash-advances/${id}/return`, { returnedAmount, returnReference: `RET-${unique()}` });
const sendBack = (actor: Actor, id: string, note: unknown = "Please add the missing receipt") =>
  api(actor, "POST", `${BASE}/cash-advances/${id}/send-back`, { note });
type Decision = { lineId: string; accepted: boolean; note?: string };
const settle = (actor: Actor, id: string, lineDecisions: Decision[]) =>
  api(actor, "POST", `${BASE}/cash-advances/${id}/settle`, { lineDecisions });
const acceptAll = (lines: Array<{ id: string }>): Decision[] => lines.map((line) => ({ lineId: line.id, accepted: true }));

async function submittedAdvance(team: Team, amounts: string[], custodian: Actor = team.manager) {
  const total = amounts.reduce((sum, amount) => sum.plus(amount), new Prisma.Decimal(0)).toFixed(2);
  const advance = await issued(team, total, custodian);
  for (const amount of amounts) {
    const added = await addLine(custodian, advance.id, { amount });
    assert.equal(added.status, 201, JSON.stringify(added.body));
  }
  const submitted = await submit(custodian, advance.id);
  assert.equal(submitted.status, 200, JSON.stringify(submitted.body));
  const lines = await prisma.cashAdvanceLine.findMany({ where: { cashAdvanceId: advance.id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  return { id: advance.id, lines, picked: lines.filter((line) => line.checkSelected), response: submitted.body };
}

async function confirmPicked(team: Team, picked: Array<{ id: string }>) {
  for (const line of picked) assert.equal((await check(team.finance, line.id)).status, 200);
}

// Reports exist only for finished events, so the event finishes just long enough to generate one.
async function generateReport(team: Team) {
  await prisma.event.update({ where: { id: team.eventId }, data: { status: "COMPLETED" } });
  const res = await api(team.finance, "POST", "/reconciliation/generate", { eventId: team.eventId });
  await prisma.event.update({ where: { id: team.eventId }, data: { status: "IN_PROGRESS" } });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.report as { id: string; totalExpense: string };
}

test("finance issues an advance equal to the approved request", async () => {
  const team = await createControlledEvent();
  const request = await cashRequest(team, "1500.50");
  const res = await issue(team, request.id);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.cashAdvance.state, "ISSUED");
  assert.equal(res.body.cashAdvance.amount, "1500.50");
  assert.equal(res.body.cashAdvance.returnedAmount, "0.00");
  const row = await prisma.cashAdvance.findUniqueOrThrow({ where: { id: res.body.cashAdvance.id } });
  assert.equal(row.issuedById, team.finance.id);
  assert.equal(row.custodianId, team.manager.id);
  assert.equal(await prisma.auditLog.count({ where: { action: "cash_advances.issue", entityId: row.id } }), 1);
  assert.equal((await issue(team, request.id)).status, 409, "one request funds one advance");
});

test("only finance can issue an advance", async () => {
  const team = await createControlledEvent();
  const other = await createControlledEvent();
  const request = await cashRequest(team);
  for (const actor of [team.manager, team.approver]) assert.equal((await issue(team, request.id, team.manager.id, actor)).status, 403);
  assert.equal((await issue(team, request.id, team.manager.id, other.finance)).status, 404, "a foreign controller cannot probe ids");
  assert.equal((await issue(team, request.id, team.manager.id, team.admin)).status, 404, "a System Admin has no operational power");
  assert.equal((await issue(team, UNKNOWN_ID)).status, 404);
  assert.equal(await prisma.cashAdvance.count({ where: { eventId: team.eventId } }), 0);
});

test("an advance needs an approved cash request", async () => {
  const team = await createControlledEvent();
  const vendorRoute = await cashRequest(team, "1000.00", { route: "VENDOR" });
  const unapproved = await cashRequest(team, "1000.00", { state: "PENDING_REVIEW" });
  assert.equal((await issue(team, vendorRoute.id)).status, 409, "vendor route");
  assert.equal((await issue(team, unapproved.id)).status, 409, "not approved");
});

test("an advance stays within the per-advance and per-event caps", async () => {
  const team = await createControlledEvent();
  const overCap = await issue(team, (await cashRequest(team, "5000.01")).id);
  assert.equal(overCap.status, 409, JSON.stringify(overCap.body));
  const custodians = await Promise.all([1, 2, 3, 4, 5].map((n) => createActor(`custodian-${n}`, team.eventId, RoleCode.EVENT_MANAGEMENT_USER)));
  for (const custodian of custodians.slice(0, 4)) await issued(team, "5000.00", custodian);
  const overEvent = await issue(team, (await cashRequest(team, "0.01")).id, custodians[4]!.id);
  assert.equal(overEvent.status, 409, JSON.stringify(overEvent.body));
  assert.match(overEvent.body.message, /event/i);
});

test("the custodian must be an organizer on this event", async () => {
  const team = await createControlledEvent();
  const other = await createControlledEvent();
  const request = await cashRequest(team);
  for (const custodian of [team.finance, team.approver, team.student, other.manager, team.admin]) {
    assert.equal((await issue(team, request.id, custodian.id)).status, 409, custodian.user.email);
  }
  const removed = await createActor("removed", team.eventId, RoleCode.EVENT_ADMIN);
  await prisma.eventTeamMember.updateMany({ where: { userId: removed.id }, data: { revokedAt: new Date() } });
  assert.equal((await issue(team, request.id, removed.id)).status, 409, "a revoked assignment does not count");
  const suspended = await createActor("suspended", team.eventId, RoleCode.EVENT_ADMIN);
  await prisma.user.update({ where: { id: suspended.id }, data: { status: "SUSPENDED" } });
  assert.equal((await issue(team, request.id, suspended.id)).status, 409, "a suspended account cannot hold cash");
  const dual = await createActor("dual", team.eventId, RoleCode.EVENT_ADMIN);
  await prisma.eventTeamMember.create({ data: { eventId: team.eventId, userId: dual.id, roleCode: RoleCode.FINANCIAL_CONTROLLER } });
  assert.equal((await issue(team, request.id, dual.id)).status, 409, "whoever checks the receipts cannot hold the cash");
  const eventAdmin = await createActor("event-admin", team.eventId, RoleCode.EVENT_ADMIN);
  assert.equal((await issue(team, request.id, eventAdmin.id)).status, 201);
});

test("one open advance blocks another anywhere", async () => {
  const team = await createControlledEvent();
  const other = await createControlledEvent();
  await issued(team);
  await prisma.eventTeamMember.create({ data: { eventId: other.eventId, userId: team.manager.id, roleCode: RoleCode.EVENT_MANAGEMENT_USER } });
  const res = await issue(other, (await cashRequest(other)).id, team.manager.id);
  assert.equal(res.status, 409, JSON.stringify(res.body));
  assert.match(res.body.message, /open/i);
});

test("simultaneous advances to one custodian give one advance", async () => {
  const team = await createControlledEvent();
  const [first, second] = [await cashRequest(team), await cashRequest(team)];
  const results = await Promise.all([issue(team, first.id), issue(team, second.id)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409], JSON.stringify(results.map((r) => r.body)));
  assert.equal(await prisma.cashAdvance.count({ where: { custodianId: team.manager.id } }), 1);
});

test("only the custodian can add receipts", async () => {
  const team = await createControlledEvent();
  const other = await createControlledEvent();
  const colleague = await createActor("colleague", team.eventId, RoleCode.EVENT_MANAGEMENT_USER);
  const advance = await issued(team);
  const files = storedFileCount();
  for (const actor of [colleague, team.finance, team.approver]) assert.equal((await addLine(actor, advance.id)).status, 403);
  for (const actor of [other.manager, other.finance, team.admin]) assert.equal((await addLine(actor, advance.id)).status, 404);
  assert.equal((await addLine(team.manager, UNKNOWN_ID)).status, 404);
  assert.equal(storedFileCount(), files, "a refused upload is never stored");
  assert.equal(await prisma.cashAdvanceLine.count({ where: { cashAdvanceId: advance.id } }), 0);
});

test("a receipt needs its file and a valid merchant phone", async () => {
  const team = await createControlledEvent();
  const advance = await issued(team);
  assert.equal((await addLine(team.manager, advance.id, { receipt: null })).status, 400, "missing file");
  assert.equal((await addLine(team.manager, advance.id, { merchantPhone: "not-a-phone" })).status, 400);
  assert.equal((await addLine(team.manager, advance.id, { merchantPhone: "008801711000000" })).status, 400, "a form that would dodge the duplicate check");
  assert.equal((await addLine(team.manager, advance.id, { amount: "0" })).status, 400);
  assert.equal((await addLine(team.manager, advance.id, { receiptDate: "2026-02-30" })).status, 400);
});

test("a receipt dated before issue is refused", async () => {
  const team = await createControlledEvent();
  const advance = await issued(team);
  const files = storedFileCount();
  const res = await addLine(team.manager, advance.id, { receiptDate: shiftDay(today(), -1) });
  assert.equal(res.status, 409, JSON.stringify(res.body));
  assert.match(res.body.message, /issue/i);
  assert.equal(storedFileCount(), files);
});

test("a receipt dated in the future is refused", async () => {
  const team = await createControlledEvent();
  const advance = await issued(team);
  const files = storedFileCount();
  const res = await addLine(team.manager, advance.id, { receiptDate: shiftDay(today(), 1) });
  assert.equal(res.status, 409, JSON.stringify(res.body));
  assert.match(res.body.message, /future/i);
  assert.equal(storedFileCount(), files);
});

test("a receipt dated today in Dhaka is accepted", async () => {
  const team = await createControlledEvent();
  const advance = await issued(team);
  const day = today();
  // 00:30 in Dhaka is still the previous day in UTC, so a UTC comparison would call this receipt future-dated.
  const halfPastMidnight = new Date(`${day}T00:30:00+06:00`);
  assert.equal(halfPastMidnight.toISOString().slice(0, 10), shiftDay(day, -1));
  await prisma.cashAdvance.update({ where: { id: advance.id }, data: { issuedAt: new Date(`${day}T00:10:00+06:00`) } });
  // The session's MFA proof must not postdate the mocked clock.
  await prisma.refreshToken.updateMany({ where: { userId: team.manager.id }, data: { mfaVerifiedAt: new Date(`${day}T00:20:00+06:00`) } });
  mock.timers.enable({ apis: ["Date"], now: halfPastMidnight });
  try {
    const accepted = await addLine(team.manager, advance.id, { receiptDate: day });
    assert.equal(accepted.status, 201, JSON.stringify(accepted.body));
    const yesterday = await addLine(team.manager, advance.id, { receiptDate: shiftDay(day, -1) });
    assert.equal(yesterday.status, 409, "the advance was issued today in Dhaka, whatever the UTC date says");
    assert.equal((await addLine(team.manager, advance.id, { receiptDate: shiftDay(day, 1) })).status, 409);
  } finally {
    mock.timers.reset();
  }
});

test("submitting re-checks every receipt date", async () => {
  const team = await createControlledEvent();
  const advance = await issued(team);
  const added = await addLine(team.manager, advance.id);
  assert.equal(added.status, 201, JSON.stringify(added.body));
  const lineId = added.body.cashAdvance.lines[0].id as string;
  await prisma.cashAdvanceLine.update({ where: { id: lineId }, data: { receiptDate: new Date(`${shiftDay(today(), 1)}T00:00:00.000Z`) } });
  assert.equal((await submit(team.manager, advance.id)).status, 409, "future receipt");
  await prisma.cashAdvanceLine.update({ where: { id: lineId }, data: { receiptDate: new Date(`${shiftDay(today(), -1)}T00:00:00.000Z`) } });
  assert.equal((await submit(team.manager, advance.id)).status, 409, "receipt before issue");
  assert.equal((await prisma.cashAdvance.findUniqueOrThrow({ where: { id: advance.id } })).state, "ISSUED");
});

test("the same receipt number from one merchant is refused", async () => {
  const team = await createControlledEvent();
  const other = await createControlledEvent();
  const number = `r ${unique().toLowerCase()}`;
  const local = merchantPhone();
  const international = `+88${local}`;
  const advance = await issued(team);
  assert.equal((await addLine(team.manager, advance.id, { merchantPhone: local, receiptNumber: number })).status, 201);
  const files = storedFileCount();
  const same = await addLine(team.manager, advance.id, { merchantPhone: international, receiptNumber: number.toUpperCase().replace(" ", "") });
  assert.equal(same.status, 409, JSON.stringify(same.body));
  assert.match(same.body.message, /receipt number/i);
  const elsewhere = await addLine(other.manager, (await issued(other)).id, { merchantPhone: international, receiptNumber: number });
  assert.equal(elsewhere.status, 409, "duplicates are refused across all events");
  assert.equal(storedFileCount(), files, "a refused receipt leaves no file behind");
  assert.equal((await addLine(team.manager, advance.id, { merchantPhone: merchantPhone(), receiptNumber: number })).status, 201, "another merchant may print the same number");
});

test("receipts without a printed number are not duplicates of each other", async () => {
  const team = await createControlledEvent();
  const advance = await issued(team);
  const phone = merchantPhone();
  assert.equal((await addLine(team.manager, advance.id, { merchantPhone: phone, receiptNumber: null })).status, 201);
  const blank = await addLine(team.manager, advance.id, { merchantPhone: phone, receiptNumber: "" });
  assert.equal(blank.status, 201, JSON.stringify(blank.body));
  assert.equal(blank.body.cashAdvance.lines[1].receiptNumber, null);
});

test("the same receipt file is refused and leaves no upload", async () => {
  const team = await createControlledEvent();
  const other = await createControlledEvent();
  const file = `shared-receipt-${randomUUID()}`;
  const advance = await issued(team);
  assert.equal((await addLine(team.manager, advance.id, { receipt: pdf(file) })).status, 201);
  const files = storedFileCount();
  const same = await addLine(team.manager, advance.id, { receipt: pdf(file) });
  assert.equal(same.status, 409, JSON.stringify(same.body));
  assert.match(same.body.message, /file/i);
  assert.equal((await addLine(other.manager, (await issued(other)).id, { receipt: pdf(file) })).status, 409, "a file is refused across all events");
  assert.equal(storedFileCount(), files);
  assert.equal(await prisma.cashAdvanceLine.count({ where: { cashAdvanceId: advance.id } }), 1);
});

test("an undrawn receipt can be removed, stays as history and can be entered again", async () => {
  const team = await createControlledEvent();
  const other = await createControlledEvent();
  const colleague = await createActor("colleague", team.eventId, RoleCode.EVENT_MANAGEMENT_USER);
  const advance = await issued(team);
  const file = `removed-receipt-${randomUUID()}`;
  const files = storedFileCount();
  const added = await addLine(team.manager, advance.id, { receipt: pdf(file) });
  const lineId = added.body.cashAdvance.lines[0].id as string;
  assert.equal(storedFileCount(), files + 1);
  assert.equal((await removeLine(colleague, lineId)).status, 403);
  assert.equal((await removeLine(team.finance, lineId)).status, 403);
  assert.equal((await removeLine(other.manager, lineId)).status, 404);
  assert.equal((await removeLine(team.admin, lineId)).status, 404);
  assert.equal((await removeLine(team.manager, UNKNOWN_ID)).status, 404);
  assert.equal((await removeLine(team.manager, lineId)).status, 200);
  assert.equal(storedFileCount(), files + 1, "no evidence file is deleted");
  const kept = await prisma.cashAdvanceLine.findUniqueOrThrow({ where: { id: lineId }, include: { documents: true } });
  assert(kept.removedAt && kept.documents.length === 1, "the removed receipt stays as history");
  assert.equal((await removeLine(team.manager, lineId)).status, 404, "it can only be removed once");
  assert.equal(await prisma.auditLog.count({ where: { action: "cash_advances.remove_line", entityId: lineId } }), 1);
  const again = await addLine(team.manager, advance.id, { receipt: pdf(file) });
  assert.equal(again.status, 201, "a removed file can be attached again");
  assert.deepEqual(again.body.cashAdvance.lines.map((line: { id: string }) => line.id === lineId), [false], "the removed receipt is no longer listed");
});

test("a drawn receipt cannot be removed and lines lock after submit", async () => {
  const team = await createControlledEvent();
  const advance = await submittedAdvance(team, ["100.00", "100.00"]);
  assert.equal((await addLine(team.manager, advance.id)).status, 409, "submitted");
  assert.equal((await removeLine(team.manager, advance.lines[0]!.id)).status, 409, "submitted");
  assert.equal((await sendBack(team.approver, advance.id)).status, 200);
  for (const line of advance.lines) {
    const res = await removeLine(team.manager, line.id);
    assert.equal(res.status, 409, "drawn, whether or not it was picked");
    assert.match(res.body.message, /drawn/i);
  }
});

test("submitting draws twenty percent of receipts", async () => {
  const team = await createControlledEvent();
  const advance = await submittedAdvance(team, ["100.00", "100.00", "100.00", "100.00", "100.00", "100.00"]);
  assert.equal(advance.picked.length, 2);
  assert.ok(advance.lines.every((line) => line.drawnAt), "every line in the pool is marked drawn");
  const row = await prisma.cashAdvance.findUniqueOrThrow({ where: { id: advance.id } });
  assert.equal(row.state, "SUBMITTED");
  assert.ok(row.submittedAt);
  assert.equal((await submit(team.manager, advance.id)).status, 409, "an advance is submitted once");
});

test("only the custodian can submit", async () => {
  const team = await createControlledEvent();
  const other = await createControlledEvent();
  const colleague = await createActor("colleague", team.eventId, RoleCode.EVENT_MANAGEMENT_USER);
  const advance = await issued(team);
  for (const actor of [colleague, team.finance, team.approver]) assert.equal((await submit(actor, advance.id)).status, 403);
  for (const actor of [other.manager, team.admin]) assert.equal((await submit(actor, advance.id)).status, 404);
});

test("an advance with no receipts settles only after a full return", async () => {
  const team = await createControlledEvent();
  const advance = await issued(team, "750.00");
  const submitted = await submit(team.manager, advance.id);
  assert.equal(submitted.status, 200, JSON.stringify(submitted.body));
  assert.equal(submitted.body.cashAdvance.state, "SUBMITTED");
  assert.deepEqual(submitted.body.cashAdvance.lines, []);
  assert.equal((await settle(team.approver, advance.id, [])).status, 409, "nothing returned yet");
  assert.equal((await recordReturn(team.finance, advance.id, "749.99")).status, 200);
  assert.equal((await settle(team.approver, advance.id, [])).status, 409, "a partial return does not balance");
  assert.equal((await recordReturn(team.finance, advance.id, "750.00")).status, 200);
  const settled = await settle(team.approver, advance.id, []);
  assert.equal(settled.status, 200, JSON.stringify(settled.body));
  assert.equal(settled.body.cashAdvance.state, "SETTLED");
  assert.equal(await prisma.expenseRecord.count({ where: { eventId: team.eventId } }), 0, "unspent cash is not spending");
});

test("the custodian cannot see which receipts were picked", async () => {
  const team = await createControlledEvent();
  const advance = await submittedAdvance(team, ["100.00", "200.00"]);
  const hidden = /checkSelected|checkOutcome|checkNote|checkedAt|checkedById/;
  assert.doesNotMatch(JSON.stringify(advance.response), hidden, "submit response");
  await confirmPicked(team, advance.picked);
  const own = await api(team.manager, "GET", `${BASE}/cash-advances/${advance.id}`);
  assert.equal(own.status, 200, JSON.stringify(own.body));
  assert.equal(own.body.cashAdvance.lines.length, 2);
  assert.doesNotMatch(JSON.stringify(own.body), hidden, "detail response");
  const listed = await api(team.manager, "GET", `${BASE}/events/${team.eventId}/cash-advances`);
  assert.doesNotMatch(JSON.stringify(listed.body), hidden, "list response");

  const finance = await api(team.finance, "GET", `${BASE}/cash-advances/${advance.id}`);
  assert.equal(finance.body.cashAdvance.lines.filter((line: { checkSelected: boolean }) => line.checkSelected).length, 1);

  assert.equal((await settle(team.approver, advance.id, acceptAll(advance.lines))).status, 200);
  const after = await api(team.manager, "GET", `${BASE}/cash-advances/${advance.id}`);
  assert.ok("checkSelected" in after.body.cashAdvance.lines[0], "the sample is disclosed once the advance is settled");
  assert.ok("checkOutcome" in after.body.cashAdvance.lines[0]);
  assert.ok("checkNote" in after.body.cashAdvance.lines[0]);
});

test("an advance opens only to finance, the approver and its custodian", async () => {
  const team = await createControlledEvent();
  const other = await createControlledEvent();
  const colleague = await createActor("colleague", team.eventId, RoleCode.EVENT_MANAGEMENT_USER);
  const reviewer = await createActor("reviewer", team.eventId, RoleCode.COMPLAINT_REVIEW_AUTHORITY);
  const advance = await issued(team);
  const open = async (actor: Actor, id = advance.id) => (await api(actor, "GET", `${BASE}/cash-advances/${id}`)).status;
  for (const actor of [team.finance, team.approver, team.manager]) assert.equal(await open(actor), 200);
  for (const actor of [colleague, reviewer]) assert.equal(await open(actor), 403);
  for (const actor of [other.finance, other.approver, team.admin, team.student]) assert.equal(await open(actor), 404);
  assert.equal(await open(team.finance, UNKNOWN_ID), 404);
});

test("organizers list only the advances they hold", async () => {
  const team = await createControlledEvent();
  const other = await createControlledEvent();
  const eventAdmin = await createActor("event-admin", team.eventId, RoleCode.EVENT_ADMIN);
  const bystander = await createActor("bystander", team.eventId, RoleCode.EVENT_MANAGEMENT_USER);
  const managed = await issued(team);
  const administered = await issued(team, "500.00", eventAdmin);
  const list = async (actor: Actor) => {
    const res = await api(actor, "GET", `${BASE}/events/${team.eventId}/cash-advances`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return (res.body.cashAdvances as Array<{ id: string }>).map((row) => row.id).sort();
  };
  for (const actor of [team.finance, team.approver]) assert.deepEqual(await list(actor), [managed.id, administered.id].sort());
  assert.deepEqual(await list(team.manager), [managed.id]);
  assert.deepEqual(await list(eventAdmin), [administered.id]);
  assert.deepEqual(await list(bystander), []);
  for (const actor of [other.finance, team.admin, team.student]) {
    assert.equal((await api(actor, "GET", `${BASE}/events/${team.eventId}/cash-advances`)).status, 403);
  }
});

test("only finance can record a merchant check", async () => {
  const team = await createControlledEvent();
  const other = await createControlledEvent();
  const advance = await submittedAdvance(team, ["100.00"]);
  const [line] = advance.picked;
  for (const actor of [team.manager, team.approver]) assert.equal((await check(actor, line!.id)).status, 403);
  for (const actor of [other.finance, team.admin]) assert.equal((await check(actor, line!.id)).status, 404);
  assert.equal((await check(team.finance, UNKNOWN_ID)).status, 404);
  assert.equal((await check(team.finance, line!.id, "PENDING")).status, 400, "a check records a real outcome");
  const res = await check(team.finance, line!.id, "CONFIRMED", "Spoke to the owner");
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const row = await prisma.cashAdvanceLine.findUniqueOrThrow({ where: { id: line!.id } });
  assert.equal(row.checkOutcome, "CONFIRMED");
  assert.equal(row.checkNote, "Spoke to the owner");
  assert.equal(row.checkedById, team.finance.id);
  assert.ok(row.checkedAt);
});

test("only picked receipts can be checked", async () => {
  const team = await createControlledEvent();
  const advance = await submittedAdvance(team, ["100.00", "100.00", "100.00"]);
  const unpicked = advance.lines.find((line) => !line.checkSelected);
  assert.equal((await check(team.finance, unpicked!.id)).status, 409);
});

test("the custodian cannot review their own advance", async () => {
  const team = await createControlledEvent();
  const advance = await submittedAdvance(team, ["100.00"]);
  await prisma.eventTeamMember.createMany({ data: [RoleCode.FINANCIAL_CONTROLLER, RoleCode.ORGANIZATIONAL_APPROVER].map((roleCode) => ({ eventId: team.eventId, userId: team.manager.id, roleCode })) });
  assert.equal((await check(team.manager, advance.picked[0]!.id)).status, 409);
  assert.equal((await recordReturn(team.manager, advance.id, "1.00")).status, 409);
  assert.equal((await sendBack(team.manager, advance.id)).status, 409);
  assert.equal((await settle(team.manager, advance.id, acceptAll(advance.lines))).status, 409);
  const detail = await api(team.manager, "GET", `${BASE}/cash-advances/${advance.id}`);
  assert.doesNotMatch(JSON.stringify(detail.body), /checkSelected/, "a second role does not reveal the sample to the custodian");
});

test("the account that issued an advance cannot settle it", async () => {
  const team = await createControlledEvent();
  const advance = await submittedAdvance(team, ["100.00"]);
  await confirmPicked(team, advance.picked);
  await prisma.eventTeamMember.create({ data: { eventId: team.eventId, userId: team.finance.id, roleCode: RoleCode.ORGANIZATIONAL_APPROVER } });
  const res = await settle(team.finance, advance.id, acceptAll(advance.lines));
  assert.equal(res.status, 409, JSON.stringify(res.body));
  assert.match(res.body.message, /issued/i);
});

test("settling waits for every picked receipt", async () => {
  const team = await createControlledEvent();
  const advance = await submittedAdvance(team, ["100.00", "100.00"]);
  const res = await settle(team.approver, advance.id, acceptAll(advance.lines));
  assert.equal(res.status, 409, JSON.stringify(res.body));
  assert.match(res.body.message, /check/i);
});

test("settling needs one decision for every receipt", async () => {
  const team = await createControlledEvent();
  const advance = await submittedAdvance(team, ["100.00", "100.00"]);
  await confirmPicked(team, advance.picked);
  const [first, second] = advance.lines;
  assert.equal((await settle(team.approver, advance.id, acceptAll([first!]))).status, 409, "missing decision");
  assert.equal((await settle(team.approver, advance.id, acceptAll([first!, first!]))).status, 409, "repeated decision");
  assert.equal((await settle(team.approver, advance.id, acceptAll([first!, second!, { id: UNKNOWN_ID }]))).status, 409, "foreign decision");
  assert.equal((await prisma.cashAdvance.findUniqueOrThrow({ where: { id: advance.id } })).state, "SUBMITTED");
});

test("a merchant who denies a receipt forces rejection", async () => {
  const team = await createControlledEvent();
  const advance = await submittedAdvance(team, ["100.00"]);
  assert.equal((await check(team.finance, advance.picked[0]!.id, "NOT_CONFIRMED", "The shop has no such sale")).status, 200);
  const accepted = await settle(team.approver, advance.id, [{ lineId: advance.lines[0]!.id, accepted: true, note: "Looks fine to me" }]);
  assert.equal(accepted.status, 409, JSON.stringify(accepted.body));
  assert.match(accepted.body.message, /merchant/i);
  assert.equal((await recordReturn(team.finance, advance.id, "100.00")).status, 200);
  const rejected = await settle(team.approver, advance.id, [{ lineId: advance.lines[0]!.id, accepted: false, note: "Merchant denied the sale" }]);
  assert.equal(rejected.status, 200, JSON.stringify(rejected.body));
  const row = await prisma.cashAdvanceLine.findUniqueOrThrow({ where: { id: advance.lines[0]!.id } });
  assert.equal(row.state, "REJECTED");
  assert.equal(row.decisionNote, "Merchant denied the sale");
  assert.equal(await prisma.expenseRecord.count({ where: { eventId: team.eventId } }), 0);
});

test("an unreachable merchant needs a written reason", async () => {
  const team = await createControlledEvent();
  const advance = await submittedAdvance(team, ["100.00"]);
  const [line] = advance.lines;
  assert.equal((await check(team.finance, line!.id, "UNREACHABLE")).status, 200);
  assert.equal((await settle(team.approver, advance.id, [{ lineId: line!.id, accepted: true }])).status, 409, "no reason");
  assert.equal((await settle(team.approver, advance.id, [{ lineId: line!.id, accepted: true, note: "   " }])).status, 400, "a blank reason");
  const res = await settle(team.approver, advance.id, [{ lineId: line!.id, accepted: true, note: "Stall closed; receipt matches the event menu" }]);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const row = await prisma.cashAdvanceLine.findUniqueOrThrow({ where: { id: line!.id } });
  assert.equal(row.state, "ACCEPTED");
  assert.equal(row.decisionNote, "Stall closed; receipt matches the event menu");
});

test("the advance must balance to the paisa", async () => {
  const team = await createControlledEvent();
  const request = await cashRequest(team, "300.00");
  const issuedRes = await issue(team, request.id);
  const { id } = issuedRes.body.cashAdvance as { id: string };
  assert.equal((await addLine(team.manager, id, { amount: "199.99" })).status, 201);
  assert.equal((await submit(team.manager, id)).status, 200);
  const lines = await prisma.cashAdvanceLine.findMany({ where: { cashAdvanceId: id } });
  await confirmPicked(team, lines);
  assert.equal((await recordReturn(team.finance, id, "100.00")).status, 200);
  const short = await settle(team.approver, id, acceptAll(lines));
  assert.equal(short.status, 409, JSON.stringify(short.body));
  assert.match(short.body.message, /balance|equal/i);
  assert.equal((await recordReturn(team.finance, id, "100.01")).status, 200, "a return can be corrected");
  assert.equal((await settle(team.approver, id, acceptAll(lines))).status, 200);
});

test("a rejected receipt must be repaid", async () => {
  const team = await createControlledEvent();
  const advance = await submittedAdvance(team, ["400.00", "100.00"]);
  await confirmPicked(team, advance.picked);
  const decisions = advance.lines.map((line) => ({ lineId: line.id, accepted: line.amount.eq("400.00") }));
  assert.equal((await settle(team.approver, advance.id, decisions)).status, 409, "the rejected amount is unpaid");
  assert.equal((await recordReturn(team.finance, advance.id, "100.00")).status, 200);
  const res = await settle(team.approver, advance.id, decisions);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.cashAdvance.state, "SETTLED");
  assert.equal(res.body.cashAdvance.returnedAmount, "100.00");
});

test("finance records the returned cash", async () => {
  const team = await createControlledEvent();
  const other = await createControlledEvent();
  const issuedAdvance = await issued(team, "100.00", await createActor("early", team.eventId, RoleCode.EVENT_ADMIN));
  assert.equal((await recordReturn(team.finance, issuedAdvance.id, "10.00")).status, 409, "not submitted yet");
  const advance = await submittedAdvance(team, ["200.00"]);
  assert.equal((await recordReturn(team.manager, advance.id, "10.00")).status, 403);
  assert.equal((await recordReturn(team.approver, advance.id, "10.00")).status, 403);
  assert.equal((await recordReturn(other.finance, advance.id, "10.00")).status, 404);
  assert.equal((await recordReturn(team.admin, advance.id, "10.00")).status, 404);
  assert.equal((await recordReturn(team.finance, advance.id, "200.01")).status, 409, "cannot exceed the advance");
  const res = await recordReturn(team.finance, advance.id, "200.00");
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.cashAdvance.returnedAmount, "200.00");
  const row = await prisma.cashAdvance.findUniqueOrThrow({ where: { id: advance.id } });
  assert.equal(row.returnReceivedById, team.finance.id);
  assert.ok(row.returnReference);
  assert.equal(await prisma.auditLog.count({ where: { action: "cash_advances.return", entityId: advance.id } }), 1);
});

test("a mistaken return can be corrected back to zero", async () => {
  const team = await createControlledEvent();
  const advance = await submittedAdvance(team, ["100.00"]);
  await confirmPicked(team, advance.picked);
  assert.equal((await recordReturn(team.finance, advance.id, "25.00")).status, 200);
  assert.equal((await settle(team.approver, advance.id, acceptAll(advance.lines))).status, 409);
  const corrected = await recordReturn(team.finance, advance.id, "0.00");
  assert.equal(corrected.status, 200, JSON.stringify(corrected.body));
  assert.equal(corrected.body.cashAdvance.returnedAmount, "0.00");
  assert.equal((await settle(team.approver, advance.id, acceptAll(advance.lines))).status, 200);
});

test("settlement itemizes each accepted receipt", async () => {
  const team = await createControlledEvent();
  const advance = await submittedAdvance(team, ["120.50", "79.50", "300.00"]);
  await confirmPicked(team, advance.picked);
  const report = await generateReport(team);
  const res = await settle(team.approver, advance.id, acceptAll(advance.lines));
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const records = await prisma.expenseRecord.findMany({ where: { eventId: team.eventId } });
  assert.equal(records.length, 3);
  for (const line of advance.lines) {
    const record = records.find((row) => row.cashAdvanceLineId === line.id);
    assert.ok(record, line.id);
    assert.equal(record.state, "SETTLED");
    assert.equal(record.paymentMethod, "CASH_ADVANCE");
    assert.ok(record.amount.eq(line.amount));
    assert.equal(record.category, "Refreshments");
    assert.equal(record.description, line.description);
    assert.equal(record.confirmedById, team.approver.id);
    assert.ok(record.confirmedAt);
    assert.equal(record.paidAt?.toISOString(), line.receiptDate.toISOString());
  }
  const row = await prisma.cashAdvance.findUniqueOrThrow({ where: { id: advance.id } });
  assert.equal(row.state, "SETTLED");
  assert.equal(row.settledById, team.approver.id);
  assert.ok(row.settledAt);
  assert.equal((await prisma.reconciliationReport.findUniqueOrThrow({ where: { id: report.id } })).isStale, true, "settlement marks reports stale");
  assert.equal(await prisma.auditLog.count({ where: { action: "cash_advances.settle", entityId: advance.id } }), 1);
  assert.equal(Number((await generateReport(team)).totalExpense), 500);
  assert.equal((await settle(team.approver, advance.id, acceptAll(advance.lines))).status, 409, "an advance settles once");
});

test("a double settlement itemizes once", async () => {
  const team = await createControlledEvent();
  const advance = await submittedAdvance(team, ["100.00", "100.00"]);
  await confirmPicked(team, advance.picked);
  const results = await Promise.all([1, 2].map(() => settle(team.approver, advance.id, acceptAll(advance.lines))));
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409], JSON.stringify(results.map((r) => r.body)));
  assert.equal(await prisma.expenseRecord.count({ where: { eventId: team.eventId } }), 2);
});

test("finance cannot settle an advance", async () => {
  const team = await createControlledEvent();
  const other = await createControlledEvent();
  const advance = await submittedAdvance(team, ["100.00"]);
  await confirmPicked(team, advance.picked);
  for (const actor of [team.finance, team.manager]) assert.equal((await settle(actor, advance.id, acceptAll(advance.lines))).status, 403);
  for (const actor of [other.approver, team.admin]) assert.equal((await settle(actor, advance.id, acceptAll(advance.lines))).status, 404);
  assert.equal((await settle(team.approver, UNKNOWN_ID, [])).status, 404);
  assert.equal((await prisma.cashAdvance.findUniqueOrThrow({ where: { id: advance.id } })).state, "SUBMITTED");
});

test("only the approver can send an advance back, with a written note", async () => {
  const team = await createControlledEvent();
  const other = await createControlledEvent();
  const advance = await submittedAdvance(team, ["100.00"]);
  assert.equal((await sendBack(team.approver, advance.id, "")).status, 400, "a note is required");
  for (const actor of [team.finance, team.manager]) assert.equal((await sendBack(actor, advance.id)).status, 403);
  for (const actor of [other.approver, team.admin]) assert.equal((await sendBack(actor, advance.id)).status, 404);
  const res = await sendBack(team.approver, advance.id, "The tea receipt is unreadable");
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.cashAdvance.state, "RETURNED_FOR_CORRECTION");
  const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "cash_advances.send_back", entityId: advance.id } });
  assert.equal((audit.context as { note?: string }).note, "The tea receipt is unreadable");
  assert.equal((await sendBack(team.approver, advance.id)).status, 409, "only a submitted advance goes back");
  assert.equal((await settle(team.approver, advance.id, acceptAll(advance.lines))).status, 409, "only a submitted advance settles");
  assert.equal((await check(team.finance, advance.picked[0]!.id)).status, 409, "only a submitted advance is checked");
});

test("everyone on the advance can read why it was sent back until it is resubmitted", async () => {
  const team = await createControlledEvent();
  const advance = await submittedAdvance(team, ["100.00"]);
  const detail = async (actor: Actor) => (await api(actor, "GET", `${BASE}/cash-advances/${advance.id}`)).body.cashAdvance;
  assert.ok(!("sendBackNote" in await detail(team.manager)), "no note before a send-back");
  const sent = await sendBack(team.approver, advance.id, "The tea receipt is unreadable");
  assert.equal(sent.body.cashAdvance.sendBackNote, "The tea receipt is unreadable");
  for (const actor of [team.manager, team.finance, team.approver]) {
    assert.equal((await detail(actor)).sendBackNote, "The tea receipt is unreadable");
  }
  const listed = await api(team.manager, "GET", `${BASE}/events/${team.eventId}/cash-advances`);
  assert.equal(listed.body.cashAdvances[0].sendBackNote, "The tea receipt is unreadable");
  const resubmitted = await submit(team.manager, advance.id);
  assert.equal(resubmitted.status, 200, JSON.stringify(resubmitted.body));
  assert.ok(!("sendBackNote" in resubmitted.body.cashAdvance));
  for (const actor of [team.manager, team.finance, team.approver]) assert.ok(!("sendBackNote" in await detail(actor)));
  assert.equal((await prisma.cashAdvance.findUniqueOrThrow({ where: { id: advance.id } })).sendBackNote, null, "the note is cleared on resubmission");
});

test("a corrected advance draws again from new receipts only", async () => {
  const team = await createControlledEvent();
  const advance = await submittedAdvance(team, ["100.00", "100.00", "100.00", "100.00", "100.00"]);
  assert.equal(advance.picked.length, 1);
  assert.equal((await sendBack(team.approver, advance.id)).status, 200);
  const added = await addLine(team.manager, advance.id, { amount: "50.00" });
  assert.equal(added.status, 201, JSON.stringify(added.body));
  assert.equal((await submit(team.manager, advance.id)).status, 200);
  const lines = await prisma.cashAdvanceLine.findMany({ where: { cashAdvanceId: advance.id } });
  const fresh = lines.find((line) => line.amount.eq("50.00"));
  assert.equal(fresh?.checkSelected, true, "the only new receipt is the whole pool");
  assert.ok(fresh?.drawnAt);
  assert.deepEqual(
    lines.filter((line) => line.checkSelected && line.id !== fresh?.id).map((line) => line.id),
    advance.picked.map((line) => line.id),
    "earlier receipts are not drawn again",
  );
});

test("settling frees the custodian for another advance", async () => {
  const team = await createControlledEvent();
  const advance = await submittedAdvance(team, ["100.00"]);
  await confirmPicked(team, advance.picked);
  assert.equal((await issue(team, (await cashRequest(team)).id)).status, 409, "still open");
  assert.equal((await settle(team.approver, advance.id, acceptAll(advance.lines))).status, 200);
  assert.equal((await issue(team, (await cashRequest(team)).id)).status, 201);
});

test("closed books refuse every cash change", async () => {
  for (const status of ["CLOSED", "ARCHIVED"] as const) {
    const team = await createControlledEvent();
    const colleague = await createActor("colleague", team.eventId, RoleCode.EVENT_MANAGEMENT_USER);
    const drafting = await issued(team, "100.00", colleague);
    const added = await addLine(colleague, drafting.id);
    const draftLineId = added.body.cashAdvance.lines[0].id as string;
    const advance = await submittedAdvance(team, ["100.00"]);
    const request = await cashRequest(team);
    await prisma.event.update({ where: { id: team.eventId }, data: { status } });
    const files = storedFileCount();
    const refusals = [
      await issue(team, request.id, (await createActor("late", team.eventId, RoleCode.EVENT_ADMIN)).id),
      await addLine(colleague, drafting.id),
      await removeLine(colleague, draftLineId),
      await check(team.finance, advance.picked[0]!.id),
      await recordReturn(team.finance, advance.id, "100.00"),
      await settle(team.approver, advance.id, [{ lineId: advance.lines[0]!.id, accepted: false }]),
      await submit(colleague, drafting.id),
      await sendBack(team.approver, advance.id),
    ];
    for (const res of refusals) {
      assert.equal(res.status, 409, `${status}: ${JSON.stringify(res.body)}`);
      assert.match(res.body.message, /closed|archived/i);
    }
    assert.equal(storedFileCount(), files, "a refused receipt leaves no file behind");
    assert.equal((await prisma.cashAdvance.findUniqueOrThrow({ where: { id: drafting.id } })).state, "ISSUED");
    assert.equal((await prisma.cashAdvance.findUniqueOrThrow({ where: { id: advance.id } })).state, "SUBMITTED");
  }
});

test("a completed event can still settle its cash", async () => {
  const team = await createControlledEvent();
  const advance = await submittedAdvance(team, ["100.00"]);
  await confirmPicked(team, advance.picked);
  await prisma.event.update({ where: { id: team.eventId }, data: { status: "COMPLETED" } });
  assert.equal((await settle(team.approver, advance.id, acceptAll(advance.lines))).status, 200);
});

test("the old void route refuses a cash receipt record", async () => {
  const team = await createControlledEvent();
  const request = await cashRequest(team, "100.00");
  const advance = await prisma.cashAdvance.create({ data: { eventId: team.eventId, expenseRequestId: request.id, custodianId: team.manager.id, amount: "100.00", issueReference: `ISS-${unique()}` } });
  const line = await prisma.cashAdvanceLine.create({ data: { cashAdvanceId: advance.id, description: "Tea", merchantName: "Shop", merchantPhone: "01712345678", normalizedMerchantPhone: "01712345678", receiptDate: new Date(), amount: "100.00" } });
  const record = await prisma.expenseRecord.create({ data: { eventId: team.eventId, expenseRequestId: request.id, amount: "100.00", category: "Cash", description: "Tea", state: "RECORDED", cashAdvanceLineId: line.id } });
  const res = await api(team.finance, "POST", `/requests/expense-records/${record.id}/void`, { reason: "Trying to erase a receipt" });
  assert.equal(res.status, 409, JSON.stringify(res.body));
  assert.match(res.body.message, /cash/i);
  assert.equal((await prisma.expenseRecord.findUniqueOrThrow({ where: { id: record.id } })).state, "RECORDED");
});

test("an advance holds at most 500 receipts", async () => {
  const team = await createControlledEvent();
  const advance = await issued(team, "5000.00");
  const phone = merchantPhone();
  await prisma.cashAdvanceLine.createMany({ data: Array.from({ length: 499 }, () => ({
    cashAdvanceId: advance.id, description: "Tea", merchantName: "Corner Shop", merchantPhone: phone, normalizedMerchantPhone: phone,
    receiptDate: new Date(`${today()}T00:00:00.000Z`), amount: "1.00",
  })) });
  const last = await addLine(team.manager, advance.id, { amount: "1.00" });
  assert.equal(last.status, 201, JSON.stringify(last.body).slice(0, 300));
  const before = storedFileCount();
  const over = await addLine(team.manager, advance.id, { amount: "1.00" });
  assert.equal(over.status, 409, JSON.stringify(over.body).slice(0, 300));
  assert.match(over.body.message, /500/);
  assert.equal(storedFileCount(), before, "a refused receipt leaves no stored file");
  assert.equal(await prisma.cashAdvanceLine.count({ where: { cashAdvanceId: advance.id } }), 500);
});

test("a custodian holding an open advance cannot be removed from the event", async () => {
  const team = await createControlledEvent();
  await createActor("event-admin", team.eventId, RoleCode.EVENT_ADMIN); // completes the team, so only the advance can refuse
  const custodian = await createActor("custodian", team.eventId, RoleCode.EVENT_MANAGEMENT_USER);
  const advance = await issued(team, "1000.00", custodian);
  const membership = await prisma.eventTeamMember.findFirstOrThrow({ where: { eventId: team.eventId, userId: custodian.id } });
  const revoke = () => api(team.admin, "DELETE", `/events/${team.eventId}/team-members/${membership.id}`);

  const refused = await revoke();
  assert.equal(refused.status, 409, JSON.stringify(refused.body));
  assert.match(refused.body.message, /cash advance/i);
  assert.equal((await prisma.eventTeamMember.findUniqueOrThrow({ where: { id: membership.id } })).revokedAt, null);
  assert.equal(await prisma.auditLog.count({ where: { action: "events.team.revoke", entityId: membership.id } }), 0);

  const other = await createControlledEvent();
  await prisma.eventTeamMember.create({ data: { eventId: other.eventId, userId: custodian.id, roleCode: RoleCode.EVENT_MANAGEMENT_USER } });
  await createActor("other-event-admin", other.eventId, RoleCode.EVENT_ADMIN);
  const elsewhere = await prisma.eventTeamMember.findFirstOrThrow({ where: { eventId: other.eventId, userId: custodian.id } });
  const unrelated = await api(other.admin, "DELETE", `/events/${other.eventId}/team-members/${elsewhere.id}`);
  assert.equal(unrelated.status, 200, `only the advance's own event is held: ${JSON.stringify(unrelated.body)}`);

  await prisma.cashAdvance.update({ where: { id: advance.id }, data: { state: "SETTLED" } });
  const allowed = await revoke();
  assert.equal(allowed.status, 200, JSON.stringify(allowed.body));
});
