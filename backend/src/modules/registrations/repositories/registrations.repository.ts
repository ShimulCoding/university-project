import { PaymentProofState, type Prisma, type RegistrationPaymentState } from "@prisma/client";

import { prisma } from "../../../config/prisma";
import type { DbClient } from "../../../types/database";
import type { PaginationOptions } from "../../../utils/pagination";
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

  listByEvent(eventId: string, pagination?: PaginationOptions, db: DbClient = prisma) {
    return db.registration.findMany({
      where: { eventId, ...liveRegistration },
      include: registrationDetailInclude,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...(pagination ? { skip: pagination.skip, take: pagination.take } : {}),
    });
  },

  countByEvent(eventId: string, db: DbClient = prisma) {
    return db.registration.count({
      where: { eventId, ...liveRegistration },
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

  markCancelled(registrationId: string, db: Prisma.TransactionClient) {
    return db.registration.update({ where: { id: registrationId }, data: { cancelledAt: new Date() }, select: { id: true } });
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
