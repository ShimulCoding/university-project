import { ComplaintState, RoleCode } from "@prisma/client";
import { z } from "zod";

import { paginationQuerySchema } from "../../../utils/pagination-validation";

const params = z.object({ complaintId: z.string().cuid() });
const optionalNote = z.string().trim().max(1000).optional();
const reply = z.string().trim().min(3).max(3000);

export const complaintIdParamSchema = z.object({ params });

export const createComplaintSchema = z.object({
  body: z
    .object({
      eventId: z.string().cuid().optional(),
      // The form is sent with its files, so every value arrives as text.
      aboutEventTeam: z.union([z.boolean(), z.enum(["true", "false"]).transform((value) => value === "true")]).optional(),
      subject: z.string().trim().min(3).max(200),
      description: z.string().trim().min(10).max(5000),
    })
    .refine((body) => !body.aboutEventTeam || body.eventId, {
      message: "Choose the event whose team this complaint is about.",
      path: ["eventId"],
    }),
});

export const listComplaintQueueSchema = z.object({
  query: z.object({
    ...paginationQuerySchema,
    eventId: z.string().cuid().optional(),
    state: z.union([z.nativeEnum(ComplaintState), z.enum(["OPEN", "MINE", "ALL"])]).optional(),
    search: z.string().trim().min(1).max(200).optional(),
  }),
});

export const complaintMessageSchema = z.object({ params, body: z.object({ body: reply }) });

export const complaintNoteSchema = z.object({ params, body: z.object({ note: optionalNote }) });

export const routeComplaintSchema = z.object({
  params,
  body: z.object({
    toRoleCode: z.enum([RoleCode.EVENT_ADMIN, RoleCode.COMPLAINT_REVIEW_AUTHORITY, RoleCode.ORGANIZATIONAL_APPROVER]),
    note: optionalNote,
  }),
});

export const escalateComplaintSchema = z.object({
  params,
  body: z.object({ note: z.string().trim().min(3).max(1000) }),
});

export const resolveComplaintSchema = z.object({ params, body: z.object({ reply, note: optionalNote }) });
