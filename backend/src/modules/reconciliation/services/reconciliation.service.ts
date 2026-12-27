import { governanceTransaction } from "../../../utils/governance-transaction";
import {
  EventStatus,
  ExpenseRecordState,
  IncomeState,
  Prisma,
  ReconciliationState,
  RoleCode,
} from "@prisma/client";

import type { AuthenticatedUser } from "../../../types/auth";
import type { DbClient } from "../../../types/database";
import { AppError } from "../../../utils/app-error";
import {
  assertAnyEventScopedAccess,
  assertEventScopedOperationalAccess,
  assertSystemAdminOrEventRole,
  scopeEventFilters,
} from "../../../utils/event-scope";
import { buildPaginationResult, getPaginationOptions } from "../../../utils/pagination";
import type { AuditMetadata } from "../../audit/types/audit.types";
import { auditService } from "../../audit/services/audit.service";
import {
  assertNoDirectPaymentCloseBlockers,
  countPossibleDuplicateReceipts,
  countVoidedConfirmedPayments,
  getDirectPaymentCloseBlockers,
} from "../../direct-payments/close-blockers";
import { dhakaDate } from "../../direct-payments/direct-payment-rules";
import { eventsRepository } from "../../events/repositories/events.repository";
import {
  getReconciliationPayload,
  mapReconciliationReport,
  type ReconciliationReportWithContext,
} from "../reconciliation.mappers";
import { reconciliationRepository } from "../repositories/reconciliation.repository";
import type {
  ReconciliationBreakdownLine,
  GenerateReconciliationInput,
  ReconciliationBreakdown,
  ReconciliationFilters,
  ReconciliationPayload,
  ReconciliationWarning,
} from "../types/reconciliation.types";

const reconciliationReadEventRoles = [
  RoleCode.EVENT_ADMIN,
  RoleCode.FINANCIAL_CONTROLLER,
  RoleCode.ORGANIZATIONAL_APPROVER,
  RoleCode.EVENT_MANAGEMENT_USER,
] as RoleCode[];

const reconciliationManagementEventRoles = [RoleCode.FINANCIAL_CONTROLLER] as RoleCode[];
const reconciliationFinalizeEventRoles = [RoleCode.ORGANIZATIONAL_APPROVER] as RoleCode[];

function assertReconciliationReadPermissions(viewer: AuthenticatedUser) {
  assertAnyEventScopedAccess(
    viewer,
    reconciliationReadEventRoles,
    "You are not allowed to view reconciliation reports.",
  );
}

function assertReconciliationReadPermissionsForEvent(viewer: AuthenticatedUser, eventId: string) {
  assertSystemAdminOrEventRole(
    viewer,
    eventId,
    reconciliationReadEventRoles,
    "You are not assigned to this event with reconciliation read access.",
  );
}

function assertReconciliationManagementPermissions(viewer: AuthenticatedUser, eventId: string) {
  assertEventScopedOperationalAccess(
    viewer,
    eventId,
    reconciliationManagementEventRoles,
    "Only the Finance Controller assigned to this event can generate or review reconciliation reports.",
  );
}

function assertReconciliationFinalizePermissions(viewer: AuthenticatedUser, eventId: string) {
  assertEventScopedOperationalAccess(
    viewer,
    eventId,
    reconciliationFinalizeEventRoles,
    "Only the Organizational Approver assigned to this event can finalize reconciliation reports.",
  );
}

const reconcilableEventStatuses: EventStatus[] = [EventStatus.COMPLETED, EventStatus.CLOSED];

function assertEventCanBeReconciled(status: EventStatus) {
  if (!reconcilableEventStatuses.includes(status)) {
    throw new AppError(
      409,
      "Reconciliation reports can only be generated after the event is completed or closed.",
    );
  }
}

function sumDecimals(values: Array<Prisma.Decimal | null>): Prisma.Decimal {
  return values.reduce<Prisma.Decimal>(
    (sum, value) => (value ? sum.plus(value) : sum),
    new Prisma.Decimal(0),
  );
}

