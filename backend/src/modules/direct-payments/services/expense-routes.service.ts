import { DocumentCategory, EventVendorState, ExpenseRecordState, ExpenseRoute, Prisma, RequestState, RoleCode } from "@prisma/client";

import { financePolicy } from "../../../config/finance-policy";
import { prisma } from "../../../config/prisma";
import { documentDirectories, uploadRules } from "../../../config/uploads";
import type { AuthenticatedUser } from "../../../types/auth";
import { AppError } from "../../../utils/app-error";
import { assertEventScopedOperationalAccess, eventScopedInternalRoles, hasEventScopedRole } from "../../../utils/event-scope";
import { governanceTransaction } from "../../../utils/governance-transaction";
import { cleanupStoredUploads, storeValidatedUpload } from "../../../utils/upload-utils";
import { auditService } from "../../audit/services/audit.service";
import type { AuditMetadata } from "../../audit/types/audit.types";
import { reconciliationRepository } from "../../reconciliation/repositories/reconciliation.repository";
import { assertEditableRequestState, assertRequestOwnership } from "../../requests/services/requests.service";
import { assertBooksOpen, assertControlledEvent } from "../direct-payments.access";
import { fitsWithinLimit, normalizeName, requiresThreeQuotes } from "../direct-payment-rules";

type Client = Prisma.TransactionClient;

// Requests that still hold budget against the running totals. Rejected, returned and draft requests do not.
const countedStates = [RequestState.SUBMITTED, RequestState.PENDING_REVIEW, RequestState.APPROVED];

// A caller with no team role on the request's event gets the same 404 as an unknown id, so ids cannot be probed.
async function loadOwnedEditableRequest(client: Client | typeof prisma, actor: AuthenticatedUser, expenseRequestId: string) {
  const request = await client.expenseRequest.findUnique({
    where: { id: expenseRequestId },
    include: { event: { select: { id: true, directPaymentRequired: true } } },
  });
  if (!request || !hasEventScopedRole(actor, request.eventId, [...eventScopedInternalRoles])) {
    throw new AppError(404, "Expense request not found.");
  }
  assertControlledEvent(request.event);
  assertRequestOwnership(actor, request.eventId, request.requestedById);
  assertEditableRequestState(request.state);
  return request;
}

// Used by the upload route before the multipart body is read.
export async function assertQuotationUploadAccess(actor: AuthenticatedUser, expenseRequestId: string) {
  await loadOwnedEditableRequest(prisma, actor, expenseRequestId);
}

type SubmittableRequest = {
  id: string;
  eventId: string;
  amount: Prisma.Decimal;
  category: string;
  route: ExpenseRoute | null;
  eventVendorId: string | null;
  lowestQuoteJustification: string | null;
};

async function countedTotal(tx: Client, request: SubmittableRequest, where: Prisma.ExpenseRequestWhereInput) {
  const sum = await tx.expenseRequest.aggregate({
    _sum: { amount: true },
    where: { eventId: request.eventId, id: { not: request.id }, state: { in: countedStates }, ...where },
  });
  return sum._sum.amount ?? new Prisma.Decimal(0);
}

