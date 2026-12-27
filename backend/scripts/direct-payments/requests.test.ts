import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import test, { after, before } from "node:test";
import { RequestState, RoleCode } from "@prisma/client";
import { documentDirectories } from "../../src/config/uploads";
import { prisma } from "../../src/config/prisma";
import { storageProvider } from "../../src/storage";
import { api, cleanupFixtures, createActor, createControlledEvent, pdf, startFixtureServer, stopFixtureServer, type Team } from "./fixtures";

const digits = () => randomUUID().replace(/\D/g, "").padEnd(12, "7").slice(0, 12);
const storedFileCount = () => (existsSync(documentDirectories.SUPPORTING_DOCUMENT) ? readdirSync(documentDirectories.SUPPORTING_DOCUMENT).length : 0);

before(startFixtureServer);
after(async () => {
  await stopFixtureServer();
  await cleanupFixtures();
  await prisma.$disconnect();
});

async function vendor(team: Team, approve = true): Promise<string> {
  const created = await api(team.manager, "POST", `/direct-payments/events/${team.eventId}/vendors`, {
    legalName: `Vendor ${randomUUID()}`, contactPhone: "01712345678", payoutMethod: "BANK_TRANSFER",
    payoutAccountNumber: digits(), payoutAccountName: "Vendor", bankName: "Bank", bankBranch: "Main",
  });
  const id = created.body.eventVendor.id as string;
  if (approve) {
    await api(team.finance, "POST", `/direct-payments/event-vendors/${id}/check`, { outcome: "CONFIRMED", note: "ok" });
    await api(team.approver, "POST", `/direct-payments/event-vendors/${id}/decision`, { decision: "APPROVED" });
  }
  return id;
}

async function draft(team: Team, amount: string, category = "Stage") {
  const res = await api(team.manager, "POST", "/requests/expense-requests", { eventId: team.eventId, amount, category, purpose: "Stage hire", submit: false });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.expenseRequest.id as string;
}

function quoteForm(supplierName: string, amount: string, selected: boolean, label = supplierName) {
  const form = new FormData();
  form.set("supplierName", supplierName);
  form.set("amount", amount);
  form.set("selected", String(selected));
  form.set("document", pdf(label), "quote.pdf");
  return form;
}

// "SELF" quotes under the legal name of the vendor the request pays; the submit rule ties the selected quotation to that vendor.
async function quote(team: Team, id: string, supplier: string, amount: string, selected: boolean, label?: string) {
  const name = supplier === "SELF"
    ? (await prisma.expenseRequest.findUniqueOrThrow({ where: { id }, include: { eventVendor: { include: { vendor: true } } } })).eventVendor!.vendor.legalName
    : supplier;
  return api(team.manager, "POST", `/direct-payments/expense-requests/${id}/quotations`, quoteForm(name, amount, selected, label ?? name));
}
const setRoute = (team: Team, id: string, body: Record<string, unknown>) => api(team.manager, "PATCH", `/direct-payments/expense-requests/${id}/route`, body);
const submit = (team: Team, id: string) => api(team.manager, "POST", `/requests/expense-requests/${id}/submit`);

async function vendorDraft(team: Team, amount: string, vendorId: string, category = "Stage") {
  const id = await draft(team, amount, category);
  assert.equal((await setRoute(team, id, { route: "VENDOR", eventVendorId: vendorId })).status, 200);
  return id;
}

async function addDocument(expenseRequestId: string) {
  await prisma.supportingDocument.create({ data: { category: "SUPPORTING_DOCUMENT", originalName: "a.pdf", mimeType: "application/pdf", storedName: "a", relativePath: `none/${randomUUID()}`, sizeBytes: 1n, expenseRequestId } });
}

test("a vendor request needs an approved vendor", async () => {
  const team = await createControlledEvent();
  const id = await vendorDraft(team, "1000.00", await vendor(team, false));
  assert.equal((await quote(team, id, "Alpha", "1000.00", true)).status, 201);
  assert.equal((await submit(team, id)).status, 409);
});

test("a request cannot be submitted without a route", async () => {
  const team = await createControlledEvent();
  assert.equal((await submit(team, await draft(team, "1000.00"))).status, 409);
});

