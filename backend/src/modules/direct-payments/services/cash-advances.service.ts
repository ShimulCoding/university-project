import {
  AccountStatus,
  CashAdvanceState,
  CashLineState,
  DocumentCategory,
  ExpensePaymentMethod,
  ExpenseRecordState,
  ExpenseRoute,
  Prisma,
  ReceiptCheckOutcome,
  RequestState,
  RoleCode,
} from "@prisma/client";

import { financePolicy } from "../../../config/finance-policy";
import { prisma } from "../../../config/prisma";
import { documentDirectories, uploadRules } from "../../../config/uploads";
import type { AuthenticatedUser } from "../../../types/auth";
import { AppError } from "../../../utils/app-error";
import {
  assertEventScopedOperationalAccess,
  eventScopedInternalRoles,
  hasEventScopedRole,
} from "../../../utils/event-scope";
import { governanceTransaction } from "../../../utils/governance-transaction";
import { cleanupStoredUploads, storeValidatedUpload } from "../../../utils/upload-utils";
import { auditService } from "../../audit/services/audit.service";
import type { AuditMetadata } from "../../audit/types/audit.types";
import { reconciliationRepository } from "../../reconciliation/repositories/reconciliation.repository";
import { assertBooksOpen, assertControlledEvent } from "../direct-payments.access";
import { cashAdvanceInclude, mapCashAdvance } from "../direct-payments.mappers";
import type { CashAdvanceRow } from "../direct-payments.mappers";
import {
  dhakaDate,
  fitsWithinLimit,
  isAdvanceBalanced,
  maxReceiptLinesPerAdvance,
  normalizePhone,
  normalizeReference,
  pickReceiptSample,
} from "../direct-payment-rules";

type Client = Prisma.TransactionClient;

export type IssueAdvanceInput = { expenseRequestId: string; custodianId: string; issueReference: string };
export type CashLineInput = {
  description: string;
  merchantName: string;
  merchantPhone: string;
  receiptNumber?: string | undefined;
  receiptDate: Date;
  amount: string;
};
export type ReceiptCheckInput = { outcome: ReceiptCheckOutcome; note?: string | undefined };
export type CashReturnInput = { returnedAmount: string; returnReference: string };
export type SettleAdvanceInput = {
  lineDecisions: Array<{ lineId: string; accepted: boolean; note?: string | undefined }>;
};

const custodianRoles: RoleCode[] = [RoleCode.EVENT_ADMIN, RoleCode.EVENT_MANAGEMENT_USER];
const reviewerRoles: RoleCode[] = [RoleCode.FINANCIAL_CONTROLLER, RoleCode.ORGANIZATIONAL_APPROVER];
const custodianOnly = "Only the custodian of this advance can do this.";
const notFound = "Cash advance not found.";

// A caller with no team role on the advance's event gets the same 404 as an unknown id, so ids cannot be probed.
async function loadAdvance(client: Client | typeof prisma, actor: AuthenticatedUser, cashAdvanceId: string) {
  const row = await client.cashAdvance.findUnique({ where: { id: cashAdvanceId }, include: cashAdvanceInclude });
  if (!row || !hasEventScopedRole(actor, row.eventId, [...eventScopedInternalRoles])) {
    throw new AppError(404, notFound);
  }
  return row;
}

async function loadLineAdvance(tx: Client, actor: AuthenticatedUser, lineId: string) {
  const owner = await tx.cashAdvanceLine.findUnique({ where: { id: lineId }, select: { cashAdvanceId: true } });
  if (!owner) throw new AppError(404, notFound);
  const advance = await loadAdvance(tx, actor, owner.cashAdvanceId);
  const line = advance.lines.find((row) => row.id === lineId);
  if (!line) throw new AppError(404, notFound);
  return { advance, line };
}

async function reloadAdvance(tx: Client, cashAdvanceId: string) {
  return tx.cashAdvance.findUniqueOrThrow({ where: { id: cashAdvanceId }, include: cashAdvanceInclude });
}

function assertCustodian(actor: AuthenticatedUser, advance: CashAdvanceRow) {
  assertEventScopedOperationalAccess(actor, advance.eventId, custodianRoles, custodianOnly);
  if (advance.custodianId !== actor.id) throw new AppError(403, custodianOnly);
}

