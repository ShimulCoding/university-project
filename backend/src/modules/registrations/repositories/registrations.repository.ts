import { PaymentProofState, Prisma, type RegistrationPaymentState } from "@prisma/client";

import { prisma } from "../../../config/prisma";
import type { DbClient } from "../../../types/database";
import type { PaginationOptions } from "../../../utils/pagination";
import { containsText } from "../../../utils/text-utils";
import { registrationDetailInclude } from "../registrations.mappers";

type CreateRegistrationData = {
  eventId: string;
  participantId: string;
  participantName: string;
  studentId: string;
  email: string;
  phone?: string | undefined;
  registrationCode: string;
};

// Cancelled registrations are history only: no read, list or count returns them.
export const liveRegistration = { cancelledAt: null } as const;

type EventListFilters = { search?: string | undefined; paymentState?: RegistrationPaymentState | undefined };

function buildEventWhere(eventId: string, { search, paymentState }: EventListFilters = {}): Prisma.RegistrationWhereInput {
  const contains = search?.trim() ? containsText(search) : undefined;
  return {
    eventId,
    ...liveRegistration,
    ...(paymentState ? { paymentState } : {}),
    ...(contains ? { OR: [{ participantName: contains }, { studentId: contains }, { email: contains }, { phone: contains }, { registrationCode: contains }] } : {}),
  };
}

export const registrationsRepository = {
  findById(registrationId: string, db: DbClient = prisma) {
    return db.registration.findFirst({
      where: { id: registrationId, ...liveRegistration },
      include: registrationDetailInclude,
    });
  },

  findByParticipantAndEvent(participantId: string, eventId: string, db: DbClient = prisma) {
    return db.registration.findFirst({
      where: {
        participantId,
        eventId,
        ...liveRegistration,
      },
      include: registrationDetailInclude,
    });
  },

  findByStudentId(eventId: string, studentId: string, db: DbClient = prisma) {
    return db.registration.findFirst({
      where: { eventId, studentId, ...liveRegistration },
      include: registrationDetailInclude,
    });
  },

  listByParticipant(
    participantId: string,
    pagination?: PaginationOptions,
    db: DbClient = prisma,
    eventId?: string,
  ) {
    return db.registration.findMany({
      where: { participantId, ...liveRegistration, ...(eventId ? { eventId } : {}) },
      include: registrationDetailInclude,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...(pagination ? { skip: pagination.skip, take: pagination.take } : {}),
    });
  },

  countByParticipant(participantId: string, db: DbClient = prisma, eventId?: string) {
    return db.registration.count({
      where: { participantId, ...liveRegistration, ...(eventId ? { eventId } : {}) },
    });
  },

  listByEvent(eventId: string, filters: EventListFilters, pagination?: PaginationOptions, db: DbClient = prisma) {
    return db.registration.findMany({
      where: buildEventWhere(eventId, filters),
      include: registrationDetailInclude,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...(pagination ? { skip: pagination.skip, take: pagination.take } : {}),
    });
  },

  countByEvent(eventId: string, filters: EventListFilters, db: DbClient = prisma) {
    return db.registration.count({ where: buildEventWhere(eventId, filters) });
  },

  async countByPaymentState(eventId: string, db: DbClient = prisma) {
    const groups = await db.registration.groupBy({ by: ["paymentState"], where: buildEventWhere(eventId), _count: { _all: true } });
    return Object.fromEntries(groups.map((group) => [group.paymentState, group._count._all])) as Partial<Record<RegistrationPaymentState, number>>;
  },

  /** Registrations the event team removed, so the student can see what happened. */
  listRemovedByTeam(participantId: string, db: DbClient = prisma) {
    return db.registration.findMany({
      where: { participantId, cancelledAt: { not: null }, cancelReason: { not: null } },
      select: { id: true, registrationCode: true, cancelledAt: true, cancelReason: true, event: { select: { id: true, title: true, slug: true } } },
      orderBy: { cancelledAt: "desc" },
      take: 20,
    });
  },

  listForExport(eventId: string, take: number, db: DbClient = prisma) {
    return db.registration.findMany({
      where: { eventId, ...liveRegistration },
      select: {
        registrationCode: true, participantName: true, studentId: true, email: true, phone: true,
        paymentState: true, createdAt: true,
        participant: { select: { batch: true, department: true, section: true } },
        paymentProofs: {
          where: { state: PaymentProofState.VERIFIED },
          select: { amount: true, transactionReference: true },
          orderBy: { reviewedAt: "desc" },
          take: 1,
        },
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take,
    });
  },

  // Waits for a payment proof that is being stored for this registration.
  async lockById(registrationId: string, db: Prisma.TransactionClient) {
    await db.$queryRaw`SELECT 1 FROM "Registration" WHERE "id" = ${registrationId} FOR UPDATE`;
  },

  markCancelled(registrationId: string, db: Prisma.TransactionClient, cancelReason: string | null = null) {
    return db.registration.update({ where: { id: registrationId }, data: { cancelledAt: new Date(), cancelReason }, select: { id: true } });
  },

  createRegistration(data: CreateRegistrationData, db: DbClient = prisma) {
    return db.registration.create({
      data: {
        eventId: data.eventId,
        participantId: data.participantId,
        participantName: data.participantName,
        studentId: data.studentId,
        email: data.email,
        ...(data.phone ? { phone: data.phone } : {}),
        registrationCode: data.registrationCode,
      },
      include: registrationDetailInclude,
    });
  },

  updatePaymentState(
    registrationId: string,
    paymentState: RegistrationPaymentState,
    db: DbClient = prisma,
  ) {
    return db.registration.update({
      where: { id: registrationId },
      data: {
        paymentState,
      },
      include: registrationDetailInclude,
    });
  },
};