// Every rule a controlled request must satisfy before it leaves DRAFT or RETURNED.
export async function assertExpenseRequestReadyToSubmit(request: SubmittableRequest, tx: Client): Promise<void> {
  if (!request.route) throw new AppError(409, "Choose a payment route before submitting.");

  if (request.route === ExpenseRoute.CASH_ADVANCE) {
    if (await tx.supportingDocument.count({ where: { expenseRequestId: request.id } }) === 0) {
      throw new AppError(400, "Expense requests require at least one supporting document.");
    }
    if (!fitsWithinLimit(financePolicy.maxCashAdvance, [request.amount])) {
      throw new AppError(409, `A cash request cannot exceed ${financePolicy.maxCashAdvance}.`);
    }
    const others = await countedTotal(tx, request, { route: ExpenseRoute.CASH_ADVANCE });
    if (!fitsWithinLimit(financePolicy.maxEventCashAdvances, [others, request.amount])) {
      throw new AppError(409, `Cash requests for this event cannot exceed ${financePolicy.maxEventCashAdvances} in total.`);
    }
    return;
  }

  const eventVendor = request.eventVendorId
    ? await tx.eventVendor.findUnique({ where: { id: request.eventVendorId }, select: { eventId: true, state: true, vendor: { select: { legalName: true } } } })
    : null;
  if (!eventVendor || eventVendor.eventId !== request.eventId || eventVendor.state !== EventVendorState.APPROVED) {
    throw new AppError(409, "A vendor request needs an approved vendor for this event.");
  }

  const quotations = await tx.expenseQuotation.findMany({
    where: { expenseRequestId: request.id, removedAt: null },
    include: { documents: { select: { contentSha256: true } } },
  });
  if (quotations.length === 0) throw new AppError(409, "A vendor request needs at least one quotation.");
  const selected = quotations.filter((quotation) => quotation.selected);
  const [chosen] = selected;
  if (selected.length !== 1 || !chosen) throw new AppError(409, "Select exactly one quotation.");
  if (normalizeName(chosen.supplierName) !== normalizeName(eventVendor.vendor.legalName)) {
    throw new AppError(409, "The selected quotation must come from the vendor being paid.");
  }
  if (!chosen.amount.eq(request.amount)) throw new AppError(409, "The request amount must equal the selected quotation.");

  // Categories are typed by hand: spacing and capitals must not make a new one.
  const category = normalizeName(request.category);
  const prior = (await tx.expenseRequest.findMany({
    where: { eventId: request.eventId, id: { not: request.id }, state: { in: countedStates }, route: ExpenseRoute.VENDOR, eventVendorId: request.eventVendorId },
    select: { amount: true, category: true },
  })).filter((other) => normalizeName(other.category) === category)
    .reduce((sum, other) => sum.plus(other.amount), new Prisma.Decimal(0));
  if (requiresThreeQuotes({ priorVendorCategoryTotal: prior, amount: request.amount })) {
    const suppliers = new Set(quotations.map((quotation) => quotation.normalizedSupplierName));
    const files = new Set(quotations.flatMap((quotation) => quotation.documents.map((document) => document.contentSha256)));
    if (quotations.length < 3 || suppliers.size < 3 || files.size < 3 || files.has(null)) {
      throw new AppError(409, "Three quotations from three different suppliers, each with its own file, are required at this amount.");
    }
  }

  const lowest = quotations.reduce((min, quotation) => (quotation.amount.lt(min) ? quotation.amount : min), chosen.amount);
  if (chosen.amount.gt(lowest) && !request.lowestQuoteJustification?.trim()) {
    throw new AppError(409, "Explain in writing why the selected quotation is not the lowest.");
  }
}

export type RouteInput = {
  route: ExpenseRoute;
  eventVendorId?: string | undefined;
  lowestQuoteJustification?: string | undefined;
};

export type QuotationInput = { supplierName: string; amount: string; selected: boolean };

