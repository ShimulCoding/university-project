import { governanceTransaction } from "../../../utils/governance-transaction";
import { BudgetState, Prisma, RoleCode } from "@prisma/client";

import { prisma } from "../../../config/prisma";
import type { AuthenticatedUser } from "../../../types/auth";
import { AppError } from "../../../utils/app-error";
import {
  assertAnyEventScopedAccess,
  assertEventScopedOperationalAccess,
  assertSystemAdminOrEventRole,
  scopeEventFilters,
} from "../../../utils/event-scope";
import { sanitizeOptionalText } from "../../../utils/text-utils";
import { buildPaginationResult, getPaginationOptions } from "../../../utils/pagination";
import type { AuditMetadata } from "../../audit/types/audit.types";
import { auditService } from "../../audit/services/audit.service";
import { eventsRepository } from "../../events/repositories/events.repository";
import { reconciliationRepository } from "../../reconciliation/repositories/reconciliation.repository";
import { mapBudget, type BudgetWithContext } from "../budgets.mappers";
import { budgetsRepository } from "../repositories/budgets.repository";
import type {
  BudgetFilters,
  BudgetItemInput,
  CreateBudgetInput,
  ReviseBudgetInput,
  UpdateBudgetStateInput,
} from "../types/budgets.types";

const budgetReadRoles = [
  RoleCode.EVENT_ADMIN,
  RoleCode.FINANCIAL_CONTROLLER,
  RoleCode.ORGANIZATIONAL_APPROVER,
  RoleCode.EVENT_MANAGEMENT_USER,
] as RoleCode[];

const budgetManagementRoles = [
  RoleCode.EVENT_ADMIN,
  RoleCode.EVENT_MANAGEMENT_USER,
] as RoleCode[];

const budgetApprovalRoles = [RoleCode.ORGANIZATIONAL_APPROVER] as RoleCode[];

type BudgetDecision = {
  state: "APPROVED" | "REVISED";
  comment: string | null;
  decidedAt: Date;
  decidedBy: { id: string; fullName: string; email: string } | null;
};
/** The Approver's last decision per budget. */
type BudgetDecisionLookup = Map<string, BudgetDecision>;

const allowedBudgetStateTransitions: Record<BudgetState, BudgetState[]> = {
  [BudgetState.DRAFT]: [BudgetState.SUBMITTED],
  [BudgetState.SUBMITTED]: [BudgetState.APPROVED, BudgetState.REVISED],
  [BudgetState.APPROVED]: [],
  [BudgetState.REVISED]: [],
};

function assertBudgetReadPermissions(viewer: AuthenticatedUser, eventId: string) {
  assertSystemAdminOrEventRole(
    viewer,
    eventId,
    budgetReadRoles,
    "You are not assigned to this event with budget read access.",
  );
}

function assertHasAnyBudgetReadAssignment(viewer: AuthenticatedUser) {
  assertAnyEventScopedAccess(
    viewer,
    budgetReadRoles,
    "You are not assigned to any event with budget access.",
  );
}

function assertBudgetManagementPermissions(viewer: AuthenticatedUser, eventId: string) {
  assertEventScopedOperationalAccess(
    viewer,
    eventId,
    budgetManagementRoles,
    "Only event-management roles assigned to this event can manage budget versions.",
  );
}

function assertBudgetApprovalPermissions(viewer: AuthenticatedUser, eventId: string) {
  assertEventScopedOperationalAccess(
    viewer,
    eventId,
    budgetApprovalRoles,
    "Only the Organizational Approver assigned to this event can approve budget versions.",
  );
}

function calculateBudgetTotal(items: BudgetItemInput[]) {
  const total = items.reduce(
    (sum, item) => sum.plus(new Prisma.Decimal(item.amount)),
    new Prisma.Decimal(0),
  );
  if (total.greaterThan("9999999999.99")) {
    throw new AppError(400, "Budget total exceeds the supported monetary limit.");
  }
  return total.toFixed(2);
}

function getDraftOrSubmittedState(submit: boolean | undefined) {
  return submit ? BudgetState.SUBMITTED : BudgetState.DRAFT;
}

function sanitizeNullableTitle(value: string | undefined) {
  if (value === undefined) {
    return undefined;
  }

  const trimmedValue = value.trim();
  return trimmedValue.length > 0 ? trimmedValue : null;
}

function assertBudgetStateTransition(currentState: BudgetState, nextState: BudgetState) {
  if (currentState === nextState) {
    throw new AppError(409, `Budget is already in ${nextState} state.`);
  }

  if (!allowedBudgetStateTransitions[currentState].includes(nextState)) {
    throw new AppError(
      409,
      `Budget state cannot transition from ${currentState} to ${nextState}.`,
    );
  }
}

/** Decisions live in the audit log, written in the same transaction as the new state. */
function readDecision(context: unknown): Pick<BudgetDecision, "state" | "comment"> | null {
  if (typeof context !== "object" || context === null) return null;
  const { nextState, comment } = context as { nextState?: unknown; comment?: unknown };
  if (nextState !== BudgetState.APPROVED && nextState !== BudgetState.REVISED) return null;
  return { state: nextState, comment: typeof comment === "string" ? comment : null };
}

