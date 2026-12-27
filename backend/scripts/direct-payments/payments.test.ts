import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import test, { after, before } from "node:test";
import { Prisma, RoleCode } from "@prisma/client";
import { uploadsRoot } from "../../src/config/uploads";
import { prisma } from "../../src/config/prisma";
import { dhakaDate, normalizeReference } from "../../src/modules/direct-payments/direct-payment-rules";
import { storageProvider } from "../../src/storage";
import { api, cleanupFixtures, createActor, createControlledEvent, pdf, startFixtureServer, stopFixtureServer, type Actor, type Team } from "./fixtures";

const unique = () => randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase();
const digits = () => randomUUID().replace(/\D/g, "").padEnd(12, "7").slice(0, 12);
const DAY = 86_400_000;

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

async function approvedVendor(team: Team, payoutMethod: "BANK_TRANSFER" | "BKASH" | "NAGAD" = "BANK_TRANSFER") {
  const created = await api(team.manager, "POST", `/direct-payments/events/${team.eventId}/vendors`, {
    legalName: `Vendor ${randomUUID()}`, contactPhone: "01712345678", payoutMethod,
    payoutAccountNumber: digits(), payoutAccountName: "Vendor",
    ...(payoutMethod === "BANK_TRANSFER" ? { bankName: "Bank", bankBranch: "Main" } : {}),
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const id = created.body.eventVendor.id as string;
  assert.equal((await api(team.finance, "POST", `/direct-payments/event-vendors/${id}/check`, { outcome: "CONFIRMED", note: "ok" })).status, 200);
  assert.equal((await api(team.approver, "POST", `/direct-payments/event-vendors/${id}/decision`, { decision: "APPROVED" })).status, 200);
  return { id, legalName: created.body.eventVendor.vendor.legalName as string };
}

// Walks the real workflow so every payment rule sees a genuinely approved request.
async function approvedRequest(team: Team, amount = "1000.00", vendor?: { id: string; legalName: string }) {
  const payee = vendor ?? await approvedVendor(team);
  const draft = await api(team.manager, "POST", "/requests/expense-requests", { eventId: team.eventId, amount, category: "Stage", purpose: "Stage hire", submit: false });
  assert.equal(draft.status, 201, JSON.stringify(draft.body));
  const id = draft.body.expenseRequest.id as string;
  assert.equal((await api(team.manager, "PATCH", `/direct-payments/expense-requests/${id}/route`, { route: "VENDOR", eventVendorId: payee.id })).status, 200);
  const form = new FormData();
  form.set("supplierName", payee.legalName);
  form.set("amount", amount);
  form.set("selected", "true");
  form.set("document", pdf(`quote-${randomUUID()}`), "quote.pdf");
  const quotation = await api(team.manager, "POST", `/direct-payments/expense-requests/${id}/quotations`, form);
  assert.equal(quotation.status, 201, JSON.stringify(quotation.body));
  const submitted = await api(team.manager, "POST", `/requests/expense-requests/${id}/submit`);
  assert.equal(submitted.status, 200, JSON.stringify(submitted.body));
  const decided = await api(team.approver, "POST", `/approvals/EXPENSE_REQUEST/${id}/decisions`, { decision: "APPROVED" });
  assert.equal(decided.status, 200, JSON.stringify(decided.body));
  return { id, vendor: payee, quotationDocumentId: quotation.body.quotation.document.id as string };
}

type PaymentFields = {
  invoiceNumber?: string; invoiceDate?: string; invoiceTotal?: string; amount?: string; paymentMethod?: string;
  transactionReference?: string; paidAt?: string; description?: string;
  invoiceDocument?: Blob | null; paymentProof?: Blob | null;
};

function paymentForm(expenseRequestId: string, fields: PaymentFields = {}) {
  const amount = fields.amount ?? "1000.00";
  const form = new FormData();
  form.set("expenseRequestId", expenseRequestId);
  form.set("invoiceNumber", fields.invoiceNumber ?? `INV-${unique()}`);
  form.set("invoiceDate", fields.invoiceDate ?? dhakaDate(new Date()));
  form.set("invoiceTotal", fields.invoiceTotal ?? amount);
  form.set("amount", amount);
  form.set("paymentMethod", fields.paymentMethod ?? "BANK_TRANSFER");
  form.set("transactionReference", fields.transactionReference ?? `TRX-${unique()}`);
  form.set("paidAt", fields.paidAt ?? new Date().toISOString());
  form.set("description", fields.description ?? "Stage hire payment");
  const invoice = fields.invoiceDocument === undefined ? pdf(`invoice-${randomUUID()}`) : fields.invoiceDocument;
  const proof = fields.paymentProof === undefined ? pdf(`proof-${randomUUID()}`) : fields.paymentProof;
  if (invoice) form.set("invoiceDocument", invoice, "invoice.pdf");
  if (proof) form.set("paymentProof", proof, "proof.pdf");
  return form;
}

const pay = (actor: Actor, form: FormData, key: string = randomUUID()) =>
  api(actor, "POST", "/direct-payments/payments", form, { "Idempotency-Key": key });
const confirm = (actor: Actor, id: string) => api(actor, "POST", `/direct-payments/payments/${id}/confirm`);
const reject = (actor: Actor, id: string, reason: unknown = "Reference does not match the statement") =>
  api(actor, "POST", `/direct-payments/payments/${id}/reject`, { reason });
const closeOut = (actor: Actor, id: string, body: unknown = { reason: "The vendor delivered less than ordered" }) =>
  api(actor, "POST", `/direct-payments/expense-requests/${id}/close-out`, body);

// Reports exist only for finished events, so the event finishes just long enough to generate one.
async function generateReport(team: Team) {
  await prisma.event.update({ where: { id: team.eventId }, data: { status: "COMPLETED" } });
  const res = await api(team.finance, "POST", "/reconciliation/generate", { eventId: team.eventId });
  await prisma.event.update({ where: { id: team.eventId }, data: { status: "IN_PROGRESS" } });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.report as { id: string; totalExpense: string };
}

async function paid(team: Team, requestId: string, fields: PaymentFields = {}) {
  const res = await pay(team.finance, paymentForm(requestId, fields));
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.payment as { id: string; state: string; amount: string; proofDocument: { id: string }; invoice: { id: string; document: { id: string } } };
}

test("finance records a payment that does not count yet", async () => {
  const team = await createControlledEvent();
  const { id } = await approvedRequest(team);
  const payment = await paid(team, id);
  assert.equal(payment.state, "RECORDED");
  assert.equal(payment.amount, "1000.00");
  assert.equal((payment as { voidReason?: string | null }).voidReason, null, "a live payment has no void reason");
  const row = await prisma.expenseRecord.findUniqueOrThrow({ where: { id: payment.id } });
  assert.equal(row.category, "Stage", "the category comes from the expense request");
  assert.equal(row.expenseRequestId, id);
  assert.ok(row.vendorInvoiceId);
  assert.equal(row.paymentMethod, "BANK_TRANSFER");
  assert.equal(Number((await generateReport(team)).totalExpense), 0, "a recorded payment is not spending");
});

test("only finance can record a payment", async () => {
  const team = await createControlledEvent();
  const other = await createControlledEvent();
  const { id } = await approvedRequest(team);
  for (const actor of [team.manager, team.approver, team.admin, other.finance]) {
    assert.equal((await pay(actor, paymentForm(id))).status, 403);
  }
  const unknown = await pay(other.finance, paymentForm("cmabcdefghijklmnopqrstuvw"));
  assert.equal(unknown.status, 403, "an unknown request answers exactly like a foreign one");
  assert.equal(await prisma.expenseRecord.count({ where: { eventId: team.eventId } }), 0);
});

test("a payment needs its key, proof and a clean reference", async () => {
  const team = await createControlledEvent();
  const { id } = await approvedRequest(team);
  assert.equal((await api(team.finance, "POST", "/direct-payments/payments", paymentForm(id))).status, 400, "missing key");
  assert.equal((await pay(team.finance, paymentForm(id, { paymentProof: null }))).status, 400, "missing proof");
  assert.equal((await pay(team.finance, paymentForm(id, { invoiceDocument: null }))).status, 400, "a new invoice needs its document");
  assert.equal((await pay(team.finance, paymentForm(id, { transactionReference: "TRX​12AB" }))).status, 400, "invisible characters cannot disguise a reference");
  assert.equal((await pay(team.finance, paymentForm(id, { paidAt: "2026-11-19T10:00:00" }))).status, 400, "a payment time needs its offset");
  assert.equal((await pay(team.finance, paymentForm(id, { paymentMethod: "CASH_ADVANCE" }))).status, 400);
});

test("only an approved, open vendor request can be paid", async () => {
  const team = await createControlledEvent();
  const { id } = await approvedRequest(team);
  await prisma.expenseRequest.update({ where: { id }, data: { state: "PENDING_REVIEW" } });
  assert.equal((await pay(team.finance, paymentForm(id))).status, 409, "not approved");
  await prisma.expenseRequest.update({ where: { id }, data: { state: "APPROVED", route: "CASH_ADVANCE" } });
  assert.equal((await pay(team.finance, paymentForm(id))).status, 409, "wrong route");
  await prisma.expenseRequest.update({ where: { id }, data: { route: "VENDOR", closedOutAt: new Date() } });
  assert.equal((await pay(team.finance, paymentForm(id))).status, 409, "closed out");
});

test("payment over the approved amount is refused", async () => {
  const team = await createControlledEvent();
  const { id } = await approvedRequest(team);
  assert.equal((await pay(team.finance, paymentForm(id, { amount: "1000.01", invoiceTotal: "1000.00" }))).status, 409);
  assert.equal((await pay(team.finance, paymentForm(id, { amount: "1000.01" }))).status, 409);
});

test("invoices over the approved amount are refused", async () => {
  const team = await createControlledEvent();
  const { id } = await approvedRequest(team);
  await paid(team, id, { amount: "400.00", invoiceTotal: "700.00" });
  const res = await pay(team.finance, paymentForm(id, { amount: "100.00", invoiceTotal: "300.01" }));
  assert.equal(res.status, 409);
  assert.match(res.body.message, /invoice/i);
  await paid(team, id, { amount: "100.00", invoiceTotal: "300.00" });
});

test("payments over the invoice total are refused", async () => {
  const team = await createControlledEvent();
  const { id } = await approvedRequest(team);
  const invoiceNumber = `INV-${unique()}`;
  await paid(team, id, { invoiceNumber, invoiceTotal: "500.00", amount: "300.00" });
  const res = await pay(team.finance, paymentForm(id, { invoiceNumber, invoiceTotal: "500.00", amount: "200.01", invoiceDocument: null }));
  assert.equal(res.status, 409);
  assert.match(res.body.message, /invoice/i);
});

test("two simultaneous payments cannot exceed the limit", async () => {
  const team = await createControlledEvent();
  const { id } = await approvedRequest(team);
  const results = await Promise.all([
    pay(team.finance, paymentForm(id, { amount: "600.00" })),
    pay(team.finance, paymentForm(id, { amount: "600.00" })),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409], JSON.stringify(results.map((r) => r.body)));
  assert.equal(await prisma.expenseRecord.count({ where: { expenseRequestId: id } }), 1);
});

test("a retried payment returns the original", async () => {
  const team = await createControlledEvent();
  const { id } = await approvedRequest(team);
  const key = randomUUID();
  const fields = { invoiceDocument: pdf(`invoice-${key}`), paymentProof: pdf(`proof-${key}`), invoiceNumber: `INV-${key.slice(0, 8)}`, transactionReference: `TRX-${key.slice(0, 8)}`, paidAt: new Date().toISOString() };
  const first = await pay(team.finance, paymentForm(id, fields), key);
  assert.equal(first.status, 201, JSON.stringify(first.body));
  const files = storedFileCount();
  const retry = await pay(team.finance, paymentForm(id, fields), key);
  assert.equal(retry.status, 201, JSON.stringify(retry.body));
  assert.equal(retry.body.payment.id, first.body.payment.id);
  assert.equal(storedFileCount(), files, "a retry stores nothing");
  assert.equal(await prisma.expenseRecord.count({ where: { expenseRequestId: id } }), 1);
  assert.equal(await prisma.auditLog.count({ where: { action: "direct_payments.record", entityId: first.body.payment.id } }), 1);
  const changed = await pay(team.finance, paymentForm(id, { ...fields, amount: "900.00", invoiceTotal: "900.00" }), key);
  assert.equal(changed.status, 409, "the same key with different details is refused");
});

test("a double-submitted payment counts once", async () => {
  const team = await createControlledEvent();
  const { id } = await approvedRequest(team);
  const key = randomUUID();
  const fields = { invoiceDocument: pdf(`invoice-${key}`), paymentProof: pdf(`proof-${key}`), invoiceNumber: `INV-${key.slice(0, 8)}`, transactionReference: `TRX-${key.slice(0, 8)}`, paidAt: new Date().toISOString() };
  const before = storedFileCount();
  const [a, b] = await Promise.all([pay(team.finance, paymentForm(id, fields), key), pay(team.finance, paymentForm(id, fields), key)]);
  assert.deepEqual([a.status, b.status], [201, 201], JSON.stringify([a.body, b.body]));
  assert.equal(a.body.payment.id, b.body.payment.id);
  assert.equal(await prisma.expenseRecord.count({ where: { expenseRequestId: id } }), 1);
  assert.equal(storedFileCount(), before + 2, "only the winning attempt keeps its files");
});

// Forces the race PostgreSQL only sometimes produces: the opening read finds no result, then the write collides on an index.
async function withIndexCollision<T>(collision: Error, run: () => Promise<T>): Promise<T> {
  const client = prisma as unknown as { $transaction: (action: unknown, options?: { isolationLevel?: string }) => Promise<unknown> };
  const real = client.$transaction;
  let serializable = 0;
  client.$transaction = (action, options) => {
    if (options?.isolationLevel !== "Serializable") return real.call(prisma, action, options);
    serializable += 1;
    if (serializable === 1) return Promise.resolve(null);
    if (serializable === 2) return Promise.reject(collision);
    return real.call(prisma, action, options);
  };
  try {
    return await run();
  } finally {
    client.$transaction = real;
  }
}

const knownError = (code: string, meta: Record<string, unknown>) =>
  new Prisma.PrismaClientKnownRequestError("Unique constraint failed", { code, clientVersion: "fixture", meta });

test("the losing attempt of a double submission returns the winner", async () => {
  const team = await createControlledEvent();
  const { id } = await approvedRequest(team);
  const key = randomUUID();
  const fields = { invoiceDocument: pdf(`invoice-${key}`), paymentProof: pdf(`proof-${key}`), invoiceNumber: `INV-${key.slice(0, 8)}`, transactionReference: `TRX-${key.slice(0, 8)}`, paidAt: new Date().toISOString() };
  const winner = await pay(team.finance, paymentForm(id, fields), key);
  assert.equal(winner.status, 201, JSON.stringify(winner.body));
  const files = storedFileCount();
  const collision = knownError("P2002", { modelName: "ExpenseRecord", target: ["paymentMethod", "normalizedTransactionReference"] });
  const loser = await withIndexCollision(collision, () => pay(team.finance, paymentForm(id, fields), key));
  assert.equal(loser.status, 201, JSON.stringify(loser.body));
  assert.equal(loser.body.payment.id, winner.body.payment.id);
  assert.equal(storedFileCount(), files, "the losing attempt keeps no file");
  assert.equal(await prisma.expenseRecord.count({ where: { expenseRequestId: id } }), 1);
});

test("every shape of index collision becomes a clear refusal", async () => {
  const team = await createControlledEvent();
  const { id } = await approvedRequest(team);
  const shapes: Array<[Error, RegExp]> = [
    [knownError("P2002", { target: ["paymentMethod", "normalizedTransactionReference"] }), /transaction reference/i],
    [knownError("P2002", { target: "ExpenseRecord_active_transaction_reference" }), /transaction reference/i],
    [knownError("P2010", { code: "23505", message: 'duplicate key value violates unique constraint "ExpenseRecord_active_transaction_reference"' }), /transaction reference/i],
    [knownError("P2002", { target: ["contentSha256"] }), /file/i],
    [knownError("P2002", { target: "SupportingDocument_evidence_sha256" }), /file/i],
    [knownError("P2010", { code: "23505", message: 'duplicate key value violates unique constraint "SupportingDocument_evidence_sha256"' }), /file/i],
    [knownError("P2002", { target: ["vendorId", "normalizedInvoiceNumber"] }), /invoice number/i],
    [knownError("P2002", { target: "VendorInvoice_active_normalizedInvoiceNumber" }), /invoice number/i],
  ];
  const files = storedFileCount();
  for (const [collision, message] of shapes) {
    const res = await withIndexCollision(collision, () => pay(team.finance, paymentForm(id)));
    assert.equal(res.status, 409, JSON.stringify(res.body));
    assert.match(res.body.message, message);
  }
  assert.equal(storedFileCount(), files, "a collision leaves no file behind");
  assert.equal(await prisma.expenseRecord.count({ where: { expenseRequestId: id } }), 0);
});

test("a double-submitted instalment counts once", async () => {
  const team = await createControlledEvent();
  const { id } = await approvedRequest(team);
  const invoiceNumber = `INV-${unique()}`;
  await paid(team, id, { invoiceNumber, invoiceTotal: "1000.00", amount: "100.00" });
  for (let round = 1; round <= 8; round += 1) {
    const key = randomUUID();
    const fields = { invoiceNumber, invoiceTotal: "1000.00", amount: "100.00", invoiceDocument: null, paymentProof: pdf(`proof-${key}`), transactionReference: `TRX-${key.slice(0, 8)}`, paidAt: new Date().toISOString() };
    const [a, b] = await Promise.all([pay(team.finance, paymentForm(id, fields), key), pay(team.finance, paymentForm(id, fields), key)]);
    assert.deepEqual([a.status, b.status], [201, 201], JSON.stringify([a.body, b.body]));
    assert.equal(a.body.payment.id, b.body.payment.id);
    assert.equal(await prisma.expenseRecord.count({ where: { expenseRequestId: id } }), round + 1);
  }
});

test("a reference typed differently is still a duplicate", async () => {
  assert.equal(normalizeReference("trx 12 ab"), normalizeReference("TRX12AB"));
  const team = await createControlledEvent();
  const other = await createControlledEvent();
  const suffix = unique();
  await paid(team, (await approvedRequest(team)).id, { transactionReference: `trx 12 ab ${suffix.toLowerCase()}` });
  const before = storedFileCount();
  const res = await pay(other.finance, paymentForm((await approvedRequest(other)).id, { transactionReference: `TRX12AB${suffix}` }));
  assert.equal(res.status, 409, JSON.stringify(res.body));
  assert.match(res.body.message, /transaction reference/i);
  assert.equal(storedFileCount(), before + 1, "only the second request's quotation was stored");
});

test("the same reference may be used by another payment method", async () => {
  const team = await createControlledEvent();
  const reference = `TRX-${unique()}`;
  await paid(team, (await approvedRequest(team)).id, { transactionReference: reference });
  const bkash = await approvedRequest(team, "1000.00", await approvedVendor(team, "BKASH"));
  await paid(team, bkash.id, { transactionReference: reference, paymentMethod: "BKASH" });
});

// Nothing here is simulated: the refusal can only come from the database's partial unique index.
test("simultaneous duplicate references give one payment and a clear refusal", async () => {
  const team = await createControlledEvent();
  for (let round = 1; round <= 5; round += 1) {
    const first = await approvedRequest(team);
    const second = await approvedRequest(team);
    const reference = `TRX-${unique()}`;
    const before = storedFileCount();
    const results = await Promise.all([
      pay(team.finance, paymentForm(first.id, { transactionReference: reference })),
      pay(team.finance, paymentForm(second.id, { transactionReference: reference })),
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409], JSON.stringify(results.map((r) => r.body)));
    assert.match(results.find((r) => r.status === 409)!.body.message, /transaction reference/i);
    assert.equal(storedFileCount(), before + 2, "the refused payment leaves no file behind");
    assert.equal(await prisma.expenseRecord.count({ where: { normalizedTransactionReference: normalizeReference(reference) } }), 1);
  }
});

test("simultaneous use of one invoice number or file gives one payment", async () => {
  const team = await createControlledEvent();
  const vendor = await approvedVendor(team);
  const first = await approvedRequest(team, "1000.00", vendor);
  const second = await approvedRequest(team, "1000.00", vendor);
  const invoiceNumber = `INV-${unique()}`;
  const sameNumber = await Promise.all([
    pay(team.finance, paymentForm(first.id, { invoiceNumber, amount: "100.00" })),
    pay(team.finance, paymentForm(second.id, { invoiceNumber, amount: "100.00" })),
  ]);
  assert.deepEqual(sameNumber.map((r) => r.status).sort(), [201, 409], JSON.stringify(sameNumber.map((r) => r.body)));
  assert.match(sameNumber.find((r) => r.status === 409)!.body.message, /invoice|changed concurrently/i);
  const file = `%shared-proof-${randomUUID()}`;
  const before = storedFileCount();
  const sameFile = await Promise.all([
    pay(team.finance, paymentForm(first.id, { amount: "100.00", paymentProof: pdf(file) })),
    pay(team.finance, paymentForm(second.id, { amount: "100.00", paymentProof: pdf(file) })),
  ]);
  assert.deepEqual(sameFile.map((r) => r.status).sort(), [201, 409], JSON.stringify(sameFile.map((r) => r.body)));
  assert.match(sameFile.find((r) => r.status === 409)!.body.message, /file|changed concurrently/i);
  assert.equal(storedFileCount(), before + 2, "the refused payment leaves no file behind");
});

test("an instalment repeats the invoice's own date", async () => {
  const team = await createControlledEvent();
  const { id } = await approvedRequest(team);
  const invoiceNumber = `INV-${unique()}`;
  await paid(team, id, { invoiceNumber, invoiceTotal: "1000.00", amount: "400.00" });
  const next = { invoiceNumber, invoiceTotal: "1000.00", amount: "600.00", invoiceDocument: null };
  const res = await pay(team.finance, paymentForm(id, { ...next, invoiceDate: "2026-01-02" }));
  assert.equal(res.status, 409);
  assert.match(res.body.message, /invoice date/i);
  assert.equal((await pay(team.finance, paymentForm(id, next))).status, 201);
});

test("an invoice number cannot serve two requests", async () => {
  const team = await createControlledEvent();
  const vendor = await approvedVendor(team);
  const first = await approvedRequest(team, "1000.00", vendor);
  const second = await approvedRequest(team, "1000.00", vendor);
  const invoiceNumber = `inv ${unique()}`;
  await paid(team, first.id, { invoiceNumber, invoiceTotal: "1000.00", amount: "400.00" });
  const res = await pay(team.finance, paymentForm(second.id, { invoiceNumber: invoiceNumber.toUpperCase().replace(" ", ""), invoiceTotal: "1000.00", amount: "100.00", invoiceDocument: null }));
  assert.equal(res.status, 409);
  assert.match(res.body.message, /another expense request/i);
});

test("instalments may share an invoice", async () => {
  const team = await createControlledEvent();
  const { id } = await approvedRequest(team);
  const invoiceNumber = `INV-${unique()}`;
  const first = await paid(team, id, { invoiceNumber, invoiceTotal: "1000.00", amount: "400.00" });
  const mismatch = await pay(team.finance, paymentForm(id, { invoiceNumber, invoiceTotal: "900.00", amount: "1.00", invoiceDocument: null }));
  assert.equal(mismatch.status, 409, "the total must match the stored invoice");
  assert.match(mismatch.body.message, /match the invoice/i);
  const second = await paid(team, id, { invoiceNumber, invoiceTotal: "1000.00", amount: "600.00", invoiceDocument: null });
  assert.equal(first.invoice.id, second.invoice.id, "both instalments use one invoice");
  assert.equal(await prisma.vendorInvoice.count({ where: { expenseRequestId: id } }), 1);
  assert.equal((await pay(team.finance, paymentForm(id, { invoiceNumber, invoiceTotal: "1000.00", amount: "1.00" }))).status, 409, "an invoice on file is not attached again");
});

test("a reused file is refused and nothing stays in storage", async () => {
  const team = await createControlledEvent();
  const other = await createControlledEvent();
  const invoiceFile = `%invoice-${randomUUID()}`;
  const proofFile = `%proof-${randomUUID()}`;
  await paid(team, (await approvedRequest(team)).id, { invoiceDocument: pdf(invoiceFile), paymentProof: pdf(proofFile) });
  const request = await approvedRequest(other);
  const before = storedFileCount();
  const reusedProof = await pay(other.finance, paymentForm(request.id, { paymentProof: pdf(proofFile) }));
  assert.equal(reusedProof.status, 409, JSON.stringify(reusedProof.body));
  assert.match(reusedProof.body.message, /file/i);
  const reusedInvoice = await pay(other.finance, paymentForm(request.id, { invoiceDocument: pdf(invoiceFile) }));
  assert.equal(reusedInvoice.status, 409, JSON.stringify(reusedInvoice.body));
  const swapped = await pay(other.finance, paymentForm(request.id, { paymentProof: pdf(invoiceFile) }));
  assert.equal(swapped.status, 409, "an invoice file cannot also serve as a proof");
  const same = `%same-${randomUUID()}`;
  const oneFile = await pay(other.finance, paymentForm(request.id, { invoiceDocument: pdf(same), paymentProof: pdf(same) }));
  assert.equal(oneFile.status, 409, "one file cannot be both invoice and proof");
  const overLimit = await pay(other.finance, paymentForm(request.id, { amount: "5000.00" }));
  assert.equal(overLimit.status, 409);
  assert.equal(storedFileCount(), before, "refused payments leave no stored file");
  assert.equal(await prisma.expenseRecord.count({ where: { eventId: other.eventId } }), 0);
  assert.equal(await prisma.vendorInvoice.count({ where: { eventId: other.eventId } }), 0);
});

test("the method must match the vendor", async () => {
  const team = await createControlledEvent();
  const { id } = await approvedRequest(team, "1000.00", await approvedVendor(team, "BKASH"));
  assert.equal((await pay(team.finance, paymentForm(id, { paymentMethod: "NAGAD" }))).status, 409);
  await paid(team, id, { paymentMethod: "BKASH" });
});

test("payment before approval is refused", async () => {
  const team = await createControlledEvent();
  const { id } = await approvedRequest(team);
  const res = await pay(team.finance, paymentForm(id, { paidAt: new Date(Date.now() - DAY).toISOString() }));
  assert.equal(res.status, 409);
  assert.match(res.body.message, /approval/i);
});

test("the latest approval sets the earliest payment date", async () => {
  const team = await createControlledEvent();
  const { id } = await approvedRequest(team);
  const decision = await prisma.approvalDecision.findFirstOrThrow({ where: { expenseRequestId: id } });
  await prisma.approvalDecision.update({ where: { id: decision.id }, data: { createdAt: new Date(Date.now() - 5 * DAY) } });
  await prisma.approvalDecision.create({ data: { entityType: decision.entityType, decision: "APPROVED", actorId: decision.actorId, expenseRequestId: id, createdAt: new Date(Date.now() - 2 * DAY) } });
  assert.equal((await pay(team.finance, paymentForm(id, { paidAt: new Date(Date.now() - 3 * DAY).toISOString() }))).status, 409);
  await paid(team, id, { paidAt: new Date(Date.now() - DAY).toISOString() });
});

test("a payment made today in Dhaka is accepted", async () => {
  const team = await createControlledEvent();
  const { id } = await approvedRequest(team);
  const today = dhakaDate(new Date());
  // 00:30 in Dhaka is still the previous day in UTC.
  const paidAt = `${today}T00:30:00+06:00`;
  assert.notEqual(new Date(paidAt).toISOString().slice(0, 10), today);
  await paid(team, id, { paidAt });
});

test("a future payment is refused", async () => {
  const team = await createControlledEvent();
  const { id } = await approvedRequest(team);
  const res = await pay(team.finance, paymentForm(id, { paidAt: new Date(Date.now() + DAY).toISOString() }));
  assert.equal(res.status, 409);
  assert.match(res.body.message, /future/i);
});

test("a vendor no longer approved cannot be paid", async () => {
  const team = await createControlledEvent();
  const { id, vendor } = await approvedRequest(team);
  await prisma.eventVendor.update({ where: { id: vendor.id }, data: { state: "REJECTED" } });
  const res = await pay(team.finance, paymentForm(id));
  assert.equal(res.status, 409);
  assert.match(res.body.message, /vendor/i);
});

test("the approver confirms and spending counts", async () => {
  const team = await createControlledEvent();
  const { id } = await approvedRequest(team);
  const payment = await paid(team, id);
  const report = await generateReport(team);
  const confirmed = await confirm(team.approver, payment.id);
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body));
  assert.equal(confirmed.body.payment.state, "SETTLED");
  const row = await prisma.expenseRecord.findUniqueOrThrow({ where: { id: payment.id } });
  assert.equal(row.confirmedById, team.approver.id);
  assert.ok(row.confirmedAt);
  const stale = await prisma.reconciliationReport.findUniqueOrThrow({ where: { id: report.id } });
  assert.equal(stale.isStale, true, "confirmation marks reports stale");
  assert.equal(await prisma.auditLog.count({ where: { action: "direct_payments.confirm", entityId: payment.id } }), 1);
  assert.equal(Number((await generateReport(team)).totalExpense), 1000);
  assert.equal((await confirm(team.approver, payment.id)).status, 409, "a payment is confirmed once");
});