test("a vendor request needs a quotation", async () => {
  const team = await createControlledEvent();
  const id = await vendorDraft(team, "1000.00", await vendor(team));
  assert.equal((await submit(team, id)).status, 409);
});

test("the amount must equal the selected quotation", async () => {
  const team = await createControlledEvent();
  const id = await vendorDraft(team, "900.00", await vendor(team));
  await quote(team, id, "SELF", "1000.00", true);
  assert.equal((await submit(team, id)).status, 409);
});

test("three different suppliers are required at the threshold", async () => {
  const team = await createControlledEvent();
  const id = await vendorDraft(team, "10000.00", await vendor(team));
  await quote(team, id, "SELF", "10000.00", true);
  await quote(team, id, "Beta", "10500.00", false);
  assert.equal((await submit(team, id)).status, 409);
  assert.equal((await quote(team, id, "Beta", "10600.00", false)).status, 409, "same supplier twice");
  assert.equal((await quote(team, id, "Gamma", "11000.00", false)).status, 201);
  const res = await submit(team, id);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.expenseRequest.state, "SUBMITTED");
});

test("three quotations cannot share one file", async () => {
  const team = await createControlledEvent();
  const id = await vendorDraft(team, "10000.00", await vendor(team));
  assert.equal((await quote(team, id, "Alpha", "10000.00", true, "same")).status, 201);
  const before = storedFileCount();
  assert.equal((await quote(team, id, "Beta", "10500.00", false, "same")).status, 409);
  assert.equal(storedFileCount(), before, "a refused upload leaves no stored file");
  assert.equal(await prisma.expenseQuotation.count({ where: { expenseRequestId: id } }), 1);
  const other = await vendorDraft(team, "10000.00", await vendor(team));
  assert.equal((await quote(team, other, "Alpha", "10000.00", true, "same")).status, 201, "the same file may appear on another request");
});

test("splitting across requests still needs three quotes", async () => {
  const team = await createControlledEvent();
  const vendorId = await vendor(team);
  await prisma.expenseRequest.create({ data: { eventId: team.eventId, requestedById: team.manager.id, amount: "6000.00", category: "Stage", purpose: "First part", state: RequestState.APPROVED, route: "VENDOR", eventVendorId: vendorId } });
  const id = await vendorDraft(team, "4000.00", vendorId);
  await quote(team, id, "SELF", "4000.00", true);
  assert.equal((await submit(team, id)).status, 409);
  const respelled = await vendorDraft(team, "4000.00", vendorId, " STAGE ");
  await prisma.expenseRequest.update({ where: { id: respelled }, data: { category: "  sTaGe " } });
  await quote(team, respelled, "SELF", "4000.00", true);
  assert.equal((await submit(team, respelled)).status, 409, "spacing and capitals do not make a new category");
  const otherCategory = await vendorDraft(team, "4000.00", vendorId, "Catering");
  await quote(team, otherCategory, "SELF", "4000.00", true);
  assert.equal((await submit(team, otherCategory)).status, 200);
});

test("the selected quotation must come from the vendor being paid", async () => {
  const team = await createControlledEvent();
  const id = await vendorDraft(team, "1000.00", await vendor(team));
  const stranger = await quote(team, id, "Alpha", "1000.00", true);
  const res = await submit(team, id);
  assert.equal(res.status, 409);
  assert.match(res.body.message, /vendor being paid/);
  // Removed through the API: the quotation no longer counts, but it and its file stay as history.
  const before = storedFileCount();
  assert.equal((await api(team.manager, "DELETE", `/direct-payments/quotations/${stranger.body.quotation.id}`)).status, 200);
  assert.equal(storedFileCount(), before, "no evidence file is deleted");
  await quote(team, id, "SELF", "1000.00", true);
  assert.equal((await submit(team, id)).status, 200);
});

