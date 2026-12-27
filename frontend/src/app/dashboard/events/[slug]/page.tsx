import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { getEventWork, getEventWorkspace } from "@/lib/api/workspace";
import { eventTasks } from "@/lib/event-work";
import { formatEnumLabel, formatFee, formatSchedule } from "@/lib/format";
import type { ManagedEvent } from "@/types";
import { EventDownloads } from "@/components/internal/event-downloads";
import { EventEditForm, EventStatusControl } from "@/components/internal/events-actions";
import { MoneySoFar } from "@/components/internal/money-so-far";
import { WorkspaceIntro } from "@/components/internal/workspace-page";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { InfoItem } from "@/components/ui/info-item";

export const metadata = { title: "Event overview" };
export const dynamic = "force-dynamic";

function EventFacts({ event }: { event: ManagedEvent }) {
  return (
    <section aria-label="Event details" className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
      <InfoItem label="When">{formatSchedule(event.schedule.startsAt, event.schedule.endsAt)}</InfoItem>
      <InfoItem label="Where">{event.venue ?? "Not stated yet"}</InfoItem>
      <InfoItem label="Fee">{formatFee(event.registrationFee) ?? "Not stated yet"}</InfoItem>
      <InfoItem label="Registered">
        {event.registeredCount}
        {event.capacity === null ? " students" : ` of ${event.capacity} seats`}
      </InfoItem>
    </section>
  );
}

export default async function EventOverviewPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [workspace, work] = await Promise.all([getEventWorkspace(slug), getEventWork(slug)]);
  if (!workspace) return null;
  const { event, isAdmin, has, canSee, basePath } = workspace;
  const organizes = has("EVENT_ADMIN", "EVENT_MANAGEMENT_USER");
  const downloads = [
    ...(canSee("EVENT_ADMIN", "EVENT_MANAGEMENT_USER", "FINANCIAL_CONTROLLER")
      ? [{ label: "Registrations", path: `/registrations/event/${event.id}/export`, fileName: `registrations-${event.slug}.csv` }]
      : []),
    ...(canSee("EVENT_ADMIN", "FINANCIAL_CONTROLLER")
      ? [{ label: "Income and expenses", path: `/payments/event/${event.id}/ledger-export`, fileName: `accounts-${event.slug}.csv` }]
      : []),
  ];

  return (
    <div className="flex flex-col gap-6 pb-8">
      <WorkspaceIntro title={event.title}>
        <p className="whitespace-pre-line">{event.description ?? "This event has no description yet."}</p>
      </WorkspaceIntro>

      <Card>
        <CardHeader>
          <CardTitle className="text-xl">Waiting for you</CardTitle>
        </CardHeader>
        <CardContent className="mt-4">
          {isAdmin ? (
            <p className="text-sm leading-6 text-muted-foreground">
              Nothing here waits for a System Admin. The event&apos;s own team does the daily work, and you can read all of it.
            </p>
          ) : work === null ? (
            <p role="alert" className="text-sm leading-6 text-destructive">Your tasks could not be loaded. Please reload the page in a moment.</p>
          ) : work.tasks.length === 0 ? (
            <p className="text-sm leading-6 text-muted-foreground">Nothing is waiting for you right now.</p>
          ) : (
            <ul className="divide-y divide-border border-y border-border">
              {work.tasks.map(({ code, count }) => (
                <li key={code}>
                  <Link href={`${basePath}${eventTasks[code].href}`} className="focus-ring flex min-h-14 items-center justify-between gap-4 rounded px-1 py-3 text-sm font-medium hover:text-success">
                    {eventTasks[code].text(count)}
                    <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <EventFacts event={event} />
      {work?.money ? <MoneySoFar money={work.money} /> : null}

      {organizes && event.status !== "DRAFT" ? (
        <div className="grid items-start gap-6 xl:grid-cols-2">
          <EventStatusControl key={event.id + event.status} event={event} />
          {event.status === "ARCHIVED" ? null : <EventEditForm event={event} />}
        </div>
      ) : null}

      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Event team</CardTitle>
            <CardDescription>Who does what, and how to reach them. The System Admin changes the team.</CardDescription>
          </CardHeader>
          <CardContent>
            {event.teamMembers.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nobody is on the team yet.</p>
            ) : (
              <ul className="divide-y divide-border">
                {event.teamMembers.map((member) => (
                  <li key={member.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3 text-sm">
                    <span className="min-w-0">
                      <span className="font-semibold">{member.user.fullName}</span>
                      <a href={`mailto:${member.user.email}`} className="focus-ring block break-all rounded text-muted-foreground underline-offset-4 hover:underline">
                        {member.user.email}
                      </a>
                    </span>
                    <span className="text-muted-foreground">{formatEnumLabel(member.roleCode)}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        {downloads.length > 0 ? <EventDownloads downloads={downloads} /> : null}
      </div>
    </div>
  );
}