test("recording a payment marks reports stale", async () => {
  const team = await createControlledEvent();
  const { id } = await approvedRequest(team);
  const report = await generateReport(team);
  await paid(team, id);
  assert.equal((await prisma.reconciliationReport.findUniqueOrThrow({ where: { id: report.id } })).isStale, true);
});

test("finance cannot confirm a payment", async () => {
  const team = await createControlledEvent();
  const other = await createControlledEvent();
  const payment = await paid(team, (await approvedRequest(team)).id);
  assert.equal((await confirm(team.finance, payment.id)).status, 403);
  assert.equal((await confirm(team.manager, payment.id)).status, 403);
  assert.equal((await confirm(other.approver, payment.id)).status, 404, "a foreign approver cannot probe ids");
  assert.equal((await reject(other.approver, payment.id)).status, 404);
  assert.equal((await confirm(team.admin, payment.id)).status, 404, "a System Admin has no operational power");
  assert.equal((await reject(team.admin, payment.id)).status, 404);
  assert.equal((await confirm(team.approver, "cmabcdefghijklmnopqrstuvw")).status, 404);
  assert.equal((await prisma.expenseRecord.findUniqueOrThrow({ where: { id: payment.id } })).state, "RECORDED");
});

test("the recorder cannot confirm their own payment", async () => {
  const team = await createControlledEvent();
  const payment = await paid(team, (await approvedRequest(team)).id);
  await prisma.eventTeamMember.create({ data: { eventId: team.eventId, userId: team.finance.id, roleCode: RoleCode.ORGANIZATIONAL_APPROVER } });
  const res = await confirm(team.finance, payment.id);
  assert.equal(res.status, 409);
  assert.match(res.body.message, /recorded/i);
});

