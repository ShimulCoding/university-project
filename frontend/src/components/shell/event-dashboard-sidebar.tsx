"use client";
import type { AppRole, ManagedEvent, UserProfile } from "@/types";
import { formatEnumLabel } from "@/lib/format";
import { eventDashboardNavigation } from "@/lib/navigation";
import { WorkspaceSidebar } from "@/components/shell/workspace-sidebar";

export function EventDashboardSidebar({
  user,
  event,
  eventRoles,
  waiting,
}: {
  user: UserProfile;
  event: ManagedEvent;
  eventRoles: AppRole[];
  waiting: Record<string, number>;
}) {
  const admin = eventRoles.includes("SYSTEM_ADMIN");
  const links = eventDashboardNavigation
    .filter(
      (item) => admin || eventRoles.some((role) => item.roles.includes(role)),
    )
    .map((item) => ({
      ...item,
      href: `/dashboard/events/${event.slug}${item.href}`,
      waiting: waiting[item.href],
    }));
  return (
    <WorkspaceSidebar
      user={user}
      label="Event workspace"
      title={event.title}
      subtitle={
        admin
          ? "You can read everything here"
          : eventRoles.map(formatEnumLabel).join(", ")
      }
      links={links}
      backHref={admin ? "/dashboard/events" : "/dashboard/my-events"}
      backLabel={admin ? "Events and teams" : "My events"}
    />
  );
}
