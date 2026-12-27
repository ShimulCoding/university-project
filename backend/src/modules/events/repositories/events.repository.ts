import { EventStatus, PaymentProofState, Prisma, type RoleCode } from "@prisma/client";

import { prisma } from "../../../config/prisma";
import type { DbClient } from "../../../types/database";
import type { PaginationOptions } from "../../../utils/pagination";
import { eventManageInclude, publicEventStatuses } from "../events.mappers";
import type { EventListFilters } from "../types/events.types";

function buildLookupWhere(lookupKey: string): Prisma.EventWhereInput {
  return {
    OR: [{ id: lookupKey }, { slug: lookupKey }],
  };
}

function buildSearchWhere(search: string | undefined): Prisma.EventWhereInput | undefined {
  const trimmedSearch = search?.trim();

  if (!trimmedSearch) {
    return undefined;
  }

  return {
    OR: [
      {
        title: {
          contains: trimmedSearch,
          mode: "insensitive",
        },
      },
      {
        slug: {
          contains: trimmedSearch,
          mode: "insensitive",
        },
      },
    ],
  };
}

function buildListWhere(filters: EventListFilters, internal: boolean): Prisma.EventWhereInput {
  const where: Prisma.EventWhereInput = {};
  const searchWhere = buildSearchWhere(filters.search);

  if (filters.status) {
    where.status = filters.status;
  } else if (!internal) {
    where.status = {
      in: [...publicEventStatuses],
    };
  }

  if (!filters.status && !internal) {
    where.status = {
      in: [...publicEventStatuses],
    };
  }

  if (searchWhere) {
    Object.assign(where, searchWhere);
  }

  if (filters.eventIds) {
    where.id = {
      in: filters.eventIds,
    };
  }

  return where;
}

type EventDetails = {
  venue?: string | null | undefined;
  registrationFee?: string | null | undefined;
  paymentInstructions?: string | null | undefined;
  contactInfo?: string | null | undefined;
};

type CreateEventData = EventDetails & {
  title: string;
  slug: string;
  description?: string | null | undefined;
  status: EventStatus;
  registrationOpensAt?: Date | undefined;
  registrationClosesAt?: Date | undefined;
  startsAt?: Date | undefined;
  endsAt?: Date | undefined;
  capacity?: number | undefined;
  createdById: string;
};

type UpdateEventData = EventDetails & {
  title?: string | undefined;
  slug?: string | undefined;
  description?: string | null | undefined;
  status?: EventStatus | undefined;
  registrationOpensAt?: Date | null | undefined;
  registrationClosesAt?: Date | null | undefined;
  startsAt?: Date | null | undefined;
  endsAt?: Date | null | undefined;
  capacity?: number | null | undefined;
};

type AssignEventTeamMemberData = {
  eventId: string;
  userId: string;
  roleCode: RoleCode;
  assignedById: string;
};

function buildDetailData(data: EventDetails) {
  return {
    ...(data.venue !== undefined ? { venue: data.venue } : {}),
    ...(data.registrationFee !== undefined ? { registrationFee: data.registrationFee } : {}),
    ...(data.paymentInstructions !== undefined ? { paymentInstructions: data.paymentInstructions } : {}),
    ...(data.contactInfo !== undefined ? { contactInfo: data.contactInfo } : {}),
  };
}

function buildCreateData(data: CreateEventData): Prisma.EventUncheckedCreateInput {
  return {
    title: data.title,
    slug: data.slug,
    status: data.status,
    createdById: data.createdById,
    ...(data.description !== undefined ? { description: data.description } : {}),
    ...(data.registrationOpensAt ? { registrationOpensAt: data.registrationOpensAt } : {}),
    ...(data.registrationClosesAt ? { registrationClosesAt: data.registrationClosesAt } : {}),
    ...(data.startsAt ? { startsAt: data.startsAt } : {}),
    ...(data.endsAt ? { endsAt: data.endsAt } : {}),
    ...(typeof data.capacity === "number" ? { capacity: data.capacity } : {}),
    ...buildDetailData(data),
  };
}

function buildUpdateData(data: UpdateEventData): Prisma.EventUncheckedUpdateInput {
  return {
    ...(data.title !== undefined ? { title: data.title } : {}),
    ...(data.slug !== undefined ? { slug: data.slug } : {}),
    ...(data.description !== undefined ? { description: data.description } : {}),
    ...(data.status !== undefined ? { status: data.status } : {}),
    ...(data.registrationOpensAt !== undefined
      ? { registrationOpensAt: data.registrationOpensAt }
      : {}),
    ...(data.registrationClosesAt !== undefined
      ? { registrationClosesAt: data.registrationClosesAt }
      : {}),
    ...(data.startsAt !== undefined ? { startsAt: data.startsAt } : {}),
    ...(data.endsAt !== undefined ? { endsAt: data.endsAt } : {}),
    ...(data.capacity !== undefined ? { capacity: data.capacity } : {}),
    ...buildDetailData(data),
  };
}