test("rejecting frees the reference for correction", async () => {
  const team = await createControlledEvent();
  const { id } = await approvedRequest(team);
  const reference = `TRX-${unique()}`;
  const invoiceNumber = `INV-${unique()}`;
  const proofFile = `%true-proof-${randomUUID()}`;
  const invoiceFile = `%true-invoice-${randomUUID()}`;
  const payment = await paid(team, id, { transactionReference: reference, invoiceNumber, paymentProof: pdf(proofFile), invoiceDocument: pdf(invoiceFile) });
  assert.equal((await reject(team.approver, payment.id, "")).status, 400, "a reason is required");
  assert.equal((await reject(team.finance, payment.id)).status, 403);
  const rejected = await reject(team.approver, payment.id);
  assert.equal(rejected.status, 200, JSON.stringify(rejected.body));
  assert.equal(rejected.body.payment.state, "VOIDED");
  assert.equal(rejected.body.payment.voidReason, "Reference does not match the statement", "the response carries the reason");
  assert.equal((await prisma.expenseRecord.findUniqueOrThrow({ where: { id: payment.id } })).voidReason, "Reference does not match the statement");
  const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "direct_payments.reject", entityId: payment.id } });
  assert.equal((audit.context as { reason?: string }).reason, "Reference does not match the statement");
  const proof = await prisma.supportingDocument.findUniqueOrThrow({ where: { id: payment.proofDocument.id } });
  assert.equal(proof.contentSha256, null, "the voided proof releases its hash and keeps its row");
  assert.equal((await reject(team.approver, payment.id)).status, 409, "a voided payment cannot be rejected again");
  assert.equal((await confirm(team.approver, payment.id)).status, 409, "a voided payment cannot be confirmed");
  const corrected = await paid(team, id, { transactionReference: reference.toLowerCase(), invoiceNumber, paymentProof: pdf(proofFile), invoiceDocument: pdf(invoiceFile) });
  assert.equal(corrected.state, "RECORDED");
});