test("a dearer choice needs a written reason", async () => {
  const team = await createControlledEvent();
  const vendorId = await vendor(team);
  const id = await vendorDraft(team, "1200.00", vendorId);
  await quote(team, id, "Alpha", "1000.00", false);
  await quote(team, id, "SELF", "1200.00", true);
  assert.equal((await submit(team, id)).status, 409);
  assert.equal((await setRoute(team, id, { route: "VENDOR", eventVendorId: vendorId, lowestQuoteJustification: "Beta delivers on site" })).status, 200);
  assert.equal((await submit(team, id)).status, 200);
});

test("a written reason does not carry over to another choice", async () => {
  const team = await createControlledEvent();
  const vendorId = await vendor(team);
  const id = await vendorDraft(team, "1200.00", vendorId);
  const reason = async () => (await prisma.expenseRequest.findUniqueOrThrow({ where: { id } })).lowestQuoteJustification;
  const explain = { route: "VENDOR", eventVendorId: vendorId, lowestQuoteJustification: "Delivers on site" };
  await quote(team, id, "Alpha", "1000.00", true);
  assert.equal((await setRoute(team, id, explain)).status, 200);
  assert.equal((await setRoute(team, id, { route: "VENDOR", eventVendorId: vendorId })).status, 200);
  assert.equal(await reason(), "Delivers on site", "saving the same vendor keeps the reason");
  await quote(team, id, "SELF", "1200.00", true);
  assert.equal(await reason(), null, "selecting another quotation clears it");
  assert.equal((await submit(team, id)).status, 409);
  assert.equal((await setRoute(team, id, explain)).status, 200);
  assert.equal((await setRoute(team, id, { route: "VENDOR", eventVendorId: await vendor(team) })).status, 200);
  assert.equal(await reason(), null, "choosing another vendor clears it");
});

test("selecting a quotation clears the flag on the others", async () => {
  const team = await createControlledEvent();
  const id = await vendorDraft(team, "1000.00", await vendor(team));
  await quote(team, id, "Alpha", "1000.00", true);
  await quote(team, id, "SELF", "1100.00", true);
  const rows = await prisma.expenseQuotation.findMany({ where: { expenseRequestId: id } });
  const chosen = rows.filter((r) => r.selected);
  assert.equal(chosen.length, 1);
  assert.notEqual(chosen[0]!.supplierName, "Alpha");
});

test("a cash request stays within the advance limit", async () => {
  const team = await createControlledEvent();
  for (const [amount, status] of [["5000.01", 409], ["5000.00", 200]] as const) {
    const id = await draft(team, amount, "Cash");
    assert.equal((await setRoute(team, id, { route: "CASH_ADVANCE" })).status, 200);
    assert.equal((await submit(team, id)).status, 400, "cash keeps the supporting document requirement");
    await addDocument(id);
    assert.equal((await submit(team, id)).status, status);
  }
});

test("cash requests stop at the event total", async () => {
  const team = await createControlledEvent();
  const base = { eventId: team.eventId, requestedById: team.manager.id, category: "Cash", purpose: "Cash", route: "CASH_ADVANCE" as const };
  await prisma.expenseRequest.create({ data: { ...base, amount: "15000.00", state: RequestState.APPROVED } });
  await prisma.expenseRequest.create({ data: { ...base, amount: "5000.00", state: RequestState.PENDING_REVIEW } });
  await prisma.expenseRequest.create({ data: { ...base, amount: "4000.00", state: RequestState.REJECTED } });
  const id = await draft(team, "0.01", "Cash");
  await setRoute(team, id, { route: "CASH_ADVANCE" });
  await addDocument(id);
  assert.equal((await submit(team, id)).status, 409);
});

