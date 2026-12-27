import type { BadgeTone, ExpenseRecordState, IncomeState, ReconciliationReport, RequestState } from "@/types";

type Status = { label: string; tone: BadgeTone; text: string };
const waiting: Status = { label: "Waiting for the Approver", tone: "info", text: "The Approver decides next." };

// Where each kind of money entry stands, in the words every page uses.
export const requestStates: Record<RequestState, Status> = {
  DRAFT: { label: "Not sent yet", tone: "neutral", text: "The Approver sees it after it is sent." },
  SUBMITTED: waiting,
  PENDING_REVIEW: waiting,
  APPROVED: { label: "Approved", tone: "success", text: "The Approver agreed." },
  RETURNED: { label: "Sent back", tone: "warning", text: "The Approver wants changes. Read the message, correct it and send it again." },
  REJECTED: { label: "Rejected", tone: "danger", text: "The Approver said no." },
};

export const expenseStates: Record<ExpenseRecordState, Status> = {
  RECORDED: { label: "Not paid yet", tone: "warning", text: "It counts as spent once it is marked as paid." },
  SETTLED: { label: "Paid", tone: "success", text: "It counts as spent." },
  VOIDED: { label: "Cancelled", tone: "neutral", text: "This entry was wrong and does not count." },
};

export const incomeStates: Record<IncomeState, Status> = {
  RECORDED: { label: "Not confirmed yet", tone: "warning", text: "It counts once it is confirmed." },
  VERIFIED: { label: "Confirmed", tone: "success", text: "It counts as received." },
  REJECTED: { label: "Cancelled", tone: "neutral", text: "This entry was wrong and does not count." },
};

export function describeReport(report: Pick<ReconciliationReport, "status" | "isStale" | "publicSummarySnapshots">): Status {
  if (report.publicSummarySnapshots.some((snapshot) => snapshot.status === "PUBLISHED")) {
    return { label: "Published", tone: "success", text: "Everybody can read these totals." };
  }
  if (report.isStale) return { label: "Out of date", tone: "warning", text: "Something changed after these totals were made." };
  switch (report.status) {
    case "FINALIZED":
      return { label: "Confirmed", tone: "success", text: "The Approver confirmed these totals." };
    case "REVIEWED":
      return { label: "Waiting for the Approver", tone: "info", text: "The Finance Controller checked them. The Approver confirms them next." };
    default:
      return { label: "To be checked", tone: "warning", text: "The Finance Controller compares them with the papers next." };
  }
}

export const stateOptions = (states: Record<string, Status>) => {
  const seen = new Set<string>();
  return Object.entries(states)
    .filter(([, { label }]) => !seen.has(label) && seen.add(label))
    .map(([value, { label }]) => ({ value, label }));
};
