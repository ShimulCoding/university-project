import { ApprovalEntityType } from "@prisma/client";

import type { BudgetWithContext } from "../budgets/budgets.mappers";
import type {
  BudgetRequestWithContext,
  ExpenseRequestWithContext,
} from "../requests/requests.mappers";

type ApprovalQueueSource = BudgetRequestWithContext | ExpenseRequestWithContext;

export function mapBudgetQueueItem(budget: BudgetWithContext) {
  return {
    entityType: "BUDGET" as const,
    entityId: budget.id,
    state: budget.state,
    amount: budget.totalAmount?.toString() ?? "0",
    createdAt: budget.createdAt,
    updatedAt: budget.updatedAt,
    event: { id: budget.event.id, title: budget.event.title, slug: budget.event.slug, status: budget.event.status },
    requestedBy: budget.createdBy,
    documentCount: 0,
    decisionCount: 0,
    summary: { purpose: budget.title ?? `Budget version ${budget.version}`, justification: null },
  };
}

export function mapApprovalQueueItem(
  entityType: ApprovalEntityType,
  request: ApprovalQueueSource,
) {
  const summary =
    entityType === ApprovalEntityType.BUDGET_REQUEST
      ? {
          purpose: request.purpose,
          justification: request.justification ?? null,
        }
      : {
          category: "category" in request ? request.category : null,
          purpose: request.purpose,
          justification: request.justification ?? null,
        };

  return {
    entityType,
    entityId: request.id,
    state: request.state,
    amount: request.amount.toString(),
    createdAt: request.createdAt,
    updatedAt: request.updatedAt,
    event: {
      id: request.event.id,
      title: request.event.title,
      slug: request.event.slug,
      status: request.event.status,
    },
    requestedBy: request.requestedBy
      ? {
          id: request.requestedBy.id,
          fullName: request.requestedBy.fullName,
          email: request.requestedBy.email,
        }
      : null,
    documentCount: request.documents.length,
    decisionCount: request.approvalDecisions.length,
    summary,
  };
}
