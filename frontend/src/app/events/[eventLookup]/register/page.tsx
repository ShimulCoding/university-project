import Link from "next/link";
import { AlertTriangle, ArrowRight, ShieldCheck } from "lucide-react";
import { notFound } from "next/navigation";

import { getPublicEvent } from "@/lib/api/public";
import { getCurrentUser, listMyRegistrations } from "@/lib/api/student";
import { ApiError } from "@/lib/api/shared";
import { describeRegistration, isRegistrationOpen } from "@/lib/format";
import { EventFacts } from "@/components/public/event-facts";
import { RegistrationForm } from "@/components/student/registration-form";
import { ParticipationSteps } from "@/components/student/participation-steps";
import { StudentAccessPanel } from "@/components/student/student-access-panel";
import { StudentSessionCard } from "@/components/student/student-session-card";
import { PublicPageShell } from "@/components/shell/public-page-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { StatePanel } from "@/components/ui/state-panel";

export const dynamic = "force-dynamic";

export default async function EventRegistrationPage({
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

    const registration = describeRegistration(event);
    const isFree = event.registrationFee !== null && Number(event.registrationFee) === 0;

    return (
      <PublicPageShell>
        <main id="main-content" tabIndex={-1} className="section-shell py-12 sm:py-16">
          <ParticipationSteps current={!user ? 0 : existingRegistration ? 2 : 1} complete={existingRegistration?.paymentState === "VERIFIED" || (isFree && Boolean(existingRegistration))} paymentRequired={!isFree} />
          <PageHeader
            eyebrow="Student registration"
            title={`Register for ${event.title}`}
            description={isFree ? "This event is free. Registering takes a minute." : "Register first. The next page then shows how to pay and where to send your payment proof."}
            action={<Badge variant={registration.tone}>{registration.label}</Badge>}
          />

          <div className="mt-8 grid items-start gap-6 xl:grid-cols-[minmax(0,1.1fr)_380px]">
            <div>
              {!user ? (
                <StudentAccessPanel
                  title="Sign in to register"
                  description="Use your student account, or create one if this is your first time."
                  startWith="register"
                />
              ) : existingRegistration ? (
                <StatePanel
                  icon={ShieldCheck}
                  tone="success"
                  title="You are already registered for this event"
                  description="Open your registration to see your code, your payment and what to do next."
                  action={
                    <Button asChild size="sm">
                      <Link href={`/registrations/${existingRegistration.id}`}>
                        Open my registration
                        <ArrowRight className="h-4 w-4" />
                      </Link>
                    </Button>
                  }
                />
              ) : !isRegistrationOpen(event) ? (
                <StatePanel
                  icon={AlertTriangle}
                  tone="warning"
                  title={registration.label}
                  description={registration.detail ?? "You can no longer register for this event."}
                  action={<Button asChild size="sm" variant="outline"><Link href="/events">See other events</Link></Button>}
                />
              ) : !user.studentId ? (
                <StatePanel
                  icon={AlertTriangle}
                  tone="warning"
                  title="This account has no Student ID"
                  description="Only student accounts can register for an event. Sign out and use your student account."
                />
              ) : (
                <RegistrationForm event={event} accountStudentId={user.studentId} />
              )}
            </div>
            <div className="space-y-6">
              <Card tone="muted">
                <CardHeader>
                  <CardTitle className="text-xl">
                    <Link className="focus-ring rounded hover:text-success" href={`/events/${event.slug}`}>{event.title}</Link>
                  </CardTitle>
                </CardHeader>
                <CardContent className="pt-0">
                  <EventFacts event={event} />
                </CardContent>
              </Card>
              {user ? <StudentSessionCard user={user} /> : null}
            </div>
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
            eyebrow="Student registration"
            title="Registration is temporarily unavailable"
            description="We could not load this event’s registration details. Please try again shortly."
          />
          <div className="mt-10">
            <StatePanel
              icon={AlertTriangle}
              tone="error"
              title="Student registration could not be prepared"
              description={
                error instanceof Error
                  ? error.message
                  : "An unexpected error prevented the registration flow from loading."
              }
            />
          </div>
        </main>
      </PublicPageShell>
    );
  }
}
