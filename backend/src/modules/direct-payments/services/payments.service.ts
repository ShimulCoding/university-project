import {
  ApprovalDecisionType,
  DocumentCategory,
  EventVendorState,
  ExpenseRecordState,
  ExpenseRoute,
  FinancialOperation,
  Prisma,
  RequestState,
  RoleCode,
} from "@prisma/client";
import type { VendorPayoutMethod } from "@prisma/client";

import { prisma } from "../../../config/prisma";
import { documentDirectories, uploadRules } from "../../../config/uploads";
import type { AuthenticatedUser } from "../../../types/auth";
import { AppError } from "../../../utils/app-error";
import {
  assertEventScopedOperationalAccess,
  eventScopedInternalRoles,
  hasEventScopedRole,
} from "../../../utils/event-scope";
import {
  financialInputHash,
  financialRequestKey,
  financialTransaction,
  findFinancialReplay,
  readCompletedFinancialSubmission,
  recordFinancialResult,
} from "../../../utils/financial-idempotency";
import type { FinancialSubmission } from "../../../utils/financial-idempotency";
import { governanceTransaction } from "../../../utils/governance-transaction";
import { cleanupStoredUploads, storeValidatedUploads } from "../../../utils/upload-utils";
import type { StoredUpload } from "../../../utils/upload-utils";
import { auditService } from "../../audit/services/audit.service";
import type { AuditMetadata } from "../../audit/types/audit.types";
import { reconciliationRepository } from "../../reconciliation/repositories/reconciliation.repository";
import { assertBooksOpen, assertControlledEvent } from "../direct-payments.access";
import { directPaymentInclude, mapDirectPayment } from "../direct-payments.mappers";
import { dhakaDate, fitsWithinLimit, normalizeReference } from "../direct-payment-rules";

type Client = Prisma.TransactionClient;

export type PaymentInput = {
  expenseRequestId: string;
  invoiceNumber: string;
  invoiceDate: Date;
  invoiceTotal: string;
  amount: string;
  paymentMethod: VendorPayoutMethod;
  transactionReference: string;
  paidAt: Date;
  description: string;
};

export type PaymentFiles = {
  invoiceDocument?: Express.Multer.File | undefined;
  paymentProof?: Express.Multer.File | undefined;
};

const financeOnly = "Only the Finance Controller assigned to this event can record its payments.";
const notVoided = { not: ExpenseRecordState.VOIDED };

function assertFinanceController(actor: AuthenticatedUser, eventId: string) {
  assertEventScopedOperationalAccess(actor, eventId, [RoleCode.FINANCIAL_CONTROLLER], financeOnly);
}

// An unknown request answers exactly like a foreign one, so request ids cannot be probed through this route.
async function resolvePaymentEventId(actor: AuthenticatedUser, expenseRequestId: string) {
  const request = await prisma.expenseRequest.findUnique({ where: { id: expenseRequestId }, select: { eventId: true } });
  if (!request) throw new AppError(403, financeOnly);
  assertFinanceController(actor, request.eventId);
  return request.eventId;
}

function loadPaymentById(id: string, client: Client) {
  return client.expenseRecord.findUnique({ where: { id }, include: directPaymentInclude });
}

// A caller with no team role on the payment's event gets the same 404 as an unknown id.
async function loadApproverPayment(tx: Client, actor: AuthenticatedUser, expenseRecordId: string) {
  const row = await loadPaymentById(expenseRecordId, tx);
  if (!row || !hasEventScopedRole(actor, row.eventId, [...eventScopedInternalRoles])) {
    throw new AppError(404, "Payment not found.");
  }
  assertEventScopedOperationalAccess(actor, row.eventId, [RoleCode.ORGANIZATIONAL_APPROVER]);
  return row;
}

// PostgreSQL has already aborted the transaction when this runs, so the caller answers outside it.
function duplicateConflict(error: unknown): AppError | null {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return null;
  const unique = error.code === "P2002" || (error.code === "P2010" && String(error.meta?.code) === "23505");
  if (!unique) return null;
  const detail = `${JSON.stringify(error.meta ?? {})} ${error.message}`;
  if (/transaction_reference|normalizedTransactionReference/i.test(detail)) {
    return new AppError(409, "This transaction reference is already used by another payment.");
  }
  if (/evidence_sha256|contentSha256/i.test(detail)) {
    return new AppError(409, "This file is already used as evidence for another payment.");
  }
  if (/normalizedInvoiceNumber/i.test(detail)) {
    return new AppError(409, "This invoice number is already recorded for this vendor.");
  }
  return new AppError(409, "This payment duplicates an existing record.");
}

