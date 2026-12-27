import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after, before } from "node:test";
import { RoleCode } from "@prisma/client";
import { prisma } from "../../src/config/prisma";
import { api, cleanupFixtures, createActor, createControlledEvent, startFixtureServer, stopFixtureServer } from "./fixtures";

const digits = () => randomUUID().replace(/\D/g, "").padEnd(12, "7").slice(0, 12);

function proposal(overrides: Record<string, unknown> = {}) {
  return {
    legalName: "Stage Works Ltd",
    contactPhone: "01712345678",
    payoutMethod: "BANK_TRANSFER",
    payoutAccountNumber: digits(),
    payoutAccountName: "Stage Works Ltd",
    bankName: "Example Bank",
    bankBranch: "Main",
    ...overrides,
  };
}

before(startFixtureServer);
after(async () => {
  await stopFixtureServer();
  await cleanupFixtures();
  await prisma.$disconnect();
});

test("an organizer can propose a vendor", async () => {
  const team = await createControlledEvent();
  const res = await api(team.manager, "POST", `/direct-payments/events/${team.eventId}/vendors`, proposal());
  assert.equal(res.status, 201);
  assert.equal(res.body.eventVendor.state, "PROPOSED");
});

test("an organizer cannot see the payout account", async () => {
  const team = await createControlledEvent();
  const body = proposal();
  await api(team.manager, "POST", `/direct-payments/events/${team.eventId}/vendors`, body);
  const asManager = await api(team.manager, "GET", `/direct-payments/events/${team.eventId}/vendors`);
  assert.equal(asManager.status, 200);
  assert.equal(asManager.body.eventVendors.length, 1);
  assert.equal(asManager.body.eventVendors[0].vendor.legalName, "Stage Works Ltd");
  assert.equal(asManager.body.eventVendors[0].vendor.payoutAccountNumber, null);
  // For bKash and Nagad the contact phone is usually the payout account, so it is hidden the same way.
  assert.equal(asManager.body.eventVendors[0].vendor.contactPhone, null);
  assert.equal(asManager.body.eventVendors[0].vendor.payoutMethod, "BANK_TRANSFER");
  const eventAdmin = await createActor("event-admin", team.eventId, RoleCode.EVENT_ADMIN);
  const asEventAdmin = await api(eventAdmin, "GET", `/direct-payments/events/${team.eventId}/vendors`);
  assert.equal(asEventAdmin.body.eventVendors[0].vendor.contactPhone, null);
  assert.equal(asEventAdmin.body.eventVendors[0].vendor.payoutAccountNumber, null);
  assert.equal(JSON.stringify(asManager.body).includes(body.contactPhone), false, "the organizer response carries no phone");
  const asFinance = await api(team.finance, "GET", `/direct-payments/events/${team.eventId}/vendors`);
  assert.equal(asFinance.body.eventVendors[0].vendor.payoutAccountNumber, body.payoutAccountNumber);
  assert.equal(asFinance.body.eventVendors[0].vendor.contactPhone, body.contactPhone);
  const asApprover = await api(team.approver, "GET", `/direct-payments/events/${team.eventId}/vendors`);
  assert.equal(asApprover.body.eventVendors[0].vendor.payoutAccountNumber, body.payoutAccountNumber);
  assert.equal(asApprover.body.eventVendors[0].vendor.contactPhone, body.contactPhone);
  const proposed = await api(team.manager, "POST", `/direct-payments/events/${team.eventId}/vendors`, proposal());
  assert.equal(proposed.body.eventVendor.vendor.contactPhone, null, "the proposal response hides the phone from its organizer");
});

test("the event workspace response says whether the event is controlled", async () => {
  const team = await createControlledEvent();
  const event = await prisma.event.findUniqueOrThrow({ where: { id: team.eventId }, select: { slug: true } });
  const res = await api(team.manager, "GET", `/events/manage/${event.slug}`);
  assert.equal(res.status, 200);
  assert.equal(res.body.event.directPaymentRequired, true);
});

test("the student and foreign-event finance are refused", async () => {
  const team = await createControlledEvent();
  const other = await createControlledEvent();
  for (const actor of [team.student, other.finance, team.admin]) {
    assert.equal((await api(actor, "GET", `/direct-payments/events/${team.eventId}/vendors`)).status, 403);
    assert.equal((await api(actor, "POST", `/direct-payments/events/${team.eventId}/vendors`, proposal())).status, 403);
  }
  assert.equal((await api(null, "GET", `/direct-payments/events/${team.eventId}/vendors`)).status, 401);
});

test("only finance can check a vendor", async () => {
  const team = await createControlledEvent();
  const created = await api(team.manager, "POST", `/direct-payments/events/${team.eventId}/vendors`, proposal());
  const id = created.body.eventVendor.id;
  const check = { outcome: "CONFIRMED", note: "Account verified by phone" };
  assert.equal((await api(team.manager, "POST", `/direct-payments/event-vendors/${id}/check`, check)).status, 403);
  assert.equal((await api(team.approver, "POST", `/direct-payments/event-vendors/${id}/check`, check)).status, 403);
  const res = await api(team.finance, "POST", `/direct-payments/event-vendors/${id}/check`, check);
  assert.equal(res.status, 200);
  assert.equal(res.body.eventVendor.state, "FINANCE_CHECKED");
  assert.equal((await api(team.finance, "POST", `/direct-payments/event-vendors/${id}/check`, check)).status, 409);
});

