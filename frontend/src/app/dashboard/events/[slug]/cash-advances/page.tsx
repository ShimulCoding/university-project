import { AlertTriangle, ShieldAlert } from "lucide-react";

import { getCurrentUser } from "@/lib/api/student";
import { getEventRolesForEvent, isSystemAdmin } from "@/lib/access";
import { listCashAdvances } from "@/lib/api/internal";
import { apiOptions } from "@/lib/api/list";
import { apiFetchServer } from "@/lib/api/server";
import { ApiError } from "@/lib/api/shared";
import type { ExpenseRequestRecord, ManagedEvent } from "@/types";
import { CashAdvancePanel } from "@/components/internal/direct-payments/cash-advance-panel";
import { PageHeader } from "@/components/ui/page-header";
import { StatePanel } from "@/components/ui/state-panel";

export const dynamic = "force-dynamic";

const advanceRoles = ["EVENT_ADMIN", "EVENT_MANAGEMENT_USER", "FINANCIAL_CONTROLLER", "ORGANIZATIONAL_APPROVER"];
// The backend refuses an advance for anyone who also holds a finance or approver role.
const reviewerRoles = ["FINANCIAL_CONTROLLER", "ORGANIZATIONAL_APPROVER"];

async function getEventBySlug(slug: string) {
  try {
    const response = await apiFetchServer<{ event: ManagedEvent }>(`/events/manage/${slug}`);
    return response.event;
  } catch {
    return null;
  }
}

export default async function EventCashAdvancesPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [user, event] = await Promise.all([getCurrentUser(), getEventBySlug(slug)]);
  if (!user || !event) return null;

  // System Admin holds no event operational role, and the backend refuses it here as well.
  const roles: string[] = isSystemAdmin(user) ? [] : getEventRolesForEvent(user, event.id);
  if (!roles.some((role) => advanceRoles.includes(role))) {
    return (
      <StatePanel
        icon={ShieldAlert}
        tone="warning"
        title="Access restricted"
        description="Only the Event Admin, Event Manager, Finance Controller and Approver assigned to this event can see its cash advances."
      />
    );
  }
  if (!event.directPaymentRequired) {
    return (
      <StatePanel
        icon={ShieldAlert}
        tone="empty"
        title="Cash advances are not used here"
        description="This event does not use direct payment by finance, so it has no cash advances."
      />
    );
  }

  try {
    const [advances, requests] = await Promise.all([
      listCashAdvances(event.id),
      // Approved requests label each advance, and finance issues new advances from the cash ones.
      apiOptions<ExpenseRequestRecord>("/requests/expense-requests", "expenseRequests", { eventId: event.id, state: "APPROVED" }),
    ]);

    const advanced = new Set(advances.map((advance) => advance.expenseRequestId));
    const issuable = requests
      .filter((request) => request.route === "CASH_ADVANCE" && !request.closedOutAt && !advanced.has(request.id))
      .map(({ id, purpose, amount }) => ({ id, purpose, amount }));
    const custodians = event.teamMembers
      .filter((member) => member.user.status === "ACTIVE")
      .reduce<Map<string, { id: string; fullName: string; roles: string[] }>>((byUser, member) => {
        const entry = byUser.get(member.user.id) ?? { id: member.user.id, fullName: member.user.fullName, roles: [] };
        entry.roles.push(member.roleCode);
        return byUser.set(member.user.id, entry);
      }, new Map())
      .values();
    const eligible = [...custodians]
      .filter((member) => member.roles.some((role) => ["EVENT_ADMIN", "EVENT_MANAGEMENT_USER"].includes(role)) && !member.roles.some((role) => reviewerRoles.includes(role)))
      .map(({ id, fullName }) => ({ id, fullName }));

    return (
      <div className="flex flex-col gap-6 pb-8">
        <PageHeader
          eyebrow={event.title}
          title="Cash advances"
          description="Cash that finance issued to organizers, with the receipts that explain it."
        />
        <CashAdvancePanel
          advances={advances}
          requests={requests.map(({ id, purpose, amount }) => ({ id, purpose, amount }))}
          issuable={issuable}
          custodians={eligible}
          userId={user.id}
          roles={roles}
        />
      </div>
    );
  } catch (error) {
    return (
      <StatePanel
        icon={AlertTriangle}
        tone="error"
        title="Unable to load cash advances"
        description={error instanceof ApiError ? error.message : "The cash advances could not be loaded."}
      />
    );
  }
}