test("a settled payment can be rejected and stops counting", async () => {
  const team = await createControlledEvent();
  const { id } = await approvedRequest(team);
  const invoiceNumber = `INV-${unique()}`;
  const payment = await paid(team, id, { invoiceNumber });
  assert.equal((await confirm(team.approver, payment.id)).status, 200);
  const report = await generateReport(team);
  assert.equal((await reject(team.approver, payment.id)).status, 200);
  assert.equal((await prisma.reconciliationReport.findUniqueOrThrow({ where: { id: report.id } })).isStale, true);
  await paid(team, id, { invoiceNumber });
});

test("a voided invoice does not hold the approved amount", async () => {
  const team = await createControlledEvent();
  const { id } = await approvedRequest(team);
  const wrong = await paid(team, id, { invoiceTotal: "1000.00", amount: "1000.00" });
  assert.equal((await reject(team.approver, wrong.id)).status, 200);
  await paid(team, id, { invoiceTotal: "900.00", amount: "900.00" });
});

test("reject refuses a cash-linked record", async () => {
  const team = await createControlledEvent();
  const request = await prisma.expenseRequest.create({ data: { eventId: team.eventId, requestedById: team.manager.id, amount: "100.00", category: "Cash", purpose: "Cash", state: "APPROVED", route: "CASH_ADVANCE" } });
  const advance = await prisma.cashAdvance.create({ data: { eventId: team.eventId, expenseRequestId: request.id, custodianId: team.manager.id, amount: "100.00", issueReference: `ISS-${unique()}` } });
  const line = await prisma.cashAdvanceLine.create({ data: { cashAdvanceId: advance.id, description: "Tea", merchantName: "Shop", merchantPhone: "01712345678", normalizedMerchantPhone: "01712345678", receiptDate: new Date(), amount: "100.00" } });
  const record = await prisma.expenseRecord.create({ data: { eventId: team.eventId, expenseRequestId: request.id, amount: "100.00", category: "Cash", description: "Tea", state: "SETTLED", cashAdvanceLineId: line.id } });
  assert.equal((await reject(team.approver, record.id)).status, 409);
  assert.equal((await prisma.expenseRecord.findUniqueOrThrow({ where: { id: record.id } })).state, "SETTLED");
});

