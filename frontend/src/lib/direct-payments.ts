import { formatMoney, sumExactMoney } from "./format";
import type { ComplaintExpenseLine, ExpenseRecord, ExpenseRequestRecord, PublicFinancialSummaryBreakdownLine } from "../types";

const vendorStateLabels: Record<string, string> = {
  PROPOSED: "Waiting for finance check",
  FINANCE_CHECKED: "Waiting for approver",
  APPROVED: "Approved",
  REJECTED: "Rejected",
};

const paymentMethodLabels: Record<string, string> = {
  BANK_TRANSFER: "Bank transfer",
  BKASH: "bKash",
  NAGAD: "Nagad",
  CASH_ADVANCE: "Cash advance",
  CASH: "Cash",
};

export function vendorStateLabel(state: string) {
  return vendorStateLabels[state] ?? state;
}

export function paymentMethodLabel(method: string) {
  return paymentMethodLabels[method] ?? method;
}

// Three quotations are needed once the vendor and category running total reaches BDT 10,000.
const THREE_QUOTATION_THRESHOLD = "10000.00";

export function quotationsRequired(amount: string, priorTotal: string): 1 | 3 {
  // A negative remainder means the running total is still under the threshold.
  const remainder = sumExactMoney([amount, priorTotal, `-${THREE_QUOTATION_THRESHOLD}`]);
  return remainder.startsWith("-") ? 1 : 3;
}

// The Finance Controller checks a proposed vendor, then the Organizational Approver decides.
export function canReviewVendor(roles: readonly string[], state: string): "check" | "decide" | null {
  if (state === "PROPOSED" && roles.includes("FINANCIAL_CONTROLLER")) return "check";
  if (state === "FINANCE_CHECKED" && roles.includes("ORGANIZATIONAL_APPROVER")) return "decide";
  return null;
}

function isGreater(left: string, right: string) {
  const difference = sumExactMoney([left, `-${right}`]);
  return !difference.startsWith("-") && difference !== "0.00";
}

// True when the selected quotation costs more than another one, so the organizer must explain the choice.
export function needsLowestQuoteJustification(quotations: readonly { amount: string; selected: boolean }[]): boolean {
  const chosen = quotations.find((quotation) => quotation.selected);
  return chosen ? quotations.some((other) => isGreater(chosen.amount, other.amount)) : false;
}

// What is left to explain on a cash advance: issued, less accepted receipts, less cash handed back.
export function advanceBalance(issued: string, accepted: readonly string[], returned: string): { remaining: string; balanced: boolean } {
  const remaining = sumExactMoney([issued, `-${sumExactMoney(accepted)}`, `-${returned}`]);
  return { remaining, balanced: remaining === "0.00" };
}

const blockerActions: Record<string, string> = {
  PAYMENT_AWAITING_CONFIRMATION: "Confirm or reject the waiting payments",
  CASH_ADVANCE_OPEN: "Settle every open cash advance",
  EXPENSE_REQUEST_AWAITING_DECISION: "Decide the expense requests still waiting",
  APPROVED_REQUEST_UNRESOLVED: "Pay or close out each approved request",
};

export function blockerActionLabel(code: string): string {
  return blockerActions[code] ?? "Resolve this before finalizing";
}

// What a published expense line adds on the public page. Older summaries carry none of it.
export function expenseLineDetails(line: PublicFinancialSummaryBreakdownLine, eventId: string) {
  return {
    vendor: line.vendorName ?? null,
    paymentType: line.paymentType ? paymentMethodLabel(line.paymentType) : null,
    paidOn: line.paidOn ?? null,
    concernHref: line.expenseRecordId
      ? `/complaints/new?eventId=${encodeURIComponent(eventId)}&expenseRecordId=${encodeURIComponent(line.expenseRecordId)}`
      : null,
  };
}

// Plain helpers live here, not in a "use client" module, because server pages call them while rendering.

// Cash advance receipts are settled by the advance itself, so only a transfer paid by finance waits for confirmation.
export function isPaymentAwaitingConfirmation(record: Pick<ExpenseRecord, "state" | "paymentMethod">) {
  return record.state === "RECORDED" && record.paymentMethod !== null && record.paymentMethod !== "CASH_ADVANCE";
}

type CloseOutCandidate = Pick<ExpenseRequestRecord, "id" | "state" | "route" | "amount" | "closedOutAt" | "cashAdvance"> & {
  expenseRecords: ReadonlyArray<Pick<ExpenseRequestRecord["expenseRecords"][number], "state" | "amount">>;
};

// The approved requests the backend will still close out: no payment waiting for the approver, and either a
// vendor request not yet paid in full or a cash request whose advance was never issued.
export function closeOutCandidates<T extends CloseOutCandidate>(requests: readonly T[]): T[] {
  return requests.filter((request) => {
    if (request.state !== "APPROVED" || request.closedOutAt) return false;
    if (request.expenseRecords.some((record) => record.state === "RECORDED")) return false;
    if (request.route === "CASH_ADVANCE") return request.cashAdvance === null;
    if (request.route !== "VENDOR") return false;
    const settled = sumExactMoney(request.expenseRecords.filter((record) => record.state === "SETTLED").map((record) => record.amount));
    return sumExactMoney([request.amount, `-${settled}`]) !== "0.00";
  });
}

// The backend sends the contact phone only to the Finance Controller and Approver, as it often is the wallet number.
export function vendorContactLine(vendor: { payoutMethod: string; contactPhone: string | null }) {
  const method = paymentMethodLabel(vendor.payoutMethod);
  return vendor.contactPhone ? `${method} · ${vendor.contactPhone}` : method;
}

// What a complaint shows about the published expense line it concerns. Details an older line lacks are left out.
export function complaintExpenseLineFacts(line: ComplaintExpenseLine): Array<{ label: string; value: string }> {
  return [
    { label: "Expense", value: line.description },
    { label: "Category", value: line.category },
    { label: "Amount", value: formatMoney(line.amount) },
    ...(line.vendorName ? [{ label: "Paid to", value: line.vendorName }] : []),
    ...(line.paidOn ? [{ label: "Paid on", value: line.paidOn }] : []),
  ];
}
