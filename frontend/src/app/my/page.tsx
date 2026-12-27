import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertTriangle, ArrowRight, CalendarDays } from "lucide-react";

import { getAssignedEvents, isSystemAdmin } from "@/lib/access";
import { queryPage } from "@/lib/api/list";
import { ApiError } from "@/lib/api/shared";
import { getCurrentUser, getMyRegistrations, listMyComplaints } from "@/lib/api/student";
import { formatDate, formatEnumLabel, formatSchedule, getComplaintStateTone, getPaymentStateTone } from "@/lib/format";
import type { ComplaintListItem, RegistrationRecord, RemovedRegistration } from "@/types";
import { PublicPageShell } from "@/components/shell/public-page-shell";
import { describeNextStep } from "@/components/student/next-step-card";
import { StudentAccessPanel } from "@/components/student/student-access-panel";
import { StudentSessionCard } from "@/components/student/student-session-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ListPagination } from "@/components/ui/list-pagination";
import { PageHeader } from "@/components/ui/page-header";
import { StatePanel } from "@/components/ui/state-panel";

export const metadata = { title: "My page" };
export const dynamic = "force-dynamic";

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <PublicPageShell>
      <main id="main-content" tabIndex={-1} className="section-shell py-12 sm:py-16">{children}</main>
    </PublicPageShell>
  );
}

function SignIn() {
  return (
    <Frame>
      <PageHeader title="Sign in" description="See your registrations, send a payment proof, or read the answer to a complaint." />
      <div className="mt-8 grid items-start gap-6 xl:grid-cols-[minmax(0,1.1fr)_360px]">
        <StudentAccessPanel title="Your student account" description="The same account works for every event." />
        <Card tone="muted">
          <CardHeader>
            <CardTitle className="text-xl">Do you organize events?</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm leading-6 text-muted-foreground">Event teams and the System Admin sign in with their email address, on their own pages.</p>
            <Button asChild variant="outline" className="w-full"><Link href="/dashboard/my-events">Event team</Link></Button>
            <Button asChild variant="outline" className="w-full"><Link href="/dashboard">System Admin</Link></Button>
          </CardContent>
        </Card>
      </div>
    </Frame>
  );
}

function RegistrationItem({ registration }: { registration: RegistrationRecord }) {
  const step = describeNextStep(registration);
  return (
    <li className="rounded-2xl border border-border bg-panel p-5">
      <div className="flex flex-wrap items-center gap-2">
        {registration.paymentRequired ? (
          <Badge variant={getPaymentStateTone(registration.paymentState)}>{formatEnumLabel(registration.paymentState)}</Badge>
        ) : (
          <Badge variant="success">Confirmed, free event</Badge>
        )}
        <span className="font-mono text-xs text-muted-foreground">{registration.registrationCode}</span>
      </div>
      <h3 className="mt-3 break-words text-xl font-semibold">{registration.event.title}</h3>
      <p className="mt-1 text-sm leading-6 text-muted-foreground">
        {formatSchedule(registration.event.startsAt, registration.event.endsAt)}
        {registration.event.venue ? `, ${registration.event.venue}` : ""}
      </p>
      <p className="mt-4 text-sm leading-6">
        <span className="font-semibold">{step.title}.</span> {step.text}
      </p>
      <div className="mt-4 flex flex-wrap gap-3">
        {step.canPay ? (
          <Button asChild size="sm"><Link href={`/registrations/${registration.id}/payment-proof`}>Pay and send the proof</Link></Button>
        ) : null}
        <Button asChild size="sm" variant="outline">
          <Link href={`/registrations/${registration.id}`}>Open<span className="sr-only"> my registration for {registration.event.title}</span></Link>
        </Button>
      </div>
    </li>
  );
}

