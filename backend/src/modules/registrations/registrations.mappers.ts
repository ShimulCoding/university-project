import { EventStatus, PaymentProofState, Prisma, RegistrationPaymentState } from "@prisma/client";

const safeSupportingDocumentSelect = Prisma.validator<Prisma.SupportingDocumentSelect>()({
  id: true,
  category: true,
  originalName: true,
  mimeType: true,
  sizeBytes: true,
  createdAt: true,
});

export const registrationDetailInclude = Prisma.validator<Prisma.RegistrationInclude>()({
  participant: {
    select: {
      id: true,
      fullName: true,
      email: true,
    },
  },
  event: {
    select: {
      id: true,
      title: true,
      slug: true,
      status: true,
      registrationOpensAt: true,
      registrationClosesAt: true,
      startsAt: true,
      endsAt: true,
      capacity: true,
      venue: true,
      registrationFee: true,
      paymentInstructions: true,
      contactInfo: true,
    },
  },
  paymentProofs: {
    orderBy: {
      submittedAt: "desc",
    },
    include: {
      reviewedBy: {
        select: {
          id: true,
          fullName: true,
          email: true,
        },
      },
      documents: {
        select: safeSupportingDocumentSelect,
      },
    },
  },
});

export type RegistrationWithContext = Prisma.RegistrationGetPayload<{
  include: typeof registrationDetailInclude;
}>;

function mapSafeDocument(document: RegistrationWithContext["paymentProofs"][number]["documents"][number]) {
  return {
    id: document.id,
    category: document.category,
    originalName: document.originalName,
    mimeType: document.mimeType,
    sizeBytes: Number(document.sizeBytes),
    createdAt: document.createdAt,
    viewPath: `/documents/${document.id}/open`,
  };
}

function maskReference(reference: string | null) {
  if (!reference) {
    return null;
  }

  if (reference.length <= 4) {
    return "*".repeat(reference.length);
  }

  return `${"*".repeat(reference.length - 4)}${reference.slice(-4)}`;
}

function mapEventSummary(registration: RegistrationWithContext) {
  return {
    id: registration.event.id,
    title: registration.event.title,
    slug: registration.event.slug,
    status: registration.event.status,
    registrationOpensAt: registration.event.registrationOpensAt ?? null,
    registrationClosesAt: registration.event.registrationClosesAt ?? null,
    startsAt: registration.event.startsAt ?? null,
    endsAt: registration.event.endsAt ?? null,
    capacity: registration.event.capacity ?? null,
    venue: registration.event.venue,
    registrationFee: registration.event.registrationFee?.toFixed(2) ?? null,
    paymentInstructions: registration.event.paymentInstructions,
    contactInfo: registration.event.contactInfo,
  };
}

/** Free events never ask for money; an event without a stated fee might. */
export function isFreeEvent(event: { registrationFee: Prisma.Decimal | null }) {
  return event.registrationFee?.isZero() ?? false;
}

function buildBaseRegistrationShape(registration: RegistrationWithContext) {
  return {
    id: registration.id,
    registrationCode: registration.registrationCode,
    paymentState: registration.paymentState,
    paymentRequired: !isFreeEvent(registration.event),
    participantName: registration.participantName,
    studentId: registration.studentId,
    email: registration.email,
    phone: registration.phone ?? null,
    createdAt: registration.createdAt,
    updatedAt: registration.updatedAt,
    event: mapEventSummary(registration),
  };
}

// Why the owner can no longer cancel, or null when they still can. Once a proof
// exists money may have been paid, so the event team decides instead.
export function cancellationBlocker(registration: RegistrationWithContext, now = new Date()): string | null {
  const { status, startsAt } = registration.event;
  if (registration.paymentState !== RegistrationPaymentState.PAYMENT_PENDING || registration.paymentProofs.length > 0) {
    return "A payment proof has been submitted for this registration, so it cannot be cancelled online. Contact the event team.";
  }
  if ((status !== EventStatus.PUBLISHED && status !== EventStatus.REGISTRATION_CLOSED) || (startsAt && now >= startsAt)) {
    return "This event has already started or ended, so the registration cannot be cancelled online.";
  }
  return null;
}

