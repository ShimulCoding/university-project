import { governanceTransaction } from "../../../utils/governance-transaction";
import { EventStatus, PublicSummaryStatus, ReconciliationState, RoleCode } from "@prisma/client";

import type { AuthenticatedUser } from "../../../types/auth";
import { AppError } from "../../../utils/app-error";
import { assertEventScopedOperationalAccess } from "../../../utils/event-scope";
import { buildPaginationResult, getPaginationOptions } from "../../../utils/pagination";
import type { AuditMetadata } from "../../audit/types/audit.types";
import { auditService } from "../../audit/services/audit.service";
import { getReconciliationPayload } from "../../reconciliation/reconciliation.mappers";
import { reconciliationRepository } from "../../reconciliation/repositories/reconciliation.repository";
import { mapPublicFinancialSummary } from "../public.mappers";
import { publicRepository } from "../repositories/public.repository";
import type { PublicFinancialSummaryPayload, PublicSummaryFilters } from "../types/public.types";

const publishableEventStatuses: EventStatus[] = [
  EventStatus.COMPLETED,
  EventStatus.CLOSED,
];

const publicSummaryPublishEventRoles = [RoleCode.ORGANIZATIONAL_APPROVER] as RoleCode[];

function assertPublishPermissions(actor: AuthenticatedUser, eventId: string) {
  assertEventScopedOperationalAccess(
    actor,
    eventId,
    publicSummaryPublishEventRoles,
    "Only the Organizational Approver assigned to this event can publish public financial summaries.",
  );
}

function assertReportEventSnapshotIsCurrent(
  report: NonNullable<Awaited<ReturnType<typeof reconciliationRepository.findReportById>>>,
) {
  const snapshot = getReconciliationPayload(report).eventSnapshot;

  if (!snapshot) {
    throw new AppError(
      409,
      "This reconciliation report was generated before event snapshot tracking. Generate and finalize a fresh report before publishing.",
    );
  }

  if (
    snapshot.eventId !== report.event.id ||
    snapshot.status !== report.event.status ||
    snapshot.updatedAt !== report.event.updatedAt.toISOString()
  ) {
    throw new AppError(
      409,
      "The event was changed after these final accounts were made. They have to be prepared and confirmed again before they can be published.",
    );
  }
}

function buildPublicPayload(
  report: NonNullable<Awaited<ReturnType<typeof reconciliationRepository.findReportById>>>,
): PublicFinancialSummaryPayload {
  const reconciliationPayload = getReconciliationPayload(report);

  return {
    basis: "FINALIZED_RECONCILIATION",
    summaryOnly: true,
    breakdown: {
      registrationIncome: reconciliationPayload.breakdown.verifiedRegistrationIncome,
      manualIncome: reconciliationPayload.breakdown.manualIncome,
      settledExpense: reconciliationPayload.breakdown.settledExpense,
    },
    incomeBreakdown: reconciliationPayload.incomeBreakdown,
    expenseBreakdown: reconciliationPayload.expenseBreakdown,
    budgetBreakdown: reconciliationPayload.budgetBreakdown,
  };
}

