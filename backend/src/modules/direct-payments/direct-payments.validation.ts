import { ExpenseRoute, ReceiptCheckOutcome, VendorPayoutMethod } from "@prisma/client";
import { z } from "zod";

import { moneyField } from "../../utils/money-validation";
import { maxReceiptLinesPerAdvance, normalizePhone } from "./direct-payment-rules";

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
    // Spaces, hyphens and a leading + are accepted because the stored key ignores them.
    payoutAccountNumber: z.string().trim().regex(/^\+?[A-Za-z0-9][A-Za-z0-9 -]{3,39}$/, "Enter a valid account number."),
    payoutAccountName: text(160),
    bankName: text(120).optional(),
    bankBranch: text(120).optional(),
  }).strict().superRefine((body, context) => {
    // A wallet number is a phone number; letters would vanish from its key and merge unrelated accounts.
    if (body.payoutMethod !== VendorPayoutMethod.BANK_TRANSFER && /[A-Za-z]/.test(body.payoutAccountNumber)) {
      context.addIssue({ code: "custom", path: ["payoutAccountNumber"], message: "A bKash or Nagad account is a phone number." });
    }
  }),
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
  }).strict().refine((body) => body.decision === "APPROVED" || body.note, { path: ["note"], message: "Write why the vendor is rejected." }),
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

const cashAdvanceParams = z.object({ cashAdvanceId: z.string().cuid() });
const cashLineParams = z.object({ lineId: z.string().cuid() });

export const cashAdvanceIdParamSchema = z.object({ params: cashAdvanceParams });
export const cashLineIdParamSchema = z.object({ params: cashLineParams });

export const issueCashAdvanceSchema = z.object({
  body: z.object({
    expenseRequestId: z.string().cuid(),
    custodianId: z.string().cuid(),
    issueReference: documentReference(120),
  }).strict(),
});

// Only local and +880 forms are accepted, because any other spelling of a number would slip past the duplicate check.
const merchantPhone = z.string().trim()
  .regex(/^\+?[0-9][0-9\s-]{6,19}$/, "Enter a valid phone number.")
  .refine((value) => /^0[0-9]{6,10}$/.test(normalizePhone(value)), "Enter a Bangladeshi phone number.");

// Multipart fields arrive as strings, and a receipt with no printed number sends an empty one.
export const addCashLineSchema = z.object({
  params: cashAdvanceParams,
  body: z.object({
    description: text(2000),
    merchantName: text(160),
    merchantPhone,
    receiptNumber: z.preprocess((value) => (typeof value === "string" && !value.trim() ? undefined : value), documentReference(80).optional()),
    receiptDate: z.iso.date().transform((value) => new Date(`${value}T00:00:00.000Z`)),
    amount: moneyField,
  }).strict(),
});

export const checkCashLineSchema = z.object({
  params: cashLineParams,
  body: z.object({
    outcome: z.enum([ReceiptCheckOutcome.CONFIRMED, ReceiptCheckOutcome.NOT_CONFIRMED, ReceiptCheckOutcome.UNREACHABLE]),
    note: text(1000).optional(),
  }).strict(),
});

// Zero is valid here alone: it corrects a return that was recorded by mistake.
const zeroMoney = z.preprocess((value) => (typeof value === "string" ? value.trim() : value), z.string().regex(/^0+(\.0{1,2})?$/));

export const recordCashReturnSchema = z.object({
  params: cashAdvanceParams,
  body: z.object({
    returnedAmount: z.union([zeroMoney, moneyField]),
    returnReference: documentReference(120),
  }).strict(),
});

export const sendBackCashAdvanceSchema = z.object({
  params: cashAdvanceParams,
  body: z.object({ note: text(1000) }).strict(),
});

export const settleCashAdvanceSchema = z.object({
  params: cashAdvanceParams,
  body: z.object({
    lineDecisions: z.array(z.object({
      lineId: z.string().cuid(),
      accepted: z.boolean(),
      note: text(1000).optional(),
    }).strict()).max(maxReceiptLinesPerAdvance),
  }).strict(),
});
