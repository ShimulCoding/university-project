import assert from "node:assert/strict";
import test from "node:test";

import { canReviewVendor, needsLowestQuoteJustification, paymentMethodLabel, quotationsRequired, vendorStateLabel } from "../src/lib/direct-payments";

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
});

test("a dearer choice than the lowest quotation needs a written reason", () => {
  const quote = (amount: string, selected: boolean) => ({ amount, selected });
  assert.equal(needsLowestQuoteJustification([quote("900.00", false), quote("950.10", true)]), true);
  assert.equal(needsLowestQuoteJustification([quote("900.00", true), quote("950.10", false)]), false);
  assert.equal(needsLowestQuoteJustification([quote("900.00", true), quote("900", false)]), false);
  assert.equal(needsLowestQuoteJustification([quote("900.00", false), quote("950.10", false)]), false);
  assert.equal(needsLowestQuoteJustification([]), false);
});