// Whoever holds the cash never reviews it, even if they later gain a finance or approver role.
function assertReviewer(actor: AuthenticatedUser, advance: CashAdvanceRow, role: RoleCode) {
  assertEventScopedOperationalAccess(actor, advance.eventId, [role]);
  if (advance.custodianId === actor.id) throw new AppError(409, "The custodian of this advance cannot review it.");
}

function assertAwaitingReview(advance: CashAdvanceRow) {
  if (advance.state !== CashAdvanceState.SUBMITTED) throw new AppError(409, "This advance is not awaiting review.");
}

function assertOpenForReceipts(advance: CashAdvanceRow) {
  if (advance.state !== CashAdvanceState.ISSUED && advance.state !== CashAdvanceState.RETURNED_FOR_CORRECTION) {
    throw new AppError(409, "Receipts can change only before the advance is submitted.");
  }
}

// Receipt days are calendar dates, so they are compared with the Dhaka date of each moment.
function assertReceiptDate(receiptDate: Date, advance: CashAdvanceRow, now: Date) {
  const day = receiptDate.toISOString().slice(0, 10);
  if (day < dhakaDate(advance.issuedAt)) throw new AppError(409, "A receipt cannot be dated before the advance was issued.");
  if (day > dhakaDate(now)) throw new AppError(409, "A receipt cannot be dated in the future.");
}

// PostgreSQL has already aborted the transaction when this runs, so the caller answers outside it.
function duplicateConflict(error: unknown): AppError | null {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return null;
  const unique = error.code === "P2002" || (error.code === "P2010" && String(error.meta?.code) === "23505");
  if (!unique) return null;
  const detail = `${JSON.stringify(error.meta ?? {})} ${error.message}`;
  if (/merchant_receipt|normalizedReceiptNumber/i.test(detail)) {
    return new AppError(409, "This merchant's receipt number is already recorded.");
  }
  if (/evidence_sha256|contentSha256/i.test(detail)) {
    return new AppError(409, "This receipt file has already been used.");
  }
  if (/one_open_per_custodian|custodianId/i.test(detail)) {
    return new AppError(409, "This custodian already holds an open cash advance.");
  }
  if (/expenseRequestId/i.test(detail)) return new AppError(409, "This request already has a cash advance.");
  return new AppError(409, "This cash advance duplicates an existing record.");
}

async function refusingDuplicates<T>(action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    throw duplicateConflict(error) ?? error;
  }
}

async function assertEligibleCustodian(tx: Client, eventId: string, custodianId: string) {
  const assignments = await tx.eventTeamMember.findMany({
    where: {
      eventId,
      userId: custodianId,
      revokedAt: null,
      user: {
        status: AccountStatus.ACTIVE,
        roles: { none: { revokedAt: null, role: { code: RoleCode.SYSTEM_ADMIN } } },
      },
    },
    select: { roleCode: true },
  });
  const held = assignments.map((assignment) => assignment.roleCode);
  if (!held.some((role) => custodianRoles.includes(role)) || held.some((role) => reviewerRoles.includes(role))) {
    throw new AppError(409, "The custodian must be an Event Admin or Event Manager on this event, with no finance or approver role.");
  }
  const open = await tx.cashAdvance.count({ where: { custodianId, state: { not: CashAdvanceState.SETTLED } } });
  if (open > 0) throw new AppError(409, "This custodian already holds an open cash advance.");
}