function RemovedRegistrations({ removed }: { removed: RemovedRegistration[] }) {
  return (
    <section aria-labelledby="removed-title">
      <h2 id="removed-title" className="text-lg font-semibold">Removed by the event team</h2>
      <ul className="mt-4 space-y-3">
        {removed.map((item) => (
          <li key={item.id} className="rounded-2xl border border-border bg-panel-muted p-5 text-sm leading-6">
            <Link href={`/events/${item.event.slug}`} className="focus-ring rounded font-semibold hover:text-success">{item.event.title}</Link>
            <span className="text-muted-foreground">, {formatDate(item.cancelledAt)}</span>
            <p className="mt-1">Reason: {item.cancelReason}</p>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm leading-6 text-muted-foreground">
        If this is wrong, ask the organizers or <Link href="/complaints/new" className="focus-ring rounded font-medium text-success hover:underline">submit a complaint</Link>.
      </p>
    </section>
  );
}

function LatestComplaints({ complaints }: { complaints: ComplaintListItem[] }) {
  return (
    <section aria-labelledby="complaints-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="complaints-title" className="text-lg font-semibold">My complaints</h2>
        <Button asChild size="sm" variant="outline"><Link href="/complaints/new">Submit a complaint</Link></Button>
      </div>
      {complaints.length === 0 ? (
        <p className="mt-3 text-sm leading-6 text-muted-foreground">None. If something went wrong, tell us; the answer appears here.</p>
      ) : (
        <>
          <ul className="mt-4 divide-y divide-border border-y border-border">
            {complaints.slice(0, 3).map((complaint) => (
              <li key={complaint.id}>
                <Link href={`/complaints/${complaint.id}`} className="focus-ring flex min-h-14 flex-wrap items-center justify-between gap-3 rounded py-3 text-sm hover:text-success">
                  <span className="min-w-0 break-words font-medium">{complaint.subject}</span>
                  <span className="flex flex-wrap gap-2">
                    {complaint.lastMessage?.fromReviewer && complaint.state !== "CLOSED" ? <Badge variant="warning">They wrote to you</Badge> : null}
                    <Badge variant={getComplaintStateTone(complaint.state)}>{formatEnumLabel(complaint.state)}</Badge>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <Link href="/complaints" className="focus-ring mt-2 inline-flex min-h-11 items-center gap-1 rounded text-sm font-medium text-success hover:underline">
            All my complaints
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </>
      )}
    </section>
  );
}

export default async function MyPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [params, user] = await Promise.all([searchParams, getCurrentUser()]);
  if (!user) return <SignIn />;
  if (isSystemAdmin(user)) redirect("/dashboard");
  if (!user.studentId) redirect("/dashboard/my-events");
  const teamEvents = getAssignedEvents(user);

  try {
    const [{ registrations, removed, pagination }, complaints] = await Promise.all([getMyRegistrations(queryPage(params.page)), listMyComplaints()]);
    return (
      <Frame>
        <PageHeader
          title="My page"
          description={`${user.fullName}, here are your events and what to do next.`}
          action={<Button asChild size="sm"><Link href="/events">Find an event</Link></Button>}
        />
        <div className="mt-8 grid items-start gap-8 xl:grid-cols-[minmax(0,1.1fr)_360px]">
          <div className="space-y-10">
            <section aria-labelledby="registrations-title">
              <h2 id="registrations-title" className="text-lg font-semibold">My registrations</h2>
              {registrations.length === 0 ? (
                <div className="mt-4">
                  <StatePanel
                    icon={CalendarDays}
                    title="You have not registered for an event yet"
                    description="Choose an event and register. Your code and your payment then appear here."
                    action={<Button asChild size="sm"><Link href="/events">See the events</Link></Button>}
                  />
                </div>
              ) : (
                <ul className="mt-4 space-y-4">
                  {registrations.map((registration) => <RegistrationItem key={registration.id} registration={registration} />)}
                </ul>
              )}
              <ListPagination pagination={pagination} />
            </section>
            {removed.length > 0 ? <RemovedRegistrations removed={removed} /> : null}
            <LatestComplaints complaints={complaints} />
          </div>
          <div className="space-y-6">
            <StudentSessionCard user={user} />
            {teamEvents.length > 0 ? (
              <Card>
                <CardHeader>
                  <CardTitle>You also work on {teamEvents.length === 1 ? teamEvents[0]?.title : `${teamEvents.length} events`}</CardTitle>
                </CardHeader>
                <CardContent><Button asChild variant="outline" size="sm"><Link href="/dashboard/my-events">Open my event work</Link></Button></CardContent>
              </Card>
            ) : null}
          </div>
        </div>
      </Frame>
    );
  } catch (error) {
    return (
      <Frame>
        <StatePanel icon={AlertTriangle} tone="error" title="Your page could not be loaded" description={error instanceof ApiError ? error.message : "Please try again in a moment."} />
      </Frame>
    );
  }
}
