import { EventVendorState, Prisma, RoleCode } from "@prisma/client";
import type { VendorPayoutMethod } from "@prisma/client";

import { prisma } from "../../../config/prisma";
import type { AuthenticatedUser } from "../../../types/auth";
import { AppError } from "../../../utils/app-error";
import {
  assertEventScopedAccess,
  assertEventScopedOperationalAccess,
  eventScopedInternalRoles,
  hasEventScopedRole,
} from "../../../utils/event-scope";
import { governanceTransaction } from "../../../utils/governance-transaction";
import { auditService } from "../../audit/services/audit.service";
import type { AuditMetadata } from "../../audit/types/audit.types";
import { assertControlledEvent } from "../direct-payments.access";
import { eventVendorInclude, mapEventVendor } from "../direct-payments.mappers";
import { normalizeName, normalizePayoutAccount, normalizePhone } from "../direct-payment-rules";

const proposerRoles: RoleCode[] = [RoleCode.EVENT_ADMIN, RoleCode.EVENT_MANAGEMENT_USER, RoleCode.FINANCIAL_CONTROLLER];

export type VendorProposal = {
  legalName: string;
  contactPhone: string;
  payoutMethod: VendorPayoutMethod;
  payoutAccountNumber: string;
  payoutAccountName: string;
  bankName?: string | undefined;
  bankBranch?: string | undefined;
};

// A caller with no team role on the row's event gets the same 404 as an unknown id, so ids cannot be probed.
async function loadEventVendor(tx: Prisma.TransactionClient, actor: AuthenticatedUser, eventVendorId: string) {
  const row = await tx.eventVendor.findUnique({ where: { id: eventVendorId }, include: eventVendorInclude });
  if (!row || !hasEventScopedRole(actor, row.eventId, [...eventScopedInternalRoles])) {
    throw new AppError(404, "Vendor not found.");
  }
  return row;
}

// A concurrent first proposal of the same account aborts the losing transaction with a unique violation.
// Retrying the whole transaction lets it see the committed rows and reuse them.
async function retryOnUniqueViolation<T>(action: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await action();
    } catch (error) {
      const unique = error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
      if (!unique || attempt >= 5) throw error;
    }
  }
}

export const vendorsService = {
  async list(actor: AuthenticatedUser, eventId: string) {
    assertEventScopedAccess(actor, eventId, [...eventScopedInternalRoles]);
    const rows = await prisma.eventVendor.findMany({
      where: { eventId },
      include: eventVendorInclude,
      orderBy: { createdAt: "desc" },
    });
    return rows.map((row) => mapEventVendor(row, actor));
  },

  async propose(actor: AuthenticatedUser, eventId: string, input: VendorProposal, metadata: AuditMetadata) {
    assertEventScopedOperationalAccess(actor, eventId, proposerRoles);

    return retryOnUniqueViolation(() => governanceTransaction(async (tx) => {
      const event = await tx.event.findUnique({ where: { id: eventId }, select: { id: true, directPaymentRequired: true } });
      if (!event) throw new AppError(404, "Event not found.");
      assertControlledEvent(event);

      // One payout account belongs to one vendor, however it is spelled; payout details are never edited in place.
      const accountNumber = input.payoutAccountNumber.trim();
      const normalizedPayoutAccount = normalizePayoutAccount(input.payoutMethod, accountNumber);
      let vendor = await tx.vendor.findUnique({
        where: { payoutMethod_normalizedPayoutAccount: { payoutMethod: input.payoutMethod, normalizedPayoutAccount } },
      });
      if (vendor && normalizeName(vendor.legalName) !== normalizeName(input.legalName)) {
        throw new AppError(409, "This payout account already belongs to a vendor with a different legal name.");
      }
      vendor ??= await tx.vendor.create({
        data: {
          legalName: input.legalName.trim(),
          contactPhone: normalizePhone(input.contactPhone),
          payoutMethod: input.payoutMethod,
          payoutAccountNumber: accountNumber,
          normalizedPayoutAccount,
          payoutAccountName: input.payoutAccountName.trim(),
          bankName: input.bankName ?? null,
          bankBranch: input.bankBranch ?? null,
          createdById: actor.id,
        },
      });

      const existing = await tx.eventVendor.findUnique({
        where: { eventId_vendorId: { eventId, vendorId: vendor.id } },
        include: eventVendorInclude,
      });
      if (existing) return { eventVendor: mapEventVendor(existing, actor), created: false };

      const created = await tx.eventVendor.create({
        data: { eventId, vendorId: vendor.id, proposedById: actor.id },
        include: eventVendorInclude,
      });
      await auditService.record({
        actorId: actor.id,
        eventId,
        action: "vendors.propose",
        entityType: "EventVendor",
        entityId: created.id,
        summary: `Proposed vendor ${vendor.legalName}`,
        context: { vendorId: vendor.id },
        ...metadata,
      }, tx);
      return { eventVendor: mapEventVendor(created, actor), created: true };
    }, actor));
  },

  async check(actor: AuthenticatedUser, eventVendorId: string, input: { outcome: "CONFIRMED" | "REJECTED"; note: string }, metadata: AuditMetadata) {
    return governanceTransaction(async (tx) => {
      const row = await loadEventVendor(tx, actor, eventVendorId);
      assertEventScopedOperationalAccess(actor, row.eventId, [RoleCode.FINANCIAL_CONTROLLER]);
      if (row.state !== EventVendorState.PROPOSED) throw new AppError(409, "Only a proposed vendor can be checked.");

      const state = input.outcome === "CONFIRMED" ? EventVendorState.FINANCE_CHECKED : EventVendorState.REJECTED;
      const updated = await tx.eventVendor.update({
        where: { id: row.id },
        data: { state, checkedById: actor.id, checkNote: input.note, checkedAt: new Date() },
        include: eventVendorInclude,
      });
      await auditService.record({
        actorId: actor.id,
        eventId: row.eventId,
        action: "vendors.check",
        entityType: "EventVendor",
        entityId: row.id,
        summary: `Finance check ${input.outcome.toLowerCase()} for ${row.vendor.legalName}`,
        context: { outcome: input.outcome, previousState: row.state, nextState: state },
        ...metadata,
      }, tx);
      return mapEventVendor(updated, actor);
    }, actor);
  },

  async decide(actor: AuthenticatedUser, eventVendorId: string, input: { decision: "APPROVED" | "REJECTED"; note?: string | undefined }, metadata: AuditMetadata) {
    return governanceTransaction(async (tx) => {
      const row = await loadEventVendor(tx, actor, eventVendorId);
      assertEventScopedOperationalAccess(actor, row.eventId, [RoleCode.ORGANIZATIONAL_APPROVER]);
      if (row.state !== EventVendorState.FINANCE_CHECKED) throw new AppError(409, "The vendor must pass the finance check before a decision.");
      if (row.checkedById === actor.id) throw new AppError(409, "The account that checked this vendor cannot also approve it.");

      const updated = await tx.eventVendor.update({
        where: { id: row.id },
        data: { state: input.decision, decidedById: actor.id, decisionNote: input.note ?? null, decidedAt: new Date() },
        include: eventVendorInclude,
      });
      await auditService.record({
        actorId: actor.id,
        eventId: row.eventId,
        action: "vendors.decide",
        entityType: "EventVendor",
        entityId: row.id,
        summary: `Vendor ${row.vendor.legalName} ${input.decision.toLowerCase()}`,
        context: { decision: input.decision, previousState: row.state },
        ...metadata,
      }, tx);
      return mapEventVendor(updated, actor);
    }, actor);
  },
};