export const cashAdvancesService = {
  async list(actor: AuthenticatedUser, eventId: string) {
    assertEventScopedOperationalAccess(actor, eventId, [...eventScopedInternalRoles]);
    const seesAll = hasEventScopedRole(actor, eventId, reviewerRoles);
    const rows = await prisma.cashAdvance.findMany({
      where: { eventId, ...(seesAll ? {} : { custodianId: actor.id }) },
      include: cashAdvanceInclude,
      orderBy: { issuedAt: "desc" },
    });
    return rows.map((row) => mapCashAdvance(row, actor));
  },

  async get(actor: AuthenticatedUser, cashAdvanceId: string) {
    const advance = await loadAdvance(prisma, actor, cashAdvanceId);
    assertEventScopedOperationalAccess(actor, advance.eventId, [...reviewerRoles, ...custodianRoles]);
    if (!hasEventScopedRole(actor, advance.eventId, reviewerRoles) && advance.custodianId !== actor.id) {
      throw new AppError(403, "Only finance, the approver and the custodian can open this advance.");
    }
    return mapCashAdvance(advance, actor);
  },

  async issue(actor: AuthenticatedUser, input: IssueAdvanceInput, metadata: AuditMetadata) {
    return refusingDuplicates(() => governanceTransaction(async (tx) => {
      const request = await tx.expenseRequest.findUnique({
        where: { id: input.expenseRequestId },
        include: { event: { select: { directPaymentRequired: true, status: true } } },
      });
      if (!request || !hasEventScopedRole(actor, request.eventId, [...eventScopedInternalRoles])) {
        throw new AppError(404, "Expense request not found.");
      }
      assertEventScopedOperationalAccess(actor, request.eventId, [RoleCode.FINANCIAL_CONTROLLER]);
      assertControlledEvent(request.event);
      assertBooksOpen(request.event);

      if (request.state !== RequestState.APPROVED || request.route !== ExpenseRoute.CASH_ADVANCE) {
        throw new AppError(409, "Only an approved cash request can fund an advance.");
      }
      if (request.closedOutAt) throw new AppError(409, "This cash request was closed out, so it can no longer fund an advance.");
      if (await tx.cashAdvance.count({ where: { expenseRequestId: request.id } }) > 0) {
        throw new AppError(409, "This request already has a cash advance.");
      }
      if (!fitsWithinLimit(financePolicy.maxCashAdvance, [request.amount])) {
        throw new AppError(409, `A cash advance cannot exceed ${financePolicy.maxCashAdvance}.`);
      }
      const issued = await tx.cashAdvance.aggregate({ _sum: { amount: true }, where: { eventId: request.eventId } });
      if (!fitsWithinLimit(financePolicy.maxEventCashAdvances, [issued._sum.amount ?? 0, request.amount])) {
        throw new AppError(409, `Cash advances for this event cannot exceed ${financePolicy.maxEventCashAdvances} in total.`);
      }
      await assertEligibleCustodian(tx, request.eventId, input.custodianId);

      const advance = await tx.cashAdvance.create({
        data: {
          eventId: request.eventId,
          expenseRequestId: request.id,
          custodianId: input.custodianId,
          amount: request.amount,
          issuedById: actor.id,
          issueReference: input.issueReference,
        },
        include: cashAdvanceInclude,
      });
      await auditService.record({
        actorId: actor.id,
        eventId: request.eventId,
        action: "cash_advances.issue",
        entityType: "CashAdvance",
        entityId: advance.id,
        summary: "Issued a cash advance",
        context: {
          expenseRequestId: request.id,
          custodianId: input.custodianId,
          amount: advance.amount.toFixed(2),
          issueReference: input.issueReference,
        },
        ...metadata,
      }, tx);
      return mapCashAdvance(advance, actor);
    }, actor));
  },

  // Used by the upload route before the multipart body is read, and again before the file is stored.
  async assertReceiptUploadAccess(actor: AuthenticatedUser, cashAdvanceId: string) {
    const advance = await loadAdvance(prisma, actor, cashAdvanceId);
    assertCustodian(actor, advance);
    assertBooksOpen(advance.event);
    assertOpenForReceipts(advance);
    return advance;
  },

  async addLine(actor: AuthenticatedUser, cashAdvanceId: string, input: CashLineInput, file: Express.Multer.File | undefined, metadata: AuditMetadata) {
    if (!file) throw new AppError(400, "Attach the receipt.");
    const current = await this.assertReceiptUploadAccess(actor, cashAdvanceId);
    assertReceiptDate(input.receiptDate, current, new Date());

    const stored = await storeValidatedUpload(file, {
      category: DocumentCategory.SUPPORTING_DOCUMENT,
      destinationDir: documentDirectories.SUPPORTING_DOCUMENT,
      rule: uploadRules.SUPPORTING_DOCUMENT,
      documentName: "cash receipts",
    });
    try {
      return await refusingDuplicates(() => governanceTransaction(async (tx) => {
        const advance = await loadAdvance(tx, actor, cashAdvanceId);
        assertCustodian(actor, advance);
        assertBooksOpen(advance.event);
        assertOpenForReceipts(advance);
        assertReceiptDate(input.receiptDate, advance, new Date());
        if (advance.lines.length >= maxReceiptLinesPerAdvance) {
          throw new AppError(409, `An advance can hold at most ${maxReceiptLinesPerAdvance} receipts.`);
        }

        // Duplicate receipts and files are refused by the database indexes these writes touch.
        const line = await tx.cashAdvanceLine.create({
          data: {
            cashAdvanceId,
            description: input.description,
            merchantName: input.merchantName,
            merchantPhone: input.merchantPhone,
            normalizedMerchantPhone: normalizePhone(input.merchantPhone),
            receiptNumber: input.receiptNumber ?? null,
            normalizedReceiptNumber: input.receiptNumber ? normalizeReference(input.receiptNumber) : null,
            receiptDate: input.receiptDate,
            amount: input.amount,
          },
        });
        const document = await tx.supportingDocument.create({
          data: {
            category: stored.category,
            originalName: stored.originalName,
            mimeType: stored.mimeType,
            storedName: stored.storedName,
            relativePath: stored.relativePath,
            sizeBytes: BigInt(stored.sizeBytes),
            contentSha256: stored.contentSha256,
            uploadedById: actor.id,
            cashAdvanceLineId: line.id,
          },
        });
        await auditService.record({
          actorId: actor.id,
          eventId: advance.eventId,
          action: "cash_advances.add_line",
          entityType: "CashAdvanceLine",
          entityId: line.id,
          summary: `Added a cash receipt from ${line.merchantName}`,
          context: { cashAdvanceId, amount: line.amount.toFixed(2), documentId: document.id, contentSha256: stored.contentSha256 },
          ...metadata,
        }, tx);
        return mapCashAdvance(await reloadAdvance(tx, cashAdvanceId), actor);
      }, actor));
    } catch (error) {
      await cleanupStoredUploads([stored]);
      throw error;
    }
  },

  async removeLine(actor: AuthenticatedUser, lineId: string, metadata: AuditMetadata) {
    await governanceTransaction(async (tx) => {
      const { advance, line } = await loadLineAdvance(tx, actor, lineId);
      assertCustodian(actor, advance);
      assertBooksOpen(advance.event);
      assertOpenForReceipts(advance);
      if (line.drawnAt) throw new AppError(409, "A receipt already drawn for checking cannot be removed.");

      const documents = await tx.supportingDocument.findMany({
        where: { cashAdvanceLineId: line.id },
        select: { id: true, contentSha256: true },
      });
      // Marked, never deleted. Clearing the fingerprint and the mark release the
      // file and the receipt number, so a corrected line can use them again; the
      // audit entry keeps the original fingerprint.
      await tx.supportingDocument.updateMany({ where: { cashAdvanceLineId: line.id }, data: { contentSha256: null } });
      await tx.cashAdvanceLine.update({ where: { id: line.id }, data: { removedAt: new Date() } });
      await auditService.record({
        actorId: actor.id,
        eventId: advance.eventId,
        action: "cash_advances.remove_line",
        entityType: "CashAdvanceLine",
        entityId: line.id,
        summary: `Removed a cash receipt from ${line.merchantName}`,
        context: {
          cashAdvanceId: advance.id,
          amount: line.amount.toFixed(2),
          documents: documents.map(({ id, contentSha256 }) => ({ id, contentSha256 })),
        },
        ...metadata,
      }, tx);
    }, actor);
  },

  async submit(actor: AuthenticatedUser, cashAdvanceId: string, metadata: AuditMetadata) {
    return governanceTransaction(async (tx) => {
      const advance = await loadAdvance(tx, actor, cashAdvanceId);
      assertCustodian(actor, advance);
      assertBooksOpen(advance.event);
      if (advance.state !== CashAdvanceState.ISSUED && advance.state !== CashAdvanceState.RETURNED_FOR_CORRECTION) {
        throw new AppError(409, "This advance has already been submitted.");
      }
      const now = new Date();
      for (const line of advance.lines) assertReceiptDate(line.receiptDate, advance, now);

      // Each submission draws only from receipts no earlier draw has seen. With no receipts it draws nothing.
      const pool = advance.lines.filter((line) => !line.drawnAt).map((line) => line.id);
      const picked = pickReceiptSample(pool);
      await tx.cashAdvanceLine.updateMany({ where: { id: { in: pool } }, data: { drawnAt: now } });
      await tx.cashAdvanceLine.updateMany({ where: { id: { in: picked } }, data: { checkSelected: true } });
      await tx.cashAdvance.update({
        where: { id: advance.id },
        data: { state: CashAdvanceState.SUBMITTED, submittedAt: now, sendBackNote: null },
      });
      // The audit trail records how many were drawn, never which, because organizers can read it.
      await auditService.record({
        actorId: actor.id,
        eventId: advance.eventId,
        action: "cash_advances.submit",
        entityType: "CashAdvance",
        entityId: advance.id,
        summary: "Submitted a cash advance for review",
        context: { previousState: advance.state, receiptCount: advance.lines.length, drawnFrom: pool.length, sampleSize: picked.length },
        ...metadata,
      }, tx);
      return mapCashAdvance(await reloadAdvance(tx, advance.id), actor);
    }, actor);
  },

  async checkLine(actor: AuthenticatedUser, lineId: string, input: ReceiptCheckInput, metadata: AuditMetadata) {
    return governanceTransaction(async (tx) => {
      const { advance, line } = await loadLineAdvance(tx, actor, lineId);
      assertReviewer(actor, advance, RoleCode.FINANCIAL_CONTROLLER);
      assertBooksOpen(advance.event);
      assertAwaitingReview(advance);
      if (!line.checkSelected) throw new AppError(409, "Only a receipt picked for checking can be checked.");

      await tx.cashAdvanceLine.update({
        where: { id: line.id },
        data: { checkOutcome: input.outcome, checkNote: input.note ?? null, checkedById: actor.id, checkedAt: new Date() },
      });
      await auditService.record({
        actorId: actor.id,
        eventId: advance.eventId,
        action: "cash_advances.check_line",
        entityType: "CashAdvanceLine",
        entityId: line.id,
        summary: `Recorded a merchant check: ${input.outcome}`,
        context: { cashAdvanceId: advance.id, previousOutcome: line.checkOutcome, outcome: input.outcome, note: input.note ?? null },
        ...metadata,
      }, tx);
      return mapCashAdvance(await reloadAdvance(tx, advance.id), actor);
    }, actor);
  },

  async recordReturn(actor: AuthenticatedUser, cashAdvanceId: string, input: CashReturnInput, metadata: AuditMetadata) {
    return governanceTransaction(async (tx) => {
      const advance = await loadAdvance(tx, actor, cashAdvanceId);
      assertReviewer(actor, advance, RoleCode.FINANCIAL_CONTROLLER);
      assertBooksOpen(advance.event);
      assertAwaitingReview(advance);
      if (!fitsWithinLimit(advance.amount, [input.returnedAmount])) {
        throw new AppError(409, "Returned cash cannot exceed the amount issued.");
      }

      const updated = await tx.cashAdvance.update({
        where: { id: advance.id },
        data: { returnedAmount: input.returnedAmount, returnReference: input.returnReference, returnReceivedById: actor.id },
        include: cashAdvanceInclude,
      });
      await auditService.record({
        actorId: actor.id,
        eventId: advance.eventId,
        action: "cash_advances.return",
        entityType: "CashAdvance",
        entityId: advance.id,
        summary: "Recorded cash returned from an advance",
        context: {
          previousReturnedAmount: advance.returnedAmount.toFixed(2),
          returnedAmount: updated.returnedAmount.toFixed(2),
          returnReference: input.returnReference,
        },
        ...metadata,
      }, tx);
      return mapCashAdvance(updated, actor);
    }, actor);
  },

  async sendBack(actor: AuthenticatedUser, cashAdvanceId: string, note: string, metadata: AuditMetadata) {
    return governanceTransaction(async (tx) => {
      const advance = await loadAdvance(tx, actor, cashAdvanceId);
      assertReviewer(actor, advance, RoleCode.ORGANIZATIONAL_APPROVER);
      assertBooksOpen(advance.event);
      assertAwaitingReview(advance);

      const updated = await tx.cashAdvance.update({
        where: { id: advance.id },
        data: { state: CashAdvanceState.RETURNED_FOR_CORRECTION, sendBackNote: note },
        include: cashAdvanceInclude,
      });
      await auditService.record({
        actorId: actor.id,
        eventId: advance.eventId,
        action: "cash_advances.send_back",
        entityType: "CashAdvance",
        entityId: advance.id,
        summary: "Sent a cash advance back for correction",
        context: { previousState: advance.state, nextState: updated.state, note },
        ...metadata,
      }, tx);
      return mapCashAdvance(updated, actor);
    }, actor);
  },

  async settle(actor: AuthenticatedUser, cashAdvanceId: string, input: SettleAdvanceInput, metadata: AuditMetadata) {
    return governanceTransaction(async (tx) => {
      const advance = await loadAdvance(tx, actor, cashAdvanceId);
      assertReviewer(actor, advance, RoleCode.ORGANIZATIONAL_APPROVER);
      if (advance.issuedById === actor.id) throw new AppError(409, "The account that issued this advance cannot settle it.");
      assertBooksOpen(advance.event);
      assertAwaitingReview(advance);

      const decisions = new Map(input.lineDecisions.map((decision) => [decision.lineId, decision]));
      const decided = advance.lines.flatMap((line) => {
        const decision = decisions.get(line.id);
        return decision ? [{ line, accepted: decision.accepted, note: decision.note ?? null }] : [];
      });
      if (decided.length !== advance.lines.length || input.lineDecisions.length !== advance.lines.length) {
        throw new AppError(409, "Settlement needs exactly one decision for every receipt.");
      }
      if (advance.lines.some((line) => line.checkSelected && line.checkOutcome === ReceiptCheckOutcome.PENDING)) {
        throw new AppError(409, "Every picked receipt must be checked before settlement.");
      }
      for (const { line, accepted, note } of decided) {
        if (accepted && line.checkOutcome === ReceiptCheckOutcome.NOT_CONFIRMED) {
          throw new AppError(409, "A receipt the merchant did not confirm must be rejected.");
        }
        if (accepted && line.checkOutcome === ReceiptCheckOutcome.UNREACHABLE && !note) {
          throw new AppError(409, "Accepting a receipt from an unreachable merchant needs a written reason.");
        }
      }
      const accepted = decided.filter((decision) => decision.accepted);
      const acceptedTotal = accepted.reduce((sum, { line }) => sum.plus(line.amount), new Prisma.Decimal(0));
      if (!isAdvanceBalanced({ issued: advance.amount, acceptedTotal, returned: advance.returnedAmount })) {
        throw new AppError(409, "Accepted receipts plus returned cash must equal the amount issued, so this advance does not balance.");
      }

      const settledAt = new Date();
      for (const { line, accepted: isAccepted, note } of decided) {
        await tx.cashAdvanceLine.update({
          where: { id: line.id },
          data: { state: isAccepted ? CashLineState.ACCEPTED : CashLineState.REJECTED, decisionNote: note },
        });
      }
      await tx.expenseRecord.createMany({
        data: accepted.map(({ line }) => ({
          eventId: advance.eventId,
          expenseRequestId: advance.expenseRequestId,
          recordedById: advance.custodianId,
          amount: line.amount,
          category: advance.expenseRequest.category,
          description: line.description,
          state: ExpenseRecordState.SETTLED,
          paidAt: line.receiptDate,
          paymentMethod: ExpensePaymentMethod.CASH_ADVANCE,
          cashAdvanceLineId: line.id,
          confirmedById: actor.id,
          confirmedAt: settledAt,
        })),
      });
      await tx.cashAdvance.update({
        where: { id: advance.id },
        data: { state: CashAdvanceState.SETTLED, settledById: actor.id, settledAt },
      });
      const stale = await reconciliationRepository.markReportsStaleForEvent({
        eventId: advance.eventId,
        reason: `Cash advance ${advance.id} was settled; reconciliation must be regenerated.`,
        staledAt: settledAt,
      }, tx);
      await auditService.record({
        actorId: actor.id,
        eventId: advance.eventId,
        action: "cash_advances.settle",
        entityType: "CashAdvance",
        entityId: advance.id,
        summary: "Settled a cash advance",
        context: {
          issued: advance.amount.toFixed(2),
          acceptedTotal: acceptedTotal.toFixed(2),
          returned: advance.returnedAmount.toFixed(2),
          acceptedReceipts: accepted.length,
          rejectedReceipts: decided.length - accepted.length,
          staleReconciliationReports: stale.count,
        },
        ...metadata,
      }, tx);
      return mapCashAdvance(await reloadAdvance(tx, advance.id), actor);
    }, actor);
  },
};
