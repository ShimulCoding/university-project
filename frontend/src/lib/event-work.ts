import type { EventTaskCode, EventWork } from "@/types";

const count = (one: string, many: string) => (n: number) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

/** What each task says and where it is done. */
export const eventTasks: Record<EventTaskCode, { href: string; text: (count: number) => string }> = {
  PAYMENTS_TO_CHECK: { href: "/payments", text: count("student payment to check", "student payments to check") },
  DECISIONS_TO_MAKE: { href: "/approvals", text: count("request waits for your decision", "requests wait for your decision") },
  COMPLAINTS_TO_ANSWER: { href: "/complaints", text: count("complaint to answer", "complaints to answer") },
  BUDGET_TO_MAKE: { href: "/budgets", text: () => "Plan the budget of this event" },
  BUDGET_TO_SEND: { href: "/budgets", text: () => "The budget is still a draft: send it to the Approver" },
  BUDGET_TO_CORRECT: { href: "/budgets", text: () => "The Approver sent the budget back: correct it" },
  FUNDING_REQUESTS_TO_CORRECT: { href: "/funding-requests", text: count("funding request came back: correct it", "funding requests came back: correct them") },
  EXPENSE_REQUESTS_TO_CORRECT: { href: "/expense-requests", text: count("expense request came back: correct it", "expense requests came back: correct them") },
  INCOME_TO_CONFIRM: { href: "/income-records", text: count("income entry to confirm", "income entries to confirm") },
  EXPENSES_TO_RECORD: { href: "/expense-records", text: count("approved expense to write down", "approved expenses to write down") },
  EXPENSES_TO_SETTLE: { href: "/expense-records", text: count("expense to mark as paid", "expenses to mark as paid") },
  REPORT_TO_MAKE: { href: "/reconciliation", text: () => "The event is over: prepare the final accounts" },
  REPORT_TO_REVIEW: { href: "/reconciliation", text: () => "Check the final accounts you prepared" },
  REPORT_TO_FINALIZE: { href: "/reconciliation", text: () => "The final accounts wait for your confirmation" },
  REPORT_TO_PUBLISH: { href: "/publications", text: () => "The final accounts can be published" },
};

/** How many things wait on each page of the workspace. */
export function countByPage(work: EventWork | null) {
  const counts: Record<string, number> = {};
  for (const task of work?.tasks ?? []) {
    const { href } = eventTasks[task.code];
    counts[href] = (counts[href] ?? 0) + task.count;
  }
  return counts;
}

export const totalWaiting = (work: EventWork | null) => (work?.tasks ?? []).reduce((sum, task) => sum + task.count, 0);
