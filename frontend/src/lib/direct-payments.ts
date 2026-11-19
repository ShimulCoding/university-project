import { sumExactMoney } from "./format";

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