test("a rejected check ends the proposal", async () => {
  const team = await createControlledEvent();
  const created = await api(team.manager, "POST", `/direct-payments/events/${team.eventId}/vendors`, proposal());
  const res = await api(team.finance, "POST", `/direct-payments/event-vendors/${created.body.eventVendor.id}/check`, { outcome: "REJECTED", note: "Account name mismatch" });
  assert.equal(res.body.eventVendor.state, "REJECTED");
});

test("approval requires the finance check", async () => {
  const team = await createControlledEvent();
  const created = await api(team.manager, "POST", `/direct-payments/events/${team.eventId}/vendors`, proposal());
  const res = await api(team.approver, "POST", `/direct-payments/event-vendors/${created.body.eventVendor.id}/decision`, { decision: "APPROVED" });
  assert.equal(res.status, 409);
});

test("only the approver can approve", async () => {
  const team = await createControlledEvent();
  const created = await api(team.manager, "POST", `/direct-payments/events/${team.eventId}/vendors`, proposal());
  const id = created.body.eventVendor.id;
  await api(team.finance, "POST", `/direct-payments/event-vendors/${id}/check`, { outcome: "CONFIRMED", note: "ok" });
  assert.equal((await api(team.finance, "POST", `/direct-payments/event-vendors/${id}/decision`, { decision: "APPROVED" })).status, 403);
  const res = await api(team.approver, "POST", `/direct-payments/event-vendors/${id}/decision`, { decision: "APPROVED" });
  assert.equal(res.status, 200);
  assert.equal(res.body.eventVendor.state, "APPROVED");
});

test("a rejection says why", async () => {
  const team = await createControlledEvent();
  const created = await api(team.manager, "POST", `/direct-payments/events/${team.eventId}/vendors`, proposal());
  const id = created.body.eventVendor.id;
  await api(team.finance, "POST", `/direct-payments/event-vendors/${id}/check`, { outcome: "CONFIRMED", note: "ok" });
  assert.equal((await api(team.approver, "POST", `/direct-payments/event-vendors/${id}/decision`, { decision: "REJECTED" })).status, 400);
  const res = await api(team.approver, "POST", `/direct-payments/event-vendors/${id}/decision`, { decision: "REJECTED", note: "Prices are too high" });
  assert.equal(res.body.eventVendor.state, "REJECTED");
});

test("the checker cannot also approve", async () => {
  const team = await createControlledEvent();
  await prisma.eventTeamMember.create({ data: { userId: team.finance.id, eventId: team.eventId, roleCode: RoleCode.ORGANIZATIONAL_APPROVER } });
  const created = await api(team.manager, "POST", `/direct-payments/events/${team.eventId}/vendors`, proposal());
  const id = created.body.eventVendor.id;
  await api(team.finance, "POST", `/direct-payments/event-vendors/${id}/check`, { outcome: "CONFIRMED", note: "ok" });
  const res = await api(team.finance, "POST", `/direct-payments/event-vendors/${id}/decision`, { decision: "APPROVED" });
  assert.equal(res.status, 409);
});

test("one payout account maps to one vendor", async () => {
  const a = await createControlledEvent();
  const b = await createControlledEvent();
  const body = proposal();
  const first = await api(a.manager, "POST", `/direct-payments/events/${a.eventId}/vendors`, body);
  const second = await api(b.manager, "POST", `/direct-payments/events/${b.eventId}/vendors`, { ...body, legalName: "  STAGE   works ltd " });
  assert.equal(second.status, 201);
  assert.equal(second.body.eventVendor.vendor.id, first.body.eventVendor.vendor.id);
  assert.notEqual(second.body.eventVendor.id, first.body.eventVendor.id);
  assert.equal(await prisma.vendor.count({ where: { payoutAccountNumber: body.payoutAccountNumber } }), 1);
});

