import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after, before } from "node:test";
import { RoleCode } from "@prisma/client";
import { prisma } from "../../src/config/prisma";
import { api, cleanupFixtures, createActor, createControlledEvent, startFixtureServer, stopFixtureServer, type Team } from "./fixtures";

before(startFixtureServer);
after(async () => {
  await stopFixtureServer();
  await cleanupFixtures();
  await prisma.$disconnect();
});

const ACCOUNT = "9988776655443322";
const ACCOUNT_NAME = "Secret Account Holder";
const REFERENCE = "TXN-SECRET-REF-8841";
const VENDOR_PHONE = "01711122233";
const MERCHANT_PHONE = "01899988877";

async function request(team: Team, route: "VENDOR" | "CASH_ADVANCE", amount: string) {
  return prisma.expenseRequest.create({ data: {
    eventId: team.eventId, requestedById: team.manager.id, amount, category: "Stage", purpose: "Stage hire", state: "APPROVED", route,
  } });
}

async function vendorPayment(team: Team, paymentMethod: "BANK_TRANSFER" | "BKASH" | "NAGAD", paidAt: Date) {
  const req = await request(team, "VENDOR", "1000.00");
  const account = `${ACCOUNT}${randomUUID().replace(/\D/g, "").slice(0, 6)}`;
  const vendor = await prisma.vendor.create({ data: {
    legalName: `Acme Staging ${randomUUID().slice(0, 6)}`, contactPhone: VENDOR_PHONE, payoutMethod: paymentMethod,
    payoutAccountNumber: account, normalizedPayoutAccount: account, payoutAccountName: ACCOUNT_NAME, createdById: team.admin.id,
  } });
  const invoice = await prisma.vendorInvoice.create({ data: {
    eventId: team.eventId, expenseRequestId: req.id, vendorId: vendor.id, invoiceNumber: "INV-1", normalizedInvoiceNumber: `INV-${randomUUID()}`,
    invoiceDate: new Date("2026-03-01T00:00:00.000Z"), totalAmount: "1000.00", recordedById: team.finance.id,
  } });
  const record = await prisma.expenseRecord.create({ data: {
    eventId: team.eventId, expenseRequestId: req.id, recordedById: team.finance.id, amount: "1000.00", category: "Stage", description: "Stage hire",
    state: "SETTLED", paymentMethod, paidAt, transactionReference: `${REFERENCE}-${randomUUID()}`, normalizedTransactionReference: `${REFERENCE}-${randomUUID()}`, vendorInvoiceId: invoice.id,
  } });
  return { record, vendor };
}

async function cashPayment(team: Team, receiptDate: string) {
  const req = await request(team, "CASH_ADVANCE", "500.00");
  const advance = await prisma.cashAdvance.create({ data: {
    eventId: team.eventId, expenseRequestId: req.id, custodianId: team.manager.id, amount: "500.00", state: "SETTLED", issueReference: `ISS-${randomUUID()}`,
  } });
  const line = await prisma.cashAdvanceLine.create({ data: {
    cashAdvanceId: advance.id, description: "Tea", merchantName: "Corner Shop", merchantPhone: MERCHANT_PHONE, normalizedMerchantPhone: MERCHANT_PHONE,
    receiptDate: new Date(`${receiptDate}T00:00:00.000Z`), amount: "120.00", state: "ACCEPTED",
  } });
  return prisma.expenseRecord.create({ data: {
    eventId: team.eventId, expenseRequestId: req.id, recordedById: team.finance.id, amount: "120.00", category: "Refreshments", description: "Tea",
    state: "SETTLED", paymentMethod: "CASH_ADVANCE", paidAt: new Date(`${receiptDate}T06:00:00.000Z`), cashAdvanceLineId: line.id,
  } });
}

async function publish(team: Team) {
  const generated = await api(team.finance, "POST", "/reconciliation/generate", { eventId: team.eventId });
  assert.equal(generated.status, 201, JSON.stringify(generated.body));
  const id = generated.body.report.id as string;
  assert.equal((await api(team.finance, "POST", `/reconciliation/${id}/review`)).status, 200);
  const finalized = await api(team.approver, "POST", `/reconciliation/${id}/finalize`);
  assert.equal(finalized.status, 200, JSON.stringify(finalized.body));
  const published = await api(team.approver, "POST", `/public/manage/financial-summaries/${id}/publish`);
  assert.equal(published.status, 201, JSON.stringify(published.body));
}

const summary = (team: Team) => api(null, "GET", `/public/financial-summaries/${team.eventId}`);
const lines = (res: { body: any }) => (res.body.summary ?? res.body).payload.expenseBreakdown as Array<Record<string, any>>;