test("old expense routes are closed for controlled events", async () => {
  const team = await createControlledEvent();
  const { id } = await approvedRequest(team);
  const form = new FormData();
  form.set("eventId", team.eventId);
  form.set("expenseRequestId", id);
  form.set("amount", "100.00");
  form.set("category", "Stage");
  form.set("description", "Old route");
  form.set("supportingDocument", pdf(`old-${randomUUID()}`), "old.pdf");
  const before = storedFileCount();
  const created = await api(team.finance, "POST", "/requests/expense-records", form, { "Idempotency-Key": randomUUID() });
  assert.equal(created.status, 409, JSON.stringify(created.body));
  assert.equal(storedFileCount(), before);
  const payment = await paid(team, id);
  assert.equal((await api(team.finance, "POST", `/requests/expense-records/${payment.id}/settle`, {})).status, 409);
  assert.equal((await confirm(team.approver, payment.id)).status, 200);
  assert.equal((await api(team.finance, "POST", `/requests/expense-records/${payment.id}/void`, { reason: "Not allowed here" })).status, 409);
  assert.equal((await prisma.expenseRecord.findUniqueOrThrow({ where: { id: payment.id } })).state, "SETTLED");
  const second = await approvedRequest(team);
  const recorded = await paid(team, second.id);
  assert.equal((await api(team.finance, "POST", `/requests/expense-records/${recorded.id}/void`, { reason: "Recorded by mistake" })).status, 200, "void still works before confirmation");
});

