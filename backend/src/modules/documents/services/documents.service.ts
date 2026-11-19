import { promises as fs } from "fs";

import { DocumentCategory, RoleCode } from "@prisma/client";

import { resolveUploadPath } from "../../../config/uploads";
import type { AuthenticatedUser } from "../../../types/auth";
import { AppError } from "../../../utils/app-error";
import { hasEventScopedRole, isSystemAdmin } from "../../../utils/event-scope";
import { documentsRepository } from "../repositories/documents.repository";
import { governanceTransaction } from "../../../utils/governance-transaction";
import { auditService } from "../../audit/services/audit.service";
import type { AuditMetadata } from "../../audit/types/audit.types";

/** Roles allowed to open each document category (used for event-scoped checks) */
const documentCategoryRoles: Record<DocumentCategory, RoleCode[]> = {
  [DocumentCategory.PAYMENT_PROOF]: [
    RoleCode.SYSTEM_ADMIN,
    RoleCode.EVENT_ADMIN,
    RoleCode.FINANCIAL_CONTROLLER,
  ],
  [DocumentCategory.SUPPORTING_DOCUMENT]: [
    RoleCode.SYSTEM_ADMIN,
    RoleCode.EVENT_ADMIN,
    RoleCode.FINANCIAL_CONTROLLER,
    RoleCode.ORGANIZATIONAL_APPROVER,
    RoleCode.EVENT_MANAGEMENT_USER,
    RoleCode.COMPLAINT_REVIEW_AUTHORITY,
  ],
  [DocumentCategory.COMPLAINT_EVIDENCE]: [
    RoleCode.SYSTEM_ADMIN,
    RoleCode.EVENT_ADMIN,
    RoleCode.ORGANIZATIONAL_APPROVER,
    RoleCode.COMPLAINT_REVIEW_AUTHORITY,
  ],
};

const paymentEvidenceRoles: RoleCode[] = [RoleCode.FINANCIAL_CONTROLLER, RoleCode.ORGANIZATIONAL_APPROVER];
const cashCustodianRoles: RoleCode[] = [RoleCode.EVENT_ADMIN, RoleCode.EVENT_MANAGEMENT_USER];

type DocumentWithParents = NonNullable<Awaited<ReturnType<typeof documentsRepository.findById>>>;

/**
 * Resolve the eventId that owns this document by traversing its parent entities.
 * Returns undefined if the document is not associated with any event.
 */
function resolveDocumentEventId(document: DocumentWithParents): string | undefined {
  if (document.paymentProof?.registration?.eventId) {
    return document.paymentProof.registration.eventId;
  }
  if (document.incomeRecord?.eventId) return document.incomeRecord.eventId;
  if (document.budgetRequest?.eventId) return document.budgetRequest.eventId;
  if (document.expenseRequest?.eventId) return document.expenseRequest.eventId;
  if (document.expenseRecord?.eventId) return document.expenseRecord.eventId;
  if (document.expenseQuotation) return document.expenseQuotation.expenseRequest.eventId;
  if (document.vendorInvoice) return document.vendorInvoice.eventId;
  if (document.cashAdvanceLine) return document.cashAdvanceLine.cashAdvance.eventId;
  if (document.complaint?.eventId) return document.complaint.eventId;
  return undefined;
}

/** Roles for direct payment documents, which never open to a System Admin. Null for every other document. */
function directPaymentDocumentRoles(document: DocumentWithParents): RoleCode[] | null {
  if (document.vendorInvoice || document.cashAdvanceLine || document.expenseRecord?.paymentMethod) {
    return paymentEvidenceRoles;
  }
  return document.expenseQuotation ? documentCategoryRoles[document.category] : null;
}

function isOwnCashReceipt(actor: AuthenticatedUser, document: DocumentWithParents, eventId: string) {
  return document.cashAdvanceLine?.cashAdvance.custodianId === actor.id
    && hasEventScopedRole(actor, eventId, cashCustodianRoles);
}

/**
 * Assert that the actor can access this document.
 *
 * Access is granted when:
 *   1. The actor owns the registration or complaint that contains the document, OR
 *   2. The actor is a SYSTEM_ADMIN, OR
 *   3. The document belongs to an event AND the actor holds an active allowed
 *      event-scoped role for that event.
 *
 * This prevents cross-event document access — e.g. a Finance Controller
 * assigned to Event A cannot open payment proofs from Event B.
 */
function assertDocumentAccess(
  actor: AuthenticatedUser,
  document: DocumentWithParents,
) {
  const directPaymentRoles = directPaymentDocumentRoles(document);
  if (directPaymentRoles) {
    const eventId = resolveDocumentEventId(document);
    if (eventId && !isSystemAdmin(actor)
      && (hasEventScopedRole(actor, eventId, directPaymentRoles) || isOwnCashReceipt(actor, document, eventId))) {
      return;
    }
    throw new AppError(403, "You are not allowed to open this protected document.");
  }

  const isStudentOwnedDocument =
    document.paymentProof?.registration?.participantId === actor.id ||
    document.complaint?.submittedById === actor.id;

  if (isStudentOwnedDocument) {
    return;
  }

  // System admin has global access
  if (isSystemAdmin(actor)) {
    return;
  }

  // Resolve which event this document belongs to
  const eventId = resolveDocumentEventId(document);

  if (eventId) {
    // Event-scoped check: actor must hold an allowed role for THIS event
    const allowedRoles = documentCategoryRoles[document.category];
    if (hasEventScopedRole(actor, eventId, allowedRoles)) {
      return;
    }
  }

  // No access path matched
  throw new AppError(403, "You are not allowed to open this protected document.");
}

function resolveDocumentPath(relativePath: string) {
  try {
    return resolveUploadPath(relativePath);
  } catch {
    throw new AppError(500, "The stored document path is invalid.");
  }
}

export const documentsService = {
  async getProtectedDocument(actor: AuthenticatedUser, documentId: string, metadata?: AuditMetadata) {
    return governanceTransaction(async (tx) => {
      const document = await documentsRepository.findById(documentId, tx);
      if (!document) {
        throw new AppError(404, "Protected document not found.");
      }
      assertDocumentAccess(actor, document);
      const absolutePath = resolveDocumentPath(document.relativePath);
      try {
        const file = await fs.stat(absolutePath);
        if (!file.isFile() || file.size === 0 || BigInt(file.size) !== document.sizeBytes) {
          throw new Error("The stored evidence is incomplete.");
        }
      } catch {
        throw new AppError(404, "Protected document file is unavailable.");
      }
      // Record authorization before streaming. This is not a claim that the
      // client completed its download; disconnects can occur after authorization.
      await auditService.record({ actorId: actor.id, eventId: resolveDocumentEventId(document), action: "documents.access_authorized", entityType: "SupportingDocument", entityId: document.id, summary: "Authorized access to protected evidence.", context: { category: document.category }, ...metadata }, tx);
      return { absolutePath, originalName: document.originalName, mimeType: document.mimeType };
    }, actor);
  },
};