async function getBudgetDecisions(budgetIds: string[]): Promise<BudgetDecisionLookup> {
  const lookup: BudgetDecisionLookup = new Map();
  if (budgetIds.length === 0) return lookup;
  const logs = await prisma.auditLog.findMany({
    where: { action: "budgets.update_state", entityType: "Budget", entityId: { in: budgetIds } },
    select: { entityId: true, context: true, createdAt: true, actor: { select: { id: true, fullName: true, email: true } } },
    orderBy: { createdAt: "desc" },
  });
  for (const log of logs) {
    const decision = readDecision(log.context);
    if (decision && !lookup.has(log.entityId)) lookup.set(log.entityId, { ...decision, decidedAt: log.createdAt, decidedBy: log.actor });
  }
  return lookup;
}

function mapBudgetWithDecision(budget: BudgetWithContext, decisions: BudgetDecisionLookup) {
  const decision = decisions.get(budget.id) ?? null;
  const approval = decision?.state === BudgetState.APPROVED ? decision : null;
  return {
    ...mapBudget(budget),
    decision,
    approvedBy: approval?.decidedBy ?? null,
    approvedAt: approval?.decidedAt ?? null,
  };
}

export const budgetsService = {
  async listBudgets(viewer: AuthenticatedUser, filters: BudgetFilters) {
    assertHasAnyBudgetReadAssignment(viewer);

    const scopedFilters = scopeEventFilters(viewer, filters, budgetReadRoles);
    const paginationOptions = getPaginationOptions(filters);
    const [budgets, totalItems] = await Promise.all([
      budgetsRepository.listBudgets(scopedFilters, paginationOptions),
      budgetsRepository.countBudgets(scopedFilters),
    ]);
    const decisions = await getBudgetDecisions(budgets.map((budget) => budget.id));

    return {
      budgets: budgets.map((budget) => mapBudgetWithDecision(budget, decisions)),
      pagination: buildPaginationResult(paginationOptions, totalItems),
    };
  },

  async getBudgetById(viewer: AuthenticatedUser, budgetId: string) {
    // Read permission checked after loading to get eventId

    const budget = await budgetsRepository.findById(budgetId);

    if (!budget) {
      throw new AppError(404, "Budget not found.");
    }

    assertBudgetReadPermissions(viewer, budget.eventId);

    return mapBudgetWithDecision(budget, await getBudgetDecisions([budget.id]));
  },

  async createBudget(
    actor: AuthenticatedUser,
    input: CreateBudgetInput,
    auditMetadata?: AuditMetadata,
  ) {
    return governanceTransaction(async (tx) => {
      const event = await eventsRepository.findById(input.eventId, tx);
      if (!event) {
        throw new AppError(404, "Event not found.");
      }
      assertBudgetManagementPermissions(actor, event.id);
      const latestBudget = await budgetsRepository.findLatestBudgetVersion(input.eventId, tx);
      const version = latestBudget ? latestBudget.version + 1 : 1;
      const budget = await budgetsRepository.createBudget({
        eventId: input.eventId,
        version,
        title: sanitizeNullableTitle(input.title),
        state: getDraftOrSubmittedState(input.submit),
        totalAmount: calculateBudgetTotal(input.items),
        createdById: actor.id,
        items: input.items,
      }, tx);
      await auditService.record({
        actorId: actor.id,
        action: "budgets.create",
        entityType: "Budget",
        entityId: budget.id,
        summary: `Created budget version ${budget.version} for ${budget.event.title}`,
        context: {
          eventId: budget.event.id,
          version: budget.version,
          state: budget.state,
        },
        ...auditMetadata,
      }, tx);
      return mapBudget(budget);
    }, actor);
  },

  async createBudgetRevision(
    actor: AuthenticatedUser,
    budgetId: string,
    input: ReviseBudgetInput,
    auditMetadata?: AuditMetadata,
  ) {
    return governanceTransaction(async (tx) => {
      const budget = await budgetsRepository.findById(budgetId, tx);
      if (!budget) {
        throw new AppError(404, "Budget not found.");
      }
      assertBudgetManagementPermissions(actor, budget.eventId);
      const latestBudget = await budgetsRepository.findLatestBudgetVersion(budget.eventId, tx);
      if (!latestBudget || latestBudget.id !== budget.id) {
        throw new AppError(409, "Only the latest budget version can be revised.");
      }
      // An approved budget stays in force until the Approver accepts the new version.
      if (budget.state !== BudgetState.APPROVED) await budgetsRepository.markBudgetRevised(budget.id, tx);
      const newBudget = await budgetsRepository.createBudget({
        eventId: budget.eventId,
        version: budget.version + 1,
        title: sanitizeNullableTitle(input.title) ?? budget.title ?? undefined,
        state: getDraftOrSubmittedState(input.submit),
        totalAmount: calculateBudgetTotal(input.items),
        createdById: actor.id,
        items: input.items,
      }, tx);
      await auditService.record({
        actorId: actor.id,
        action: "budgets.revise",
        entityType: "Budget",
        entityId: newBudget.id,
        summary: `Created budget revision ${newBudget.version} for ${newBudget.event.title}`,
        context: {
          eventId: newBudget.event.id,
          previousBudgetId: budget.id,
          previousVersion: budget.version,
          nextVersion: newBudget.version,
        },
        ...auditMetadata,
      }, tx);
      return mapBudget(newBudget);
    }, actor);
  },

  async updateBudgetState(
    actor: AuthenticatedUser,
    budgetId: string,
    input: UpdateBudgetStateInput,
    auditMetadata?: AuditMetadata,
  ) {
    return governanceTransaction(async (tx) => {
      const budget = await budgetsRepository.findById(budgetId, tx);
      if (!budget) {
        throw new AppError(404, "Budget not found.");
      }
      if (input.state === BudgetState.APPROVED || input.state === BudgetState.REVISED) {
        assertBudgetApprovalPermissions(actor, budget.eventId);
      }
      else {
        assertBudgetManagementPermissions(actor, budget.eventId);
      }
      // Event-scoped access already checked above via assertBudgetApprovalPermissions
      // or assertBudgetManagementPermissions — no redundant check needed
      assertBudgetStateTransition(budget.state, input.state);
      if ((input.state === BudgetState.APPROVED || input.state === BudgetState.REVISED) &&
        budget.createdById === actor.id) {
        throw new AppError(409, "Self-approval is not allowed for budget versions.");
      }
      const staledAt = new Date();
      const staleReason = `Version ${budget.version} of the budget was approved.`;
      const { updatedBudget, staleReportCount } = input.state === BudgetState.APPROVED
        ? await (async () => {
          const approvedBudget = await budgetsRepository.updateBudgetState(budgetId, input.state, tx);
          await budgetsRepository.deactivateEventBudgets(approvedBudget.eventId, tx);
          const activatedBudget = await budgetsRepository.activateBudget(budgetId, tx);
          const staleResult = await reconciliationRepository.markReportsStaleForEvent({
            eventId: activatedBudget.eventId,
            reason: staleReason,
            staledAt,
          }, tx);
          return {
            updatedBudget: activatedBudget,
            staleReportCount: staleResult.count,
          };
        })()
        : input.state === BudgetState.REVISED
          ? {
            updatedBudget: await budgetsRepository.markBudgetRevised(budgetId, tx),
            staleReportCount: 0,
          }
          : {
            updatedBudget: await budgetsRepository.updateBudgetState(budgetId, input.state, tx),
            staleReportCount: 0,
          };
      await auditService.record({
        actorId: actor.id,
        action: "budgets.update_state",
        entityType: "Budget",
        entityId: updatedBudget.id,
        summary: `Changed budget version ${updatedBudget.version} state to ${updatedBudget.state}`,
        context: {
          eventId: updatedBudget.event.id,
          previousState: budget.state,
          nextState: updatedBudget.state,
          comment: sanitizeOptionalText(input.comment) ?? null,
          autoActivated: input.state === BudgetState.APPROVED,
          staleReconciliationReports: staleReportCount,
        },
        ...auditMetadata,
      }, tx);
      return mapBudget(updatedBudget);
    }, actor);
  },

  async activateBudget(
    actor: AuthenticatedUser,
    budgetId: string,
    auditMetadata?: AuditMetadata,
  ) {
    return governanceTransaction(async (tx) => {
      const budget = await budgetsRepository.findById(budgetId, tx);
      if (!budget) {
        throw new AppError(404, "Budget not found.");
      }
      assertBudgetManagementPermissions(actor, budget.eventId);
      if (budget.state !== BudgetState.APPROVED) {
        throw new AppError(409, "Only approved budget versions can be activated.");
      }
      if (budget.isActive) {
        return mapBudget(budget);
      }
      const staledAt = new Date();
      const staleReason = `Version ${budget.version} of the budget was approved.`;
      const { activatedBudget, staleReportCount } = await (async () => {
        await budgetsRepository.deactivateEventBudgets(budget.eventId, tx);
        const nextActiveBudget = await budgetsRepository.activateBudget(budgetId, tx);
        const staleResult = await reconciliationRepository.markReportsStaleForEvent({
          eventId: nextActiveBudget.eventId,
          reason: staleReason,
          staledAt,
        }, tx);
        return {
          activatedBudget: nextActiveBudget,
          staleReportCount: staleResult.count,
        };
      })();
      await auditService.record({
        actorId: actor.id,
        action: "budgets.activate",
        entityType: "Budget",
        entityId: activatedBudget.id,
        summary: `Activated budget version ${activatedBudget.version} for ${activatedBudget.event.title}`,
        context: {
          eventId: activatedBudget.event.id,
          version: activatedBudget.version,
          staleReconciliationReports: staleReportCount,
        },
        ...auditMetadata,
      }, tx);
      return mapBudget(activatedBudget);
    }, actor);
  },
};
