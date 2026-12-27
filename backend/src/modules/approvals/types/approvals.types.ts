import type { ApprovalDecisionType, ApprovalEntityType } from "@prisma/client";

import type { PaginationInput } from "../../../utils/pagination";

/** A submitted budget waits for the Approver too; it is decided through the budgets routes. */
export type ApprovalQueueEntity = ApprovalEntityType | "BUDGET";

export type ApprovalQueueFilters = PaginationInput & {
  entityType?: ApprovalQueueEntity | undefined;
  eventId?: string | undefined;
  eventIds?: string[] | undefined;
};

export type ApprovalDecisionInput = {
  decision: ApprovalDecisionType;
  comment?: string | undefined;
};