async function publishedTeam() {
  const team = await createControlledEvent("COMPLETED");
  const { record } = await vendorPayment(team, "BKASH", new Date("2026-03-04T20:30:00.000Z")); // 2026-03-05 in Dhaka
  const cash = await cashPayment(team, "2026-03-06");
  await publish(team);
  return { team, record, cash };
}

test("published lines show vendor, type and date", async () => {
  const { team, record } = await publishedTeam();
  const res = await summary(team);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const line = lines(res).find((l) => l.key === `expense-${record.id}`)!;
  assert.equal(line.expenseRecordId, record.id);
  assert.match(line.vendorName, /^Acme Staging/);
  assert.equal(line.paymentType, "BKASH");
  assert.equal(line.paidOn, "2026-03-05");
  assert.equal(line.amount, "1000.00");
  assert.equal(line.segment, "Stage");
});

test("cash lines show the merchant and type CASH", async () => {
  const { team, cash } = await publishedTeam();
  const line = lines(await summary(team)).find((l) => l.key === `expense-${cash.id}`)!;
  assert.equal(line.vendorName, "Corner Shop");
  assert.equal(line.paymentType, "CASH");
  assert.equal(line.paidOn, "2026-03-06");
});

test("public output carries no private payment details", async () => {
  const { team } = await publishedTeam();
  const text = JSON.stringify((await summary(team)).body);
  const custodian = await prisma.user.findUniqueOrThrow({ where: { id: team.manager.id } });
  for (const secret of [ACCOUNT, ACCOUNT_NAME, REFERENCE, VENDOR_PHONE, MERCHANT_PHONE, custodian.fullName]) {
    assert.equal(text.includes(secret), false, `public output leaked ${secret}`);
  }
  const listed = JSON.stringify((await api(null, "GET", "/public/financial-summaries")).body);
  assert.equal(listed.includes(ACCOUNT) || listed.includes(REFERENCE), false);
});

test("uncontrolled events keep their published lines unchanged", async () => {
  const team = await createControlledEvent("COMPLETED");
  await prisma.event.update({ where: { id: team.eventId }, data: { directPaymentRequired: false } });
  const { record } = await vendorPayment(team, "NAGAD", new Date("2026-03-04T10:00:00.000Z"));
  await publish(team);
  const line = lines(await summary(team)).find((l) => l.key === `expense-${record.id}`)!;
  assert.deepEqual(Object.keys(line).sort(), ["amount", "key", "label", "recordCount", "segment"]);
});

test("older summaries still load", async () => {
  const { team } = await publishedTeam();
  const snapshot = await prisma.publicSummarySnapshot.findFirstOrThrow({ where: { eventId: team.eventId, status: "PUBLISHED" } });
  const payload = snapshot.payload as any;
  payload.expenseBreakdown = payload.expenseBreakdown.map((l: any) => ({
    key: l.key, label: l.label, segment: l.segment, amount: l.amount, recordCount: l.recordCount,
    payoutAccount: ACCOUNT, vendorName: 42, paidOn: "yesterday", paymentType: "CHEQUE", expenseRecordId: 7,
  }));
  await prisma.publicSummarySnapshot.update({ where: { id: snapshot.id }, data: { payload } });
  const res = await summary(team);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  for (const line of lines(res)) {
    assert.deepEqual(Object.keys(line).sort(), ["amount", "key", "label", "recordCount", "segment"]);
  }
  assert.equal(JSON.stringify(res.body).includes(ACCOUNT), false);
});

const concern = (team: Team, body: Record<string, unknown>) =>
  api(team.student, "POST", "/complaints", { subject: "Question about an item", description: "Please explain this expense line.", ...body });

test("a student can report a concern on a published line", async () => {
  const { team, record } = await publishedTeam();
  const res = await concern(team, { eventId: team.eventId, expenseRecordId: record.id });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const stored = await prisma.complaint.findFirstOrThrow({ where: { submittedById: team.student.id } });
  assert.equal(stored.expenseRecordId, record.id);
  assert.equal(stored.eventId, team.eventId);
});

