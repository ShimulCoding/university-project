import { EventStatus, RoleCode } from "@prisma/client";

import { AppError } from "../../utils/app-error";

// Who may see payment evidence: invoices, transfer proofs and cash receipts.
export const paymentEvidenceRoles: RoleCode[] = [RoleCode.FINANCIAL_CONTROLLER, RoleCode.ORGANIZATIONAL_APPROVER];

// Direct payment rules apply only to events the System Admin marked as controlled.
export function assertControlledEvent(event: { directPaymentRequired: boolean }): void {
  if (!event.directPaymentRequired) {
    throw new AppError(409, "This event is not under direct vendor payment control.");
  }
}

// A completed event can still settle its bills; closing or archiving it ends all payment changes.
export function assertBooksOpen(event: { status: EventStatus }): void {
  if (event.status === EventStatus.CLOSED || event.status === EventStatus.ARCHIVED) {
    throw new AppError(409, "This event is closed or archived, so its payments can no longer change.");
  }
}
