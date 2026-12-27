import type { AccountStatus, RoleCode } from "@prisma/client";

import type { PaginationInput } from "../../../utils/pagination";

/** STUDENT, TEAM (works on an event), ADMIN, BLOCKED (cannot sign in). */
export type AccountKind = "STUDENT" | "TEAM" | "ADMIN" | "BLOCKED";

export type UserListFilters = PaginationInput & { search?: string; kind?: AccountKind | "" };

export type CreateUserInput = {
  fullName: string;
  email: string;
  password: string;
  studentId?: string;
  status?: AccountStatus;
  roleCodes?: RoleCode[];
};

export type UpdateUserProfileInput = { fullName?: string; studentId?: string };
