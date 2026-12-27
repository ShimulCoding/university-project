// One direct vendor payment and one cash advance, clicked through in a real
// browser by each role, up to the published summary and a student's concern.
// Every screen is also checked for layout and accessibility at four widths.
// Run by scripts/verify-browser.mjs (suite "payments").
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";
import { checkPageDesign } from "../../frontend/scripts/browser-design-checks";
import { prisma } from "../src/config/prisma";
import { dhakaDate } from "../src/modules/direct-payments/direct-payment-rules";
import { api, cleanupFixtures, createControlledEvent, pdf, startFixtureServer, stopFixtureServer, type Actor } from "./direct-payments/fixtures";
import { fixtureFailureDiagnostics, verifyFixtureDatabase } from "./helpers/fixture-database";

const frontend = process.env.VERIFY_FRONTEND_BASE_URL!;
const account = `77${randomUUID().replace(/\D/g, "").padEnd(10, "4").slice(0, 10)}`;
const vendorName = `Browser Stage House ${randomUUID().slice(0, 6)}`;
const file = (name: string) => ({ name, mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4\n% ${name} ${randomUUID()}\n%%EOF\n`) });

async function main() {
  await verifyFixtureDatabase();
  await startFixtureServer();
  const browser = await chromium.launch({ channel: process.env.VERIFY_BROWSER_CHANNEL || "msedge", headless: true });
  let checks = 0, designChecks = 0;
  try {
    const team = await createControlledEvent();
    const event = await prisma.event.update({ where: { id: team.eventId }, data: { title: "Payment browser event" } });
    const context = await browser.newContext();
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));

    const as = async (actor: Actor | null) => {
      await context.clearCookies();
      if (actor) await context.addCookies([{ name: "mu_access_token", value: actor.token, url: frontend, httpOnly: true, sameSite: "Lax" }]);
    };
    const open = async (route: string, text: string, label = route) => {
      const response = await page.goto(frontend + route);
      assert(response?.ok(), `${label} did not open`);
      await page.waitForLoadState("networkidle");
      await page.getByText(text, { exact: false }).filter({ visible: true }).first().waitFor();
      assert(!/Unable to load|Application error|Something went wrong/.test(await page.locator("body").innerText()), `${label} shows an error`);
      designChecks += await checkPageDesign(page, label.replaceAll(event.slug, "payment-event"));
      console.log(`Payment design checked ${label.replaceAll(event.slug, "payment-event")}`);
      checks += 2;
    };
    // Inside <main>: the page head also has a tag named "description".
    const field = (name: string) => page.locator(`main [name="${name}"]`);
    const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
    const saved = async (text: string) => { await page.getByRole("status").filter({ hasText: text }).first().waitFor(); checks++; };
    const ok = (result: { status: number; body: unknown }, status = 200) => { assert.equal(result.status, status, "A fixture step was refused"); return result.body as any; };
    const base = `/dashboard/events/${event.slug}`;

    // The organizer proposes, finance checks, the approver decides.
    await as(team.manager);
    await open(`${base}/vendors`, "Propose a vendor");
    for (const [name, value] of [["legalName", vendorName], ["contactPhone", "01712345678"], ["payoutAccountName", vendorName], ["payoutAccountNumber", account], ["bankName", "Demo Bank"]]) await field(name!).fill(value!);
    await click("Propose vendor");
    await saved("Vendor proposed");
    await page.reload(); await page.getByText(vendorName).first().waitFor();
    assert(!(await page.content()).includes(account), "The organizer must not see the payout account again");
    await as(team.finance);
    await open(`${base}/vendors`, "Your finance check", `${base}/vendors?finance`);
    assert((await page.locator("body").innerText()).includes(account), "Finance must see the payout account");
    await page.getByLabel("Note for the approver").fill("Called the shop");
    await click("Save finance check");
    await page.getByText("Your finance check").waitFor({ state: "detached" });
    await as(team.approver);
    await open(`${base}/vendors`, "Your decision", `${base}/vendors?approver`);
    await page.getByLabel("Decision", { exact: true }).selectOption("REJECTED");
    assert(await page.getByRole("button", { name: "Save decision", exact: true }).isDisabled(), "A rejection needs a reason");
    await page.getByLabel("Decision", { exact: true }).selectOption("APPROVED");
    await click("Save decision");
    await page.getByText("Your decision").waitFor({ state: "detached" });
    checks += 5;

    // The request and its approval use the ordinary screens; the API is enough here.
    const vendor = await prisma.eventVendor.findFirstOrThrow({ where: { eventId: event.id } });
    const draft = ok(await api(team.manager, "POST", "/requests/expense-requests", { eventId: event.id, amount: "1000.00", category: "Stage", purpose: "Stage hire", submit: false }), 201).expenseRequest;
    ok(await api(team.manager, "PATCH", `/direct-payments/expense-requests/${draft.id}/route`, { route: "VENDOR", eventVendorId: vendor.id }));
    const quote = new FormData();
    for (const [name, value] of [["supplierName", vendorName], ["amount", "1000.00"], ["selected", "true"]]) quote.set(name!, value!);
    quote.set("document", pdf("quote"), "quote.pdf");
    ok(await api(team.manager, "POST", `/direct-payments/expense-requests/${draft.id}/quotations`, quote), 201);
    await as(team.manager);
    await open(`${base}/expense-requests?expenseRequestId=${draft.id}`, "Payment route and quotations", `${base}/expense-requests?draft`);
    ok(await api(team.manager, "POST", `/requests/expense-requests/${draft.id}/submit`));
    ok(await api(team.approver, "POST", `/approvals/EXPENSE_REQUEST/${draft.id}/decisions`, { decision: "APPROVED" }));

    // Finance pays, the approver confirms.
    await as(team.finance);
    await open(`${base}/expense-records`, "Record a vendor payment", `${base}/expense-records?finance`);
    const now = new Date(Date.now() + 6 * 3_600_000).toISOString(); // Dhaka wall clock
    for (const [name, value] of [["invoiceNumber", "INV-BROWSER-1"], ["invoiceDate", dhakaDate(new Date())], ["invoiceTotal", "1000"], ["amount", "1000"], ["transactionReference", `TRX-${account}`], ["paidAt", now.slice(0, 16)], ["description", "Stage hire payment"]]) await field(name!).fill(value!);
    await page.locator('[name="invoiceDocument"]').setInputFiles(file("invoice.pdf"));
    await page.locator('[name="paymentProof"]').setInputFiles(file("proof.pdf"));
    await click("Record payment");
    await saved("Payment recorded");
    const record = await prisma.expenseRecord.findFirstOrThrow({ where: { eventId: event.id } });
    await as(team.manager);
    await open(`${base}/expense-records?expenseRecordId=${record.id}`, "Stage hire payment", `${base}/expense-records?organizer`);
    assert(!(await page.content()).includes("proof.pdf"), "An organizer must not be offered files they cannot open");
    await as(team.approver);
    await open(`${base}/expense-records?expenseRecordId=${record.id}`, "Your decision on this payment", `${base}/expense-records?approver`);
    await click("Confirm payment");
    await page.getByText("Your decision on this payment").waitFor({ state: "detached" });
    assert.equal((await prisma.expenseRecord.findUniqueOrThrow({ where: { id: record.id } })).state, "SETTLED");
    checks += 3;

    // Cash: the custodian adds a receipt, finance checks it, the approver settles it.
    const cash = await prisma.expenseRequest.create({ data: { eventId: event.id, requestedById: team.manager.id, amount: "300.00", category: "Refreshments", purpose: "Volunteer snacks", state: "APPROVED", route: "CASH_ADVANCE" } });
    const advance = ok(await api(team.finance, "POST", "/direct-payments/cash-advances", { expenseRequestId: cash.id, custodianId: team.manager.id, issueReference: `ISS-${account}` }), 201).cashAdvance;
    await as(team.manager);
    await open(`${base}/cash-advances`, "Add a receipt", `${base}/cash-advances?custodian`);
    for (const [name, value] of [["description", "Tea for volunteers"], ["merchantName", "Corner Shop"], ["merchantPhone", "01812345678"], ["receiptDate", dhakaDate(new Date())], ["amount", "300"]]) await field(name!).first().fill(value!);
    await page.locator('[name="receipt"]').setInputFiles(file("receipt.pdf"));
    await click("Add receipt");
    await saved("Receipt added");
    ok(await api(team.manager, "POST", `/direct-payments/cash-advances/${advance.id}/submit`));
    await as(team.finance);
    await open(`${base}/cash-advances`, "Result of calling the merchant", `${base}/cash-advances?finance`);
    const line = await prisma.cashAdvanceLine.findFirstOrThrow({ where: { cashAdvanceId: advance.id } });
    ok(await api(team.finance, "POST", `/direct-payments/cash-advance-lines/${line.id}/check`, { outcome: "CONFIRMED" }));
    ok(await api(team.finance, "POST", `/direct-payments/cash-advances/${advance.id}/settle`, { lineDecisions: [{ lineId: line.id, accepted: true }] }), 403); // whoever issued it cannot settle it
    await as(team.approver);
    await open(`${base}/cash-advances`, "Your decision", `${base}/cash-advances?approver`);
    await click("Settle cash advance");
    await page.getByLabel("Your decision").waitFor({ state: "detached" }); // the button's own text changes while saving
    assert.equal((await prisma.cashAdvance.findUniqueOrThrow({ where: { id: advance.id } })).state, "SETTLED");
    checks += 2;

    // Close, publish, and let a student question one line.
    await prisma.event.update({ where: { id: event.id }, data: { status: "COMPLETED" } });
    const report = ok(await api(team.finance, "POST", "/reconciliation/generate", { eventId: event.id }), 201).report;
    ok(await api(team.finance, "POST", `/reconciliation/${report.id}/review`));
    await as(team.finance);
    await open(`${base}/reconciliation`, "Reconciliation", `${base}/reconciliation?payments`);
    ok(await api(team.approver, "POST", `/reconciliation/${report.id}/finalize`));
    ok(await api(team.approver, "POST", `/public/manage/financial-summaries/${report.id}/publish`), 201);
    await as(null);
    await open(`/financial-summaries/${event.slug}`, "Itemized spending", "/financial-summaries/payment-event");
    const published = await page.content();
    assert(published.includes(vendorName) && published.includes("Corner Shop"), "The public page must name who was paid");
    for (const secret of [account, "01712345678", "01812345678", `TRX-${account}`]) assert(!published.includes(secret), "The public page must not show payment details");
    await as(team.student);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${frontend}/financial-summaries/${event.slug}`);
    await page.waitForLoadState("networkidle");
    await page.getByRole("link", { name: /^Report a concern/ }).filter({ visible: true }).first().click();
    await page.waitForURL(/\/complaints\/new\?/);
    await page.getByText("This concern is about", { exact: false }).waitFor();
    assert.deepEqual(await page.locator('[name="eventId"] option').allInnerTexts(), ["Payment browser event"], "A concern about an expense stays with its event");
    designChecks += await checkPageDesign(page, "/complaints/new?expense-line");
    await page.locator('[name="subject"]').fill("Stage price");
    await page.locator('textarea[name="description"]').fill("This stage looks more expensive than last year.");
    await click("Submit complaint");
    await page.waitForURL(/\/complaints(\?|$)/);
    await page.getByText("Stage price").first().waitFor();
    const complaint = await prisma.complaint.findFirstOrThrow({ where: { eventId: event.id } });
    assert(complaint.expenseRecordId, "The concern must keep its link to the expense line");
    checks += 8;

    assert.deepEqual(errors, [], "Browser JavaScript errors were detected");
    console.log(`Direct payment browser verification passed (${checks} workflow and ${designChecks} design checks).`);
  } finally {
    await browser.close();
    await stopFixtureServer();
    await cleanupFixtures();
    await prisma.$disconnect();
  }
}

void main().catch((error: unknown) => {
  // Fixture data only; no real accounts can exist in this database.
  console.error(error instanceof Error ? error.message.slice(0, 1500) : "failed");
  console.error(JSON.stringify(fixtureFailureDiagnostics(error))); process.exitCode = 1;
});