function decimalToMoney(value: Prisma.Decimal) {
  return value.toFixed(2);
}

function formatSegmentLabel(value: string) {
  return value
    .toLowerCase()
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function addBreakdownAmount(
  lines: Map<string, ReconciliationBreakdownLine>,
  input: Omit<ReconciliationBreakdownLine, "amount" | "recordCount"> & {
    amount: Prisma.Decimal;
  },
) {
  const existing = lines.get(input.key);

  if (existing) {
    lines.set(input.key, {
      ...existing,
      amount: decimalToMoney(new Prisma.Decimal(existing.amount).plus(input.amount)),
      recordCount: existing.recordCount + 1,
    });
    return;
  }

  lines.set(input.key, {
    key: input.key,
    label: input.label,
    segment: input.segment,
    amount: decimalToMoney(input.amount),
    recordCount: 1,
  });
}

async function assertLatestReport(report: ReconciliationReportWithContext, db: DbClient) {
  const latestReport = await reconciliationRepository.findLatestReportForEvent(report.eventId, db);

  if (!latestReport || latestReport.id !== report.id) {
    throw new AppError(409, "Only the latest reconciliation report for an event can be advanced.");
  }
}

function assertReportIsFresh(report: ReconciliationReportWithContext) {
  if (report.isStale) {
    throw new AppError(
      409,
      "This reconciliation report is stale because event financial records changed. Generate a new reconciliation report before advancing it.",
    );
  }
}

function assertReportEventSnapshotIsCurrent(report: ReconciliationReportWithContext) {
  const snapshot = getReconciliationPayload(report).eventSnapshot;

  if (!snapshot) {
    throw new AppError(
      409,
      "This reconciliation report was generated before event snapshot tracking. Generate a fresh report before advancing it.",
    );
  }

  if (
    snapshot.eventId !== report.event.id ||
    snapshot.status !== report.event.status ||
    snapshot.updatedAt !== report.event.updatedAt.toISOString()
  ) {
    throw new AppError(
      409,
      "This reconciliation report is stale because the event changed after generation. Generate a fresh report before advancing it.",
    );
  }
}

async function buildReconciliationPayload(
  event: NonNullable<Awaited<ReturnType<typeof eventsRepository.findById>>>,
  db: DbClient,
): Promise<{
  totalIncome: Prisma.Decimal;
  totalExpense: Prisma.Decimal;
  closingBalance: Prisma.Decimal;
  payload: ReconciliationPayload;
}> {
  const [
    verifiedPaymentProofs,
    verifiedRegistrationCount,
    manualIncomeRecords,
    expenseRecords,
    approvedExpenseRequests,
    activeBudgetItems,
  ] = await Promise.all([
    reconciliationRepository.listVerifiedPaymentProofs(event.id, db),
    reconciliationRepository.countVerifiedRegistrations(event.id, db),
    reconciliationRepository.listManualIncomeRecords(event.id, db),
    reconciliationRepository.listExpenseRecords(event.id, db),
    reconciliationRepository.listApprovedExpenseRequests(event.id, db),
    reconciliationRepository.listActiveBudgetItems(event.id, db),
  ]);

  const verifiedRegistrationIncome = sumDecimals(
    verifiedPaymentProofs.map((proof) => proof.amount),
  );
  const verifiedManualIncomeRecords = manualIncomeRecords.filter(
    (record) => record.state === IncomeState.VERIFIED,
  );
  const manualIncome = sumDecimals(verifiedManualIncomeRecords.map((record) => record.amount));
  const settledExpenseRecords = expenseRecords.filter(
    (record) => record.state === ExpenseRecordState.SETTLED,
  );
  const totalExpense = sumDecimals(settledExpenseRecords.map((record) => record.amount));
  const totalIncome = verifiedRegistrationIncome.plus(manualIncome);
  const closingBalance = totalIncome.minus(totalExpense);
  const incomeBreakdown = new Map<string, ReconciliationBreakdownLine>();
  const expenseBreakdown = new Map<string, ReconciliationBreakdownLine>();

  if (!verifiedRegistrationIncome.isZero() || verifiedPaymentProofs.length > 0) {
    incomeBreakdown.set("student-registration", {
      key: "student-registration",
      label: "Student registration fees",
      segment: "REGISTRATION",
      amount: decimalToMoney(verifiedRegistrationIncome),
      recordCount: verifiedPaymentProofs.length,
    });
  }

  for (const record of verifiedManualIncomeRecords) {
    const sourceLabel = record.sourceLabel.trim();
    const segmentLabel = formatSegmentLabel(record.sourceType);
    const label = sourceLabel ? `${segmentLabel}: ${sourceLabel}` : segmentLabel;

    addBreakdownAmount(incomeBreakdown, {
      key: `manual-${record.sourceType}-${sourceLabel.toLowerCase() || "unspecified"}`,
      label,
      segment: record.sourceType,
      amount: record.amount,
    });
  }

  for (const record of settledExpenseRecords) {
    const description = record.description.trim() || "Unspecified expense";
    const category = record.category.trim() || "Uncategorized";

    const vendorName = record.vendorInvoice?.vendor.legalName ?? record.cashAdvanceLine?.merchantName;
    // Only controlled events itemize payments; other events keep their existing payload shape.
    const itemized =
      event.directPaymentRequired && record.paymentMethod && record.paidAt && vendorName
        ? {
            expenseRecordId: record.id,
            vendorName,
            paymentType: record.paymentMethod === "CASH_ADVANCE" ? ("CASH" as const) : record.paymentMethod,
            paidOn: dhakaDate(record.paidAt),
          }
        : {};

    expenseBreakdown.set(`expense-${record.id}`, {
      key: `expense-${record.id}`,
      label: description,
      segment: category,
      amount: decimalToMoney(record.amount),
      recordCount: 1,
      ...itemized,
    });
  }

  const budgetBreakdown = new Map<string, ReconciliationBreakdownLine>();

  for (const item of activeBudgetItems) {
    const category = item.category.trim() || "Uncategorized";

    addBreakdownAmount(budgetBreakdown, {
      key: `budget-${category.toLowerCase()}`,
      label: category,
      segment: category,
      amount: item.amount,
    });
  }

  const missingProofAmountCount = verifiedPaymentProofs.filter((proof) => !proof.amount).length;
  const unverifiedManualIncomeCount = manualIncomeRecords.filter(
    (record) => record.state !== IncomeState.VERIFIED,
  ).length;
  const pendingExpenseRecordCount = expenseRecords.filter(
    (record) => record.state === ExpenseRecordState.RECORDED,
  ).length;
  const approvedExpenseRequestsWithoutSettledRecord = approvedExpenseRequests.filter(
    (request) =>
      !request.expenseRecords.some((record) => record.state === ExpenseRecordState.SETTLED),
  ).length;
  const warnings: ReconciliationWarning[] = [];

  if (missingProofAmountCount > 0) {
    warnings.push({
      code: "VERIFIED_PAYMENT_PROOF_MISSING_AMOUNT",
      severity: "warning",
      message: "Some verified payment proofs do not have an amount and were excluded from totals.",
      count: missingProofAmountCount,
    });
  }

  if (verifiedRegistrationCount > verifiedPaymentProofs.length) {
    warnings.push({
      code: "VERIFIED_REGISTRATION_WITHOUT_VERIFIED_PROOF",
      severity: "warning",
      message: "Some verified registrations do not have a matching verified payment proof.",
      count: verifiedRegistrationCount - verifiedPaymentProofs.length,
    });
  }

  if (unverifiedManualIncomeCount > 0) {
    warnings.push({
      code: "MANUAL_INCOME_NOT_VERIFIED",
      severity: "warning",
      message: "Some manual income records are not yet verified and were excluded from income totals.",
      count: unverifiedManualIncomeCount,
    });
  }

  if (pendingExpenseRecordCount > 0) {
    warnings.push({
      code: "EXPENSE_RECORD_NOT_SETTLED",
      severity: "info",
      message: "Some recorded expenses are not settled and were excluded from expense totals.",
      count: pendingExpenseRecordCount,
    });
  }

  if (approvedExpenseRequestsWithoutSettledRecord > 0) {
    warnings.push({
      code: "APPROVED_EXPENSE_REQUEST_WITHOUT_SETTLEMENT",
      severity: "warning",
      message: "Some approved expense requests do not yet have a settled expense record.",
      count: approvedExpenseRequestsWithoutSettledRecord,
    });
  }

  for (const blocker of await getDirectPaymentCloseBlockers(event, db)) {
    warnings.push({ code: blocker.code, severity: "blocking", message: blocker.message, count: blocker.count });
  }

  const duplicateReceiptCount = await countPossibleDuplicateReceipts(event, db);

  if (duplicateReceiptCount > 0) {
    warnings.push({
      code: "POSSIBLE_DUPLICATE_RECEIPT",
      severity: "warning",
      message: "Some receipts share a merchant, amount and date with another receipt.",
      count: duplicateReceiptCount,
    });
  }

  const voidedConfirmedPaymentCount = await countVoidedConfirmedPayments(event, db);

  if (voidedConfirmedPaymentCount > 0) {
    warnings.push({
      code: "CONFIRMED_PAYMENT_VOIDED",
      severity: "warning",
      message: "Some payments were confirmed against the statement and later voided.",
      count: voidedConfirmedPaymentCount,
    });
  }

  const breakdown: ReconciliationBreakdown = {
    verifiedRegistrationIncome: decimalToMoney(verifiedRegistrationIncome),
    manualIncome: decimalToMoney(manualIncome),
    settledExpense: decimalToMoney(totalExpense),
    verifiedPaymentProofCount: verifiedPaymentProofs.length,
    verifiedPaymentProofsMissingAmount: missingProofAmountCount,
    manualIncomeRecordCount: manualIncomeRecords.length,
    unverifiedManualIncomeRecordCount: unverifiedManualIncomeCount,
    settledExpenseRecordCount: settledExpenseRecords.length,
    pendingExpenseRecordCount,
    approvedExpenseRequestsWithoutSettledRecord,
  };

  return {
    totalIncome,
    totalExpense,
    closingBalance,
    payload: {
      eventSnapshot: {
        eventId: event.id,
        status: event.status,
        updatedAt: event.updatedAt.toISOString(),
      },
      warnings,
      breakdown,
      incomeBreakdown: Array.from(incomeBreakdown.values()),
      expenseBreakdown: Array.from(expenseBreakdown.values()),
      budgetBreakdown: Array.from(budgetBreakdown.values()),
    },
  };
}

export const reconciliationService = {
  async listReports(viewer: AuthenticatedUser, filters: ReconciliationFilters) {
    assertReconciliationReadPermissions(viewer);

    const scopedFilters = scopeEventFilters(viewer, filters, reconciliationReadEventRoles);
    const paginationOptions = getPaginationOptions(filters);
    const [reports, totalItems] = await Promise.all([
      reconciliationRepository.listReports(scopedFilters, paginationOptions),
      reconciliationRepository.countReports(scopedFilters),
    ]);

    return {
      reports: reports.map(mapReconciliationReport),
      pagination: buildPaginationResult(paginationOptions, totalItems),
    };
  },

  async getReportById(viewer: AuthenticatedUser, reportId: string) {
    assertReconciliationReadPermissions(viewer);

    const report = await reconciliationRepository.findReportById(reportId);

    if (!report) {
      throw new AppError(404, "Reconciliation report not found.");
    }

    assertReconciliationReadPermissionsForEvent(viewer, report.eventId);

    return mapReconciliationReport(report);
  },

  async generateReport(
    actor: AuthenticatedUser,
    input: GenerateReconciliationInput,
    auditMetadata?: AuditMetadata,
  ) {
    return governanceTransaction(async (tx) => {
      const event = await eventsRepository.findById(input.eventId, tx);
      if (!event) {
        throw new AppError(404, "Event not found.");
      }
      assertReconciliationManagementPermissions(actor, event.id);
      assertEventCanBeReconciled(event.status);
      const summary = await buildReconciliationPayload(event, tx);
      const report = await reconciliationRepository.createReport({
        eventId: input.eventId,
        generatedById: actor.id,
        totalIncome: decimalToMoney(summary.totalIncome),
        totalExpense: decimalToMoney(summary.totalExpense),
        closingBalance: decimalToMoney(summary.closingBalance),
        payload: summary.payload,
      }, tx);
      await auditService.record({
        actorId: actor.id,
        action: "reconciliation.generate",
        entityType: "ReconciliationReport",
        entityId: report.id,
        summary: `Generated reconciliation draft for ${report.event.title}`,
        context: {
          eventId: report.event.id,
          status: report.status,
          warningCount: summary.payload.warnings.length,
        },
        ...auditMetadata,
      }, tx);
      return mapReconciliationReport(report);
    }, actor);
  },

  async reviewReport(actor: AuthenticatedUser, reportId: string, auditMetadata?: AuditMetadata) {
    return governanceTransaction(async (tx) => {
      const report = await reconciliationRepository.findReportById(reportId, tx);
      if (!report) {
        throw new AppError(404, "Reconciliation report not found.");
      }
      assertReconciliationManagementPermissions(actor, report.eventId);
      if (report.status !== ReconciliationState.DRAFT) {
        throw new AppError(409, "Only draft reconciliation reports can be marked as reviewed.");
      }
      assertReportIsFresh(report);
      assertReportEventSnapshotIsCurrent(report);
      await assertLatestReport(report, tx);
      const reviewedReport = await reconciliationRepository.updateReportStatus(reportId, {
        status: ReconciliationState.REVIEWED,
        reviewedById: actor.id,
      }, tx);
      await auditService.record({
        actorId: actor.id,
        action: "reconciliation.review",
        entityType: "ReconciliationReport",
        entityId: reviewedReport.id,
        summary: `Reviewed reconciliation report for ${reviewedReport.event.title}`,
        context: {
          eventId: reviewedReport.event.id,
          previousStatus: report.status,
          nextStatus: reviewedReport.status,
        },
        ...auditMetadata,
      }, tx);
      return mapReconciliationReport(reviewedReport);
    }, actor);
  },

  async finalizeReport(actor: AuthenticatedUser, reportId: string, auditMetadata?: AuditMetadata) {
    return governanceTransaction(async (tx) => {
      const report = await reconciliationRepository.findReportById(reportId, tx);
      if (!report) {
        throw new AppError(404, "Reconciliation report not found.");
      }
      assertReconciliationFinalizePermissions(actor, report.eventId);
      if (report.status !== ReconciliationState.REVIEWED) {
        throw new AppError(409, "Only reviewed reconciliation reports can be finalized.");
      }
      assertReportIsFresh(report);
      assertReportEventSnapshotIsCurrent(report);
      await assertLatestReport(report, tx);
      const event = await eventsRepository.findById(report.eventId, tx);
      if (!event) {
        throw new AppError(404, "Event not found.");
      }
      await assertNoDirectPaymentCloseBlockers(event, tx, "Finalizing this reconciliation report");
      const finalizedReport = await reconciliationRepository.updateReportStatus(reportId, {
        status: ReconciliationState.FINALIZED,
        reviewedById: report.reviewedBy ? undefined : actor.id,
        finalizedAt: new Date(),
      }, tx);
      await auditService.record({
        actorId: actor.id,
        action: "reconciliation.finalize",
        entityType: "ReconciliationReport",
        entityId: finalizedReport.id,
        summary: `Finalized reconciliation report for ${finalizedReport.event.title}`,
        context: {
          eventId: finalizedReport.event.id,
          previousStatus: report.status,
          nextStatus: finalizedReport.status,
          warningCount: getReconciliationPayload(finalizedReport).warnings.length,
        },
        ...auditMetadata,
      }, tx);
      return mapReconciliationReport(finalizedReport);
    }, actor);
  },
};
