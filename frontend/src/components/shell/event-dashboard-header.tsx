"use client";
import Link from "next/link";
import type { AppRole, ManagedEvent, UserProfile } from "@/types";
import { ArrowLeft, ArrowUpRight } from "lucide-react";
import { formatEnumLabel, getEventStatusTone } from "@/lib/format";
import { LogoutButton } from "@/components/student/logout-button";
import { Badge } from "@/components/ui/badge";

export function EventDashboardHeader({
  user,
  event,
  eventRoles,
}: {
  user: UserProfile;
  event: ManagedEvent;
  eventRoles: AppRole[];
}) {
  const admin = eventRoles.includes("SYSTEM_ADMIN");
  return (
    <header className="workspace-context">
      <div className="min-w-0 space-y-2">
        <Link
          href={admin ? "/dashboard/events" : "/dashboard/my-events"}
          className="focus-ring flex w-fit items-center gap-2 rounded-lg text-xs font-medium text-muted-foreground hover:text-success"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          {admin ? "All events" : "My events"}
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold">Event workspace</span>
          <Badge variant={getEventStatusTone(event.status)}>
            {formatEnumLabel(event.status)}
          </Badge>
          {admin ? (
            <Badge variant="info">System Admin, reading only</Badge>
          ) : (
            eventRoles.map((role) => (
              <Badge key={role} variant="success">
                {formatEnumLabel(role)}
              </Badge>
            ))
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Link
          href="/account"
          title="My account"
          className="focus-ring flex min-h-11 max-w-[160px] items-center rounded-lg text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          <span className="truncate">{user.fullName}</span>
        </Link>
        {event.status === "DRAFT" || event.status === "ARCHIVED" ? null : (
          <Link
            className="focus-ring flex min-h-11 items-center gap-1 rounded-lg text-xs font-medium text-muted-foreground hover:text-foreground"
            href={`/events/${event.slug}`}
          >
            Public page{" "}
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        )}
        <LogoutButton redirectTo="/" />
      </div>
    </header>
  );
}