export const publicService = {
  async listPublishedFinancialSummaries(filters: PublicSummaryFilters) {
    const paginationOptions = getPaginationOptions(filters);
    const [summaries, totalItems, snapshotCount] = await Promise.all([
      filters.latestOnly ? publicRepository.listLatestPublishedSummaries(filters, paginationOptions) : publicRepository.listPublishedSummaries(filters, paginationOptions),
      filters.latestOnly ? publicRepository.countLatestPublishedSummaries(filters) : publicRepository.countPublishedSummaries(filters),
      filters.latestOnly ? publicRepository.countPublishedSummaries(filters) : Promise.resolve(0),
    ]);

    return {
      summaries: summaries.map(mapPublicFinancialSummary),
      pagination: { ...buildPaginationResult(paginationOptions, totalItems), ...(filters.latestOnly ? { historicalSnapshotCount: snapshotCount - totalItems } : {}) },
    };
  },

  async getPublishedFinancialSummary(eventLookup: string) {
    const summary = await publicRepository.findPublishedSummaryByEventLookup(eventLookup);

    if (!summary) {
      throw new AppError(404, "Published public financial summary not found.");
    }

    return mapPublicFinancialSummary(summary);
  },

  async unpublishFinancialSummary(
    actor: AuthenticatedUser,
    publicSummaryId: string,
    auditMetadata?: AuditMetadata,
  ) {
    return governanceTransaction(async (tx) => {
      const summary = await publicRepository.findSummaryById(publicSummaryId, tx);
      if (!summary) {
        throw new AppError(404, "Public financial summary not found.");
      }
      if (summary.status !== "PUBLISHED") {
        throw new AppError(409, "This summary is not public any more.");
      }
      assertPublishPermissions(actor, summary.eventId);
      // Older published versions of the same event would show up again, so all of them go.
      const { count: hiddenVersions } = await publicRepository.unpublishEventSummaries(summary.eventId, tx);
      const unpublishedSummary = { ...summary, status: PublicSummaryStatus.DRAFT };
      await auditService.record({
        actorId: actor.id,
        action: "public_summary.unpublish",
        entityType: "PublicSummarySnapshot",
        entityId: unpublishedSummary.id,
        summary: `Unpublished public financial summary for ${unpublishedSummary.event.title}`,
        context: {
          eventId: unpublishedSummary.event.id,
          reconciliationReportId: unpublishedSummary.reconciliationReportId,
          hiddenVersions,
          status: unpublishedSummary.status,
        },
        ...auditMetadata,
      }, tx);
      return mapPublicFinancialSummary(unpublishedSummary);
    }, actor);
  },

  async publishFinancialSummary(
    actor: AuthenticatedUser,
    reconciliationReportId: string,
    auditMetadata?: AuditMetadata,
  ) {
    return governanceTransaction(async (tx) => {
      const report = await reconciliationRepository.findReportById(reconciliationReportId, tx);
      if (!report) {
        throw new AppError(404, "Reconciliation report not found.");
      }
      assertPublishPermissions(actor, report.eventId);
      if (report.status !== ReconciliationState.FINALIZED) {
        throw new AppError(409, "The Approver has to confirm the final accounts before they can be published.");
      }
      if (report.isStale) {
        throw new AppError(409, "Something changed after these final accounts were made. They have to be prepared and confirmed again before they can be published.");
      }
      assertReportEventSnapshotIsCurrent(report);
      if (!publishableEventStatuses.includes(report.event.status)) {
        throw new AppError(409, "The totals can be published after the event is over.");
      }
      const latestReport = await reconciliationRepository.findLatestReportForEvent(report.eventId, tx);
      if (!latestReport || latestReport.id !== report.id) {
        throw new AppError(409, "There are newer final accounts for this event. Publish those.");
      }
      const existingSummary = await publicRepository.findPublishedSummaryByReportId(report.id, tx);
      if (existingSummary) {
        return mapPublicFinancialSummary(existingSummary);
      }
      const publicSummary = await publicRepository.createPublishedSummary({
        eventId: report.event.id,
        reconciliationReportId: report.id,
        publishedById: actor.id,
        totalCollected: report.totalIncome.toString(),
        totalSpent: report.totalExpense.toString(),
        closingBalance: report.closingBalance.toString(),
        payload: buildPublicPayload(report),
      }, tx);
      await auditService.record({
        actorId: actor.id,
        action: "public_summary.publish",
        entityType: "PublicSummarySnapshot",
        entityId: publicSummary.id,
        summary: `Published public financial summary for ${publicSummary.event.title}`,
        context: {
          eventId: publicSummary.event.id,
          reconciliationReportId: report.id,
          status: publicSummary.status,
        },
        ...auditMetadata,
      }, tx);
      return mapPublicFinancialSummary(publicSummary);
    }, actor);
  },
};
