import Link from "next/link";
import { AlertTriangle, ArrowRight, CalendarX2, CheckCircle } from "lucide-react";
import { notFound } from "next/navigation";

import { getPublicEvent, getPublicSummaryOrNull } from "@/lib/api/public";
import { getCurrentUser, listMyRegistrations } from "@/lib/api/student";
import { ApiError } from "@/lib/api/shared";
import { describeRegistration, formatDateTime, formatFee, isRegistrationOpen } from "@/lib/format";
import { EventFacts } from "@/components/public/event-facts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { StatePanel } from "@/components/ui/state-panel";

export const dynamic = "force-dynamic";

type EventPageProps = { params: Promise<{ eventLookup: string }> };

export async function generateMetadata({ params }: EventPageProps) {
  const event = await getPublicEvent((await params).eventLookup).catch(() => null);
  return event ? { title: event.title, ...(event.description ? { description: event.description.slice(0, 160) } : {}) } : { title: "Event" };
}

export default async function PublicEventDetailsPage({ params }: EventPageProps) {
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

    const registration = describeRegistration(event);
    const isFinished = event.status === "COMPLETED" || event.status === "CLOSED";
    const summary = isFinished ? await getPublicSummaryOrNull(event.slug) : null;
    const fee = formatFee(event.registrationFee);

    return (
      <main id="main-content" tabIndex={-1} className="section-shell py-12 sm:py-16">
        <PageHeader
          eyebrow="Event"
          title={event.title}
          description={
            event.description ?? "The organizers have not written a description yet."
          }
          action={<Badge variant={registration.tone}>{registration.label}</Badge>}
        />

        <div className="mt-8 grid gap-6 xl:grid-cols-[minmax(0,1.15fr)_380px]">
          <Card>
            <CardHeader>
              <CardTitle className="text-2xl">Event details</CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              <EventFacts event={event} />
            </CardContent>
          </Card>

          <div className="space-y-6">
            <Card tone="muted">
              <CardHeader>
                <CardTitle className="text-2xl">
                  {existingRegistration ? "You are registered" : isFinished ? "This event is over" : "Join this event"}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-0">
                {existingRegistration ? (
                  <>
                    <p className="text-sm leading-6 text-muted-foreground">
                      Your registration page shows your code, your payment and what to do next.
                    </p>
                    <Button asChild className="w-full">
                      <Link href={`/registrations/${existingRegistration.id}`}>
                        <CheckCircle className="h-4 w-4" />
                        View my registration
                      </Link>
                    </Button>
                  </>
                ) : isRegistrationOpen(event) ? (
                  <>
                    <p className="text-sm leading-6 text-muted-foreground">
                      {fee === "Free"
                        ? "This event is free. Register to take your seat."
                        : fee
                          ? `The fee is ${fee}. Register first; you will then see how to pay and where to send your receipt.`
                          : "Register to take your seat. If there is a fee, you can send your payment proof afterwards."}
                    </p>
                    <Button asChild className="w-full">
                      <Link href={`/events/${event.slug}/register`}>
                        {user ? "Register" : "Sign in to register"}
                        <ArrowRight className="h-4 w-4" />
                      </Link>
                    </Button>
                  </>
                ) : isFinished ? (
                  summary ? null : <p className="text-sm leading-6 text-muted-foreground">Its accounts appear under Financial summaries when they are ready.</p>
                ) : (
                  <StatePanel
                    icon={CalendarX2}
                    tone="warning"
                    title={registration.label}
                    description={
                      event.registrationWindow.state === "UPCOMING"
                        ? `You can register from ${formatDateTime(event.registrationWindow.opensAt)}.`
                        : event.seatsRemaining === 0 && event.registrationWindow.state === "OPEN"
                          ? "All seats are taken. A seat becomes free when someone cancels, so check again later."
                          : "You can no longer register for this event."
                    }
                  />
                )}
                {summary ? (
                  <>
                    <p className="text-sm leading-6 text-muted-foreground">Everybody can read what was collected and spent.</p>
                    <Button asChild className="w-full"><Link href={`/financial-summaries/${event.slug}`}>See where the money went</Link></Button>
                  </>
                ) : null}
                <Button asChild variant="outline" className="w-full">
                  <Link href={`/complaints/new?eventId=${event.id}`}>Report a problem</Link>
                </Button>
              </CardContent>
            </Card>
            <p className="px-1 text-sm text-muted-foreground">
              Working on this event?{" "}
              <Link className="focus-ring rounded font-medium text-foreground underline underline-offset-4" href={`/dashboard/events/${event.slug}`}>
                Open the team workspace
              </Link>
            </p>
          </div>
        </div>
      </main>
    );
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      notFound();
    }

    return (
      <main id="main-content" tabIndex={-1} className="section-shell py-12 sm:py-16">
        <PageHeader
          title="Event"
          description="We could not load this event."
        />
        <div className="mt-10">
          <StatePanel
            icon={AlertTriangle}
            tone="error"
            title="The event could not be loaded"
            description={
              error instanceof ApiError ? error.message : "Please try again in a moment."
            }
          />
        </div>
      </main>
    );
  }
}

