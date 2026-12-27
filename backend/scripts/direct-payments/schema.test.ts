import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import test, { after } from "node:test";
import { Prisma } from "@prisma/client";
import { prisma } from "../../src/config/prisma";
import { disconnectFixtureDatabase, fixturePrisma } from "../helpers/fixture-database";
import { cleanupFixtures, createControlledEvent } from "./fixtures";

const run = randomUUID();
const vendorIds: string[] = [];
const createdEventIds: string[] = [];

after(async () => {
  await cleanupFixtures();
  await fixturePrisma.supportingDocument.deleteMany({ where: { originalName: { startsWith: `dp-schema-${run}` } } });
  await fixturePrisma.event.deleteMany({ where: { id: { in: createdEventIds } } });
  await fixturePrisma.vendor.deleteMany({ where: { id: { in: vendorIds } } });
  await disconnectFixtureDatabase();
  await prisma.$disconnect();
});

function isUniqueViolation(error: unknown) {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return true;
  return JSON.stringify(error, Object.getOwnPropertyNames(error as object)).includes("23505");
}

async function newVendor() {
  const account = randomUUID();
  const vendor = await prisma.vendor.create({ data: { legalName: `Vendor ${run}`, contactPhone: "01711000000", payoutMethod: "BKASH", payoutAccountNumber: account, normalizedPayoutAccount: account, payoutAccountName: "Fixture" } });
  vendorIds.push(vendor.id);
  return vendor;
}

test("existing events stay outside the controls", () => {
  const dir = path.join(__dirname, "../../prisma/migrations");
  const name = readdirSync(dir).find((entry) => entry.endsWith("_direct_vendor_payments"));
  assert(name, "migration directory is missing");
  const sql = readFileSync(path.join(dir, name, "migration.sql"), "utf8");
  const add = sql.indexOf('ADD COLUMN "directPaymentRequired" BOOLEAN NOT NULL DEFAULT false');
  const set = sql.indexOf('ALTER COLUMN "directPaymentRequired" SET DEFAULT true');
  assert(add >= 0 && set > add, "existing rows must be backfilled false before the default becomes true");
});

test("new events default to controlled", async () => {
  const event = await prisma.event.create({ data: { title: `Default ${run}`, slug: `dp-default-${run}` } });
  createdEventIds.push(event.id);
  assert.equal(event.directPaymentRequired, true);
});

test("a transaction reference cannot be reused", async () => {
  const team = await createControlledEvent();
  const data = { eventId: team.eventId, amount: "10.00", category: "Ops", description: "ref", paymentMethod: "BKASH" as const, normalizedTransactionReference: `REF${run}`, transactionReference: "ref" };
  await prisma.expenseRecord.create({ data });
  await assert.rejects(() => prisma.expenseRecord.create({ data }), isUniqueViolation);
});

test("a voided payment releases its reference", async () => {
  const team = await createControlledEvent();
  const data = { eventId: team.eventId, amount: "10.00", category: "Ops", description: "ref", paymentMethod: "NAGAD" as const, normalizedTransactionReference: `VOID${run}` };
  const first = await prisma.expenseRecord.create({ data });
  await prisma.expenseRecord.update({ where: { id: first.id }, data: { state: "VOIDED" } });
  await prisma.expenseRecord.create({ data });
});

test("the same invoice file cannot be stored twice", async () => {
  const team = await createControlledEvent();
  const vendor = await newVendor();
  const request = await prisma.expenseRequest.create({ data: { eventId: team.eventId, amount: "10.00", category: "Ops", purpose: "invoice" } });
  const one = await prisma.vendorInvoice.create({ data: { eventId: team.eventId, expenseRequestId: request.id, vendorId: vendor.id, invoiceNumber: "A1", normalizedInvoiceNumber: "A1", invoiceDate: new Date("2026-11-01"), totalAmount: "10.00" } });
  const two = await prisma.vendorInvoice.create({ data: { eventId: team.eventId, expenseRequestId: request.id, vendorId: vendor.id, invoiceNumber: "A2", normalizedInvoiceNumber: "A2", invoiceDate: new Date("2026-11-01"), totalAmount: "10.00" } });
  const sha = randomUUID().replace(/-/g, "").padEnd(64, "0");
  const doc = (vendorInvoiceId: string) => ({ category: "SUPPORTING_DOCUMENT" as const, originalName: `dp-schema-${run}.pdf`, mimeType: "application/pdf", storedName: randomUUID(), relativePath: randomUUID(), sizeBytes: 10n, contentSha256: sha, vendorInvoiceId });
  await prisma.supportingDocument.create({ data: doc(one.id) });
  await assert.rejects(() => prisma.supportingDocument.create({ data: doc(two.id) }), isUniqueViolation);
});

test("one custodian holds one open advance", async () => {
  const team = await createControlledEvent();
  const request = (n: number) => prisma.expenseRequest.create({ data: { eventId: team.eventId, amount: "10.00", category: "Ops", purpose: `advance ${n}` } });
  const advance = async (n: number) => ({ eventId: team.eventId, expenseRequestId: (await request(n)).id, custodianId: team.manager.id, amount: "10.00", issueReference: `ISS${n}` });
  const first = await prisma.cashAdvance.create({ data: await advance(1) });
  await assert.rejects(async () => prisma.cashAdvance.create({ data: await advance(2) }), isUniqueViolation);
  await prisma.cashAdvance.update({ where: { id: first.id }, data: { state: "SETTLED" } });
  await prisma.cashAdvance.create({ data: await advance(3) });
});

test("a merchant receipt number cannot repeat", async () => {
  const team = await createControlledEvent();
  const request = await prisma.expenseRequest.create({ data: { eventId: team.eventId, amount: "10.00", category: "Ops", purpose: "lines" } });
  const advance = await prisma.cashAdvance.create({ data: { eventId: team.eventId, expenseRequestId: request.id, custodianId: team.manager.id, amount: "10.00", issueReference: "ISSL" } });
  const line = (receipt: string | null) => ({ cashAdvanceId: advance.id, description: "item", merchantName: "Shop", merchantPhone: "01711000000", normalizedMerchantPhone: `88017${run}`, receiptNumber: receipt, normalizedReceiptNumber: receipt, receiptDate: new Date("2026-11-01"), amount: "1.00" });
  await prisma.cashAdvanceLine.create({ data: line("R1") });
  await assert.rejects(() => prisma.cashAdvanceLine.create({ data: line("R1") }), isUniqueViolation);
  await prisma.cashAdvanceLine.create({ data: line(null) });
  await prisma.cashAdvanceLine.create({ data: line(null) });
});

test("an expense request with an invoice cannot be deleted", async () => {
  const team = await createControlledEvent();
  const vendor = await newVendor();
  const request = await prisma.expenseRequest.create({ data: { eventId: team.eventId, amount: "10.00", category: "Ops", purpose: "evidence" } });
  await prisma.vendorInvoice.create({ data: { eventId: team.eventId, expenseRequestId: request.id, vendorId: vendor.id, invoiceNumber: "KEEP1", normalizedInvoiceNumber: "KEEP1", invoiceDate: new Date("2026-11-01"), totalAmount: "10.00" } });
  await assert.rejects(() => fixturePrisma.expenseRequest.delete({ where: { id: request.id } }), (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003");
  assert.equal(await prisma.vendorInvoice.count({ where: { expenseRequestId: request.id } }), 1);
});
