import assert from "node:assert/strict";
import test from "node:test";

import type { PublicFinancialSummaryBreakdownLine } from "../src/types";
import { advanceBalance, blockerActionLabel, canReviewVendor, expenseLineDetails, needsLowestQuoteJustification, paymentMethodLabel, quotationsRequired, vendorStateLabel } from "../src/lib/direct-payments";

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
