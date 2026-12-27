import { AccountStatus, RoleCode, type Prisma } from "@prisma/client";

import { prisma } from "../../../config/prisma";
import type { DbClient } from "../../../types/database";
import type { PaginationOptions } from "../../../utils/pagination";
import { containsText } from "../../../utils/text-utils";
import type { AccountKind, UserListFilters } from "../types/users.types";
import { userWithActiveRolesInclude, type UserWithActiveRoles } from "../users.mappers";

const hasGlobalRole = (code: RoleCode): Prisma.UserWhereInput => ({ roles: { some: { revokedAt: null, role: { code } } } });

const accountKinds: Record<AccountKind, Prisma.UserWhereInput> = {
  STUDENT: hasGlobalRole(RoleCode.GENERAL_STUDENT),
  ADMIN: hasGlobalRole(RoleCode.SYSTEM_ADMIN),
  TEAM: { eventTeamMemberships: { some: { revokedAt: null } } },
  BLOCKED: { status: { not: AccountStatus.ACTIVE } },
};

/** Finds accounts by any part of the name, Student ID or email, and by kind. */
function matching({ search, kind }: UserListFilters): Prisma.UserWhereInput {
  const contains = search?.trim() ? containsText(search) : null;
  return {
    ...(kind ? accountKinds[kind] : {}),
    ...(contains ? { OR: [{ studentId: contains }, { email: contains }, { fullName: contains }] } : {}),
  };
}

export const usersRepository = {
  countUsers(filters: UserListFilters, db: DbClient = prisma): Promise<number> {
    return db.user.count({ where: matching(filters) });
  },

  createUser(
    data: {
      fullName: string;
      email: string;
      passwordHash: string;
      studentId?: string;
      batch?: string;
      department?: string;
      section?: string;
      status?: AccountStatus;
    },
    db: DbClient = prisma,
  ) {
    return db.user.create({
      data,
    });
  },

  findByEmail(email: string, db: DbClient = prisma) {
    return db.user.findUnique({
      where: { email },
      include: userWithActiveRolesInclude,
    });
  },

  findByStudentId(studentId: string, db: DbClient = prisma) {
    return db.user.findUnique({
      where: { studentId },
      include: userWithActiveRolesInclude,
    });
  },

  findById(userId: string, db: DbClient = prisma): Promise<UserWithActiveRoles | null> {
    return db.user.findUnique({
      where: { id: userId },
      include: userWithActiveRolesInclude,
    });
  },

  listUsers(filters: UserListFilters, pagination: PaginationOptions, db: DbClient = prisma) {
    return db.user.findMany({
      where: matching(filters),
      include: userWithActiveRolesInclude,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: pagination.skip,
      take: pagination.take,
    });
  },

  updateStatus(userId: string, status: AccountStatus, db: DbClient = prisma) {
    return db.user.update({
      where: { id: userId },
      data: { status, ...(status !== "ACTIVE" ? { sessionVersion: { increment: 1 } } : {}) },
      include: userWithActiveRolesInclude,
    });
  },

  updateProfile(userId: string, data: { fullName?: string; studentId?: string; batch?: string; department?: string; section?: string }, db: DbClient = prisma) {
    return db.user.update({ where: { id: userId }, data, include: userWithActiveRolesInclude });
  },

  updateLastLogin(userId: string, db: DbClient = prisma) {
    return db.user.update({
      where: { id: userId },
      data: { lastLoginAt: new Date() },
      include: userWithActiveRolesInclude,
    });
  },

  updateEmail(userId: string, email: string, db: DbClient = prisma) {
    return db.user.update({
      where: { id: userId },
      data: { email },
      include: userWithActiveRolesInclude,
    });
  },

  updatePassword(userId: string, passwordHash: string, db: DbClient = prisma) {
    return db.user.update({
      where: { id: userId },
      data: { passwordHash, sessionVersion: { increment: 1 } },
      include: userWithActiveRolesInclude,
    });
  },
};
