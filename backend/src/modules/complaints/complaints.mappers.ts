import { Prisma, type RoleCode } from "@prisma/client";

const actorSummarySelect = Prisma.validator<Prisma.UserSelect>()({ id: true, fullName: true, email: true });
const roleSummarySelect = Prisma.validator<Prisma.RoleSelect>()({ id: true, code: true, name: true });
const eventSummarySelect = Prisma.validator<Prisma.EventSelect>()({ id: true, title: true, slug: true, status: true });

export const complaintDetailInclude = Prisma.validator<Prisma.ComplaintInclude>()({
  event: { select: eventSummarySelect },
  submittedBy: { select: actorSummarySelect },
  documents: {
    select: { id: true, category: true, originalName: true, mimeType: true, sizeBytes: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  },
  messages: { include: { author: { select: actorSummarySelect } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
  routings: {
    include: { fromRole: { select: roleSummarySelect }, toRole: { select: roleSummarySelect }, routedBy: { select: actorSummarySelect } },
    orderBy: { createdAt: "asc" },
  },
});

/** Lists need only who spoke last, never the whole conversation. */
export const complaintListInclude = Prisma.validator<Prisma.ComplaintInclude>()({
  event: { select: eventSummarySelect },
  submittedBy: { select: actorSummarySelect },
  messages: { select: { authorRole: true, createdAt: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1 },
  _count: { select: { documents: true, messages: true } },
});

export type ComplaintWithContext = Prisma.ComplaintGetPayload<{ include: typeof complaintDetailInclude }>;
export type ComplaintListRow = Prisma.ComplaintGetPayload<{ include: typeof complaintListInclude }>;

/** Short enough to say on the phone. The same everywhere, and searchable. */
export const complaintReference = (complaintId: string) => `CMP-${complaintId.slice(-8).toUpperCase()}`;

function mapListRow(complaint: ComplaintListRow) {
  const last = complaint.messages[0];
  return {
    id: complaint.id,
    reference: complaintReference(complaint.id),
    subject: complaint.subject,
    state: complaint.state,
    createdAt: complaint.createdAt,
    updatedAt: complaint.updatedAt,
    event: complaint.event,
    messageCount: complaint._count.messages,
    evidenceCount: complaint._count.documents,
    /** Who wrote last. Null: nobody has answered yet. */
    lastMessage: last ? { fromReviewer: last.authorRole !== null, createdAt: last.createdAt } : null,
  };
}

export const mapComplaintForSubmitterList = mapListRow;

export function mapComplaintQueueItem(complaint: ComplaintListRow) {
  return {
    ...mapListRow(complaint),
    submittedBy: complaint.submittedBy,
    aboutEventTeam: complaint.aboutEventTeam,
    withSystemAdmin: complaint.withSystemAdmin,
  };
}

function mapShared(complaint: ComplaintWithContext) {
  return {
    id: complaint.id,
    reference: complaintReference(complaint.id),
    subject: complaint.subject,
    description: complaint.description,
    state: complaint.state,
    createdAt: complaint.createdAt,
    updatedAt: complaint.updatedAt,
    aboutEventTeam: complaint.aboutEventTeam,
    withSystemAdmin: complaint.withSystemAdmin,
    event: complaint.event,
    submittedBy: complaint.submittedBy,
    evidence: complaint.documents.map((document) => ({
      ...document,
      sizeBytes: Number(document.sizeBytes),
      viewPath: `/documents/${document.id}/open`,
    })),
  };
}

/**
 * The submitter reads every reply and every step, but not the internal notes
 * and not which colleague handled it: a role is enough to answer for the team.
 */
export function mapComplaintForSubmitter(complaint: ComplaintWithContext) {
  return {
    ...mapShared(complaint),
    messages: complaint.messages.map((message) => ({
      id: message.id,
      body: message.body,
      createdAt: message.createdAt,
      authorRole: message.authorRole,
      author: message.authorRole === null ? message.author : null,
    })),
    routingHistory: complaint.routings.map((routing) => ({
      id: routing.id,
      state: routing.state,
      createdAt: routing.createdAt,
      note: null,
      fromRole: null,
      toRole: routing.toRole,
      routedBy: null,
    })),
  };
}

export function mapComplaintForReview(complaint: ComplaintWithContext, review: { canAct: boolean; passTo: RoleCode[] }) {
  return {
    ...mapShared(complaint),
    messages: complaint.messages.map((message) => ({
      id: message.id,
      body: message.body,
      createdAt: message.createdAt,
      authorRole: message.authorRole,
      author: message.author,
    })),
    routingHistory: complaint.routings.map((routing) => ({
      id: routing.id,
      state: routing.state,
      createdAt: routing.createdAt,
      note: routing.note,
      fromRole: routing.fromRole,
      toRole: routing.toRole,
      routedBy: routing.routedBy,
    })),
    review,
  };
}
