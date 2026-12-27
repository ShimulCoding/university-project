import type { ReconciliationWarning } from "@/types";

const texts: Record<string, { href: string; text: (count: number) => string }> = {
  VERIFIED_PAYMENT_PROOF_MISSING_AMOUNT: { href: "/payments", text: (n) => `${n === 1 ? "1 accepted student payment has" : `${n} accepted student payments have`} no amount, so it is not counted` },
  VERIFIED_REGISTRATION_WITHOUT_VERIFIED_PROOF: { href: "/payments", text: (n) => `${n === 1 ? "1 student is" : `${n} students are`} marked as paid without an accepted payment` },
  MANUAL_INCOME_NOT_VERIFIED: { href: "/income-records", text: (n) => `${n === 1 ? "1 income entry is" : `${n} income entries are`} not confirmed, so it is not counted` },
  EXPENSE_RECORD_NOT_SETTLED: { href: "/expense-records", text: (n) => `${n === 1 ? "1 expense is" : `${n} expenses are`} not marked as paid, so it is not counted` },
  APPROVED_EXPENSE_REQUEST_WITHOUT_SETTLEMENT: { href: "/expense-requests", text: (n) => `${n === 1 ? "1 approved expense request has" : `${n} approved expense requests have`} no paid expense` },
};

/** What was left out of the totals, and the page where it can be put right. */
export const describeWarning = (warning: ReconciliationWarning) => {
  const known = texts[warning.code];
  return known ? { href: known.href, text: known.text(warning.count ?? 1) } : { href: null, text: warning.message };
};
