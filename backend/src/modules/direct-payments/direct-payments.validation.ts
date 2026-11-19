import { ExpenseRoute, VendorPayoutMethod } from "@prisma/client";
import { z } from "zod";

import { moneyField } from "../../utils/money-validation";

const text = (max: number) => z.string().trim().min(1).max(max);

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
