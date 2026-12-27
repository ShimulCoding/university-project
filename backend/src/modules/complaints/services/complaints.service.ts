import { ComplaintState, DocumentCategory, RoleCode } from "@prisma/client";

import { documentDirectories, uploadRules } from "../../../config/uploads";
import type { AuthenticatedUser } from "../../../types/auth";
import type { DbClient } from "../../../types/database";
import { AppError } from "../../../utils/app-error";
import { assertAnyEventScopedAccess, hasEventScopedRole, isSystemAdmin, scopeEventFilters } from "../../../utils/event-scope";
import { governanceTransaction } from "../../../utils/governance-transaction";
import { buildPaginationResult, getPaginationOptions } from "../../../utils/pagination";
import { sanitizeOptionalText } from "../../../utils/text-utils";
import { cleanupStoredUploads, storeValidatedUploads } from "../../../utils/upload-utils";
import type { AuditMetadata } from "../../audit/types/audit.types";
import { auditService } from "../../audit/services/audit.service";
import { eventsRepository } from "../../events/repositories/events.repository";
import { notificationsService } from "../../notifications/notifications.service";
import { rolesRepository } from "../../roles/repositories/roles.repository";
import {
  complaintReference,
  mapComplaintForReview,
  mapComplaintForSubmitter,
  mapComplaintForSubmitterList,
  mapComplaintQueueItem,
  type ComplaintWithContext,
} from "../complaints.mappers";
import { complaintsRepository, openComplaintStates } from "../repositories/complaints.repository";
import type {
  ComplaintEventRoleCode,
  ComplaintMessageInput,
  ComplaintNoteInput,
  ComplaintQueueFilters,
  CreateComplaintInput,
  EscalateComplaintInput,
  ResolveComplaintInput,
  RouteComplaintInput,
} from "../types/complaints.types";

const open = openComplaintStates;
const allowedComplaintTransitions: Record<ComplaintState, ComplaintState[]> = {
  [ComplaintState.SUBMITTED]: [ComplaintState.UNDER_REVIEW, ComplaintState.ROUTED, ComplaintState.ESCALATED, ComplaintState.RESOLVED],
  [ComplaintState.UNDER_REVIEW]: [ComplaintState.ROUTED, ComplaintState.ESCALATED, ComplaintState.RESOLVED],
  [ComplaintState.ROUTED]: [ComplaintState.UNDER_REVIEW, ComplaintState.ROUTED, ComplaintState.ESCALATED, ComplaintState.RESOLVED],
  [ComplaintState.ESCALATED]: [ComplaintState.UNDER_REVIEW, ComplaintState.ROUTED, ComplaintState.RESOLVED],
  [ComplaintState.RESOLVED]: [ComplaintState.UNDER_REVIEW, ComplaintState.CLOSED],
  [ComplaintState.CLOSED]: [],
};

/** Event roles that review complaints, the most specific first. */
const reviewRoles: ComplaintEventRoleCode[] = [
  RoleCode.COMPLAINT_REVIEW_AUTHORITY,
  RoleCode.ORGANIZATIONAL_APPROVER,
  RoleCode.EVENT_ADMIN,
];
const maxEvidenceFiles = 30;

type ComplaintScope = Pick<ComplaintWithContext, "submittedById" | "eventId" | "aboutEventTeam" | "withSystemAdmin">;

/** The System Admin decides general complaints, complaints about an event team and the ones handed over. */
const belongsToSystemAdmin = (complaint: ComplaintScope) => !complaint.eventId || complaint.aboutEventTeam || complaint.withSystemAdmin;

/** The role this person may review the complaint in; undefined when they may not even read it as a reviewer. */
function reviewerRole(viewer: AuthenticatedUser, complaint: ComplaintScope): RoleCode | undefined {
  // Nobody judges their own complaint, whatever their role.
  if (complaint.submittedById === viewer.id) return undefined;
  if (isSystemAdmin(viewer)) return RoleCode.SYSTEM_ADMIN;
  if (!complaint.eventId || complaint.aboutEventTeam) return undefined;
  return reviewRoles.find((role) => hasEventScopedRole(viewer, complaint.eventId!, [role]));
}

