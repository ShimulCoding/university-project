import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import type { PublicFinancialSummaryBreakdownLine } from "../src/types";
import {
  advanceBalance,
  blockerActionLabel,
  canReviewVendor,
  closeOutCandidates,
  complaintExpenseLineFacts,
  expenseLineDetails,
  isPaymentAwaitingConfirmation,
  needsLowestQuoteJustification,
  paymentMethodLabel,
  quotationsRequired,
  vendorContactLine,
  vendorStateLabel,
} from "../src/lib/direct-payments";
import { eventDashboardNavigation } from "../src/lib/navigation";

test("three quotations start at the threshold", () => {
  assert.equal(quotationsRequired("9999.99", "0.00"), 1);
  assert.equal(quotationsRequired("10000.00", "0.00"), 3);
});

test("earlier purchases count", () => assert.equal(quotationsRequired("4000.00", "6000.00"), 3));

test("money is compared exactly, not as floating point", () => {
  assert.equal(quotationsRequired("0.10", "9999.90"), 3);
  assert.equal(quotationsRequired("0.10", "9999.89"), 1);
  assert.equal(quotationsRequired("5000", "4999.99"), 1);
});

test("finance checks and the approver decides", () => {
  assert.equal(canReviewVendor(["FINANCIAL_CONTROLLER"], "PROPOSED"), "check");
  assert.equal(canReviewVendor(["ORGANIZATIONAL_APPROVER"], "FINANCE_CHECKED"), "decide");
  assert.equal(canReviewVendor(["EVENT_MANAGEMENT_USER"], "PROPOSED"), null);
});

test("a role cannot act out of turn", () => {
  assert.equal(canReviewVendor(["FINANCIAL_CONTROLLER"], "FINANCE_CHECKED"), null);
  assert.equal(canReviewVendor(["ORGANIZATIONAL_APPROVER"], "PROPOSED"), null);
  assert.equal(canReviewVendor(["FINANCIAL_CONTROLLER"], "APPROVED"), null);
  assert.equal(canReviewVendor(["ORGANIZATIONAL_APPROVER"], "REJECTED"), null);
});

test("labels use plain words", () => {
  assert.equal(vendorStateLabel("PROPOSED"), "Waiting for finance check");
  assert.equal(vendorStateLabel("FINANCE_CHECKED"), "Waiting for approver");
  assert.equal(vendorStateLabel("APPROVED"), "Approved");
  assert.equal(vendorStateLabel("REJECTED"), "Rejected");
  assert.equal(paymentMethodLabel("BANK_TRANSFER"), "Bank transfer");
  assert.equal(paymentMethodLabel("BKASH"), "bKash");
  assert.equal(paymentMethodLabel("NAGAD"), "Nagad");
  assert.equal(paymentMethodLabel("CASH_ADVANCE"), "Cash advance");
});

test("a dearer choice than the lowest quotation needs a written reason", () => {
  const quote = (amount: string, selected: boolean) => ({ amount, selected });
  assert.equal(needsLowestQuoteJustification([quote("900.00", false), quote("950.10", true)]), true);
  assert.equal(needsLowestQuoteJustification([quote("900.00", true), quote("950.10", false)]), false);
  assert.equal(needsLowestQuoteJustification([quote("900.00", true), quote("900", false)]), false);
  assert.equal(needsLowestQuoteJustification([quote("900.00", false), quote("950.10", false)]), false);
  assert.equal(needsLowestQuoteJustification([]), false);
});

test("the balance shows what is left to explain", () => {
  assert.deepEqual(advanceBalance("500.00", ["300.00", "100.00"], "50.00"), { remaining: "50.00", balanced: false });
});

test("an exact balance can be settled", () => {
  assert.equal(advanceBalance("500.00", ["450.00"], "50.00").balanced, true);
  assert.equal(advanceBalance("500", [], "0").remaining, "500.00");
});

test("the balance never uses floating point", () => {
  assert.deepEqual(advanceBalance("0.30", ["0.10", "0.20"], "0.00"), { remaining: "0.00", balanced: true });
  assert.equal(advanceBalance("100.00", ["99.99"], "0.00").remaining, "0.01");
});

test("an overspent advance shows a negative balance and cannot settle", () => {
  assert.deepEqual(advanceBalance("100.00", ["120.00"], "0.00"), { remaining: "-20.00", balanced: false });
});

test("each close blocker names the next action", () => {
  assert.equal(blockerActionLabel("PAYMENT_AWAITING_CONFIRMATION"), "Confirm or reject the waiting payments");
  assert.equal(blockerActionLabel("CASH_ADVANCE_OPEN"), "Settle every open cash advance");
  assert.equal(blockerActionLabel("EXPENSE_REQUEST_AWAITING_DECISION"), "Decide the expense requests still waiting");
  assert.equal(blockerActionLabel("APPROVED_REQUEST_UNRESOLVED"), "Pay or close out each approved request");
  assert.equal(blockerActionLabel("SOMETHING_NEW"), "Resolve this before finalizing");
});

const olderLine: PublicFinancialSummaryBreakdownLine = { key: "expense-1", label: "Tea", segment: "Food", amount: "10.00", recordCount: 1 };
const itemizedLine: PublicFinancialSummaryBreakdownLine = { ...olderLine, expenseRecordId: "c1", vendorName: "Rahim Traders", paymentType: "BKASH", paidOn: "2026-11-19" };

test("an older summary line has no extra details", () => {
  assert.deepEqual(expenseLineDetails(olderLine, "e1"), { vendor: null, paymentType: null, paidOn: null, concernHref: null });
});

