import assert from "node:assert/strict";
import { chromium, type BrowserContext } from "playwright";
import { prisma } from "../src/config/prisma";
import { checkPageDesign } from "../../frontend/scripts/browser-design-checks";
import { readFile } from "node:fs/promises";
import path from "node:path";

type Fixture = {
  frontend: string;
  eventSlug: string;
  eventId: string;
  financeId: string;
  otherSlug: string;
  financeEmail: string;
  financeRecoveryCode: string;
  studentId: string;
  studentUserId: string;
  password: string;
  adminCookie: string;
  managerCookie: string;
  approverCookie: string;
};

export async function verifyBrowserWorkspaces(fixture: Fixture) {
  const browser = await chromium.launch({
    channel: process.env.VERIFY_BROWSER_CHANNEL || "msedge",
    headless: true,
  });
  let checks = 0;
  let designChecks = 0;
  const reviewed = new Set<string>();
  const errors: string[] = [];
  const context = await browser.newContext({ acceptDownloads: true });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  page.on("pageerror", (error) => errors.push(error.message));
  async function setSession(context: BrowserContext, cookie: string) {
    await context.clearCookies();
    await context.addCookies(
      cookie.split("; ").map((item) => {
        const index = item.indexOf("=");
        return {
          name: item.slice(0, index),
          value: item.slice(index + 1),
          url: fixture.frontend,
          httpOnly: true,
          sameSite: "Lax" as const,
        };
      }),
    );
  }
  async function bodyIncludes(text: string) {
    await page
      .getByText(text, { exact: false })
      .filter({ visible: true })
      .first()
      .waitFor({ state: "visible" });
    checks++;
  }
  async function reviewDesign(route: string) {
    if (process.env.VERIFY_DESIGN !== "1" || reviewed.has(route)) return;
    reviewed.add(route);
    // Use rendered content as readiness: Next's background link prefetches can
    // keep the network active after session recovery and responsive resizing.
    await page.waitForFunction(
      () =>
        document.readyState === "complete" &&
        document.title.trim().length > 0 &&
        document.querySelectorAll("main#main-content").length === 1,
    );
    const label = route
      .replaceAll(fixture.eventSlug, "assigned-event")
      .replaceAll(fixture.otherSlug, "other-event");
    designChecks += await checkPageDesign(
      page,
      label,
      process.env.VERIFY_DESIGN_SCREENSHOTS
        ? path.resolve(process.env.VERIFY_DESIGN_SCREENSHOTS)
        : undefined,
    );
    console.log(`Workspace design checked ${label}`);
  }
  async function visit(path: string, text: string) {
    const response = await page.goto(fixture.frontend + path);
    assert(response?.ok(), `Browser route failed: ${path}`);
    try {
      await bodyIncludes(text);
    } catch (error) {
      console.error(
        `Browser route ${path}: ${(await page.locator("body").innerText()).slice(0, 1400)}`,
      );
      throw error;
    }
    assert(
      !/Unable to load|Cannot reach the backend|Application error|Something went wrong|could not be loaded/.test(
        await page.locator("body").innerText(),
      ),
      `Browser route rendered an error: ${path}`,
    );
    await reviewDesign(path);
  }
  try {
    await visit(`/dashboard/events/${fixture.eventSlug}`, "Event Team Sign In");
    await page.locator('input[type="email"]').fill(fixture.financeEmail);
    await page.locator('input[type="password"]').fill(fixture.password);
    await page
      .getByRole("button", { name: "Open event workspace", exact: true })
      .click();
    await bodyIncludes("Verify your sign-in");
    await page.getByLabel("Authenticator or recovery code").fill(fixture.financeRecoveryCode);
    await page.getByRole("button", { name: "Verify sign-in", exact: true }).click();
    await bodyIncludes("Waiting for you");
    await reviewDesign(`/dashboard/events/${fixture.eventSlug}?signed-in`);
    for (const [button, prefix, column] of [["Registrations", "registrations", "Verified amount (BDT)"], ["Income and expenses", "accounts", "Counted in totals"]] as const) {
      const downloaded = page.waitForEvent("download");
      await page.getByRole("button", { name: button, exact: true }).click();
      const download = await downloaded;
      assert.equal(download.suggestedFilename(), `${prefix}-${fixture.eventSlug}.csv`);
      const text = await readFile(await download.path(), "utf8");
      assert(text.startsWith("\uFEFF") && text.includes(column) && text.trimEnd().split("\r\n").length > 1, `The ${button} file must hold a header and rows`);
      checks += 2;
    }
    await visit(
      `/dashboard/events/${fixture.otherSlug}/income-records`,
      "Not part of your role",
    );
    await visit(
      `/dashboard/events/${fixture.eventSlug}/income-records?new=1`,
      "Scope donation",
    );
    const label = `Browser audit ${fixture.eventSlug}`;
    const form = page
      .locator("form")
      .filter({
        has: page.locator('[name="sourceLabel"]'),
      });
    await form.locator('[name="amount"]').fill("2.00");
    await form.locator('[name="sourceLabel"]').fill(label);
    await form
      .locator('[name="referenceText"]')
      .fill("Isolated browser verification evidence");
    const retryKeys: string[] = [];
    await page.route("**/api/payments/income-records", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      retryKeys.push(route.request().headers()["idempotency-key"]!);
      const response = await route.fetch();
      assert.equal(response.status(), 201, "Income submission failed before response-loss simulation");
      if (retryKeys.length === 1) await route.abort("failed");
      else await route.fulfill({ response });
    });
    await form
      .getByRole("button", { name: "Create income record", exact: true })
      .click();
    await bodyIncludes("This submission is unconfirmed");
    assert(await form.locator('[name="amount"]').isDisabled(), "Uncertain financial details remained editable"); checks++;
    assert.equal(await prisma.incomeRecord.count({ where: { eventId: fixture.eventId, sourceLabel: label } }), 1, "Lost response did not commit exactly one record"); checks++;
    await form.getByRole("button", { name: "Retry same submission", exact: true }).click();
    await bodyIncludes("Income record created.");
    assert.equal(retryKeys.length, 2); assert.equal(retryKeys[0], retryKeys[1]); checks += 2;
    assert.equal(await prisma.incomeRecord.count({ where: { eventId: fixture.eventId, sourceLabel: label } }), 1, "Browser retry duplicated income"); checks++;
    await page.unroute("**/api/payments/income-records");
    await bodyIncludes(label);
    await prisma.incomeRecord.createMany({
      data: Array.from({ length: 25 }, (_, index) => ({
        eventId: fixture.eventId,
        recordedById: fixture.financeId,
        amount: "1.00",
        sourceType: "DONATION",
        sourceLabel: `Browser pagination ${index}`,
      })),
    });
    await page.reload();
    await page.getByRole("link", { name: "Next", exact: true }).click();
    await page.waitForURL(/page=2/);
    await bodyIncludes("Scope donation");

    // An expired access cookie must recover from the refresh cookie in the browser.
    const cookies = await context.cookies();
    await context.clearCookies();
    await context.addCookies(
      cookies.filter((cookie) => cookie.name.includes("refresh")),
    );
    await visit(
      `/dashboard/events/${fixture.eventSlug}/income-records?page=2`,
      label,
    );
    await visit(
      `/dashboard/events/${fixture.eventSlug}/payments`,
      "Scope participant",
    );

    await visit(`/dashboard/events/${fixture.eventSlug}/expense-records?new=1`, "Create expense record");
    const expenseForm = page.locator("form").filter({ has: page.locator('[name="description"]') });
    const expenseDescription = `Browser replay expense ${fixture.eventSlug}`;
    await expenseForm.locator('[name="amount"]').fill("2.00");
    await expenseForm.locator('[name="category"]').fill("Operations");
    await expenseForm.locator('[name="description"]').fill(expenseDescription);
    await expenseForm.locator('[name="supportingDocument"]').setInputFiles({ name: "browser-expense.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%%EOF\n") });
    const expenseKeys: string[] = [];
    await page.route("**/api/requests/expense-records", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      expenseKeys.push(route.request().headers()["idempotency-key"]!);
      const response = await route.fetch();
      assert.equal(response.status(), 201, "Expense submission failed before response-loss simulation");
      if (expenseKeys.length === 1) await route.abort("failed");
      else await route.fulfill({ response });
    });
    await expenseForm.getByRole("button", { name: "Create expense record", exact: true }).click();
    await bodyIncludes("This submission is unconfirmed");
    assert(await expenseForm.locator('[name="description"]').isDisabled()); checks++;
    await expenseForm.getByRole("button", { name: "Retry same submission", exact: true }).click();
    await bodyIncludes("Expense record created.");
    assert.equal(expenseKeys.length, 2); assert.equal(expenseKeys[0], expenseKeys[1]); checks += 2;
    assert.equal(await prisma.expenseRecord.count({ where: { eventId: fixture.eventId, description: expenseDescription } }), 1, "Browser retry duplicated standalone expense"); checks++;
    const newExpense = await prisma.expenseRecord.findFirstOrThrow({ where: { eventId: fixture.eventId, description: expenseDescription }, include: { documents: true } });
    assert.equal(newExpense.documents.length, 1, "Browser retry duplicated supporting evidence"); checks++;
    await page.unroute("**/api/requests/expense-records");

    await setSession(context, fixture.managerCookie);
    await visit("/dashboard/my-events", "My events");
    for (const [path, text] of [
      ["", "Waiting for you"],
      ["/budgets", "Scope budget"],
      ["/funding-requests", "Funding requests"],
      ["/expense-requests", "Scope expense request"],
      ["/expense-records", "Scope expense"],
      ["/reconciliation", "Final accounts"],
      ["/publications", "Always private"],
    ]) {
      await visit(`/dashboard/events/${fixture.eventSlug}${path}`, text!);
    }
    // The list of students, with somebody who can be taken off it.
    const removable = await prisma.registration.create({
      data: { eventId: fixture.eventId, participantName: "Scope removable student", studentId: "REMOVE-1", email: "removable@example.com", registrationCode: `REMOVE-${fixture.eventSlug}` },
    });
    await visit(`/dashboard/events/${fixture.eventSlug}/registrations`, "Scope removable student");
    const removableRow = page.locator("tr", { hasText: "Scope removable student" });
    await removableRow.locator("summary").click();
    await page.getByLabel("Reason for the student").fill("Registered twice by mistake");
    await page.getByRole("button", { name: "Remove registration", exact: true }).click();
    await removableRow.waitFor({ state: "detached" });
    assert.equal((await prisma.registration.findUniqueOrThrow({ where: { id: removable.id } })).cancelReason, "Registered twice by mistake"); checks++;

    await setSession(context, fixture.approverCookie);
    await visit(
      `/dashboard/events/${fixture.eventSlug}/approvals`,
      "Waiting for a decision",
    );
    await visit(
      `/dashboard/events/${fixture.eventSlug}/complaints`,
      "Scope complaint",
    );

    await setSession(context, fixture.adminCookie);
    for (const [path, text] of [
      ["", "System administration"],
      ["/events", "Events"],
      ["/users", "Platform accounts"],
      ["/audit", "Audit"],
      ["/complaints", "Scope platform complaint"],
    ]) {
      await visit(`/dashboard${path}`, text!);
    }
    for (const path of [
      "new-event",
      "my-events",
    ]) {
      await visit(`/dashboard/${path}`, "System");
    }
    await visit(
      `/dashboard/users?userId=${fixture.studentUserId}`,
      "Platform accounts",
    );
    const profileForm = page
      .locator("form")
      .filter({
        has: page.getByRole("button", {
          name: "Save account profile",
          exact: true,
        }),
      });
    assert.equal(
      await profileForm.locator('[name="studentId"]').inputValue(),
      fixture.studentId,
    );
    await profileForm
      .locator('[name="fullName"]')
      .fill("Scope browser profile repaired");
    await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().includes(`/users/${fixture.studentUserId}/profile`) &&
          response.ok(),
      ),
      profileForm
        .getByRole("button", { name: "Save account profile", exact: true })
        .click(),
    ]);
    await bodyIncludes("Scope browser profile repaired");
    const anotherAccount = page
      .locator('a[href*="userId="]')
      .filter({ hasNotText: "Scope browser profile repaired" })
      .first();
    const otherName = (
      await anotherAccount.locator(".font-semibold").first().innerText()
    ).trim();
    await anotherAccount.click();
    await page.waitForURL(
      (url) => url.searchParams.get("userId") !== fixture.studentUserId,
    );
    await page.waitForFunction(
      (name) =>
        document.querySelector<HTMLInputElement>('input[name="fullName"]')
          ?.value === name,
      otherName,
    );
    assert.equal(
      await profileForm.locator('[name="fullName"]').inputValue(),
      otherName,
      "Selecting another account retained the previous profile fields",
    );
    checks++;

    // Find one account among many, then import and stop using a student list.
    await page.getByLabel("Find an account").fill(fixture.studentId);
    await page.getByRole("button", { name: "Apply filters" }).click();
    await page.waitForURL((url) => url.searchParams.get("search") === fixture.studentId);
    await bodyIncludes("1 account, page 1 of 1");
    const list = page.locator("#student-list");
    await list.getByText("No list is in use.", { exact: false }).waitFor();
    await list.getByLabel("Or paste the list").fill("not a student");
    await list.getByRole("button", { name: "Import student list" }).click();
    await list.getByRole("alert").getByText("Nothing was imported", { exact: false }).waitFor();
    await list.getByLabel("List file").setInputFiles({
      name: "students.csv", mimeType: "text/csv", buffer: Buffer.from("Student ID,Email\r\n231-115-001,listed@example.com\r\n"),
    });
    await page.waitForFunction(() => document.querySelector<HTMLTextAreaElement>("#student-list textarea")?.value.includes("231-115-001"));
    await list.getByRole("button", { name: "Import student list" }).click();
    await list.getByText("Sign-up is checked against 1 student.", { exact: false }).waitFor();
    await reviewDesign("/dashboard/users#student-list");
    await list.getByRole("button", { name: "Stop using the list" }).click();
    await list.getByRole("button", { name: "Yes, open sign-up to every Student ID" }).click();
    await list.getByText("No list is in use.", { exact: false }).waitFor();
    checks += 5;
    await context.clearCookies();
    await visit("/", "Financial");
    await visit("/events", "Public events");
    await visit(`/events/${fixture.eventSlug}`, "Scope verification");
    await visit(`/events/${fixture.eventSlug}/register`, "Sign in");
    await visit("/complaints", "Sign in");
    await visit("/complaints/new", "Sign in");
    await visit("/financial-summaries", "Financial summaries");
    const publication = await prisma.publicSummarySnapshot.findFirst({
      where: { status: "PUBLISHED" },
      include: { event: true },
    });
    if (publication) {
      await visit(
        `/financial-summaries/${publication.event.slug}`,
        "Download PDF",
      );
      const downloaded = page.waitForEvent("download");
      await page
        .getByRole("button", { name: "Download PDF", exact: true })
        .click();
      const download = await downloaded;
      assert.equal(
        await download.failure(),
        null,
        "Browser PDF download failed",
      );
      checks++;
    }
    await visit("/reset-password", "Invalid reset link");

    await visit(`/events/${fixture.eventSlug}/register`, "Sign in");
    await page
      .getByRole("button", { name: /^Sign in/ })
      .first()
      .click();
    await page.getByLabel(/Student ID/).fill(fixture.studentId);
    await page.locator('input[type="password"]').fill(fixture.password);
    await page
      .locator("form")
      .getByRole("button", { name: "Sign in", exact: true })
      .click();
    await bodyIncludes("Create your registration");
    await reviewDesign(
      `/events/${fixture.eventSlug}/register?student-signed-in`,
    );
    assert.equal(
      await page.getByLabel(/Student ID/).inputValue(),
      fixture.studentId,
      "Registration did not use the account's Student ID",
    );
    const register = async () => {
      await page
        .locator("form")
        .getByRole("button", { name: "Register for this event", exact: true })
        .click();
      await page.waitForURL(/\/registrations\/[^/]+$/);
      await page.getByRole("heading", { level: 1, name: / registration$/i }).waitFor({ state: "visible" });
    };
    await register();
    // Change one's mind, cancel, then register again.
    const cancelledUrl = page.url();
    await page.getByRole("button", { name: "Cancel registration", exact: true }).click();
    await page.getByRole("button", { name: "Keep it", exact: true }).click();
    await page.getByRole("button", { name: "Cancel registration", exact: true }).click();
    await reviewDesign(new URL(cancelledUrl).pathname + "?confirming-cancel");
    await page.getByRole("button", { name: "Yes, cancel my registration", exact: true }).click();
    await page.waitForURL(`${fixture.frontend}/events/${fixture.eventSlug}`);
    // The page streams behind a loading screen, so its own status is 200; check what the student sees.
    await page.goto(cancelledUrl);
    await page.getByRole("heading", { name: "This page could not be found" }).waitFor({ state: "visible" });
    await visit(`/events/${fixture.eventSlug}/register`, "Create your registration");
    await register();
    assert.notEqual(page.url(), cancelledUrl, "Registering again must open a new registration");
    checks += 3;
    const registrationUrl = page.url();
    await reviewDesign(new URL(registrationUrl).pathname);
    await visit(
      new URL(registrationUrl).pathname + "/payment-proof",
      "Submit payment proof",
    );
    await page.locator('[name="externalChannel"]').selectOption("Cash");
    await page.locator('[name="amount"]').fill("2.00");
    await page
      .locator('[name="referenceText"]')
      .fill("Browser owner verification fixture");
    await page
      .locator('[name="proofFile"]')
      .setInputFiles({
        name: "browser-proof.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.from("%PDF-1.4\n%%EOF\n"),
      });
    await page
      .getByRole("button", { name: "Submit for verification", exact: true })
      .click();
    await page.waitForURL(registrationUrl);
    await bodyIncludes("browser-proof.pdf");
    assert.equal(await page.getByRole("button", { name: "Cancel registration", exact: true }).count(), 0, "A paid registration must not offer cancelling");
    checks++;
    await reviewDesign(new URL(registrationUrl).pathname + "?proof-submitted");
    await visit("/complaints/new", "Submit a complaint");
    await reviewDesign("/complaints/new?student-signed-in");
    const complaintSubject = `Browser complaint ${fixture.eventSlug}`;
    await page.locator('[name="eventId"]').selectOption(fixture.eventId);
    await page.locator('[name="subject"]').fill(complaintSubject.slice(0, 140));
    await page
      .locator('textarea[name="description"]')
      .fill(
        "Isolated student complaint submitted during the browser regression audit.",
      );
    await page
      .getByRole("button", { name: "Submit complaint", exact: true })
      .click();
    await page.waitForURL(/\/complaints\/[^/?]+\?submitted=1$/);
    await bodyIncludes("Complaint received: CMP-");
    await reviewDesign("/complaints/submitted");
    // The student and a reviewer write to each other.
    const complaintPath = new URL(page.url()).pathname;
    const studentCookies = await context.cookies();
    await setSession(context, fixture.approverCookie);
    await visit(`/dashboard/events/${fixture.eventSlug}/complaints?complaintId=${complaintPath.split("/").at(-1)}`, complaintSubject.slice(0, 140));
    await page.getByLabel("Message to the student").fill("Browser reviewer answer");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await bodyIncludes("Your message was sent.");
    await page.getByText("Pass it to somebody else").click();
    await reviewDesign("/dashboard/events/complaints?answered");
    await context.clearCookies();
    await context.addCookies(studentCookies);
    await visit(complaintPath, "Browser reviewer answer");
    await page.getByLabel("Your message").fill("Browser student reply");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await bodyIncludes("Browser student reply");
    checks += 3;
    await visit("/complaints", complaintSubject.slice(0, 140));
    await page
      .getByRole("button", { name: "Sign out", exact: true })
      .first()
      .click();
    await bodyIncludes("Sign in");
    assert.deepEqual(errors, [], "Browser JavaScript errors were detected");
    console.log(
      `Browser workspace verification passed (${checks} checks, actual UI login, income creation, and session recovery).`,
    );
    if (designChecks)
      console.log(
        `Workspace design verification passed (${designChecks} checks across ${reviewed.size} route states).`,
      );
    return checks + designChecks;
  } finally {
    await browser.close();
  }
}