function canDecide(role: RoleCode | undefined, complaint: ComplaintScope) {
  return role !== undefined && (role === RoleCode.SYSTEM_ADMIN) === belongsToSystemAdmin(complaint);
}

function assertCanDecide(viewer: AuthenticatedUser, complaint: ComplaintScope): RoleCode {
  const role = reviewerRole(viewer, complaint);
  if (!role) throw new AppError(403, "You are not allowed to review this complaint.");
  if (!canDecide(role, complaint)) {
    throw new AppError(
      403,
      role === RoleCode.SYSTEM_ADMIN
        ? "This event's own team handles this complaint. You can read it, and act once the team hands it over."
        : "This complaint is with the System Admin now. You can read it until it is handed back.",
    );
  }
  return role;
}

async function passToRoles(complaint: ComplaintWithContext, canAct: boolean, db?: DbClient): Promise<RoleCode[]> {
  if (!canAct || !complaint.eventId || complaint.aboutEventTeam || !allowedComplaintTransitions[complaint.state].includes(ComplaintState.ROUTED)) return [];
  const held = await complaintsRepository.listEventReviewers(complaint.eventId, reviewRoles, db);
  const roles: RoleCode[] = reviewRoles.filter((role) => held.some((member) => member.roleCode === role));
  return complaint.withSystemAdmin ? roles : [...roles, RoleCode.SYSTEM_ADMIN];
}

async function mapForReviewer(viewer: AuthenticatedUser, complaint: ComplaintWithContext, db?: DbClient) {
  const role = reviewerRole(viewer, complaint);
  const canAct = canDecide(role, complaint);
  return mapComplaintForReview(complaint, { canAct, passTo: (await passToRoles(complaint, canAct, db)).filter((target) => target !== role) });
}

async function loadComplaint(complaintId: string, db?: DbClient) {
  const complaint = await complaintsRepository.findComplaintById(complaintId, db);
  if (!complaint) throw new AppError(404, "Complaint not found.");
  return complaint;
}

async function roleId(code: RoleCode, db: DbClient) {
  const role = await rolesRepository.findByCode(code, db);
  if (!role) throw new AppError(404, `Role ${code} not found.`);
  return role.id;
}

/** Who should hear that a complaint now waits for them. */
async function reviewersToNotify(complaint: Pick<ComplaintWithContext, "eventId" | "aboutEventTeam" | "submittedById">, toRole: RoleCode | undefined, db: DbClient) {
  const systemAdmin = toRole === RoleCode.SYSTEM_ADMIN || !complaint.eventId || complaint.aboutEventTeam;
  const people = systemAdmin
    ? (await complaintsRepository.listSystemAdmins(db)).map((admin) => ({ id: admin.id, email: admin.email, role: RoleCode.SYSTEM_ADMIN as RoleCode }))
    : (await complaintsRepository.listEventReviewers(complaint.eventId!, toRole ? [toRole] : reviewRoles, db)).map((member) => ({ id: member.userId, email: member.user.email, role: member.roleCode }));
  // A new event complaint goes to the most specific role somebody holds, not to everybody.
  const first = toRole ?? reviewRoles.find((role) => people.some((person) => person.role === role));
  return people.filter((person) => person.id !== complaint.submittedById && (systemAdmin || person.role === first)).map((person) => person.email);
}

async function storeEvidence(files: Express.Multer.File[] | undefined) {
  return storeValidatedUploads(files, { category: DocumentCategory.COMPLAINT_EVIDENCE, destinationDir: documentDirectories.COMPLAINT_EVIDENCE, rule: uploadRules.COMPLAINT_EVIDENCE });
}