test("an itemized line links to a concern about it", () => {
  const details = expenseLineDetails(itemizedLine, "e1");
  assert.match(details.concernHref!, /expenseRecordId=c1/);
  assert.equal(details.concernHref, "/complaints/new?eventId=e1&expenseRecordId=c1");
  assert.equal(details.vendor, "Rahim Traders");
  assert.equal(details.paymentType, "bKash");
  assert.equal(details.paidOn, "2026-11-19");
});

test("cash reads as Cash and ids are encoded in the link", () => {
  const details = expenseLineDetails({ ...itemizedLine, expenseRecordId: "a b&c", paymentType: "CASH" }, "e/1");
  assert.equal(details.paymentType, "Cash");
  assert.equal(details.concernHref, "/complaints/new?eventId=e%2F1&expenseRecordId=a%20b%26c");
});

test("only a transfer recorded by finance waits for the approver", () => {
  assert.equal(isPaymentAwaitingConfirmation({ state: "RECORDED", paymentMethod: "BKASH" }), true);
  assert.equal(isPaymentAwaitingConfirmation({ state: "RECORDED", paymentMethod: "BANK_TRANSFER" }), true);
  assert.equal(isPaymentAwaitingConfirmation({ state: "SETTLED", paymentMethod: "NAGAD" }), false);
  assert.equal(isPaymentAwaitingConfirmation({ state: "RECORDED", paymentMethod: "CASH_ADVANCE" }), false);
  assert.equal(isPaymentAwaitingConfirmation({ state: "RECORDED", paymentMethod: null }), false, "a manual record on an uncontrolled event");
});

// A server component that calls a plain function exported by a "use client" module throws at render time,
// so server pages may take only components (capitalised names) and types from client modules.
test("server pages call no plain function from a client module", () => {
  const src = path.join(__dirname, "../src");
  const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? files(full) : /\.(tsx|ts)$/.test(name) ? [full] : [];
  });
  const isClient = (file: string) => /^\s*["']use client["']/.test(readFileSync(file, "utf8"));
  const resolve = (specifier: string) => {
    const base = path.join(src, specifier.slice(2));
    return [`${base}.tsx`, `${base}.ts`, path.join(base, "index.tsx"), path.join(base, "index.ts")].find((candidate) => {
      try { return statSync(candidate).isFile(); } catch { return false; }
    });
  };
  const violations: string[] = [];
  for (const file of files(path.join(src, "app")).filter((f) => !isClient(f))) {
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(/import\s+(type\s+)?\{([^}]*)\}\s+from\s+"(@\/[^"]+)"/g)) {
      const target = match[1] ? undefined : resolve(match[3]!);
      if (!target || !isClient(target)) continue;
      const names = match[2]!.split(",").map((name) => name.trim()).filter((name) => name && !name.startsWith("type "));
      for (const name of names.map((entry) => entry.split(/\s+as\s+/)[0]!)) {
        if (/^[a-z]/.test(name)) violations.push(`${path.relative(src, file)} imports ${name} from ${match[3]}`);
      }
    }
  }
  assert.deepEqual(violations, []);
});

type Candidate = Parameters<typeof closeOutCandidates>[0][number];
const approved = (id: string, overrides: Partial<Candidate> = {}): Candidate => ({
  id, state: "APPROVED", route: "VENDOR", amount: "1000", closedOutAt: null, cashAdvance: null, expenseRecords: [], ...overrides,
});

test("close-out offers only requests that can still be closed out", () => {
  const requests = [
    approved("unpaid"),
    approved("part-paid", { expenseRecords: [{ state: "SETTLED", amount: "400" }, { state: "VOIDED", amount: "600.00" }] }),
    approved("fully-paid", { expenseRecords: [{ state: "SETTLED", amount: "600.00" }, { state: "SETTLED", amount: "400" }] }),
    approved("awaiting-confirmation", { expenseRecords: [{ state: "RECORDED", amount: "100.00" }] }),
    approved("closed-out", { closedOutAt: "2026-11-19T00:00:00.000Z" }),
    approved("not-approved", { state: "SUBMITTED" }),
    approved("no-route", { route: null }),
    approved("cash-unfunded", { route: "CASH_ADVANCE" }),
    approved("cash-funded", { route: "CASH_ADVANCE", cashAdvance: { state: "ISSUED" } }),
    approved("cash-settled", { route: "CASH_ADVANCE", cashAdvance: { state: "SETTLED" } }),
  ];
  assert.deepEqual(closeOutCandidates(requests).map((request) => request.id), ["unpaid", "part-paid", "cash-unfunded"]);
});

test("organizers see the vendor's payout method only", () => {
  assert.equal(vendorContactLine({ payoutMethod: "BKASH", contactPhone: null }), "bKash");
  assert.equal(vendorContactLine({ payoutMethod: "BANK_TRANSFER", contactPhone: "01712345678" }), "Bank transfer · 01712345678");
});

test("a concern shows the line it is about", () => {
  assert.deepEqual(
    complaintExpenseLineFacts({ description: "Stage hire", category: "Stage", amount: "1000.00", vendorName: "Acme", paidOn: "2026-03-05" }),
    [
      { label: "Expense", value: "Stage hire" },
      { label: "Category", value: "Stage" },
      { label: "Amount", value: "৳ 1,000.00" },
      { label: "Paid to", value: "Acme" },
      { label: "Paid on", value: "2026-03-05" },
    ],
  );
  const facts = complaintExpenseLineFacts({ description: "Tea", category: "Food", amount: "10.00", vendorName: null, paidOn: null });
  assert.deepEqual(facts.map((fact) => fact.label), ["Expense", "Category", "Amount"], "missing details are left out, not shown blank");
});

test("vendors appear only on events that use direct vendor payment", () => {
  const vendors = eventDashboardNavigation.find((item) => item.href === "/vendors");
  assert.equal(vendors?.controlledOnly, true);
});
