import { RoleCode } from "@prisma/client";
import type { Prisma } from "@prisma/client";

import type { AuthenticatedUser } from "../../types/auth";
import { hasEventScopedRole } from "../../utils/event-scope";

export const eventVendorInclude = { vendor: true } satisfies Prisma.EventVendorInclude;
export type EventVendorRow = Prisma.EventVendorGetPayload<{ include: typeof eventVendorInclude }>;

const payoutViewerRoles: RoleCode[] = [RoleCode.FINANCIAL_CONTROLLER, RoleCode.ORGANIZATIONAL_APPROVER];

// Payout details are visible only to the Finance Controller and Organizational Approver of the linked event.
export function mapEventVendor(row: EventVendorRow, viewer: AuthenticatedUser) {
  const canSeePayout = hasEventScopedRole(viewer, row.eventId, payoutViewerRoles);
  const { vendor } = row;

  return {
    id: row.id,
    eventId: row.eventId,
    state: row.state,
    checkNote: row.checkNote,
    checkedAt: row.checkedAt,
    decisionNote: row.decisionNote,
    decidedAt: row.decidedAt,
    createdAt: row.createdAt,
    vendor: {
      id: vendor.id,
      legalName: vendor.legalName,
      contactPhone: vendor.contactPhone,
      payoutMethod: vendor.payoutMethod,
      payoutAccountName: canSeePayout ? vendor.payoutAccountName : null,
      payoutAccountNumber: canSeePayout ? vendor.payoutAccountNumber : null,
      bankName: canSeePayout ? vendor.bankName : null,
      bankBranch: canSeePayout ? vendor.bankBranch : null,
    },
  };
}