function documentData(upload: StoredUpload, actorId: string) {
  return {
    category: upload.category,
    originalName: upload.originalName,
    mimeType: upload.mimeType,
    storedName: upload.storedName,
    relativePath: upload.relativePath,
    sizeBytes: BigInt(upload.sizeBytes),
    contentSha256: upload.contentSha256,
    uploadedById: actorId,
  };
}

async function assertPaymentFits(
  tx: Client,
  request: { id: string; amount: Prisma.Decimal },
  invoice: { id: string; totalAmount: Prisma.Decimal } | null,
  input: PaymentInput,
) {
  const paidOnRequest = await tx.expenseRecord.aggregate({
    _sum: { amount: true },
    where: { expenseRequestId: request.id, state: notVoided },
  });
  if (!fitsWithinLimit(request.amount, [paidOnRequest._sum.amount ?? 0, input.amount])) {
    throw new AppError(409, "Payments on this request cannot exceed the approved amount.");
  }

  // An invoice counts once however many instalments share it, and not at all once its payments are voided.
  const otherInvoices = await tx.vendorInvoice.aggregate({
    _sum: { totalAmount: true },
    where: {
      expenseRequestId: request.id,
      expenseRecords: { some: { state: notVoided } },
      ...(invoice ? { id: { not: invoice.id } } : {}),
    },
  });
  if (!fitsWithinLimit(request.amount, [otherInvoices._sum.totalAmount ?? 0, input.invoiceTotal])) {
    throw new AppError(409, "Invoices on this request cannot exceed the approved amount.");
  }

  const paidOnInvoice = invoice
    ? await tx.expenseRecord.aggregate({ _sum: { amount: true }, where: { vendorInvoiceId: invoice.id, state: notVoided } })
    : null;
  if (!fitsWithinLimit(input.invoiceTotal, [paidOnInvoice?._sum.amount ?? 0, input.amount])) {
    throw new AppError(409, "Payments on this invoice cannot exceed the invoice total.");
  }
}

