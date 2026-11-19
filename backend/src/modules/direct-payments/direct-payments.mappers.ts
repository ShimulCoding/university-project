import { RoleCode } from "@prisma/client";
import type { Prisma } from "@prisma/client";

import type { AuthenticatedUser } from "../../types/auth";
import { hasEventScopedRole } from "../../utils/event-scope";

export const eventVendorInclude = { vendor: true } satisfies Prisma.EventVendorInclude;
export type EventVendorRow = Prisma.EventVendorGetPayload<{ include: typeof eventVendorInclude }>;

const payoutViewerRoles: RoleCode[] = [RoleCode.FINANCIAL_CONTROLLER, RoleCode.ORGANIZATIONAL_APPROVER];

// Payout details are visible only to the Finance Controller and Organizational Approver of the linked event.
export function mapEventVendor(row: EventVendorRow, viewer: AuthenticatedUser) {
  const canSeePayout = hasEventScopedRole(viewer, row.eventId, payoutViewerRoles);
  const { vendor } = row;

  return {
    id: row.id,
    eventId: row.eventId,
    state: row.state,
    checkNote: row.checkNote,
    checkedAt: row.checkedAt,
    decisionNote: row.decisionNote,
    decidedAt: row.decidedAt,
    createdAt: row.createdAt,
    vendor: {
      id: vendor.id,
      legalName: vendor.legalName,
      contactPhone: vendor.contactPhone,
      payoutMethod: vendor.payoutMethod,
      payoutAccountName: canSeePayout ? vendor.payoutAccountName : null,
      payoutAccountNumber: canSeePayout ? vendor.payoutAccountNumber : null,
      bankName: canSeePayout ? vendor.bankName : null,
      bankBranch: canSeePayout ? vendor.bankBranch : null,
    },
  };
}

const paymentDocumentSelect = { id: true, originalName: true, mimeType: true, sizeBytes: true } satisfies Prisma.SupportingDocumentSelect;
type PaymentDocumentRow = Prisma.SupportingDocumentGetPayload<{ select: typeof paymentDocumentSelect }>;

export const directPaymentInclude = {
  event: { select: { status: true } },
  documents: { select: paymentDocumentSelect },
  vendorInvoice: { include: { documents: { select: paymentDocumentSelect } } },
} satisfies Prisma.ExpenseRecordInclude;
export type DirectPaymentRow = Prisma.ExpenseRecordGetPayload<{ include: typeof directPaymentInclude }>;

function mapPaymentDocument(document: PaymentDocumentRow | undefined) {
  if (!document) return null;
  return {
    id: document.id,
    originalName: document.originalName,
    mimeType: document.mimeType,
    sizeBytes: Number(document.sizeBytes),
    viewPath: `/documents/${document.id}/open`,
  };
}

export function mapDirectPayment(row: DirectPaymentRow) {
  const invoice = row.vendorInvoice;
  return {
    id: row.id,
    eventId: row.eventId,
    expenseRequestId: row.expenseRequestId,
    amount: row.amount.toFixed(2),
    category: row.category,
    description: row.description,
    state: row.state,
    paidAt: row.paidAt,
    paymentMethod: row.paymentMethod,
    transactionReference: row.transactionReference,
    recordedById: row.recordedById,
    confirmedById: row.confirmedById,
    confirmedAt: row.confirmedAt,
    voidReason: row.voidReason,
    createdAt: row.createdAt,
    proofDocument: mapPaymentDocument(row.documents[0]),
    invoice: invoice
      ? {
          id: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
          invoiceDate: invoice.invoiceDate.toISOString().slice(0, 10),
          totalAmount: invoice.totalAmount.toFixed(2),
          voidedAt: invoice.voidedAt,
          document: mapPaymentDocument(invoice.documents[0]),
        }
      : null,
  };
}
