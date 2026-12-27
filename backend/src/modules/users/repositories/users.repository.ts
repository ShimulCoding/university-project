import type { AccountStatus, Prisma } from "@prisma/client";

import { prisma } from "../../../config/prisma";
import type { DbClient } from "../../../types/database";
import type { PaginationOptions } from "../../../utils/pagination";
import { userWithActiveRolesInclude, type UserWithActiveRoles } from "../users.mappers";

/** Finds accounts by any part of the name, Student ID or email. */
function matching(search?: string): Prisma.UserWhereInput {
  const text = search?.trim();
  if (!text) return {};
  // Typed text is literal: % and _ are not wildcards.
  const contains = { contains: text.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" as const };
  return { OR: [{ studentId: contains }, { email: contains }, { fullName: contains }] };
}

export const usersRepository = {
  countUsers(db: DbClient = prisma, search?: string): Promise<number> {
    return db.user.count({ where: matching(search) });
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

  listUsers(pagination?: PaginationOptions, db: DbClient = prisma, search?: string) {
    return db.user.findMany({
      where: matching(search),
      include: userWithActiveRolesInclude,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...(pagination ? { skip: pagination.skip, take: pagination.take } : {}),
    });
  },

  updateStatus(userId: string, status: AccountStatus, db: DbClient = prisma) {
    return db.user.update({
      where: { id: userId },
      data: { status, ...(status !== "ACTIVE" ? { sessionVersion: { increment: 1 } } : {}) },
      include: userWithActiveRolesInclude,
    });
  },

  updateProfile(userId: string, data: { fullName?: string; studentId?: string }, db: DbClient = prisma) {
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
