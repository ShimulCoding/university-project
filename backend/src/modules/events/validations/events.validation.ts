import { passwordField } from "../../../utils/password-validation";
import { EventStatus, RoleCode } from "@prisma/client";
import { z } from "zod";

import { feeField } from "../../../utils/money-validation";
import { paginationQuerySchema } from "../../../utils/pagination-validation";

const eventLookupKeySchema = z.string().trim().min(1).max(160);

const optionalDateField = z.preprocess(
  (value) => (value === "" || value === null || value === undefined ? undefined : value),
  z.coerce.date().optional(),
);

const optionalCapacityField = z.preprocess(
  (value) => (value === "" || value === null || value === undefined ? undefined : value),
  z.coerce.number().int().positive().max(100000).optional(),
);

const optionalFeeField = z.preprocess(
  (value) => (value === "" || value === null || value === undefined ? undefined : value),
  feeField.optional(),
);

const venueField = z.string().trim().max(200);
const paymentInstructionsField = z.string().trim().max(1000);
const contactInfoField = z.string().trim().max(300);

const createStatusSchema = z
  .nativeEnum(EventStatus)
  .refine(
    (value) => value === EventStatus.DRAFT || value === EventStatus.PUBLISHED,
    "Event creation only supports DRAFT or PUBLISHED status.",
  );

const eventBodySchema = z.object({
  title: z.string().trim().min(3).max(150),
  slug: z
    .string()
    .trim()
    .min(3)
    .max(160)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .optional(),
  description: z.string().trim().max(5000).optional(),
  registrationOpensAt: optionalDateField,
  registrationClosesAt: optionalDateField,
  startsAt: optionalDateField,
  endsAt: optionalDateField,
  capacity: optionalCapacityField,
  venue: venueField.optional(),
  registrationFee: optionalFeeField,
  paymentInstructions: paymentInstructionsField.optional(),
  contactInfo: contactInfoField.optional(),
});

// When editing, null empties a field; leaving it out keeps the saved value.
const clearable = <T extends z.ZodTypeAny>(schema: T) => z.union([z.null(), schema]);
const editableEventFields = {
  description: clearable(eventBodySchema.shape.description),
  registrationOpensAt: clearable(optionalDateField),
  registrationClosesAt: clearable(optionalDateField),
  startsAt: clearable(optionalDateField),
  endsAt: clearable(optionalDateField),
  capacity: clearable(optionalCapacityField),
  venue: clearable(venueField),
  registrationFee: clearable(optionalFeeField),
  paymentInstructions: clearable(paymentInstructionsField),
  contactInfo: clearable(contactInfoField),
};

const eventTeamRoleCodes = [
  RoleCode.EVENT_ADMIN,
  RoleCode.FINANCIAL_CONTROLLER,
  RoleCode.ORGANIZATIONAL_APPROVER,
  RoleCode.EVENT_MANAGEMENT_USER,
  RoleCode.COMPLAINT_REVIEW_AUTHORITY,
] as const;

const eventTeamRoleSchema = z
  .nativeEnum(RoleCode)
  .refine((value) => eventTeamRoleCodes.some((roleCode) => roleCode === value), {
    message: "Select an event-scoped internal role.",
  });

const eventTeamMemberBodySchema = z.object({
  email: z.string().trim().email().max(255),
  roleCode: eventTeamRoleSchema,
  password: passwordField.optional(),
  fullName: z.string().trim().min(2).max(100).optional(),
});

export const listPublicEventsSchema = z.object({
  query: z.object({
    ...paginationQuerySchema,
    status: z.nativeEnum(EventStatus).optional(),
    search: z.string().trim().max(120).optional(),
  }),
});

export const listManageEventsSchema = listPublicEventsSchema;

export const eventLookupParamSchema = z.object({
  params: z.object({
    eventLookupKey: eventLookupKeySchema,
  }),
});

export const createEventSchema = z.object({
  body: eventBodySchema.extend({
    status: createStatusSchema.optional(),
    teamMembers: z.array(eventTeamMemberBodySchema).min(4),
  }),
});

export const updateEventSchema = z.object({
  params: z.object({
    eventLookupKey: eventLookupKeySchema,
  }),
  body: eventBodySchema
    .extend({
      ...editableEventFields,
      status: z.nativeEnum(EventStatus).optional(),
    })
    .partial()
    .refine((body) => Object.keys(body).length > 0, {
      message: "At least one event field is required.",
    }),
});

export const assignEventTeamMemberSchema = z.object({
  params: z.object({
    eventLookupKey: eventLookupKeySchema,
  }),
  body: eventTeamMemberBodySchema,
});

export const eventTeamMemberParamSchema = z.object({
  params: z.object({
    eventLookupKey: eventLookupKeySchema,
    teamMemberId: z.string().trim().min(1),
  }),
});
