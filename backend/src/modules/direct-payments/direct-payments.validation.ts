import { VendorPayoutMethod } from "@prisma/client";
import { z } from "zod";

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
