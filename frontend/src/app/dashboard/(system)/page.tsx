import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { getMissingEventTeamRoles, isSystemAdmin } from "@/lib/access";
import { countMyComplaints, listManagedEvents } from "@/lib/api/internal";
import { getCurrentUser } from "@/lib/api/student";
import { formatEnumLabel, getEventStatusTone } from "@/lib/format";
import { LoadProblem, WorkspaceIntro } from "@/components/internal/workspace-page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = { title: "System administration" };
export const dynamic = "force-dynamic";

export default async function SystemOverviewPage() {
  const user = await getCurrentUser();
  if (!isSystemAdmin(user)) return null;

  try {
    const [events, drafts, complaints] = await Promise.all([listManagedEvents(), listManagedEvents({ status: "DRAFT" }), countMyComplaints()]);
    const tasks = [
      ...(complaints > 0 ? [{ href: "/dashboard/complaints", text: `${complaints} open complaint${complaints === 1 ? "" : "s"} for you` }] : []),
      ...drafts.map((event) => {
        const missing = getMissingEventTeamRoles(event);
        return {
          href: `/dashboard/events?eventId=${event.id}`,
          text: missing.length > 0 ? `${event.title}: choose the ${missing.map(formatEnumLabel).join(", ")}` : `${event.title}: the team is complete, publish it when it is ready`,
        };
      }),
      ...(events.length === 0 ? [{ href: "/dashboard/events", text: "Create the first event and choose its team" }] : []),
    ];

    return (
      <div className="flex flex-col gap-6 pb-8">
        <WorkspaceIntro title="System administration">
          <p>You create events, choose who works on them and look after accounts. Each event&apos;s own team does its daily work.</p>
        </WorkspaceIntro>

        <Card>
          <CardHeader><CardTitle className="text-xl">Waiting for you</CardTitle></CardHeader>
          <CardContent className="mt-4">
            {tasks.length === 0 ? (
              <p className="text-sm leading-6 text-muted-foreground">Nothing is waiting for you right now.</p>
            ) : (
              <ul className="divide-y divide-border border-y border-border">
                {tasks.map((task) => (
                  <li key={task.href}>
                    <Link href={task.href} className="focus-ring flex min-h-14 items-center justify-between gap-4 rounded px-1 py-3 text-sm font-medium hover:text-success">
                      {task.text}
                      <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        {events.length > 0 ? (
          <Card>
            <CardHeader className="flex flex-wrap items-center justify-between gap-4 sm:flex-row">
              <CardTitle className="text-xl">Newest events</CardTitle>
              <Button asChild size="sm"><Link href="/dashboard/events">All {events.pagination.totalItems} events</Link></Button>
            </CardHeader>
            <CardContent className="mt-4">
              <ul className="divide-y divide-border">
                {events.slice(0, 8).map((event) => (
                  <li key={event.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <span className="min-w-0">
                      <span className="block break-words text-sm font-semibold">{event.title}</span>
                      <span className="text-xs text-muted-foreground">{event.registeredCount} registered</span>
                    </span>
                    <span className="flex flex-wrap items-center gap-3">
                      <Badge variant={getEventStatusTone(event.status)}>{formatEnumLabel(event.status)}</Badge>
                      <Button asChild size="sm" variant="outline"><Link href={`/dashboard/events?eventId=${event.id}`}>Team<span className="sr-only"> of {event.title}</span></Link></Button>
                      <Button asChild size="sm" variant="outline"><Link href={`/dashboard/events/${event.slug}`}>Look inside<span className="sr-only"> {event.title}</span></Link></Button>
                    </span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ) : null}
      </div>
    );
  } catch (error) {
    return <LoadProblem what="The overview" error={error} />;
  }
}
