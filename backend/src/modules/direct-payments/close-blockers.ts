import { CashAdvanceState, CashLineState, ExpenseRecordState, Prisma, RequestState } from "@prisma/client";

import type { DbClient } from "../../types/database";
import { AppError } from "../../utils/app-error";
import { buildCloseBlockers, type CloseBlocker } from "./direct-payment-rules";

type ControlledEvent = { id: string; directPaymentRequired: boolean };

export async function getDirectPaymentCloseBlockers(event: ControlledEvent, db: DbClient): Promise<CloseBlocker[]> {
  if (!event.directPaymentRequired) return [];

  const [paymentsAwaitingConfirmation, openAdvances, requestsAwaitingDecision, approved] = await Promise.all([
    db.expenseRecord.count({ where: { eventId: event.id, state: ExpenseRecordState.RECORDED, paymentMethod: { not: null } } }),
    db.cashAdvance.count({ where: { eventId: event.id, state: { not: CashAdvanceState.SETTLED } } }),
    db.expenseRequest.count({ where: { eventId: event.id, state: { in: [RequestState.SUBMITTED, RequestState.PENDING_REVIEW] } } }),
    db.expenseRequest.findMany({
      where: { eventId: event.id, state: RequestState.APPROVED, closedOutAt: null },
      select: {
        amount: true,
        route: true,
        cashAdvance: { select: { state: true } },
        expenseRecords: { where: { state: ExpenseRecordState.SETTLED }, select: { amount: true } },
      },
    }),
  ]);

  const unresolved = approved.filter((request) => {
    if (request.route === "VENDOR") {
      const settled = request.expenseRecords.reduce((sum, record) => sum.plus(record.amount), new Prisma.Decimal(0));
      return !settled.eq(request.amount);
    }
    if (request.route === "CASH_ADVANCE") return request.cashAdvance?.state !== CashAdvanceState.SETTLED;
    return true;
  }).length;

  return buildCloseBlockers({
    PAYMENT_AWAITING_CONFIRMATION: paymentsAwaitingConfirmation,
    CASH_ADVANCE_OPEN: openAdvances,
    EXPENSE_REQUEST_AWAITING_DECISION: requestsAwaitingDecision,
    APPROVED_REQUEST_UNRESOLVED: unresolved,
  });
}

export async function assertNoDirectPaymentCloseBlockers(event: ControlledEvent, db: DbClient, action: string) {
  const blockers = await getDirectPaymentCloseBlockers(event, db);
  if (blockers.length > 0) {
    throw new AppError(409, `${action} is blocked until these are resolved: ${blockers.map((blocker) => `${blocker.code} (${blocker.count})`).join(", ")}.`);
  }
}

// Counts this event's live receipt lines that share merchant, amount and date with another live line in any event.
export async function countPossibleDuplicateReceipts(event: ControlledEvent, db: DbClient): Promise<number> {
  if (!event.directPaymentRequired) return 0;

  const live = { state: { not: CashLineState.REJECTED }, removedAt: null };
  const own = await db.cashAdvanceLine.findMany({
    where: { ...live, cashAdvance: { eventId: event.id } },
    select: { id: true, normalizedMerchantPhone: true, amount: true, receiptDate: true },
  });
  if (own.length === 0) return 0;

  const candidates = await db.cashAdvanceLine.findMany({
    where: { ...live, normalizedMerchantPhone: { in: [...new Set(own.map((line) => line.normalizedMerchantPhone))] } },
    select: { id: true, normalizedMerchantPhone: true, amount: true, receiptDate: true },
  });
  const key = (line: { normalizedMerchantPhone: string; amount: Prisma.Decimal; receiptDate: Date }) =>
    `${line.normalizedMerchantPhone}|${line.amount.toFixed(2)}|${line.receiptDate.toISOString().slice(0, 10)}`;
  const counts = new Map<string, number>();
  for (const line of candidates) counts.set(key(line), (counts.get(key(line)) ?? 0) + 1);

  return own.filter((line) => (counts.get(key(line)) ?? 0) > 1).length;
}

// Counts payments the approver confirmed against the statement that were voided afterwards, so the
// reversal stays visible in reconciliation even though the voided record no longer counts as spending.
export async function countVoidedConfirmedPayments(event: ControlledEvent, db: DbClient): Promise<number> {
  if (!event.directPaymentRequired) return 0;
  return db.expenseRecord.count({
    where: { eventId: event.id, state: ExpenseRecordState.VOIDED, paymentMethod: { not: null }, confirmedAt: { not: null } },
  });
}
