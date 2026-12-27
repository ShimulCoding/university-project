import type { BadgeTone, BudgetRecord } from "@/types";

/** Where a budget version stands, in words. */
export function describeBudget(budget: Pick<BudgetRecord, "state" | "isActive" | "decision">): { label: string; tone: BadgeTone; text: string } {
  switch (budget.state) {
    case "DRAFT":
      return { label: "Draft", tone: "neutral", text: "Not sent yet. The Approver sees it after it is sent." };
    case "SUBMITTED":
      return { label: "Waiting for the Approver", tone: "info", text: "The Approver decides next." };
    case "APPROVED":
      return budget.isActive
        ? { label: "Final budget", tone: "success", text: "This is what the event may spend." }
        : { label: "Earlier budget", tone: "neutral", text: "A newer version was approved after this one." };
    default:
      return budget.decision?.state === "REVISED"
        ? { label: "Sent back", tone: "warning", text: "The Approver wants changes. Read the message and make a new version." }
        : { label: "Replaced", tone: "neutral", text: "A newer version took its place before a decision." };
  }
}