test("one payout account spelled differently is still one vendor", async () => {
  const a = await createControlledEvent();
  const b = await createControlledEvent();
  const propose = (team: typeof a, body: Record<string, unknown>) => api(team.manager, "POST", `/direct-payments/events/${team.eventId}/vendors`, body);

  const number = digits().slice(0, 8);
  const hyphenated = proposal({ payoutAccountNumber: `${number.slice(0, 4)}-${number.slice(4)}` });
  const first = await propose(a, hyphenated);
  assert.equal(first.status, 201, JSON.stringify(first.body));
  const plain = await propose(b, { ...hyphenated, payoutAccountNumber: number });
  assert.equal(plain.status, 201, JSON.stringify(plain.body));
  assert.equal(plain.body.eventVendor.vendor.id, first.body.eventVendor.vendor.id, "0123-4567 and 01234567 are one bank account");

  const lettered = proposal({ payoutAccountNumber: `AB${number}` });
  const upper = await propose(a, lettered);
  const lower = await propose(b, { ...lettered, payoutAccountNumber: `ab-${number}` });
  assert.equal(lower.body.eventVendor.vendor.id, upper.body.eventVendor.vendor.id, "bank accounts ignore case");

  const local = `017${digits().slice(0, 8)}`;
  const { bankName: _bankName, bankBranch: _bankBranch, ...wallet } = proposal({ payoutMethod: "BKASH", payoutAccountNumber: `+88${local}` });
  const international = await propose(a, wallet);
  assert.equal(international.status, 201, JSON.stringify(international.body));
  const domestic = await propose(b, { ...wallet, payoutAccountNumber: local });
  assert.equal(domestic.status, 201, JSON.stringify(domestic.body));
  assert.equal(domestic.body.eventVendor.vendor.id, international.body.eventVendor.vendor.id, "+8801712345678 and 01712345678 are one bKash wallet");

  const renamed = await propose(b, { ...wallet, payoutAccountNumber: local, legalName: "Someone Else" });
  assert.equal(renamed.status, 409, "a respelled account still belongs to its first vendor");
  assert.equal((await propose(a, { ...wallet, payoutAccountNumber: `017-WALLET` })).status, 400, "a wallet number has no letters");
});

test("a different name on a known account is refused", async () => {
  const a = await createControlledEvent();
  const b = await createControlledEvent();
  const body = proposal();
  await api(a.manager, "POST", `/direct-payments/events/${a.eventId}/vendors`, body);
  const res = await api(b.manager, "POST", `/direct-payments/events/${b.eventId}/vendors`, { ...body, legalName: "Other Company" });
  assert.equal(res.status, 409);
});

test("an uncontrolled event refuses proposals", async () => {
  const team = await createControlledEvent();
  await prisma.event.update({ where: { id: team.eventId }, data: { directPaymentRequired: false } });
  const res = await api(team.manager, "POST", `/direct-payments/events/${team.eventId}/vendors`, proposal());
  assert.equal(res.status, 409);
});

test("payout details cannot be edited", async () => {
  const team = await createControlledEvent();
  const created = await api(team.manager, "POST", `/direct-payments/events/${team.eventId}/vendors`, proposal());
  const res = await api(team.manager, "PATCH", `/direct-payments/event-vendors/${created.body.eventVendor.id}`, { payoutAccountNumber: "1" });
  assert.equal(res.status, 404);
});

test("every transition writes an audit record", async () => {
  const team = await createControlledEvent();
  const created = await api(team.manager, "POST", `/direct-payments/events/${team.eventId}/vendors`, proposal());
  const id = created.body.eventVendor.id;
  await api(team.finance, "POST", `/direct-payments/event-vendors/${id}/check`, { outcome: "CONFIRMED", note: "ok" });
  await api(team.approver, "POST", `/direct-payments/event-vendors/${id}/decision`, { decision: "APPROVED" });
  for (const action of ["vendors.propose", "vendors.check", "vendors.decide"]) {
    assert.equal(await prisma.auditLog.count({ where: { action, entityId: id } }), 1, action);
  }
});

test("direct ids do not reveal vendors in other events", async () => {
  const team = await createControlledEvent();
  const other = await createControlledEvent();
  const created = await api(team.manager, "POST", `/direct-payments/events/${team.eventId}/vendors`, proposal());
  const id = created.body.eventVendor.id;
  const unknown = "c000000000000000000000000";
  const check = { outcome: "CONFIRMED", note: "ok" };
  const foreignCheck = await api(other.finance, "POST", `/direct-payments/event-vendors/${id}/check`, check);
  const unknownCheck = await api(other.finance, "POST", `/direct-payments/event-vendors/${unknown}/check`, check);
  assert.equal(foreignCheck.status, 404);
  assert.deepEqual(foreignCheck.body, unknownCheck.body);
  const foreignDecision = await api(other.approver, "POST", `/direct-payments/event-vendors/${id}/decision`, { decision: "APPROVED" });
  const unknownDecision = await api(other.approver, "POST", `/direct-payments/event-vendors/${unknown}/decision`, { decision: "APPROVED" });
  assert.equal(foreignDecision.status, 404);
  assert.deepEqual(foreignDecision.body, unknownDecision.body);
  assert.equal((await api(team.manager, "POST", `/direct-payments/event-vendors/${id}/check`, check)).status, 403);
});

test("simultaneous identical proposals resolve to one vendor and one link", async () => {
  const team = await createControlledEvent();
  const body = proposal();
  const results = await Promise.all(Array.from({ length: 6 }, () => api(team.manager, "POST", `/direct-payments/events/${team.eventId}/vendors`, body)));
  for (const res of results) assert.ok(res.status === 200 || res.status === 201, `status ${res.status}`);
  assert.equal(await prisma.vendor.count({ where: { payoutAccountNumber: body.payoutAccountNumber } }), 1);
  assert.equal(await prisma.eventVendor.count({ where: { eventId: team.eventId } }), 1);
});