test("voiding a recorded payment frees its proof and reference for correction", async () => {
  const team = await createControlledEvent();
  const { id } = await approvedRequest(team);
  const reference = `TRX-${unique()}`;
  const invoiceNumber = `INV-${unique()}`;
  const proofFile = `%voided-proof-${randomUUID()}`;
  const invoiceFile = `%voided-invoice-${randomUUID()}`;
  const payment = await paid(team, id, { transactionReference: reference, invoiceNumber, paymentProof: pdf(proofFile), invoiceDocument: pdf(invoiceFile) });
  const voided = await api(team.finance, "POST", `/requests/expense-records/${payment.id}/void`, { reason: "Typed the wrong amount" });
  assert.equal(voided.status, 200, JSON.stringify(voided.body));
  const row = await prisma.expenseRecord.findUniqueOrThrow({ where: { id: payment.id } });
  assert.equal(row.state, "VOIDED");
  assert.equal(row.voidReason, "Typed the wrong amount");
  const proof = await prisma.supportingDocument.findUniqueOrThrow({ where: { id: payment.proofDocument.id } });
  assert.equal(proof.contentSha256, null, "the voided proof releases its hash and keeps its row");
  const corrected = await paid(team, id, { transactionReference: reference, invoiceNumber, paymentProof: pdf(proofFile), invoiceDocument: pdf(invoiceFile) });
  assert.equal(corrected.state, "RECORDED");
});

for (const route of ["reject", "void"] as const) {
  test(`a mistyped invoice can be corrected after ${route} of its only payment`, async () => {
    const team = await createControlledEvent();
    const vendor = await approvedVendor(team);
    const { id } = await approvedRequest(team, "1000.00", vendor);
    const invoiceNumber = `INV-${unique()}`;
    const trueFile = `%true-invoice-${randomUUID()}`;
    const wrong = await paid(team, id, { invoiceNumber, invoiceTotal: "900.00", amount: "900.00", invoiceDocument: pdf(trueFile) });
    const voided = route === "reject"
      ? await reject(team.approver, wrong.id)
      : await api(team.finance, "POST", `/requests/expense-records/${wrong.id}/void`, { reason: "The invoice total was mistyped" });
    assert.equal(voided.status, 200, JSON.stringify(voided.body));
    const released = await prisma.vendorInvoice.findUniqueOrThrow({ where: { id: wrong.invoice.id } });
    assert.ok(released.voidedAt, "the invoice is released and its row kept");
    const document = await prisma.supportingDocument.findUniqueOrThrow({ where: { id: wrong.invoice.document.id } });
    assert.equal(document.contentSha256, null, "the invoice file is released and its row kept");
    const corrected = await paid(team, id, { invoiceNumber, invoiceTotal: "1000.00", amount: "1000.00", invoiceDocument: pdf(trueFile) });
    assert.notEqual(corrected.invoice.id, wrong.invoice.id);
    assert.equal(await prisma.vendorInvoice.count({ where: { vendorId: released.vendorId, normalizedInvoiceNumber: released.normalizedInvoiceNumber } }), 2);
    const other = await approvedRequest(team, "1000.00", vendor);
    const taken = await pay(team.finance, paymentForm(other.id, { invoiceNumber, invoiceTotal: "1000.00", amount: "100.00" }));
    assert.equal(taken.status, 409, "the corrected invoice holds the number again");
  });
}

test("the database keeps one active invoice per number", async () => {
  const team = await createControlledEvent();
  const { id } = await approvedRequest(team);
  const payment = await paid(team, id);
  const invoice = await prisma.vendorInvoice.findUniqueOrThrow({ where: { id: payment.invoice.id } });
  const { id: _id, createdAt: _createdAt, voidedAt: _voidedAt, ...copy } = invoice;
  await assert.rejects(() => prisma.vendorInvoice.create({ data: copy }), (error: { code?: string }) => error.code === "P2002");
  await prisma.vendorInvoice.update({ where: { id: invoice.id }, data: { voidedAt: new Date() } });
  await prisma.vendorInvoice.create({ data: copy });
});

test("an invoice with an active instalment stays in force", async () => {
  const team = await createControlledEvent();
  const { id } = await approvedRequest(team);
  const invoiceNumber = `INV-${unique()}`;
  const first = await paid(team, id, { invoiceNumber, invoiceTotal: "1000.00", amount: "400.00" });
  const second = await paid(team, id, { invoiceNumber, invoiceTotal: "1000.00", amount: "600.00", invoiceDocument: null });
  assert.equal((await reject(team.approver, first.id)).status, 200);
  const invoice = await prisma.vendorInvoice.findUniqueOrThrow({ where: { id: first.invoice.id } });
  assert.equal(invoice.voidedAt, null, "an active instalment keeps the invoice");
  assert.notEqual((await prisma.supportingDocument.findUniqueOrThrow({ where: { id: first.invoice.document.id } })).contentSha256, null);
  assert.equal((await pay(team.finance, paymentForm(id, { invoiceNumber, invoiceTotal: "900.00", amount: "100.00", invoiceDocument: null }))).status, 409, "the stored total still binds");
  const third = await paid(team, id, { invoiceNumber, invoiceTotal: "1000.00", amount: "400.00", invoiceDocument: null });
  assert.equal(third.invoice.id, first.invoice.id, "the instalment reuses the invoice in force");
  assert.equal((await reject(team.approver, second.id)).status, 200);
  assert.equal((await prisma.vendorInvoice.findUniqueOrThrow({ where: { id: first.invoice.id } })).voidedAt, null);
  assert.equal((await api(team.finance, "POST", `/requests/expense-records/${third.id}/void`, { reason: "Entered in error" })).status, 200);
  assert.ok((await prisma.vendorInvoice.findUniqueOrThrow({ where: { id: first.invoice.id } })).voidedAt, "the last void releases the invoice");
});

test("voiding the last two instalments together releases the invoice", async () => {
  const team = await createControlledEvent();
  const { id } = await approvedRequest(team);
  const invoiceNumber = `INV-${unique()}`;
  const first = await paid(team, id, { invoiceNumber, invoiceTotal: "1000.00", amount: "400.00" });
  const second = await paid(team, id, { invoiceNumber, invoiceTotal: "1000.00", amount: "600.00", invoiceDocument: null });
  const results = await Promise.all([reject(team.approver, first.id), reject(team.approver, second.id)]);
  assert.deepEqual(results.map((r) => r.status), [200, 200], JSON.stringify(results.map((r) => r.body)));
  assert.ok((await prisma.vendorInvoice.findUniqueOrThrow({ where: { id: first.invoice.id } })).voidedAt);
});

