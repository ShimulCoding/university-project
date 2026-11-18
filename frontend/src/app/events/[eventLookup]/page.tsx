import Link from "next/link";
import { AlertTriangle, ArrowRight, CalendarDays, CheckCircle, ShieldAlert, UsersRound } from "lucide-react";
import { notFound } from "next/navigation";

import { getPublicEvent } from "@/lib/api/public";
import { getCurrentUser, listMyRegistrations } from "@/lib/api/student";
import { ApiError } from "@/lib/api/shared";
import {
  formatDate,
  formatEnumLabel,
  getEventStatusTone,
  getWindowStateTone,
  isRegistrationOpen,
} from "@/lib/format";
import { PublicPageShell } from "@/components/shell/public-page-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { StatePanel } from "@/components/ui/state-panel";

export const dynamic = "force-dynamic";

export default async function PublicEventDetailsPage({
  params,
}: {
  params: Promise<{ eventLookup: string }>;
}) {
  const { eventLookup } = await params;

  try {
    const [event, user] = await Promise.all([
      getPublicEvent(eventLookup),
      getCurrentUser(),
    ]);

    const myRegistrations = user ? await listMyRegistrations(undefined, event.id) : [];
    const existingRegistration = myRegistrations.find(
      (registration) => registration.event.id === event.id,
    );

    return (
      <PublicPageShell>
        <main id="main-content" tabIndex={-1} className="section-shell py-12 sm:py-16">
          <PageHeader
            eyebrow="Public event details"
            title={event.title}
            description={
              event.description ??
              "Explore this society event and check its registration details."
            }
            action={
              <div className="flex flex-wrap gap-3">
                <Badge variant={getEventStatusTone(event.status)}>
                  {formatEnumLabel(event.status)}
                </Badge>
                <Badge variant={getWindowStateTone(event.registrationWindow.state)}>
                  Registration {formatEnumLabel(event.registrationWindow.state)}
                </Badge>
              </div>
            }
          />

          <div className="mt-8 grid gap-6 xl:grid-cols-[minmax(0,1.15fr)_380px]">
            <Card>
              <CardHeader>
                <CardTitle className="text-3xl">Event at a glance</CardTitle>
                <CardDescription className="text-base">
                  Dates, registration timing, and available places for this event.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ol className="grid gap-0 md:grid-cols-3">
                  {[
                    { label: "Registration opens", value: event.registrationWindow.opensAt },
                    { label: "Registration closes", value: event.registrationWindow.closesAt },
                    { label: "Event starts", value: event.schedule.startsAt },
                  ].map((step) => (
                    <li
                      key={step.label}
                      className="border-l-2 border-foreground py-1 pb-5 pl-4 md:border-l-0 md:border-t-2 md:pb-0 md:pl-0 md:pr-4 md:pt-3"
                    >
                      <div className="flex items-center gap-2 text-sm font-semibold text-muted-foreground">
                        <CalendarDays className="h-4 w-4" aria-hidden="true" />
                        {step.label}
                      </div>
                      <div className="mt-1 font-display text-2xl leading-tight">
                        {formatDate(step.value)}
                      </div>
                    </li>
                  ))}
                </ol>
                <div className="mt-6 flex items-center gap-3 rounded-md bg-panel-muted px-4 py-3">
                  <UsersRound className="h-5 w-5" aria-hidden="true" />
                  <div>
                    <div className="text-sm font-semibold text-muted-foreground">Visible availability</div>
                    <div className="font-display text-2xl leading-tight">
                      {event.seatsRemaining === null
                        ? `${event.registeredCount} registrations`
                        : `${event.seatsRemaining} seats remaining`}
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card tone="muted">
              <CardHeader>
                <CardTitle className="text-2xl">Join this event</CardTitle>
                <CardDescription>
                  Register, check your participation, or contact the review team.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {existingRegistration ? (
                  <>
                    <div className="rounded-lg border border-success/15 bg-panel px-4 py-4 text-sm leading-6 text-muted-foreground">
                      You are already registered for this event. You can view your registration
                      details, check payment status, and manage your participation from your
                      registration page.
                    </div>
                    <Button asChild className="w-full">
                      <Link href={`/registrations/${existingRegistration.id}`}>
                        <CheckCircle className="h-4 w-4" />
                        View my registration
                      </Link>
                    </Button>
                  </>
                ) : isRegistrationOpen(event) ? (
                  <>
                    <div className="rounded-lg border border-success/15 bg-panel px-4 py-4 text-sm leading-6 text-muted-foreground">
                      Registration is open. Sign in to your student account to reserve your place.
                    </div>
                    <Button asChild className="w-full">
                      <Link href={`/events/${event.slug}/register`}>
                        Continue to registration
                        <ArrowRight className="h-4 w-4" />
                      </Link>
                    </Button>
                  </>
                ) : (
                  <StatePanel
                    icon={ShieldAlert}
                    tone="warning"
                    title="Registration is not open right now"
                    description="This event remains visible publicly, but student registration is currently unavailable."
                  />
                )}
                <Button asChild variant="outline" className="w-full">
                  <Link href={`/complaints/new?eventId=${event.id}`}>Report a concern</Link>
                </Button>
                <div className="mt-2 border-t border-border pt-4 space-y-3">
                  <div className="rounded-lg border border-primary/15 bg-primary/5 px-4 py-4">
                    <div className="flex items-center gap-2 text-sm font-semibold text-foreground mb-2">
                      <ShieldAlert className="h-4 w-4 text-primary" />
                      Event Team Workspace
                    </div>
                    <p className="text-xs text-muted-foreground leading-5 mb-3">
                      Assigned team members (Event Admin, Finance Controller, Approver, Event Manager)
                      can sign in below to access this event&apos;s internal workspace for managing
                      finances, approvals, and operations.
                    </p>
                    <Button asChild className="w-full" size="sm">
                      <Link href={`/dashboard/events/${event.slug}`}>
                        Event Team Sign In
                        <ArrowRight className="h-4 w-4" />
                      </Link>
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </main>
      </PublicPageShell>
    );
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      notFound();
    }

    return (
      <PublicPageShell>
        <main id="main-content" tabIndex={-1} className="section-shell py-12 sm:py-16">
          <PageHeader
            eyebrow="Public event details"
            title="Event details are temporarily unavailable"
            description="We could not load this event’s details. Please try again shortly."
          />
          <div className="mt-10">
            <StatePanel
              icon={AlertTriangle}
              tone="error"
              title="Event details could not be loaded"
              description={
                error instanceof Error
                  ? error.message
                  : "An unexpected error prevented the event from loading."
              }
            />
          </div>
        </main>
      </PublicPageShell>
    );
  }
}