export const eventsRepository = {
  findById(eventId: string, db: DbClient = prisma) {
    return db.event.findUnique({
      where: { id: eventId },
      include: eventManageInclude,
    });
  },

  findByLookupKey(lookupKey: string, db: DbClient = prisma) {
    return db.event.findFirst({
      where: buildLookupWhere(lookupKey),
      include: eventManageInclude,
    });
  },

  findBySlug(slug: string, db: DbClient = prisma) {
    return db.event.findUnique({
      where: { slug },
      select: {
        id: true,
        slug: true,
      },
    });
  },

  findPublicByLookupKey(lookupKey: string, db: DbClient = prisma) {
    return db.event.findFirst({
      where: {
        AND: [
          buildLookupWhere(lookupKey),
          {
            status: {
              in: [...publicEventStatuses],
            },
          },
        ],
      },
      include: eventManageInclude,
    });
  },

  // Events a student can still act on come first (open ones, then the soonest);
  // finished events follow, latest first.
  async listPublic(filters: EventListFilters, pagination: PaginationOptions, db: DbClient = prisma) {
    const where = buildListWhere(filters, false);
    const finished: EventStatus[] = [EventStatus.COMPLETED, EventStatus.CLOSED];
    const current = { AND: [where, { status: { notIn: finished } }] };
    const currentTotal = await db.event.count({ where: current });
    const upcoming = pagination.skip < currentTotal
      ? await db.event.findMany({
          where: current,
          include: eventManageInclude,
          orderBy: [{ status: "asc" }, { startsAt: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }, { id: "desc" }],
          skip: pagination.skip,
          take: pagination.take,
        })
      : [];
    if (upcoming.length === pagination.take) return upcoming;
    const past = await db.event.findMany({
      where: { AND: [where, { status: { in: finished } }] },
      include: eventManageInclude,
      orderBy: [{ startsAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }, { id: "desc" }],
      skip: Math.max(pagination.skip - currentTotal, 0),
      take: pagination.take - upcoming.length,
    });
    return [...upcoming, ...past];
  },

  countPublic(filters: EventListFilters, db: DbClient = prisma) {
    return db.event.count({
      where: buildListWhere(filters, false),
    });
  },

  listManage(filters: EventListFilters, pagination?: PaginationOptions, db: DbClient = prisma) {
    return db.event.findMany({
      where: buildListWhere(filters, true),
      include: eventManageInclude,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...(pagination ? { skip: pagination.skip, take: pagination.take } : {}),
    });
  },

  countManage(filters: EventListFilters, db: DbClient = prisma) {
    return db.event.count({
      where: buildListWhere(filters, true),
    });
  },

  countRegistrations(eventId: string, db: DbClient = prisma) {
    return db.registration.count({
      where: { eventId, cancelledAt: null },
    });
  },

  /** Payment proofs that already count, or may count, towards this event's fee. */
  countFeePayments(eventId: string, db: DbClient = prisma) {
    return db.paymentProof.count({
      where: { state: { not: PaymentProofState.REJECTED }, registration: { eventId, cancelledAt: null } },
    });
  },

  createEvent(data: CreateEventData, db: DbClient = prisma) {
    return db.event.create({
      data: buildCreateData(data),
      include: eventManageInclude,
    });
  },

  updateEvent(eventId: string, data: UpdateEventData, db: DbClient = prisma) {
    return db.event.update({
      where: { id: eventId },
      data: buildUpdateData(data),
      include: eventManageInclude,
    });
  },

  assignTeamMember(data: AssignEventTeamMemberData, db: DbClient = prisma) {
    return db.eventTeamMember.upsert({
      where: {
        eventId_userId_roleCode: {
          eventId: data.eventId,
          userId: data.userId,
          roleCode: data.roleCode,
        },
      },
      create: data,
      update: {
        assignedById: data.assignedById,
        assignedAt: new Date(),
        revokedAt: null,
      },
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
          },
        },
      },
    });
  },

  findTeamMemberById(eventTeamMemberId: string, db: DbClient = prisma) {
    return db.eventTeamMember.findUnique({
      where: { id: eventTeamMemberId },
    });
  },

  revokeTeamMember(eventTeamMemberId: string, db: DbClient = prisma) {
    return db.eventTeamMember.update({
      where: { id: eventTeamMemberId },
      data: {
        revokedAt: new Date(),
      },
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
          },
        },
      },
    });
  },
};
