import type { EventStatus, RoleCode } from "@prisma/client";

import type { PaginationInput } from "../../../utils/pagination";

export type EventListFilters = PaginationInput & {
  eventIds?: string[] | undefined;
  status?: EventStatus | undefined;
  search?: string | undefined;
};

export type CreateEventInput = {
  title: string;
  slug?: string | undefined;
  description?: string | undefined;
  status?: EventStatus | undefined;
  registrationOpensAt?: Date | undefined;
  registrationClosesAt?: Date | undefined;
  startsAt?: Date | undefined;
  endsAt?: Date | undefined;
  capacity?: number | undefined;
  venue?: string | undefined;
  registrationFee?: string | undefined;
  paymentInstructions?: string | undefined;
  contactInfo?: string | undefined;
  teamMembers?: EventTeamAssignmentInput[] | undefined;
};

type ClearableEventField =
  | "description" | "registrationOpensAt" | "registrationClosesAt" | "startsAt" | "endsAt"
  | "capacity" | "venue" | "registrationFee" | "paymentInstructions" | "contactInfo";

/** Null empties a field; a missing one keeps its saved value. */
export type UpdateEventInput = Pick<Partial<CreateEventInput>, "title" | "slug" | "status"> & {
  [Field in ClearableEventField]?: CreateEventInput[Field] | null;
};

export type RegistrationWindowState = "UPCOMING" | "OPEN" | "CLOSED" | "UNAVAILABLE";

export type EventTeamAssignmentInput = {
  email: string;
  roleCode: RoleCode;
  password?: string | undefined;
  fullName?: string | undefined;
};
