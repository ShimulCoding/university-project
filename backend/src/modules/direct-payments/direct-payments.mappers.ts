import { CashAdvanceState, RoleCode } from "@prisma/client";
import type { Prisma } from "@prisma/client";

import type { AuthenticatedUser } from "../../types/auth";
import { hasEventScopedRole } from "../../utils/event-scope";

export const eventVendorInclude = { vendor: true } satisfies Prisma.EventVendorInclude;
export type EventVendorRow = Prisma.EventVendorGetPayload<{ include: typeof eventVendorInclude }>;

const payoutViewerRoles: RoleCode[] = [RoleCode.FINANCIAL_CONTROLLER, RoleCode.ORGANIZATIONAL_APPROVER];

// Payout details are visible only to the Finance Controller and Organizational Approver of the linked event.
// The contact phone is hidden the same way, because for bKash and Nagad it is usually the payout account.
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
      contactPhone: canSeePayout ? vendor.contactPhone : null,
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

export const cashAdvanceInclude = {
  event: { select: { status: true } },
  expenseRequest: { select: { category: true } },
  lines: {
    where: { removedAt: null },
    include: { documents: { select: paymentDocumentSelect } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  },
} satisfies Prisma.CashAdvanceInclude;
export type CashAdvanceRow = Prisma.CashAdvanceGetPayload<{ include: typeof cashAdvanceInclude }>;

// The custodian must not learn which receipts were picked, so every check field stays out of their view until settlement.
export function mapCashAdvance(row: CashAdvanceRow, viewer: AuthenticatedUser) {
  const showChecks = row.custodianId !== viewer.id || row.state === CashAdvanceState.SETTLED;
  return {
    id: row.id,
    eventId: row.eventId,
    expenseRequestId: row.expenseRequestId,
    custodianId: row.custodianId,
    amount: row.amount.toFixed(2),
    state: row.state,
    issuedById: row.issuedById,
    issuedAt: row.issuedAt,
    issueReference: row.issueReference,
    returnedAmount: row.returnedAmount.toFixed(2),
    returnReference: row.returnReference,
    returnReceivedById: row.returnReceivedById,
    submittedAt: row.submittedAt,
    // The approver's reason is shown only while the custodian is correcting the advance.
    ...(row.state === CashAdvanceState.RETURNED_FOR_CORRECTION ? { sendBackNote: row.sendBackNote } : {}),
    settledById: row.settledById,
    settledAt: row.settledAt,
    lines: row.lines.map((line) => ({
      id: line.id,
      description: line.description,
      merchantName: line.merchantName,
      merchantPhone: line.merchantPhone,
      receiptNumber: line.receiptNumber,
      receiptDate: line.receiptDate.toISOString().slice(0, 10),
      amount: line.amount.toFixed(2),
      drawnAt: line.drawnAt,
      state: line.state,
      decisionNote: line.decisionNote,
      createdAt: line.createdAt,
      receipt: mapPaymentDocument(line.documents[0]),
      ...(showChecks
        ? {
            checkSelected: line.checkSelected,
            checkOutcome: line.checkOutcome,
            checkNote: line.checkNote,
            checkedById: line.checkedById,
            checkedAt: line.checkedAt,
          }
        : {}),
    })),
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