async function createPayment(
  tx: Client,
  actor: AuthenticatedUser,
  eventId: string,
  input: PaymentInput,
  uploads: { invoice: StoredUpload | undefined; proof: StoredUpload },
  submission: FinancialSubmission,
  metadata: AuditMetadata,
) {
  const request = await tx.expenseRequest.findUnique({
    where: { id: input.expenseRequestId },
    include: {
      event: { select: { directPaymentRequired: true, status: true } },
      eventVendor: { include: { vendor: true } },
      approvalDecisions: {
        where: { decision: ApprovalDecisionType.APPROVED },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { createdAt: true },
      },
    },
  });
  if (!request || request.eventId !== eventId) throw new AppError(403, financeOnly);
  assertControlledEvent(request.event);
  assertBooksOpen(request.event);

  const [approval] = request.approvalDecisions;
  if (request.state !== RequestState.APPROVED || request.route !== ExpenseRoute.VENDOR || !approval) {
    throw new AppError(409, "Only an approved vendor request can be paid.");
  }
  if (request.closedOutAt) throw new AppError(409, "This request is closed out and cannot take more payments.");

  const { eventVendor } = request;
  if (!eventVendor || eventVendor.eventId !== eventId || eventVendor.state !== EventVendorState.APPROVED) {
    throw new AppError(409, "This vendor is no longer approved for the event.");
  }
  if (eventVendor.vendor.payoutMethod !== input.paymentMethod) {
    throw new AppError(409, "The payment method must match the vendor's payout method.");
  }

  const paidOn = dhakaDate(input.paidAt);
  if (paidOn < dhakaDate(approval.createdAt)) throw new AppError(409, "The payment date cannot be before the approval date.");
  if (paidOn > dhakaDate(new Date())) throw new AppError(409, "The payment date cannot be in the future.");

  const normalizedInvoiceNumber = normalizeReference(input.invoiceNumber);
  const existingInvoice = await tx.vendorInvoice.findUnique({
    where: { vendorId_normalizedInvoiceNumber: { vendorId: eventVendor.vendorId, normalizedInvoiceNumber } },
  });
  if (existingInvoice) {
    if (existingInvoice.expenseRequestId !== request.id) throw new AppError(409, "This invoice number already belongs to another expense request.");
    if (!existingInvoice.totalAmount.eq(input.invoiceTotal)) throw new AppError(409, "The invoice total must match the invoice on record.");
    if (uploads.invoice) throw new AppError(409, "This invoice is already on record; do not attach it again.");
  } else if (!uploads.invoice) {
    throw new AppError(400, "Attach the invoice document for a new invoice number.");
  }

  await assertPaymentFits(tx, request, existingInvoice, input);

  // Duplicate references and evidence files are refused by the database indexes these writes touch.
  const invoice = existingInvoice ?? await tx.vendorInvoice.create({
    data: {
      eventId,
      expenseRequestId: request.id,
      vendorId: eventVendor.vendorId,
      invoiceNumber: input.invoiceNumber,
      normalizedInvoiceNumber,
      invoiceDate: input.invoiceDate,
      totalAmount: input.invoiceTotal,
      recordedById: actor.id,
    },
  });
  if (uploads.invoice) {
    await tx.supportingDocument.create({ data: { ...documentData(uploads.invoice, actor.id), vendorInvoiceId: invoice.id } });
  }

  const record = await tx.expenseRecord.create({
    data: {
      eventId,
      expenseRequestId: request.id,
      recordedById: actor.id,
      amount: input.amount,
      category: request.category,
      description: input.description,
      state: ExpenseRecordState.RECORDED,
      paidAt: input.paidAt,
      paymentMethod: input.paymentMethod,
      transactionReference: input.transactionReference,
      normalizedTransactionReference: normalizeReference(input.transactionReference),
      vendorInvoiceId: invoice.id,
    },
  });
  await tx.supportingDocument.create({ data: { ...documentData(uploads.proof, actor.id), expenseRecordId: record.id } });

  const stale = await reconciliationRepository.markReportsStaleForEvent({
    eventId,
    reason: "A vendor payment was recorded; reconciliation must be regenerated.",
    staledAt: new Date(),
  }, tx);
  await auditService.record({
    actorId: actor.id,
    eventId,
    action: "direct_payments.record",
    entityType: "ExpenseRecord",
    entityId: record.id,
    summary: `Recorded a payment to ${eventVendor.vendor.legalName}`,
    context: {
      expenseRequestId: request.id,
      vendorInvoiceId: invoice.id,
      amount: record.amount.toFixed(2),
      paymentMethod: input.paymentMethod,
      normalizedTransactionReference: record.normalizedTransactionReference,
      staleReconciliationReports: stale.count,
    },
    ...metadata,
  }, tx);
  await recordFinancialResult(tx, submission, record.id);

  const created = await loadPaymentById(record.id, tx);
  if (!created) throw new AppError(500, "Failed to reload the recorded payment.");
  return created;
}

