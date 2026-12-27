import { ComplaintState, Prisma, type DocumentCategory, type RoleCode } from "@prisma/client";

import { prisma } from "../../../config/prisma";
import type { DbClient } from "../../../types/database";
import type { PaginationOptions } from "../../../utils/pagination";
import { containsText } from "../../../utils/text-utils";
import { complaintDetailInclude, complaintListInclude } from "../complaints.mappers";
import type { ComplaintQueueFilters, ComplaintStateFilter } from "../types/complaints.types";

export const openComplaintStates: ComplaintState[] = [
  ComplaintState.SUBMITTED,
  ComplaintState.UNDER_REVIEW,
  ComplaintState.ROUTED,
  ComplaintState.ESCALATED,
];

type SupportingDocumentData = {
  category: DocumentCategory;
  originalName: string;
  mimeType: string;
  storedName: string;
  relativePath: string;
  sizeBytes: bigint;
  uploadedById: string;
  complaintId: string;
};

function stateFilter(state: ComplaintStateFilter): Prisma.ComplaintWhereInput {
  if (state === "ALL") return {};
  return { state: state === "OPEN" || state === "MINE" ? { in: openComplaintStates } : state };
}

function searchFilter(search: string | undefined, includeSubmitter: boolean): Prisma.ComplaintWhereInput {
  const text = search?.trim();
  if (!text) return {};
  const contains = containsText(text);
  // CMP-1A2B3C4D is the end of the stored id.
  const reference = /^(?:CMP-?)?([a-z0-9]{8})$/i.exec(text)?.[1];
  return {
    OR: [
      { subject: contains },
      { description: contains },
      { event: { title: contains } },
      ...(reference ? [{ id: { endsWith: reference.toLowerCase() } }] : []),
      ...(includeSubmitter ? [{ submittedBy: { fullName: contains } }, { submittedBy: { email: contains } }] : []),
    ],
  };
}

function buildSubmitterWhere(submittedById: string, filters: ComplaintQueueFilters): Prisma.ComplaintWhereInput {
  return {
    submittedById,
    ...(filters.eventId ? { eventId: filters.eventId } : {}),
    ...stateFilter(filters.state ?? "ALL"),
    ...searchFilter(filters.search, false),
  };
}

/** `eventTeam`: somebody from the event's team reads, so complaints about that team stay invisible. */
export type ComplaintReader = { id: string; eventTeam: boolean };

/** Complaints the reader decides, and did not send themself. */
function decidedBy({ id, eventTeam }: ComplaintReader): Prisma.ComplaintWhereInput[] {
  return [
    eventTeam ? { withSystemAdmin: false } : { OR: [{ eventId: null }, { aboutEventTeam: true }, { withSystemAdmin: true }] },
    { OR: [{ submittedById: null }, { submittedById: { not: id } }] },
  ];
}

function buildQueueWhere(filters: ComplaintQueueFilters, reader: ComplaintReader): Prisma.ComplaintWhereInput {
  return {
    ...(filters.state === "MINE" ? { AND: decidedBy(reader) } : {}),
    ...(filters.eventId ? { eventId: filters.eventId } : filters.eventIds ? { eventId: { in: filters.eventIds } } : {}),
    ...(reader.eventTeam ? { aboutEventTeam: false } : {}),
    ...stateFilter(filters.state ?? "OPEN"),
    ...searchFilter(filters.search, true),
  };
}

const latestFirst = [{ updatedAt: "desc" }, { id: "desc" }] satisfies Prisma.ComplaintOrderByWithRelationInput[];

export const complaintsRepository = {
  findComplaintById(complaintId: string, db: DbClient = prisma) {
    return db.complaint.findUnique({ where: { id: complaintId }, include: complaintDetailInclude });
  },

  listComplaintsBySubmitter(submittedById: string, filters: ComplaintQueueFilters, pagination: PaginationOptions, db: DbClient = prisma) {
    return db.complaint.findMany({
      where: buildSubmitterWhere(submittedById, filters),
      include: complaintListInclude,
      orderBy: latestFirst,
      skip: pagination.skip,
      take: pagination.take,
    });
  },

  countComplaintsBySubmitter(submittedById: string, filters: ComplaintQueueFilters, db: DbClient = prisma) {
    return db.complaint.count({ where: buildSubmitterWhere(submittedById, filters) });
  },

  listReviewQueue(filters: ComplaintQueueFilters, reader: ComplaintReader, pagination: PaginationOptions, db: DbClient = prisma) {
    return db.complaint.findMany({
      where: buildQueueWhere(filters, reader),
      include: complaintListInclude,
      orderBy: latestFirst,
      skip: pagination.skip,
      take: pagination.take,
    });
  },

  countReviewQueue(filters: ComplaintQueueFilters, reader: ComplaintReader, db: DbClient = prisma) {
    return db.complaint.count({ where: buildQueueWhere(filters, reader) });
  },

  createComplaint(data: Prisma.ComplaintUncheckedCreateInput, db: DbClient = prisma) {
    return db.complaint.create({ data, select: { id: true } });
  },

  /** Also moves the complaint to the top of the queue through updatedAt. */
  updateComplaint(complaintId: string, data: { state?: ComplaintState; withSystemAdmin?: boolean }, db: DbClient = prisma) {
    return db.complaint.update({ where: { id: complaintId }, data: { ...data, updatedAt: new Date() }, select: { id: true } });
  },

  createMessage(data: { complaintId: string; authorId: string; authorRole: RoleCode | null; body: string }, db: DbClient = prisma) {
    return db.complaintMessage.create({ data, select: { id: true } });
  },

  createRoutingHistory(data: Prisma.ComplaintRoutingUncheckedCreateInput, db: DbClient = prisma) {
    return db.complaintRouting.create({ data, select: { id: true } });
  },

  createSupportingDocuments(data: SupportingDocumentData[], db: DbClient = prisma) {
    return db.supportingDocument.createMany({ data });
  },

  /** Event roles somebody active holds right now, with their addresses. */
  listEventReviewers(eventId: string, roles: RoleCode[], db: DbClient = prisma) {
    return db.eventTeamMember.findMany({
      where: { eventId, roleCode: { in: roles }, revokedAt: null, user: { status: "ACTIVE" } },
      select: { roleCode: true, userId: true, user: { select: { email: true } } },
    });
  },

  listSystemAdmins(db: DbClient = prisma) {
    return db.user.findMany({
      where: { status: "ACTIVE", roles: { some: { revokedAt: null, role: { code: "SYSTEM_ADMIN" } } } },
      select: { id: true, email: true },
    });
  },
};