test("the requester alone can edit quotations", async () => {
  const team = await createControlledEvent();
  const id = await vendorDraft(team, "1000.00", await vendor(team));
  const first = await quote(team, id, "Alpha", "1000.00", true);
  const quotationId = first.body.quotation.id as string;
  const colleague = await createActor("manager2", team.eventId, RoleCode.EVENT_MANAGEMENT_USER);
  assert.equal((await api(colleague, "POST", `/direct-payments/expense-requests/${id}/quotations`, quoteForm("Beta", "1100.00", false))).status, 403);
  assert.equal((await api(colleague, "PATCH", `/direct-payments/expense-requests/${id}/route`, { route: "CASH_ADVANCE" })).status, 403);
  assert.equal((await api(colleague, "DELETE", `/direct-payments/quotations/${quotationId}`)).status, 403);
  const other = await createControlledEvent();
  assert.equal((await api(other.manager, "DELETE", `/direct-payments/quotations/${quotationId}`)).status, 404);
  assert.equal((await api(other.manager, "PATCH", `/direct-payments/expense-requests/${id}/route`, { route: "CASH_ADVANCE" })).status, 404);
  const before = storedFileCount();
  assert.equal((await api(team.manager, "DELETE", `/direct-payments/quotations/${quotationId}`)).status, 200);
  const kept = await prisma.expenseQuotation.findUniqueOrThrow({ where: { id: quotationId }, include: { documents: true } });
  assert(kept.removedAt && !kept.selected && kept.documents.length === 1, "a removed quotation and its file stay as history");
  assert.equal(storedFileCount(), before, "no evidence file is deleted");
  assert.equal((await api(team.manager, "DELETE", `/direct-payments/quotations/${quotationId}`)).status, 404, "it can only be removed once");
  assert.equal((await quote(team, id, "Alpha", "1000.00", true)).status, 201, "the same supplier can be quoted again");
  assert.equal(await prisma.expenseQuotation.count({ where: { expenseRequestId: id, removedAt: null } }), 1);
});

test("an approved request cannot change vendor or amount", async () => {
  const team = await createControlledEvent();
  const id = await vendorDraft(team, "1000.00", await vendor(team));
  const first = await quote(team, id, "Alpha", "1000.00", true);
  await prisma.expenseRequest.update({ where: { id }, data: { state: RequestState.APPROVED } });
  assert.equal((await setRoute(team, id, { route: "CASH_ADVANCE" })).status, 409);
  assert.equal((await quote(team, id, "Beta", "1100.00", false)).status, 409);
  assert.equal((await api(team.manager, "DELETE", `/direct-payments/quotations/${first.body.quotation.id}`)).status, 409);
});

test("a controlled event refuses create-with-submit", async () => {
  const team = await createControlledEvent();
  const res = await api(team.manager, "POST", "/requests/expense-requests", { eventId: team.eventId, amount: "100.00", category: "Stage", purpose: "Stage hire" });
  assert.equal(res.status, 409);
  assert.equal(await prisma.expenseRequest.count({ where: { eventId: team.eventId } }), 0);
});

test("the request response shows route and quotations without payout details", async () => {
  const team = await createControlledEvent();
  const id = await vendorDraft(team, "1000.00", await vendor(team));
  await quote(team, id, "Alpha", "1000.00", true);
  const res = await api(team.manager, "GET", `/requests/expense-requests/${id}`);
  const body = res.body.expenseRequest;
  assert.equal(body.route, "VENDOR");
  assert.match(body.eventVendor.vendor.legalName, /^Vendor /);
  assert.equal(body.quotations.length, 1);
  assert.equal(body.quotations[0].amount, "1000.00");
  assert.equal(body.quotations[0].document.relativePath, undefined);
  assert.doesNotMatch(JSON.stringify(body), /payoutAccount|bankName/);
});

test("uncontrolled events still use the old request flow", async () => {
  const team = await createControlledEvent();
  await prisma.event.update({ where: { id: team.eventId }, data: { directPaymentRequired: false } });
  const form = new FormData();
  form.set("eventId", team.eventId);
  form.set("amount", "100.00");
  form.set("category", "Stage");
  form.set("purpose", "Stage hire");
  form.set("supportingDocument", pdf("old"), "old.pdf");
  const created = await api(team.manager, "POST", "/requests/expense-requests", form);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.expenseRequest.state, "SUBMITTED");
  assert.equal(created.body.expenseRequest.route, null);
  const doc = await prisma.supportingDocument.findFirstOrThrow({ where: { expenseRequestId: created.body.expenseRequest.id } });
  assert.equal(doc.contentSha256, null, "legacy uploads keep a null hash");
  await storageProvider.removeFile(doc.relativePath);
  assert.equal((await setRoute(team, created.body.expenseRequest.id, { route: "CASH_ADVANCE" })).status, 409);
});