export const paymentsService = {
  async recordPayment(actor: AuthenticatedUser, input: PaymentInput, files: PaymentFiles, requestKey: string, metadata: AuditMetadata) {
    const eventId = await resolvePaymentEventId(actor, input.expenseRequestId);
    const { invoiceDocument, paymentProof } = files;
    if (!paymentProof) throw new AppError(400, "Attach the payment proof.");

    const attachments = invoiceDocument ? [invoiceDocument, paymentProof] : [paymentProof];
    const submission: FinancialSubmission = {
      actorId: actor.id,
      eventId,
      operation: FinancialOperation.VENDOR_PAYMENT_CREATE,
      key: financialRequestKey(requestKey),
      inputHash: financialInputHash([
        input.expenseRequestId,
        normalizeReference(input.invoiceNumber),
        input.invoiceDate.toISOString(),
        new Prisma.Decimal(input.invoiceTotal).toFixed(2),
        new Prisma.Decimal(input.amount).toFixed(2),
        input.paymentMethod,
        normalizeReference(input.transactionReference),
        input.paidAt.toISOString(),
        input.description,
        Boolean(invoiceDocument),
      ], attachments),
    };
    const readCompleted = () => readCompletedFinancialSubmission(actor, submission, () => assertFinanceController(actor, eventId), loadPaymentById);

    const completed = await readCompleted();
    if (completed) return mapDirectPayment(completed);

    const stored = await storeValidatedUploads(attachments, {
      category: DocumentCategory.SUPPORTING_DOCUMENT,
      destinationDir: documentDirectories.SUPPORTING_DOCUMENT,
      rule: uploadRules.SUPPORTING_DOCUMENT,
      documentName: "payment evidence",
    });
    const uploads = { invoice: invoiceDocument ? stored[0] : undefined, proof: stored[stored.length - 1] as StoredUpload };

    try {
      const result = await financialTransaction(actor, async (tx) => {
        assertFinanceController(actor, eventId);
        const replayId = await findFinancialReplay(tx, submission);
        if (replayId) {
          const original = await loadPaymentById(replayId, tx);
          if (!original || original.eventId !== eventId) throw new AppError(500, "Financial submission result is unavailable.");
          return { payment: original, created: false };
        }
        return { payment: await createPayment(tx, actor, eventId, input, uploads, submission, metadata), created: true };
      });
      if (!result.created) await cleanupStoredUploads(stored);
      return mapDirectPayment(result.payment);
    } catch (error) {
      await cleanupStoredUploads(stored);
      const conflict = duplicateConflict(error);
      if (!conflict) throw error;
      // A double submission collides on these same indexes; the winner's result is the answer to both.
      const original = await readCompleted();
      if (original) return mapDirectPayment(original);
      throw conflict;
    }
  },

  async confirmPayment(actor: AuthenticatedUser, expenseRecordId: string, metadata: AuditMetadata) {
    return governanceTransaction(async (tx) => {
      const payment = await loadApproverPayment(tx, actor, expenseRecordId);
      if (!payment.vendorInvoiceId) throw new AppError(409, "Only a vendor payment can be confirmed here.");
      if (payment.state !== ExpenseRecordState.RECORDED) throw new AppError(409, "Only a payment awaiting confirmation can be confirmed.");
      if (payment.recordedById === actor.id) throw new AppError(409, "The account that recorded this payment cannot confirm it.");

      const confirmedAt = new Date();
      await tx.expenseRecord.update({
        where: { id: payment.id },
        data: { state: ExpenseRecordState.SETTLED, confirmedById: actor.id, confirmedAt },
      });
      const stale = await reconciliationRepository.markReportsStaleForEvent({
        eventId: payment.eventId,
        reason: `Payment ${payment.id} was confirmed; reconciliation must be regenerated.`,
        staledAt: confirmedAt,
      }, tx);
      await auditService.record({
        actorId: actor.id,
        eventId: payment.eventId,
        action: "direct_payments.confirm",
        entityType: "ExpenseRecord",
        entityId: payment.id,
        summary: "Confirmed a vendor payment against the statement",
        context: {
          previousState: payment.state,
          nextState: ExpenseRecordState.SETTLED,
          amount: payment.amount.toFixed(2),
          staleReconciliationReports: stale.count,
        },
        ...metadata,
      }, tx);

      const updated = await loadPaymentById(payment.id, tx);
      if (!updated) throw new AppError(500, "Failed to reload the confirmed payment.");
      return mapDirectPayment(updated);
    }, actor);
  },

  async rejectPayment(actor: AuthenticatedUser, expenseRecordId: string, reason: string, metadata: AuditMetadata) {
    return governanceTransaction(async (tx) => {
      const payment = await loadApproverPayment(tx, actor, expenseRecordId);
      if (payment.cashAdvanceLineId) throw new AppError(409, "A cash advance receipt cannot be rejected here.");
      if (!payment.vendorInvoiceId) throw new AppError(409, "Only a vendor payment can be rejected here.");
      if (payment.state === ExpenseRecordState.VOIDED) throw new AppError(409, "This payment is already voided.");
      assertBooksOpen(await tx.event.findUniqueOrThrow({ where: { id: payment.eventId }, select: { status: true } }));

      await tx.expenseRecord.update({ where: { id: payment.id }, data: { state: ExpenseRecordState.VOIDED, voidReason: reason } });
      // The proof row stays as history; releasing its hash lets the true file back onto the corrected payment.
      const released = await tx.supportingDocument.updateMany({
        where: { expenseRecordId: payment.id, contentSha256: { not: null } },
        data: { contentSha256: null },
      });
      const stale = await reconciliationRepository.markReportsStaleForEvent({
        eventId: payment.eventId,
        reason: `Payment ${payment.id} was rejected; reconciliation must be regenerated.`,
        staledAt: new Date(),
      }, tx);
      await auditService.record({
        actorId: actor.id,
        eventId: payment.eventId,
        action: "direct_payments.reject",
        entityType: "ExpenseRecord",
        entityId: payment.id,
        summary: "Rejected a vendor payment",
        context: {
          reason,
          previousState: payment.state,
          nextState: ExpenseRecordState.VOIDED,
          amount: payment.amount.toFixed(2),
          releasedProofHashes: released.count,
          staleReconciliationReports: stale.count,
        },
        ...metadata,
      }, tx);

      const updated = await loadPaymentById(payment.id, tx);
      if (!updated) throw new AppError(500, "Failed to reload the rejected payment.");
      return mapDirectPayment(updated);
    }, actor);
  },
};