type StoredEvidence = Awaited<ReturnType<typeof storeEvidence>>;
async function linkEvidence(uploads: StoredEvidence, complaintId: string, uploadedById: string, tx: DbClient) {
  if (!uploads?.length) return;
  await complaintsRepository.createSupportingDocuments(uploads.map((upload) => ({
    category: upload.category,
    originalName: upload.originalName,
    mimeType: upload.mimeType,
    storedName: upload.storedName,
    relativePath: upload.relativePath,
    sizeBytes: BigInt(upload.sizeBytes),
    uploadedById,
    complaintId,
  })), tx);
}

/** Saves files first and takes them away again when the record is refused. */
async function withEvidence<T>(files: Express.Multer.File[] | undefined, action: (uploads: StoredEvidence) => Promise<T>) {
  const uploads = await storeEvidence(files);
  try {
    return await action(uploads);
  } catch (error) {
    if (uploads?.length) await cleanupStoredUploads(uploads.map((upload) => ({ relativePath: upload.relativePath })));
    throw error;
  }
}

/** One step of the review: state, history, optional reply and audit in the same transaction. */
async function moveComplaint(
  actor: AuthenticatedUser,
  complaintId: string,
  nextState: ComplaintState,
  input: { note?: string | undefined; reply?: string | undefined; toRoleCode?: RoleCode | undefined },
  auditMetadata: AuditMetadata | undefined,
) {
  const { result, mail } = await governanceTransaction(async (tx) => {
    const complaint = await loadComplaint(complaintId, tx);
    const role = assertCanDecide(actor, complaint);
    if (!allowedComplaintTransitions[complaint.state].includes(nextState)) {
      throw new AppError(409, "This complaint has moved on in the meantime. Reload the page to see where it stands.");
    }
    if (input.toRoleCode) {
      if (input.toRoleCode === role) throw new AppError(409, "Choose somebody else: this complaint is already with your role.");
      if (!(await passToRoles(complaint, true, tx)).includes(input.toRoleCode)) {
        throw new AppError(409, "Nobody active holds that role for this event. Choose another one.");
      }
    }
    const note = sanitizeOptionalText(input.note);
    await complaintsRepository.createRoutingHistory({
      complaintId,
      state: nextState,
      fromRoleId: await roleId(role, tx),
      toRoleId: input.toRoleCode ? await roleId(input.toRoleCode, tx) : null,
      routedById: actor.id,
      note: note ?? null,
    }, tx);
    if (input.reply) await complaintsRepository.createMessage({ complaintId, authorId: actor.id, authorRole: role, body: input.reply.trim() }, tx);
    await complaintsRepository.updateComplaint(complaintId, {
      state: nextState,
      ...(input.toRoleCode ? { withSystemAdmin: input.toRoleCode === RoleCode.SYSTEM_ADMIN } : {}),
    }, tx);
    await auditService.record({
      actorId: actor.id,
      action: "complaints.transition",
      entityType: "Complaint",
      entityId: complaintId,
      summary: `Moved complaint to ${nextState}`,
      context: { previousState: complaint.state, nextState, toRoleCode: input.toRoleCode ?? null, eventId: complaint.eventId, note: note ?? null, replied: Boolean(input.reply) },
      ...auditMetadata,
    }, tx);
    return {
      result: await mapForReviewer(actor, await loadComplaint(complaintId, tx), tx),
      mail: {
        submitter: input.reply ? complaint.submittedBy?.email : undefined,
        reviewers: input.toRoleCode ? await reviewersToNotify(complaint, input.toRoleCode, tx) : [],
        eventSlug: complaint.event?.slug,
      },
    };
  }, actor);
  if (mail.submitter) notificationsService.complaintAnswered(mail.submitter, { id: complaintId, reference: complaintReference(complaintId) });
  notificationsService.complaintWaiting(mail.reviewers, { id: complaintId, reference: complaintReference(complaintId) }, input.toRoleCode === RoleCode.SYSTEM_ADMIN ? undefined : mail.eventSlug);
  return result;
}