/** Why the event team cannot remove a registration, or null when it can. */
export function removalBlocker(registration: RegistrationWithContext): string | null {
  if (registration.paymentProofs.some((proof) => proof.state !== PaymentProofState.REJECTED)) {
    return "This student has sent a payment, so the registration stays. The Finance Controller has to reject the payment first.";
  }
  if (registration.event.status !== EventStatus.PUBLISHED && registration.event.status !== EventStatus.REGISTRATION_CLOSED) {
    return "The event has already started or ended, so its registrations can no longer be removed.";
  }
  return null;
}

export function mapRegistrationForOwner(registration: RegistrationWithContext) {
  return {
    ...buildBaseRegistrationShape(registration),
    canCancel: cancellationBlocker(registration) === null,
    paymentProofs: registration.paymentProofs.map((proof) => ({
      id: proof.id,
      externalChannel: proof.externalChannel,
      transactionReference: maskReference(proof.transactionReference ?? null),
      referenceText: proof.referenceText ?? null,
      amount: proof.amount ? proof.amount.toString() : null,
      state: proof.state,
      submittedAt: proof.submittedAt,
      reviewedAt: proof.reviewedAt ?? null,
      reviewerRemark: proof.reviewerRemark ?? null,
      hasDocument: proof.documents.length > 0,
      documentCount: proof.documents.length,
      documents: proof.documents.map(mapSafeDocument),
    })),
  };
}

export function mapRegistrationForInternal(registration: RegistrationWithContext) {
  const latestPaymentProof = registration.paymentProofs[0] ?? null;

  return {
    ...buildBaseRegistrationShape(registration),
    participant: registration.participant
      ? {
          id: registration.participant.id,
          fullName: registration.participant.fullName,
          email: registration.participant.email,
        }
      : null,
    paymentProofCount: registration.paymentProofs.length,
    latestPaymentProof: latestPaymentProof
      ? {
          id: latestPaymentProof.id,
          state: latestPaymentProof.state,
          submittedAt: latestPaymentProof.submittedAt,
          reviewedAt: latestPaymentProof.reviewedAt ?? null,
          hasDocument: latestPaymentProof.documents.length > 0,
        }
      : null,
  };
}

export function mapRegistrationForFinance(registration: RegistrationWithContext) {
  return {
    ...buildBaseRegistrationShape(registration),
    participant: registration.participant
      ? {
          id: registration.participant.id,
          fullName: registration.participant.fullName,
          email: registration.participant.email,
        }
      : null,
    paymentProofs: registration.paymentProofs.map((proof) => ({
      id: proof.id,
      externalChannel: proof.externalChannel,
      transactionReference: proof.transactionReference ?? null,
      referenceText: proof.referenceText ?? null,
      amount: proof.amount ? proof.amount.toString() : null,
      state: proof.state,
      submittedAt: proof.submittedAt,
      reviewedAt: proof.reviewedAt ?? null,
      reviewerRemark: proof.reviewerRemark ?? null,
      reviewedBy: proof.reviewedBy
        ? {
            id: proof.reviewedBy.id,
            fullName: proof.reviewedBy.fullName,
            email: proof.reviewedBy.email,
          }
        : null,
      documents: proof.documents.map(mapSafeDocument),
    })),
  };
}

export function mapRegistrationListItem(
  registration: RegistrationWithContext,
  financeView: boolean,
) {
  const latestPaymentProof = registration.paymentProofs[0] ?? null;

  return {
    ...buildBaseRegistrationShape(registration),
    participant: registration.participant
      ? {
          id: registration.participant.id,
          fullName: registration.participant.fullName,
          email: registration.participant.email,
        }
      : null,
    paymentProofCount: registration.paymentProofs.length,
    canRemove: removalBlocker(registration) === null,
    latestPaymentProof: latestPaymentProof
      ? {
          id: latestPaymentProof.id,
          state: latestPaymentProof.state,
          submittedAt: latestPaymentProof.submittedAt,
          reviewedAt: latestPaymentProof.reviewedAt ?? null,
          amount: financeView ? latestPaymentProof.amount?.toFixed(2) ?? null : null,
          transactionReference: financeView
            ? latestPaymentProof.transactionReference ?? null
            : maskReference(latestPaymentProof.transactionReference ?? null),
        }
      : null,
  };
}