test("closed books refuse payments and rejections", async () => {
  for (const status of ["CLOSED", "ARCHIVED"] as const) {
    const team = await createControlledEvent();
    const { id } = await approvedRequest(team);
    const payment = await paid(team, id, { invoiceTotal: "400.00", amount: "400.00" });
    await prisma.event.update({ where: { id: team.eventId }, data: { status } });
    const files = storedFileCount();
    const refused = await pay(team.finance, paymentForm(id, { amount: "100.00" }));
    assert.equal(refused.status, 409, `${status}: ${JSON.stringify(refused.body)}`);
    assert.match(refused.body.message, /closed|archived/i);
    assert.equal(storedFileCount(), files, "a refused payment leaves no file behind");
    const rejected = await reject(team.approver, payment.id);
    assert.equal(rejected.status, 409, `${status}: ${JSON.stringify(rejected.body)}`);
    assert.match(rejected.body.message, /closed|archived/i);
    const confirmed = await confirm(team.approver, payment.id);
    assert.equal(confirmed.status, 409, `${status}: ${JSON.stringify(confirmed.body)}`);
    assert.match(confirmed.body.message, /closed|archived/i);
    const voided = await api(team.finance, "POST", `/requests/expense-records/${payment.id}/void`, { reason: "Too late to change" });
    assert.equal(voided.status, 409, `${status}: ${JSON.stringify(voided.body)}`);
    assert.match(voided.body.message, /closed|archived/i);
    const row = await prisma.expenseRecord.findUniqueOrThrow({ where: { id: payment.id } });
    assert.equal(row.state, "RECORDED");
    assert.equal(row.voidReason, null);
    assert.equal(row.confirmedById, null);
    assert.notEqual((await prisma.supportingDocument.findUniqueOrThrow({ where: { id: payment.proofDocument.id } })).contentSha256, null, "a refused rejection keeps the proof hash");
  }
});

test("a retry still returns the original after the books close", async () => {
  const team = await createControlledEvent();
  const { id } = await approvedRequest(team);
  const key = randomUUID();
  const fields = { invoiceDocument: pdf(`invoice-${key}`), paymentProof: pdf(`proof-${key}`), invoiceNumber: `INV-${key.slice(0, 8)}`, transactionReference: `TRX-${key.slice(0, 8)}`, paidAt: new Date().toISOString() };
  const first = await pay(team.finance, paymentForm(id, fields), key);
  assert.equal(first.status, 201, JSON.stringify(first.body));
  await prisma.event.update({ where: { id: team.eventId }, data: { status: "CLOSED" } });
  const retry = await pay(team.finance, paymentForm(id, fields), key);
  assert.equal(retry.status, 201, JSON.stringify(retry.body));
  assert.equal(retry.body.payment.id, first.body.payment.id);
});

test("a completed event stays open for payments", async () => {
  const team = await createControlledEvent();
  const { id } = await approvedRequest(team);
  await prisma.event.update({ where: { id: team.eventId }, data: { status: "COMPLETED" } });
  const payment = await paid(team, id);
  const rejected = await reject(team.approver, payment.id);
  assert.equal(rejected.status, 200, JSON.stringify(rejected.body));
});

test("uncontrolled events keep the old expense routes", async () => {
  const team = await createControlledEvent();
  await prisma.event.update({ where: { id: team.eventId }, data: { directPaymentRequired: false } });
  const form = new FormData();
  form.set("eventId", team.eventId);
  form.set("amount", "100.00");
  form.set("category", "Stage");
  form.set("description", "Old route");
  form.set("supportingDocument", pdf(`legacy-${randomUUID()}`), "old.pdf");
  const created = await api(team.finance, "POST", "/requests/expense-records", form, { "Idempotency-Key": randomUUID() });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const settled = await api(team.finance, "POST", `/requests/expense-records/${created.body.expenseRecord.id}/settle`, {});
  assert.equal(settled.status, 200, JSON.stringify(settled.body));
  assert.equal((await api(team.finance, "POST", `/requests/expense-records/${created.body.expenseRecord.id}/void`, { reason: "Entered twice" })).status, 200);
  assert.equal((await prisma.expenseRecord.findUniqueOrThrow({ where: { id: created.body.expenseRecord.id } })).voidReason, null, "uncontrolled voids keep today's behaviour");
});

async function cashReceipt(team: Team, custodian: Actor) {
  const request = await prisma.expenseRequest.create({ data: { eventId: team.eventId, requestedById: custodian.id, amount: "100.00", category: "Cash", purpose: "Cash", state: "APPROVED", route: "CASH_ADVANCE" } });
  const advance = await prisma.cashAdvance.create({ data: { eventId: team.eventId, expenseRequestId: request.id, custodianId: custodian.id, amount: "100.00", issueReference: `ISS-${unique()}` } });
  const line = await prisma.cashAdvanceLine.create({ data: { cashAdvanceId: advance.id, description: "Tea", merchantName: "Shop", merchantPhone: "01712345678", normalizedMerchantPhone: "01712345678", receiptDate: new Date(), amount: "100.00" } });
  const buffer = Buffer.from(await pdf(`receipt-${randomUUID()}`).arrayBuffer());
  const file = await storageProvider.saveFile({ buffer, destinationDir: `${uploadsRoot}/supporting-documents`, originalName: "receipt.pdf" });
  const receipt = await prisma.supportingDocument.create({ data: { category: "SUPPORTING_DOCUMENT", originalName: "receipt.pdf", mimeType: "application/pdf", storedName: file.storedName, relativePath: file.relativePath, sizeBytes: BigInt(buffer.length), cashAdvanceLineId: line.id } });
  return receipt.id;
}

const openDocument = async (actor: Actor, documentId: string) => (await api(actor, "GET", `/documents/${documentId}/open`)).status;

test("System Admins cannot open payment evidence", async () => {
  const team = await createControlledEvent();
  const { id, quotationDocumentId } = await approvedRequest(team);
  const payment = await paid(team, id);
  const receipt = await cashReceipt(team, team.manager);
  for (const documentId of [payment.invoice.document.id, payment.proofDocument.id, quotationDocumentId, receipt]) {
    assert.equal(await openDocument(team.admin, documentId), 403, documentId);
  }
  // Separate accounts are the rule; a stray assignment still grants a System Admin nothing here.
  await prisma.eventTeamMember.create({ data: { eventId: team.eventId, userId: team.admin.id, roleCode: RoleCode.FINANCIAL_CONTROLLER } });
  assert.equal(await openDocument(team.admin, payment.proofDocument.id), 403);
});

test("legacy expense documents keep their access", async () => {
  const team = await createControlledEvent();
  await prisma.event.update({ where: { id: team.eventId }, data: { directPaymentRequired: false } });
  const form = new FormData();
  form.set("eventId", team.eventId);
  form.set("amount", "100.00");
  form.set("category", "Stage");
  form.set("description", "Old route");
  form.set("supportingDocument", pdf(`legacy-open-${randomUUID()}`), "old.pdf");
  const created = await api(team.finance, "POST", "/requests/expense-records", form, { "Idempotency-Key": randomUUID() });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const documentId = created.body.expenseRecord.documents[0].id as string;
  assert.equal(await openDocument(team.admin, documentId), 200);
  assert.equal(await openDocument(team.manager, documentId), 200);
});

