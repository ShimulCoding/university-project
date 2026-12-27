import type { ApprovalQueueItem } from "@/types";

/** The kinds of things an Approver decides about. */
export const approvalKinds: Record<ApprovalQueueItem["entityType"], { label: string; approved: string }> = {
  BUDGET: { label: "Budget", approved: "Approved. This is the event's budget now." },
  BUDGET_REQUEST: { label: "Funding request", approved: "Approved. The event team can see it now." },
  EXPENSE_REQUEST: { label: "Expense request", approved: "Approved. The Finance Controller can write down the expense now." },
};
