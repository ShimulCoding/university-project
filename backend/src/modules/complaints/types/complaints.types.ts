import type { ComplaintState, RoleCode } from "@prisma/client";

import type { PaginationInput } from "../../../utils/pagination";

/** OPEN is everything still waiting for an answer, and the default. */
export type ComplaintStateFilter = ComplaintState | "OPEN" | "ALL";

export type ComplaintQueueFilters = PaginationInput & {
  eventId?: string | undefined;
  eventIds?: string[] | undefined;
  state?: ComplaintStateFilter | undefined;
  search?: string | undefined;
};

export type CreateComplaintInput = {
  eventId?: string | undefined;
  aboutEventTeam?: boolean | undefined;
  subject: string;
  description: string;
};

export type ComplaintNoteInput = { note?: string | undefined };
export type RouteComplaintInput = ComplaintNoteInput & { toRoleCode: ComplaintEventRoleCode };
export type EscalateComplaintInput = { note: string };
export type ResolveComplaintInput = ComplaintNoteInput & { reply: string };
export type ComplaintMessageInput = { body: string };

/** The event roles that review complaints. */
export type ComplaintEventRoleCode = Extract<RoleCode, "EVENT_ADMIN" | "COMPLAINT_REVIEW_AUTHORITY" | "ORGANIZATIONAL_APPROVER">;