test("payment evidence opens only to finance and the approver", async () => {
  const team = await createControlledEvent();
  const eventAdmin = await createActor("event-admin", team.eventId, RoleCode.EVENT_ADMIN);
  const reviewer = await createActor("reviewer", team.eventId, RoleCode.COMPLAINT_REVIEW_AUTHORITY);
  const { id, quotationDocumentId } = await approvedRequest(team);
  const payment = await paid(team, id);
  for (const documentId of [payment.invoice.document.id, payment.proofDocument.id]) {
    for (const actor of [team.manager, eventAdmin, reviewer]) assert.equal(await openDocument(actor, documentId), 403, documentId);
    for (const actor of [team.finance, team.approver]) assert.equal(await openDocument(actor, documentId), 200, documentId);
  }
  for (const actor of [team.manager, eventAdmin, reviewer]) {
    assert.equal(await openDocument(actor, quotationDocumentId), 200, "quotations keep the supporting-document roles");
  }
});

test("a cash receipt opens to finance, the approver and its own custodian", async () => {
  const team = await createControlledEvent();
  const colleague = await createActor("colleague", team.eventId, RoleCode.EVENT_MANAGEMENT_USER);
  const eventAdmin = await createActor("event-admin", team.eventId, RoleCode.EVENT_ADMIN);
  const receipt = await cashReceipt(team, team.manager);
  for (const actor of [team.finance, team.approver, team.manager]) assert.equal(await openDocument(actor, receipt), 200);
  for (const actor of [colleague, eventAdmin]) assert.equal(await openDocument(actor, receipt), 403);
  await prisma.eventTeamMember.updateMany({ where: { eventId: team.eventId, userId: team.manager.id }, data: { revokedAt: new Date() } });
  assert.equal(await openDocument(team.manager, receipt), 403, "a custodian removed from the team loses access");
});

test("invoice documents respect event scope", async () => {
  const team = await createControlledEvent();
  const other = await createControlledEvent();
  const { id, quotationDocumentId } = await approvedRequest(team);
  const payment = await paid(team, id);
  const receipt = await cashReceipt(team, team.manager);
  for (const documentId of [payment.invoice.document.id, payment.proofDocument.id, quotationDocumentId, receipt]) {
    assert.equal((await api(other.finance, "GET", `/documents/${documentId}/open`)).status, 403, `foreign finance, ${documentId}`);
    assert.equal((await api(team.finance, "GET", `/documents/${documentId}/open`)).status, 200, `own finance, ${documentId}`);
  }
  assert.equal((await api(team.approver, "GET", `/documents/${payment.proofDocument.id}/open`)).status, 200, "the approver must see the proof to confirm");
});

test("close-out needs a reason and no pending payment", async () => {
  const team = await createControlledEvent();
  const other = await createControlledEvent();
  const { id } = await approvedRequest(team);
  const payment = await paid(team, id, { invoiceTotal: "400.00", amount: "400.00" });
  assert.equal((await closeOut(team.finance, id, {})).status, 400, "a written reason is required");
  assert.equal((await closeOut(team.finance, id)).status, 409, "a payment awaits confirmation");
  assert.equal((await confirm(team.approver, payment.id)).status, 200);
  assert.equal((await closeOut(team.approver, id)).status, 403);
  assert.equal((await closeOut(other.finance, id)).status, 404, "a foreign controller cannot probe ids");
  assert.equal((await closeOut(team.admin, id)).status, 404);
  const closed = await closeOut(team.finance, id);
  assert.equal(closed.status, 200, JSON.stringify(closed.body));
  const row = await prisma.expenseRequest.findUniqueOrThrow({ where: { id } });
  assert.ok(row.closedOutAt);
  assert.equal(row.closedOutById, team.finance.id);
  assert.equal(row.closedOutReason, "The vendor delivered less than ordered");
  assert.equal(await prisma.auditLog.count({ where: { action: "expense_requests.close_out", entityId: id } }), 1);
  assert.equal((await closeOut(team.finance, id)).status, 409, "a request closes once");
  assert.equal((await pay(team.finance, paymentForm(id, { amount: "100.00" }))).status, 409, "no payment after close-out");
});

test("the expense record screens carry the payment details", async () => {
  const team = await createControlledEvent();
  const { id } = await approvedRequest(team);
  const voided = await paid(team, id, { amount: "400.00", transactionReference: "TRX-DETAIL-1", invoiceNumber: "INV-DETAIL-1", invoiceTotal: "1000.00" });
  assert.equal((await reject(team.approver, voided.id, "Wrong account")).status, 200);
  const settled = await paid(team, id, { amount: "600.00", invoiceTotal: "1000.00" });
  assert.equal((await confirm(team.approver, settled.id)).status, 200);

  const rejectedView = (await api(team.finance, "GET", `/requests/expense-records/${voided.id}`)).body.expenseRecord;
  assert.equal(rejectedView.paymentMethod, "BANK_TRANSFER");
  assert.equal(rejectedView.transactionReference, "TRX-DETAIL-1");
  assert.equal(rejectedView.voidReason, "Wrong account");
  assert.equal(rejectedView.invoice.invoiceNumber, "INV-DETAIL-1");

  const settledView = (await api(team.finance, "GET", `/requests/expense-records/${settled.id}`)).body.expenseRecord;
  assert.equal(settledView.confirmedBy.id, team.approver.id, "the confirming person is named");
  assert.ok(settledView.confirmedAt);
  assert.equal(settledView.voidReason, null);
  assert.equal(settledView.documents.length, 1, "the proof stays a document of the record");
  assert.equal(settledView.invoice.documents.length, 1);

  for (const organizer of [team.manager, team.admin]) {
    const view = (await api(organizer, "GET", `/requests/expense-records/${settled.id}`)).body.expenseRecord;
    assert.equal(view.amount, settledView.amount, "organizers still see the payment");
    assert.deepEqual([view.documents, view.invoice.documents], [[], []], "but not files they may not open");
    const listed = (await api(organizer, "GET", `/requests/expense-records?eventId=${team.eventId}`)).body.expenseRecords;
    assert(listed.length > 0 && listed.every((record: { documents: unknown[] }) => record.documents.length === 0));
  }
});

test("the accounts download names the vendor and counts only confirmed payments", async () => {
  const team = await createControlledEvent();
  const { id, vendor } = await approvedRequest(team);
  const transactionReference = `TRX-${unique()}`;
  const payment = await paid(team, id, { transactionReference });
  const line = async () => {
    const res = await api(team.finance, "GET", `/payments/event/${team.eventId}/ledger-export`);
    assert.equal(res.status, 200);
    return String(res.body).split(/\r?\n/).find((row) => row.includes(transactionReference)) ?? "";
  };
  const recorded = await line();
  assert.ok(recorded.includes(`${vendor.legalName}: Stage hire payment`), recorded);
  assert.ok(recorded.includes("RECORDED") && recorded.includes("No"), "an unconfirmed payment is listed but not counted");
  assert.equal((await confirm(team.approver, payment.id)).status, 200);
  const settled = await line();
  assert.ok(settled.includes("SETTLED") && settled.includes("Yes"), settled);
  assert.equal((await api(team.manager, "GET", `/payments/event/${team.eventId}/ledger-export`)).status, 403, "organizers cannot download the accounts");
});
