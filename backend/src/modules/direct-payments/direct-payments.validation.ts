import { ExpenseRoute, VendorPayoutMethod } from "@prisma/client";
import { z } from "zod";

import { moneyField } from "../../utils/money-validation";

const text = (max: number) => z.string().trim().min(1).max(max);

// Plain ASCII only, so invisible or look-alike characters cannot disguise a duplicate.
const documentReference = (max: number) => text(max).regex(/^[A-Za-z0-9][A-Za-z0-9 ._/#:-]*$/, "Use letters, digits, spaces and . _ / # : - only.");

export const eventIdParamSchema = z.object({
  params: z.object({ eventId: z.string().cuid() }),
});

export const proposeVendorSchema = z.object({
  params: z.object({ eventId: z.string().cuid() }),
  body: z.object({
    legalName: text(160),
    contactPhone: z.string().trim().regex(/^\+?[0-9][0-9\s-]{6,19}$/, "Enter a valid phone number."),
    payoutMethod: z.nativeEnum(VendorPayoutMethod),
    payoutAccountNumber: z.string().trim().regex(/^[A-Za-z0-9-]{4,40}$/, "Enter a valid account number."),
    payoutAccountName: text(160),
    bankName: text(120).optional(),
    bankBranch: text(120).optional(),
  }).strict(),
});

export const checkVendorSchema = z.object({
  params: z.object({ eventVendorId: z.string().cuid() }),
  body: z.object({
    outcome: z.enum(["CONFIRMED", "REJECTED"]),
    note: text(1000),
  }).strict(),
});

export const decideVendorSchema = z.object({
  params: z.object({ eventVendorId: z.string().cuid() }),
  body: z.object({
    decision: z.enum(["APPROVED", "REJECTED"]),
    note: text(1000).optional(),
  }).strict(),
});

export const setRouteSchema = z.object({
  params: z.object({ expenseRequestId: z.string().cuid() }),
  body: z.object({
    route: z.nativeEnum(ExpenseRoute),
    eventVendorId: z.string().cuid().optional(),
    lowestQuoteJustification: text(2000).optional(),
  }).strict().superRefine((body, context) => {
    if (body.route === ExpenseRoute.VENDOR && !body.eventVendorId) {
      context.addIssue({ code: "custom", path: ["eventVendorId"], message: "Choose a vendor for the vendor route." });
    }
    if (body.route === ExpenseRoute.CASH_ADVANCE && (body.eventVendorId || body.lowestQuoteJustification)) {
      context.addIssue({ code: "custom", path: ["route"], message: "A cash request has no vendor or quotation reason." });
    }
  }),
});

export const addQuotationSchema = z.object({
  params: z.object({ expenseRequestId: z.string().cuid() }),
  body: z.object({
    supplierName: text(160),
    amount: moneyField,
    // Multipart fields arrive as strings.
    selected: z.preprocess((value) => (value === "true" ? true : value === "false" || value === undefined ? false : value), z.boolean()),
  }).strict(),
});

export const quotationIdParamSchema = z.object({
  params: z.object({ quotationId: z.string().cuid() }),
});

// Multipart fields arrive as strings. A payment time must carry its offset, because the Dhaka date decides the rules.
export const recordPaymentSchema = z.object({
  body: z.object({
    expenseRequestId: z.string().cuid(),
    invoiceNumber: documentReference(80),
    invoiceDate: z.iso.date().transform((value) => new Date(`${value}T00:00:00.000Z`)),
    invoiceTotal: moneyField,
    amount: moneyField,
    paymentMethod: z.nativeEnum(VendorPayoutMethod),
    transactionReference: documentReference(120),
    paidAt: z.iso.datetime({ offset: true }).transform((value) => new Date(value)),
    description: text(2000),
  }).strict(),
});

export const paymentIdParamSchema = z.object({
  params: z.object({ expenseRecordId: z.string().cuid() }),
});

export const rejectPaymentSchema = z.object({
  params: z.object({ expenseRecordId: z.string().cuid() }),
  body: z.object({ reason: text(1000) }).strict(),
});

export const closeOutSchema = z.object({
  params: z.object({ expenseRequestId: z.string().cuid() }),
  body: z.object({ reason: text(1000) }).strict(),
});