test("a concern needs an expense from the published summary", async () => {
  const { team } = await publishedTeam();
  const other = await createControlledEvent("COMPLETED");
  const foreign = (await vendorPayment(other, "BKASH", new Date())).record;
  const unpublished = (await vendorPayment(team, "BKASH", new Date())).record; // settled after publication, not in the snapshot
  const missing = await concern(team, { eventId: team.eventId, expenseRecordId: "cmz0000000000000000000000" });
  assert.equal(missing.status, 404, JSON.stringify(missing.body));
  for (const expenseRecordId of [foreign.id, unpublished.id]) {
    const res = await concern(team, { eventId: team.eventId, expenseRecordId });
    assert.equal(res.status, 404, JSON.stringify(res.body));
    assert.deepEqual(res.body, missing.body);
  }
  const draft = await createControlledEvent("COMPLETED");
  const drafted = (await vendorPayment(draft, "BKASH", new Date())).record;
  await publish(draft);
  const snapshot = await prisma.publicSummarySnapshot.findFirstOrThrow({ where: { eventId: draft.eventId } });
  await prisma.publicSummarySnapshot.update({ where: { id: snapshot.id }, data: { status: "DRAFT" } });
  const res = await concern(draft, { eventId: draft.eventId, expenseRecordId: drafted.id });
  assert.equal(res.status, 404, JSON.stringify(res.body));
});

test("a concern on an expense needs its event", async () => {
  const { team, record } = await publishedTeam();
  const res = await concern(team, { expenseRecordId: record.id });
  assert.equal(res.status, 400, JSON.stringify(res.body));
});

test("reviewers see the linked expense", async () => {
  const { team, record } = await publishedTeam();
  const created = await concern(team, { eventId: team.eventId, expenseRecordId: record.id });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const id = (created.body.complaint ?? created.body).id as string;
  const reviewer = await api(team.admin, "GET", `/complaints/${id}`);
  assert.equal(reviewer.status, 200, JSON.stringify(reviewer.body));
  assert.equal((reviewer.body.complaint ?? reviewer.body).expenseRecordId, record.id);
});

test("every complaint view describes the linked line without private payment details", async () => {
  const { team, record, cash } = await publishedTeam();
  const vendor = await prisma.vendor.findFirstOrThrow({ where: { invoices: { some: { expenseRecords: { some: { id: record.id } } } } } });
  const reviewer = await createActor("reviewer", team.eventId, RoleCode.COMPLAINT_REVIEW_AUTHORITY);
  const vendorConcern = await concern(team, { eventId: team.eventId, expenseRecordId: record.id });
  const cashConcern = await concern(team, { eventId: team.eventId, expenseRecordId: cash.id, subject: "Question about tea" });
  assert.equal(vendorConcern.status, 201, JSON.stringify(vendorConcern.body));
  assert.equal(cashConcern.status, 201, JSON.stringify(cashConcern.body));
  const vendorId = (vendorConcern.body.complaint ?? vendorConcern.body).id as string;
  const cashId = (cashConcern.body.complaint ?? cashConcern.body).id as string;

  const expectedVendorLine = { description: "Stage hire", category: "Stage", amount: "1000.00", vendorName: vendor.legalName, paidOn: "2026-03-05" };
  const expectedCashLine = { description: "Tea", category: "Refreshments", amount: "120.00", vendorName: "Corner Shop", paidOn: "2026-03-06" };
  const views = {
    reviewerDetail: (await api(reviewer, "GET", `/complaints/${vendorId}`)).body.complaint,
    adminDetail: (await api(team.admin, "GET", `/complaints/${vendorId}`)).body.complaint,
    studentDetail: (await api(team.student, "GET", `/complaints/${vendorId}`)).body.complaint,
    queue: ((await api(reviewer, "GET", `/complaints/review-queue?eventId=${team.eventId}`)).body.complaints as any[]).find((c) => c.id === vendorId),
    mine: ((await api(team.student, "GET", "/complaints/mine")).body.complaints as any[]).find((c) => c.id === vendorId),
  };
  for (const [name, view] of Object.entries(views)) {
    assert.ok(view, `${name} returned the complaint`);
    assert.deepEqual(view.expenseLine, expectedVendorLine, name);
  }
  assert.deepEqual((await api(reviewer, "GET", `/complaints/${cashId}`)).body.complaint.expenseLine, expectedCashLine);

  const unlinked = await concern(team, { eventId: team.eventId });
  assert.equal((unlinked.body.complaint ?? unlinked.body).expenseLine, null, "a complaint with no line carries null");

  const text = JSON.stringify([views, (await api(reviewer, "GET", `/complaints/review-queue?eventId=${team.eventId}`)).body]);
  const custodian = await prisma.user.findUniqueOrThrow({ where: { id: team.manager.id } });
  for (const secret of [ACCOUNT, ACCOUNT_NAME, REFERENCE, VENDOR_PHONE, MERCHANT_PHONE, custodian.fullName]) {
    assert.equal(text.includes(secret), false, `complaint output leaked ${secret}`);
  }
});