export const complaintsService = {
  async listMyComplaints(actor: AuthenticatedUser, filters: ComplaintQueueFilters) {
    const paginationOptions = getPaginationOptions(filters);
    const [complaints, totalItems] = await Promise.all([
      complaintsRepository.listComplaintsBySubmitter(actor.id, filters, paginationOptions),
      complaintsRepository.countComplaintsBySubmitter(actor.id, filters),
    ]);
    return { complaints: complaints.map(mapComplaintForSubmitterList), pagination: buildPaginationResult(paginationOptions, totalItems) };
  },

  async getComplaintById(viewer: AuthenticatedUser, complaintId: string) {
    const complaint = await loadComplaint(complaintId);
    if (complaint.submittedById === viewer.id) return mapComplaintForSubmitter(complaint);
    if (!reviewerRole(viewer, complaint)) throw new AppError(403, "You are not allowed to access this complaint.");
    return mapForReviewer(viewer, complaint);
  },

  async createComplaint(actor: AuthenticatedUser, input: CreateComplaintInput, files: Express.Multer.File[] | undefined, auditMetadata?: AuditMetadata) {
    const { complaint, reviewers, eventSlug } = await withEvidence(files, (uploads) => governanceTransaction(async (tx) => {
      const event = input.eventId ? await eventsRepository.findById(input.eventId, tx) : null;
      if (input.eventId && !event) throw new AppError(404, "Event not found.");
      const { id } = await complaintsRepository.createComplaint({
        subject: input.subject.trim(),
        description: input.description.trim(),
        submittedById: actor.id,
        eventId: event?.id ?? null,
        aboutEventTeam: Boolean(event && input.aboutEventTeam),
      }, tx);
      await complaintsRepository.createRoutingHistory({ complaintId: id, state: ComplaintState.SUBMITTED }, tx);
      await linkEvidence(uploads, id, actor.id, tx);
      const created = await loadComplaint(id, tx);
      await auditService.record({
        actorId: actor.id,
        action: "complaints.submit",
        entityType: "Complaint",
        entityId: id,
        summary: `Submitted complaint: ${created.subject}`,
        context: { eventId: created.eventId, aboutEventTeam: created.aboutEventTeam, hasEvidence: created.documents.length > 0, state: created.state },
        ...auditMetadata,
      }, tx);
      return {
        complaint: mapComplaintForSubmitter(created),
        reviewers: await reviewersToNotify(created, undefined, tx),
        eventSlug: created.aboutEventTeam ? undefined : created.event?.slug,
      };
    }, actor));
    notificationsService.complaintWaiting(reviewers, complaint, eventSlug);
    return complaint;
  },

  /** Runs before the files are read, so nobody can upload to a complaint that is not theirs. */
  async assertMessageAccess(actor: AuthenticatedUser, complaintId: string) {
    const complaint = await loadComplaint(complaintId);
    if (complaint.submittedById !== actor.id) assertCanDecide(actor, complaint);
  },

  /** The submitter or a reviewer writes to the other side. */
  async addMessage(actor: AuthenticatedUser, complaintId: string, input: ComplaintMessageInput, files: Express.Multer.File[] | undefined, auditMetadata?: AuditMetadata) {
    const { result, submitter } = await withEvidence(files, (uploads) => governanceTransaction(async (tx) => {
      const complaint = await loadComplaint(complaintId, tx);
      const own = complaint.submittedById === actor.id;
      const role = own ? null : assertCanDecide(actor, complaint);
      if (complaint.state === ComplaintState.CLOSED) {
        throw new AppError(409, `This complaint is closed. ${own ? `Send a new one and mention ${complaintReference(complaintId)}.` : "The student can send a new one."}`);
      }
      if (uploads?.length) {
        if (!own) throw new AppError(400, "Only the student can add files to a complaint.");
        if (complaint.documents.length + uploads.length > maxEvidenceFiles) throw new AppError(409, `A complaint can hold ${maxEvidenceFiles} files at most.`);
      }
      await complaintsRepository.createMessage({ complaintId, authorId: actor.id, authorRole: role, body: input.body.trim() }, tx);
      await linkEvidence(uploads, complaintId, actor.id, tx);
      // Answering starts the review, and the student's answer to a solution reopens it.
      const nextState = own
        ? complaint.state === ComplaintState.RESOLVED ? ComplaintState.UNDER_REVIEW : undefined
        : complaint.state === ComplaintState.SUBMITTED ? ComplaintState.UNDER_REVIEW : undefined;
      if (nextState) {
        await complaintsRepository.createRoutingHistory({
          complaintId,
          state: nextState,
          fromRoleId: role ? await roleId(role, tx) : null,
          routedById: actor.id,
          note: own ? "Reopened: the submitter wrote again after the complaint was resolved." : null,
        }, tx);
      }
      await complaintsRepository.updateComplaint(complaintId, nextState ? { state: nextState } : {}, tx);
      await auditService.record({
        actorId: actor.id,
        action: "complaints.message",
        entityType: "Complaint",
        entityId: complaintId,
        summary: own ? "The submitter wrote to the reviewers" : "A reviewer wrote to the submitter",
        context: { eventId: complaint.eventId, authorRole: role, files: uploads?.length ?? 0, state: nextState ?? complaint.state },
        ...auditMetadata,
      }, tx);
      const updated = await loadComplaint(complaintId, tx);
      return {
        result: own ? mapComplaintForSubmitter(updated) : await mapForReviewer(actor, updated, tx),
        submitter: own ? undefined : complaint.submittedBy?.email,
      };
    }, actor));
    if (submitter) notificationsService.complaintAnswered(submitter, { id: complaintId, reference: complaintReference(complaintId) });
    return result;
  },

  async listReviewQueue(viewer: AuthenticatedUser, filters: ComplaintQueueFilters) {
    assertAnyEventScopedAccess(viewer, reviewRoles, "You are not allowed to review complaints.");
    const scopedFilters = scopeEventFilters(viewer, filters, reviewRoles);
    const reader = { id: viewer.id, eventTeam: !isSystemAdmin(viewer) };
    const paginationOptions = getPaginationOptions(filters);
    const [complaints, totalItems] = await Promise.all([
      complaintsRepository.listReviewQueue(scopedFilters, reader, paginationOptions),
      complaintsRepository.countReviewQueue(scopedFilters, reader),
    ]);
    return { complaints: complaints.map(mapComplaintQueueItem), pagination: buildPaginationResult(paginationOptions, totalItems) };
  },

  startReview(actor: AuthenticatedUser, complaintId: string, input: ComplaintNoteInput, auditMetadata?: AuditMetadata) {
    return moveComplaint(actor, complaintId, ComplaintState.UNDER_REVIEW, input, auditMetadata);
  },

  routeComplaint(actor: AuthenticatedUser, complaintId: string, input: RouteComplaintInput, auditMetadata?: AuditMetadata) {
    return moveComplaint(actor, complaintId, ComplaintState.ROUTED, input, auditMetadata);
  },

  escalateComplaint(actor: AuthenticatedUser, complaintId: string, input: EscalateComplaintInput, auditMetadata?: AuditMetadata) {
    return moveComplaint(actor, complaintId, ComplaintState.ESCALATED, { note: input.note, toRoleCode: RoleCode.SYSTEM_ADMIN }, auditMetadata);
  },

  resolveComplaint(actor: AuthenticatedUser, complaintId: string, input: ResolveComplaintInput, auditMetadata?: AuditMetadata) {
    return moveComplaint(actor, complaintId, ComplaintState.RESOLVED, input, auditMetadata);
  },

  closeComplaint(actor: AuthenticatedUser, complaintId: string, input: ComplaintNoteInput, auditMetadata?: AuditMetadata) {
    return moveComplaint(actor, complaintId, ComplaintState.CLOSED, input, auditMetadata);
  },
};
