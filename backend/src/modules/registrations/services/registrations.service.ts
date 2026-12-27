import { eventRegistrationTransaction } from "../../../utils/governance-transaction";
import { usersRepository } from "../../users/repositories/users.repository";
import { randomBytes } from "crypto";

import { EventStatus, RoleCode } from "@prisma/client";

import { AppError } from "../../../utils/app-error";
import { csvDate, csvIdentifier, csvMoney, exportFileName, exportRowLimit, toCsv } from "../../../utils/csv";
import { sanitizeOptionalText } from "../../../utils/text-utils";
import { buildPaginationResult, getPaginationOptions } from "../../../utils/pagination";
import {
  assertSystemAdminOrEventRole,
  assertEventScopedOperationalAccess,
  hasEventScopedRole,
} from "../../../utils/event-scope";
import type { AuthenticatedUser } from "../../../types/auth";
import type { AuditMetadata } from "../../audit/types/audit.types";
import { auditService } from "../../audit/services/audit.service";
import { eventsRepository } from "../../events/repositories/events.repository";
import { notificationsService } from "../../notifications/notifications.service";
import {
  cancellationBlocker,
  isFreeEvent,
  mapRegistrationForFinance,
  mapRegistrationForInternal,
  mapRegistrationForOwner,
  mapRegistrationListItem,
  removalBlocker,
} from "../registrations.mappers";
import { registrationsRepository } from "../repositories/registrations.repository";
import type { CreateRegistrationInput, RegistrationListFilters, RemoveRegistrationInput } from "../types/registrations.types";

const registrationInternalReadRoles = [
  RoleCode.EVENT_ADMIN,
  RoleCode.FINANCIAL_CONTROLLER,
  RoleCode.EVENT_MANAGEMENT_USER,
] as RoleCode[];

const registrationFinanceRoles = [RoleCode.FINANCIAL_CONTROLLER] as RoleCode[];
const registrationManageRoles = [RoleCode.EVENT_ADMIN, RoleCode.EVENT_MANAGEMENT_USER] as RoleCode[];

function buildRegistrationCode() {
  return `REG-${randomBytes(12).toString("hex").toUpperCase()}`;
}


function assertRegistrationWindowOpen(event: NonNullable<Awaited<ReturnType<typeof eventsRepository.findById>>>) {
  const now = new Date();

  if (event.status !== EventStatus.PUBLISHED) {
    throw new AppError(409, "This event is not currently accepting registrations.");
  }

  if (event.registrationOpensAt && now < event.registrationOpensAt) {
    throw new AppError(409, "Registration has not opened for this event yet.");
  }

  if (event.registrationClosesAt && now >= event.registrationClosesAt) {
    throw new AppError(409, "Registration has already closed for this event.");
  }
}

