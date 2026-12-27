import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, CalendarDays } from "lucide-react";

import { StaffSignIn } from "@/components/auth/staff-sign-in";
import { AccessLayout } from "@/components/shell/access-layout";
import { getCurrentUser } from "@/lib/api/student";
import { getEventWork } from "@/lib/api/workspace";
import { getAssignedEvents, isSystemAdmin } from "@/lib/access";
import { eventTasks } from "@/lib/event-work";
import { formatEnumLabel, getEventStatusTone } from "@/lib/format";
import { PublicPageShell } from "@/components/shell/public-page-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { StatePanel } from "@/components/ui/state-panel";
import { LogoutButton } from "@/components/student/logout-button";

export const metadata = { title: "My events" };
export const dynamic = "force-dynamic";

export default async function MyEventsPage() {
  const user = await getCurrentUser();
  if (!user) {
    return (
      <PublicPageShell>
        <AccessLayout kind="event" title="A space for your event team." description="Sign in once and see every event you work on, with what waits for you.">
          <StaffSignIn kind="event" />
        </AccessLayout>
      </PublicPageShell>
    );
  }
  if (isSystemAdmin(user)) redirect("/dashboard");
  const events = await Promise.all(getAssignedEvents(user).map(async (event) => ({ ...event, work: await getEventWork(event.slug) })));

  return (
    <PublicPageShell>
      <main
        id="main-content"
        tabIndex={-1}
        className="section-shell space-y-8 py-8 sm:py-12"
      >
        <PageHeader
          title="My events"
          description={`${user.fullName}, these are the events you work on. Open one to see what waits for you.`}
          action={
            <div className="flex flex-wrap gap-3">
              <Button asChild variant="outline" size="sm"><Link href="/account">My account</Link></Button>
              <LogoutButton redirectTo="/" />
            </div>
          }
        />
        {events.length === 0 ? (
          <StatePanel
            icon={CalendarDays}
            title="You are not on an event team yet"
            description="Ask the System Admin to add you to the event you work on."
          />
        ) : (
          <ul className="grid items-start gap-5 md:grid-cols-2 xl:grid-cols-3">
            {events.map((event) => (
              <li key={event.id}>
                <Card>
                  <CardHeader>
                    <Badge variant={getEventStatusTone(event.status)} className="w-fit">{formatEnumLabel(event.status)}</Badge>
                    <CardTitle className="mt-2 text-xl">{event.title}</CardTitle>
                    <p className="text-sm text-muted-foreground">You are {event.roles.map(formatEnumLabel).join(" and ")}.</p>
                  </CardHeader>
                  <CardContent className="mt-4 space-y-5">
                    {!event.work ? null : event.work.tasks.length === 0 ? (
                      <p className="text-sm text-muted-foreground">Nothing is waiting for you.</p>
                    ) : (
                      <ul className="space-y-1">
                        {event.work.tasks.map(({ code, count }) => (
                          <li key={code}>
                            <Link href={`/dashboard/events/${event.slug}${eventTasks[code].href}`} className="focus-ring flex min-h-11 items-center justify-between gap-3 rounded text-sm font-medium hover:text-success">
                              {eventTasks[code].text(count)}
                              <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                            </Link>
                          </li>
                        ))}
                      </ul>
                    )}
                    <Button asChild className="w-full">
                      <Link href={`/dashboard/events/${event.slug}`}>Open the event</Link>
                    </Button>
                  </CardContent>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </main>
    </PublicPageShell>
  );
}
