import { AlertTriangle, ShieldAlert, Store } from "lucide-react";

import { getCurrentUser } from "@/lib/api/student";
import { getEventRolesForEvent, isSystemAdmin } from "@/lib/access";
import { listEventVendors } from "@/lib/api/internal";
import { apiFetchServer } from "@/lib/api/server";
import { ApiError } from "@/lib/api/shared";
import type { ManagedEvent } from "@/types";
import { VendorPanel } from "@/components/internal/direct-payments/vendor-panel";
import { PageHeader } from "@/components/ui/page-header";
import { StatePanel } from "@/components/ui/state-panel";

export const dynamic = "force-dynamic";

const vendorRoles = ["EVENT_ADMIN", "EVENT_MANAGEMENT_USER", "FINANCIAL_CONTROLLER", "ORGANIZATIONAL_APPROVER"];

async function getEventBySlug(slug: string) {
  try {
    const response = await apiFetchServer<{ event: ManagedEvent }>(`/events/manage/${slug}`);
    return response.event;
  } catch {
    return null;
  }
}

export default async function EventVendorsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [user, event] = await Promise.all([getCurrentUser(), getEventBySlug(slug)]);
  if (!user || !event) return null;

  // System Admin holds no event operational role, and the backend refuses it here as well.
  const roles: string[] = isSystemAdmin(user) ? [] : getEventRolesForEvent(user, event.id);
  if (!roles.some((role) => vendorRoles.includes(role))) {
    return (
      <StatePanel
        icon={ShieldAlert}
        tone="warning"
        title="Access restricted"
        description="Only the Event Admin, Event Manager, Finance Controller and Approver assigned to this event can see its vendors."
      />
    );
  }

  if (!event.directPaymentRequired) {
    return (
      <StatePanel
        icon={Store}
        tone="empty"
        title="This event does not use direct vendor payment"
        description="Finance does not pay vendors directly for this event, so it has no vendor list."
      />
    );
  }

  try {
    const vendors = await listEventVendors(event.id);
    return (
      <div className="flex flex-col gap-6 pb-8">
        <PageHeader
          eyebrow={event.title}
          title="Vendors"
          description="Vendors that finance can pay directly for this event."
        />
        <VendorPanel eventId={event.id} vendors={vendors} roles={roles} />
      </div>
    );
  } catch (error) {
    return (
      <StatePanel
        icon={AlertTriangle}
        tone="error"
        title="Unable to load vendors"
        description={error instanceof ApiError ? error.message : "The vendor list could not be loaded."}
      />
    );
  }
}
