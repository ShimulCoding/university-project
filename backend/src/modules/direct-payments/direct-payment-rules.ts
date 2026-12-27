import { randomInt as cryptoRandomInt } from "node:crypto";
import { Prisma } from "@prisma/client";
import { financePolicy } from "../../config/finance-policy";

export function normalizeReference(value: string): string {
  return value.replace(/\s+/g, "").toUpperCase();
}

export function normalizeName(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

export function normalizePhone(value: string): string {
  const digits = value.replace(/\D/g, "");
  return digits.length === 13 && digits.startsWith("88") ? digits.slice(2) : digits;
}

// One spelling per payout account: spaces, hyphens and case never make a second vendor.
// bKash and Nagad accounts are phone numbers, so their local and +880 forms are one account.
export function normalizePayoutAccount(method: "BANK_TRANSFER" | "BKASH" | "NAGAD", value: string): string {
  const compact = value.replace(/[\s-]/g, "").toUpperCase();
  return method === "BANK_TRANSFER" ? compact : normalizePhone(compact);
}

// Settlement takes one decision per receipt and accepts at most this many.
export const maxReceiptLinesPerAdvance = 500;

const dhakaFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Dhaka",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function dhakaDate(value: Date): string {
  return dhakaFormatter.format(value);
}

export function receiptSampleSize(lineCount: number): number {
  if (lineCount <= 0) return 0;
  return Math.max(1, Math.ceil((lineCount * financePolicy.receiptSamplePercent) / 100));
}

export function pickReceiptSample(
  ids: string[],
  randomInt: (max: number) => number = (max) => cryptoRandomInt(max),
): string[] {
  const pool = [...ids];
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    const tmp = pool[i] as string;
    pool[i] = pool[j] as string;
    pool[j] = tmp;
  }
  return pool.slice(0, receiptSampleSize(pool.length));
}

export function requiresThreeQuotes(input: {
  priorVendorCategoryTotal: Prisma.Decimal.Value;
  amount: Prisma.Decimal.Value;
}): boolean {
  return new Prisma.Decimal(input.priorVendorCategoryTotal)
    .plus(input.amount)
    .gte(financePolicy.threeQuoteThreshold);
}

export function fitsWithinLimit(limit: Prisma.Decimal.Value, amounts: Prisma.Decimal.Value[]): boolean {
  const total = amounts.reduce<Prisma.Decimal>((sum, a) => sum.plus(a), new Prisma.Decimal(0));
  return total.lte(limit);
}

export function isAdvanceBalanced(input: {
  issued: Prisma.Decimal.Value;
  acceptedTotal: Prisma.Decimal.Value;
  returned: Prisma.Decimal.Value;
}): boolean {
  return new Prisma.Decimal(input.acceptedTotal).plus(input.returned).eq(input.issued);
}

export type CloseBlockerCode =
  | "PAYMENT_AWAITING_CONFIRMATION"
  | "CASH_ADVANCE_OPEN"
  | "EXPENSE_REQUEST_AWAITING_DECISION"
  | "APPROVED_REQUEST_UNRESOLVED";

export type CloseBlocker = { code: CloseBlockerCode; count: number; message: string };

const closeBlockerMessages: Record<CloseBlockerCode, string> = {
  PAYMENT_AWAITING_CONFIRMATION: "Payments are awaiting vendor confirmation.",
  CASH_ADVANCE_OPEN: "Cash advances are still open.",
  EXPENSE_REQUEST_AWAITING_DECISION: "Expense requests are awaiting a decision.",
  APPROVED_REQUEST_UNRESOLVED: "Approved requests have not been resolved.",
};

export function buildCloseBlockers(counts: Record<CloseBlockerCode, number>): CloseBlocker[] {
  return (Object.keys(closeBlockerMessages) as CloseBlockerCode[])
    .filter((code) => counts[code] > 0)
    .map((code) => ({ code, count: counts[code], message: closeBlockerMessages[code] }));
}
