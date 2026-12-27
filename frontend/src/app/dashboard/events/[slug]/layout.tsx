import { getCurrentUser } from "@/lib/api/student";
import { getEventWork, getManagedEvent } from "@/lib/api/workspace";
import { getEventRolesForEvent, isSystemAdmin } from "@/lib/access";
import { countByPage } from "@/lib/event-work";
import { EventDashboardShell } from "@/components/shell/event-dashboard-shell";
import { EventTeamAccessPanel } from "@/components/internal/event-team-access-panel";
import { PublicPageShell } from "@/components/shell/public-page-shell";
import { PageHeader } from "@/components/ui/page-header";
import { AccessLayout } from "@/components/shell/access-layout";
import { Button } from "@/components/ui/button";
import { StatePanel } from "@/components/ui/state-panel";
import { ShieldAlert } from "lucide-react";
import Link from "next/link";

export const dynamic = "force-dynamic";

export default async function EventWorkspaceLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const user = await getCurrentUser();

  const assignedToLookup = user?.eventRoles.some(
    (assignment) => assignment.event.slug === slug || assignment.eventId === slug,
  );

  if (!user || (!isSystemAdmin(user) && !assignedToLookup)) {
    return (
      <PublicPageShell>
        <AccessLayout kind="event" title="A space for your event team." description="Coordinate the event, manage its finances, and keep every decision moving. Sign in to this event’s internal workspace.">
          <div>
            {user ? (
              <div className="mb-6 rounded-2xl border border-border p-5 text-sm">
                <p>You are signed in as {user.fullName} ({user.email}), and this account is not on this event&apos;s team. Sign in below with the account that is, or ask the System Admin to add you.</p>
                <Link className="focus-ring mt-3 inline-block rounded font-semibold text-success" href="/dashboard/my-events">My events</Link>
              </div>
            ) : null}
            <EventTeamAccessPanel eventLookupKey={slug} />
          </div>
        </AccessLayout>
      </PublicPageShell>
    );
  }

  const [event, work] = await Promise.all([getManagedEvent(slug), getEventWork(slug)]);

  if (!event) {
    return (
      <PublicPageShell>
        <main id="main-content" tabIndex={-1} className="section-shell py-12 sm:py-16">
          <PageHeader
            title="Event not found"
            description="This event does not exist, or you are no longer on its team."
          />
          <div className="mt-8">
            <StatePanel
              icon={ShieldAlert}
              tone="error"
              title="There is nothing to open here"
              description="Check the address. If you should be on this team, ask the System Admin to add you."
              action={<Button asChild size="sm"><Link href="/dashboard/my-events">My events</Link></Button>}
            />
          </div>
        </main>
      </PublicPageShell>
    );
  }

  return (
    <EventDashboardShell user={user} event={event} eventRoles={getEventRolesForEvent(user, event.id)} waiting={countByPage(work)}>
      {children}
    </EventDashboardShell>
  );
}