export const registrationsService = {
  async createRegistration(
    actor: AuthenticatedUser,
    input: CreateRegistrationInput,
    auditMetadata?: AuditMetadata,
  ) {
    const registration = await eventRegistrationTransaction(input.eventId, async (tx) => {
      const event = await eventsRepository.findById(input.eventId, tx);
      if (!event) {
        throw new AppError(404, "Event not found.");
      }
      assertRegistrationWindowOpen(event);
      const existingParticipantRegistration = await registrationsRepository.findByParticipantAndEvent(actor.id, input.eventId, tx);
      if (existingParticipantRegistration) {
        throw new AppError(409, "You are already registered for this event.");
      }
      const participant = await usersRepository.findById(actor.id, tx);
      if (!participant?.studentId || participant.studentId !== input.studentId.trim()) {
        throw new AppError(400, "Use the Student ID registered to your account. Contact System Admin if your profile needs correction.");
      }
      const existingStudentRegistration = await registrationsRepository.findByStudentId(input.eventId, input.studentId.trim(), tx);
      if (existingStudentRegistration) {
        throw new AppError(409, "This student ID is already registered for the event.");
      }
      if (typeof event.capacity === "number" &&
        event._count.registrations >= event.capacity) {
        throw new AppError(409, "Registration capacity has already been reached.");
      }
      const registration = await registrationsRepository.createRegistration({
        eventId: input.eventId,
        studentId: input.studentId.trim(),
        phone: sanitizeOptionalText(input.phone),
        registrationCode: buildRegistrationCode(),
        participantId: actor.id,
        participantName: actor.fullName,
        email: actor.email,
      }, tx);
      await auditService.record({
        actorId: actor.id,
        action: "registrations.create",
        entityType: "Registration",
        entityId: registration.id,
        summary: `Registered ${actor.email} for ${registration.event.title}`,
        context: {
          eventId: registration.event.id,
          registrationCode: registration.registrationCode,
        },
        ...auditMetadata,
      }, tx);
      return mapRegistrationForOwner(registration);
    }, actor);
    // After the commit, so a retried or refused registration never sends mail.
    notificationsService.registrationConfirmed(actor.email, registration);
    return registration;
  },

  async cancelOwnRegistration(actor: AuthenticatedUser, registrationId: string, auditMetadata?: AuditMetadata) {
    const owned = await registrationsRepository.findById(registrationId);
    if (!owned || owned.participantId !== actor.id) throw new AppError(404, "Registration not found.");

    return eventRegistrationTransaction(owned.eventId, async (tx) => {
      await registrationsRepository.lockById(registrationId, tx);
      const registration = await registrationsRepository.findById(registrationId, tx);
      if (!registration || registration.participantId !== actor.id) throw new AppError(404, "Registration not found.");
      const blocker = cancellationBlocker(registration);
      if (blocker) throw new AppError(409, blocker);
      await registrationsRepository.markCancelled(registrationId, tx);
      await auditService.record({
        actorId: actor.id,
        action: "registrations.cancel",
        entityType: "Registration",
        entityId: registration.id,
        summary: `Cancelled registration ${registration.registrationCode} for ${registration.event.title}`,
        context: { eventId: registration.event.id, registrationCode: registration.registrationCode },
        ...auditMetadata,
      }, tx);
      return { id: registration.id, eventSlug: registration.event.slug };
    }, actor);
  },

  /** The event team frees a seat that a student took but never paid for. */
  async removeRegistration(actor: AuthenticatedUser, registrationId: string, input: RemoveRegistrationInput, auditMetadata?: AuditMetadata) {
    const existing = await registrationsRepository.findById(registrationId);
    if (!existing) throw new AppError(404, "Registration not found.");
    const reason = input.reason.trim();

    const removed = await eventRegistrationTransaction(existing.eventId, async (tx) => {
      assertEventScopedOperationalAccess(actor, existing.eventId, registrationManageRoles, "Only this event's Event Admin or Event Manager can remove a registration.");
      await registrationsRepository.lockById(registrationId, tx);
      const registration = await registrationsRepository.findById(registrationId, tx);
      if (!registration) throw new AppError(404, "Registration not found.");
      const blocker = removalBlocker(registration);
      if (blocker) throw new AppError(409, blocker);
      await registrationsRepository.markCancelled(registrationId, tx, reason);
      await auditService.record({
        actorId: actor.id,
        action: "registrations.remove",
        entityType: "Registration",
        entityId: registration.id,
        summary: `Removed unpaid registration ${registration.registrationCode} from ${registration.event.title}`,
        context: { eventId: registration.event.id, registrationCode: registration.registrationCode, reason },
        ...auditMetadata,
      }, tx);
      return registration;
    }, actor);
    notificationsService.registrationRemoved(removed.participant?.email ?? removed.email, removed, reason);
    return { id: removed.id };
  },

  async listMyRegistrations(participantId: string, filters: RegistrationListFilters) {
    const paginationOptions = getPaginationOptions(filters);
    const [registrations, totalItems, removed] = await Promise.all([
      registrationsRepository.listByParticipant(participantId, paginationOptions, undefined, filters.eventId),
      registrationsRepository.countByParticipant(participantId, undefined, filters.eventId),
      registrationsRepository.listRemovedByTeam(participantId),
    ]);

    return {
      registrations: registrations.map(mapRegistrationForOwner),
      removed,
      pagination: buildPaginationResult(paginationOptions, totalItems),
    };
  },

  async getRegistrationById(viewer: AuthenticatedUser, registrationId: string) {
    const registration = await registrationsRepository.findById(registrationId);

    if (!registration) {
      throw new AppError(404, "Registration not found.");
    }

    const isOwner = registration.participantId === viewer.id;

    if (!isOwner) {
      assertSystemAdminOrEventRole(
        viewer,
        registration.event.id,
        registrationInternalReadRoles,
        "You are not allowed to view this registration.",
      );
    }

    if (hasEventScopedRole(viewer, registration.event.id, registrationFinanceRoles)) {
      return mapRegistrationForFinance(registration);
    }

    if (isOwner) {
      return mapRegistrationForOwner(registration);
    }

    return mapRegistrationForInternal(registration);
  },

  async listEventRegistrations(
    viewer: AuthenticatedUser,
    eventId: string,
    filters: RegistrationListFilters,
  ) {
    const event = await eventsRepository.findById(eventId);

    if (!event) {
      throw new AppError(404, "Event not found.");
    }

    assertSystemAdminOrEventRole(
      viewer,
      event.id,
      registrationInternalReadRoles,
      "You are not allowed to view event registrations.",
    );

    const paginationOptions = getPaginationOptions(filters);
    const [registrations, totalItems, countsByPaymentState] = await Promise.all([
      registrationsRepository.listByEvent(eventId, filters, paginationOptions),
      registrationsRepository.countByEvent(eventId, filters),
      registrationsRepository.countByPaymentState(eventId),
    ]);
    const financeView = hasEventScopedRole(viewer, event.id, registrationFinanceRoles);

    return {
      registrations: registrations.map((registration) =>
        mapRegistrationListItem(registration, financeView),
      ),
      countsByPaymentState,
      pagination: buildPaginationResult(paginationOptions, totalItems),
    };
  },

  async exportEventRegistrations(viewer: AuthenticatedUser, eventId: string, auditMetadata?: AuditMetadata) {
    const event = await eventsRepository.findById(eventId);
    if (!event) throw new AppError(404, "Event not found.");
    assertSystemAdminOrEventRole(viewer, event.id, registrationInternalReadRoles, "You are not allowed to export event registrations.");

    const rows = await registrationsRepository.listForExport(event.id, exportRowLimit + 1);
    if (rows.length > exportRowLimit) throw new AppError(409, "This event has too many registrations for one file.");
    // The same rule as on screen: only finance sees amounts and payment references.
    const financeView = hasEventScopedRole(viewer, event.id, registrationFinanceRoles);
    const csv = toCsv(
      ["Registration code", "Name", "Student ID", "Email", "Phone", "Batch", "Department", "Section", "Payment status", "Registered at (Dhaka)",
        ...(financeView ? ["Verified amount (BDT)", "Transaction reference"] : [])],
      rows.map((row) => [
        row.registrationCode, row.participantName, csvIdentifier(row.studentId), row.email, csvIdentifier(row.phone),
        csvIdentifier(row.participant?.batch), row.participant?.department, row.participant?.section,
        isFreeEvent(event) ? "FREE_EVENT" : row.paymentState, csvDate(row.createdAt),
        ...(financeView ? [csvMoney(row.paymentProofs[0]?.amount), csvIdentifier(row.paymentProofs[0]?.transactionReference)] : []),
      ]),
    );
    await auditService.record({
      actorId: viewer.id, eventId: event.id, action: "registrations.export", entityType: "Event", entityId: event.id,
      summary: `Downloaded ${rows.length} registrations for ${event.title}`, context: { eventId: event.id, rows: rows.length }, ...auditMetadata,
    });
    return { csv, fileName: exportFileName("registrations", event.slug) };
  },
};