export const expenseRoutesService = {
  async setRoute(actor: AuthenticatedUser, expenseRequestId: string, input: RouteInput, metadata: AuditMetadata) {
    return governanceTransaction(async (tx) => {
      const request = await loadOwnedEditableRequest(tx, actor, expenseRequestId);

      if (input.route === ExpenseRoute.VENDOR) {
        const eventVendor = await tx.eventVendor.findUnique({ where: { id: input.eventVendorId! }, select: { eventId: true } });
        if (!eventVendor || eventVendor.eventId !== request.eventId) {
          throw new AppError(409, "Choose a vendor proposed for this event.");
        }
      }
      // The written reason explains one choice of vendor; another choice needs its own.
      const vendorChanged = request.eventVendorId !== (input.eventVendorId ?? null);
      const updated = await tx.expenseRequest.update({
        where: { id: request.id },
        data: input.route === ExpenseRoute.VENDOR
          ? {
              route: input.route,
              eventVendorId: input.eventVendorId ?? null,
              ...(input.lowestQuoteJustification !== undefined
                ? { lowestQuoteJustification: input.lowestQuoteJustification }
                : vendorChanged ? { lowestQuoteJustification: null } : {}),
            }
          : { route: input.route, eventVendorId: null, lowestQuoteJustification: null },
        select: { id: true, route: true, eventVendorId: true, lowestQuoteJustification: true },
      });
      await auditService.record({
        actorId: actor.id,
        eventId: request.eventId,
        action: "expense_requests.route",
        entityType: "ExpenseRequest",
        entityId: request.id,
        summary: `Set expense request route to ${input.route}`,
        context: { previousRoute: request.route, route: input.route, eventVendorId: updated.eventVendorId },
        ...metadata,
      }, tx);
      return updated;
    }, actor);
  },

  async addQuotation(actor: AuthenticatedUser, expenseRequestId: string, input: QuotationInput, file: Express.Multer.File | undefined, metadata: AuditMetadata) {
    if (!file) throw new AppError(400, "Attach the quotation document.");
    await assertQuotationUploadAccess(actor, expenseRequestId);
    const stored = await storeValidatedUpload(file, {
      category: DocumentCategory.SUPPORTING_DOCUMENT,
      destinationDir: documentDirectories.SUPPORTING_DOCUMENT,
      rule: uploadRules.SUPPORTING_DOCUMENT,
      documentName: "quotations",
    });
    try {
      return await governanceTransaction(async (tx) => {
        const request = await loadOwnedEditableRequest(tx, actor, expenseRequestId);
        const normalizedSupplierName = normalizeName(input.supplierName);

        if (await tx.expenseQuotation.findFirst({ where: { expenseRequestId, normalizedSupplierName, removedAt: null }, select: { id: true } })) {
          throw new AppError(409, "This supplier already has a quotation on this request.");
        }
        // The database index does not cover quotation documents, so compare the file hashes here.
        if (await tx.supportingDocument.findFirst({ where: { contentSha256: stored.contentSha256, expenseQuotation: { expenseRequestId, removedAt: null } }, select: { id: true } })) {
          throw new AppError(409, "Each quotation needs its own file; this file is already attached to another quotation.");
        }

        if (input.selected) {
          const replaced = await tx.expenseQuotation.updateMany({ where: { expenseRequestId, selected: true }, data: { selected: false } });
          if (replaced.count > 0 && request.lowestQuoteJustification) {
            await tx.expenseRequest.update({ where: { id: request.id }, data: { lowestQuoteJustification: null } });
          }
        }
        const quotation = await tx.expenseQuotation.create({
          data: {
            expenseRequestId,
            supplierName: input.supplierName.trim(),
            normalizedSupplierName,
            amount: input.amount,
            selected: input.selected,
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
            expenseQuotationId: quotation.id,
          },
        });
        await auditService.record({
          actorId: actor.id,
          eventId: request.eventId,
          action: "expense_quotations.add",
          entityType: "ExpenseQuotation",
          entityId: quotation.id,
          summary: `Added quotation from ${quotation.supplierName}`,
          context: { expenseRequestId, amount: quotation.amount.toFixed(2), selected: quotation.selected, documentId: document.id },
          ...metadata,
        }, tx);
        return {
          id: quotation.id,
          supplierName: quotation.supplierName,
          amount: quotation.amount.toFixed(2),
          selected: quotation.selected,
          createdAt: quotation.createdAt,
          document: {
            id: document.id,
            originalName: document.originalName,
            mimeType: document.mimeType,
            sizeBytes: Number(document.sizeBytes),
            viewPath: `/documents/${document.id}/open`,
          },
        };
      }, actor);
    } catch (error) {
      await cleanupStoredUploads([stored]);
      throw error;
    }
  },

  async deleteQuotation(actor: AuthenticatedUser, quotationId: string, metadata: AuditMetadata) {
    await governanceTransaction(async (tx) => {
      const quotation = await tx.expenseQuotation.findFirst({
        where: { id: quotationId, removedAt: null },
        include: { documents: { select: { id: true, contentSha256: true } }, expenseRequest: { select: { id: true, eventId: true } } },
      });
      if (!quotation || !hasEventScopedRole(actor, quotation.expenseRequest.eventId, [...eventScopedInternalRoles])) {
        throw new AppError(404, "Quotation not found.");
      }
      const request = await loadOwnedEditableRequest(tx, actor, quotation.expenseRequestId);

      // Marked, never deleted: the offer and its file stay as history, and the
      // live site's database account has no right to delete evidence.
      await tx.expenseQuotation.update({ where: { id: quotation.id }, data: { removedAt: new Date(), selected: false } });
      await auditService.record({
        actorId: actor.id,
        eventId: request.eventId,
        action: "expense_quotations.delete",
        entityType: "ExpenseQuotation",
        entityId: quotation.id,
        summary: `Removed quotation from ${quotation.supplierName}`,
        context: { expenseRequestId: quotation.expenseRequestId, amount: quotation.amount.toFixed(2), selected: quotation.selected, documents: quotation.documents },
        ...metadata,
      }, tx);
    }, actor);
  },

  // Ends an approved request that will not be spent in full, so it no longer holds the event open:
  // a vendor request that will not be paid in full, or a cash request whose advance was never issued.
  async closeOut(actor: AuthenticatedUser, expenseRequestId: string, reason: string, metadata: AuditMetadata) {
    return governanceTransaction(async (tx) => {
      const request = await tx.expenseRequest.findUnique({
        where: { id: expenseRequestId },
        include: { event: { select: { directPaymentRequired: true, status: true } }, cashAdvance: { select: { id: true } } },
      });
      if (!request || !hasEventScopedRole(actor, request.eventId, [...eventScopedInternalRoles])) {
        throw new AppError(404, "Expense request not found.");
      }
      assertEventScopedOperationalAccess(actor, request.eventId, [RoleCode.FINANCIAL_CONTROLLER]);
      assertControlledEvent(request.event);
      assertBooksOpen(request.event);
      if (request.state !== RequestState.APPROVED || !request.route) {
        throw new AppError(409, "Only an approved vendor or cash request can be closed out.");
      }
      if (request.closedOutAt) throw new AppError(409, "This request is already closed out.");
      // An issued advance is resolved by settling it, never by closing out its request.
      if (request.route === ExpenseRoute.CASH_ADVANCE && request.cashAdvance) {
        throw new AppError(409, "This cash request already has an advance; settle the advance instead.");
      }
      if (await tx.expenseRecord.count({ where: { expenseRequestId, state: ExpenseRecordState.RECORDED } }) > 0) {
        throw new AppError(409, "A payment on this request is awaiting confirmation.");
      }

      const closedOutAt = new Date();
      const updated = await tx.expenseRequest.update({
        where: { id: expenseRequestId },
        data: { closedOutAt, closedOutById: actor.id, closedOutReason: reason },
        select: { id: true, closedOutAt: true, closedOutById: true, closedOutReason: true },
      });
      const stale = await reconciliationRepository.markReportsStaleForEvent({
        eventId: request.eventId,
        reason: `Expense request ${expenseRequestId} was closed out; reconciliation must be regenerated.`,
        staledAt: closedOutAt,
      }, tx);
      await auditService.record({
        actorId: actor.id,
        eventId: request.eventId,
        action: "expense_requests.close_out",
        entityType: "ExpenseRequest",
        entityId: expenseRequestId,
        summary: request.route === ExpenseRoute.CASH_ADVANCE ? "Closed out an approved cash request" : "Closed out an approved vendor request",
        context: { reason, route: request.route, approvedAmount: request.amount.toFixed(2), staleReconciliationReports: stale.count },
        ...metadata,
      }, tx);
      return updated;
    }, actor);
  },
};
