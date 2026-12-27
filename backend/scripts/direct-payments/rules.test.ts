import assert from "node:assert/strict";
import test from "node:test";
import {
  buildCloseBlockers,
  dhakaDate,
  fitsWithinLimit,
  isAdvanceBalanced,
  normalizePayoutAccount,
  normalizePhone,
  normalizeReference,
  pickReceiptSample,
  receiptSampleSize,
  requiresThreeQuotes,
} from "../../src/modules/direct-payments/direct-payment-rules";

test("references ignore case and spacing", () => assert.equal(normalizeReference(" trx 12 ab "), "TRX12AB"));
test("local and international phone numbers match", () => assert.equal(normalizePhone("+880 1711-000000"), normalizePhone("01711000000")));
test("dhaka date rolls over at local midnight", () => assert.equal(dhakaDate(new Date("2026-11-18T18:30:00.000Z")), "2026-11-19"));
test("sample size rounds up with a minimum of one", () => { assert.equal(receiptSampleSize(0), 0); assert.equal(receiptSampleSize(1), 1); assert.equal(receiptSampleSize(5), 1); assert.equal(receiptSampleSize(6), 2); });
test("sample picks distinct ids", () => { const s = pickReceiptSample(["a","b","c","d","e","f"]); assert.equal(s.length, 2); assert.equal(new Set(s).size, 2); });
test("three quotes start exactly at the threshold", () => { assert.equal(requiresThreeQuotes({ priorVendorCategoryTotal: "0", amount: "9999.99" }), false); assert.equal(requiresThreeQuotes({ priorVendorCategoryTotal: "0", amount: "10000.00" }), true); });
test("split purchases count toward the threshold", () => assert.equal(requiresThreeQuotes({ priorVendorCategoryTotal: "6000.00", amount: "4000.00" }), true));
test("limit allows an exact fit and refuses one paisa over", () => { assert.equal(fitsWithinLimit("100.00", ["60.00","40.00"]), true); assert.equal(fitsWithinLimit("100.00", ["60.00","40.01"]), false); });
test("advance must balance to the paisa", () => { assert.equal(isAdvanceBalanced({ issued: "500.00", acceptedTotal: "450.00", returned: "50.00" }), true); assert.equal(isAdvanceBalanced({ issued: "500.00", acceptedTotal: "450.00", returned: "49.99" }), false); });
test("close blockers list only what is outstanding", () => assert.deepEqual(buildCloseBlockers({ PAYMENT_AWAITING_CONFIRMATION: 2, CASH_ADVANCE_OPEN: 0, EXPENSE_REQUEST_AWAITING_DECISION: 0, APPROVED_REQUEST_UNRESOLVED: 1 }).map((b) => b.code), ["PAYMENT_AWAITING_CONFIRMATION", "APPROVED_REQUEST_UNRESOLVED"]));
test("payout accounts ignore spacing, hyphens and case", () => { assert.equal(normalizePayoutAccount("BANK_TRANSFER", " ab-12 34 "), "AB1234"); assert.equal(normalizePayoutAccount("BANK_TRANSFER", "0123-4567"), normalizePayoutAccount("BANK_TRANSFER", "01234567")); });
test("wallet accounts match local and +880 forms", () => { assert.equal(normalizePayoutAccount("BKASH", "+8801712345678"), "01712345678"); assert.equal(normalizePayoutAccount("NAGAD", "+880 1712-345678"), normalizePayoutAccount("NAGAD", "01712345678")); });
