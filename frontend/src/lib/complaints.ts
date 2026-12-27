import type { ComplaintListItem, ComplaintState } from "@/types";

/** What each step means for the student who is waiting. */
export const complaintProgress: Record<ComplaintState, string> = {
  SUBMITTED: "We have it. Nobody has started on it yet.",
  UNDER_REVIEW: "Somebody is looking into it.",
  ROUTED: "It was passed to a colleague who can help better.",
  ESCALATED: "The event team passed it to the System Admin.",
  RESOLVED: "There is an answer. If it does not solve the problem, write back below.",
  CLOSED: "This complaint is finished. You can still read it here.",
};

/** Whose turn it is, seen by a reviewer. */
export function waitsForReviewer(complaint: Pick<ComplaintListItem, "state" | "lastMessage">) {
  return !["RESOLVED", "CLOSED"].includes(complaint.state) && !complaint.lastMessage?.fromReviewer;
}
