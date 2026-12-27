import Link from "next/link";
import { AlertTriangle, ExternalLink } from "lucide-react";
import { notFound } from "next/navigation";

import { getCurrentUser, getRegistration, listMyRegistrations } from "@/lib/api/student";
import { ApiError, buildApiUrl } from "@/lib/api/shared";
import {
  formatDateTime,
  formatEnumLabel,
  formatFileSize,
  formatMoney,
  formatSchedule,
  getPaymentStateTone,
} from "@/lib/format";
import { NextStepCard } from "@/components/student/next-step-card";
import { CancelRegistrationCard } from "@/components/student/cancel-registration-card";
import { StudentAccessPanel } from "@/components/student/student-access-panel";
import { StudentSessionCard } from "@/components/student/student-session-card";
import { ParticipationSteps } from "@/components/student/participation-steps";
import { PublicPageShell } from "@/components/shell/public-page-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { StatePanel } from "@/components/ui/state-panel";

export const dynamic = "force-dynamic";

export default async function RegistrationStatusPage({
  params,
}: {
  params: Promise<{ registrationId: string }>;
}) {
  const { registrationId } = await params;

  try {
    const user = await getCurrentUser();

    if (!user) {
      return (
        <PublicPageShell>
          <main id="main-content" tabIndex={-1} className="section-shell py-12 sm:py-16">
            <PageHeader
              eyebrow="My registration"
              title="Sign in to view your registration status"
              description="Only you can open your registration, so sign in with your student account first."
            />
            <div className="mt-8">
              <StudentAccessPanel
                title="Open your private registration view"
                description="Sign in or create student access to view registration status, payment state, and proof history."
              />
            </div>
          </main>
        </PublicPageShell>
      );
    }

    const [registration, myRegistrations] = await Promise.all([
      getRegistration(registrationId),
      listMyRegistrations(),
    ]);

    const confirmed = registration.paymentState === "VERIFIED" || !registration.paymentRequired;

    return (
      <PublicPageShell>
        <main id="main-content" tabIndex={-1} className="section-shell py-12 sm:py-16">
          <PageHeader
            eyebrow="My registration"
            title={`${registration.event.title} registration`}
            description="Show your registration code at the entrance. Only you and the event team can see this page."
            action={
              <div className="flex flex-wrap gap-2">
                <Badge variant="neutral">{registration.registrationCode}</Badge>
                {registration.paymentRequired ? (
                  <Badge variant={getPaymentStateTone(registration.paymentState)}>
                    {formatEnumLabel(registration.paymentState)}
                  </Badge>
                ) : (
                  <Badge variant="success">Confirmed, free event</Badge>
                )}
              </div>
            }
          />

          <div className="mt-6"><ParticipationSteps current={2} complete={confirmed} paymentRequired={registration.paymentRequired} /></div>

          <div className="mt-8 grid gap-6 xl:grid-cols-[minmax(0,1.1fr)_360px]">
            <div className="space-y-6">
              <NextStepCard registration={registration} />

              <Card>
                <CardHeader>
                  <CardTitle className="text-2xl">Your registration</CardTitle>
                </CardHeader>
                <CardContent className="grid gap-4 md:grid-cols-2">
                  <div className="rounded-[1.15rem] border border-border/70 bg-panel-muted px-4 py-4">
                    <div className="data-kicker">Participant</div>
                    <div className="mt-2 text-sm font-semibold text-foreground">
                      {registration.participantName}
                    </div>
                    <div className="mt-1 text-sm text-muted-foreground">{registration.email}</div>
                  </div>
                  <div className="rounded-[1.15rem] border border-border/70 bg-panel-muted px-4 py-4">
                    <div className="data-kicker">Student ID</div>
                    <div className="mt-2 text-sm font-semibold text-foreground">
                      {registration.studentId}
                    </div>
                    <div className="mt-1 text-sm text-muted-foreground">
                      Phone {registration.phone ?? "Not provided"}
                    </div>
                  </div>
                  <div className="rounded-[1.15rem] border border-border/70 bg-panel-muted px-4 py-4">
                    <div className="data-kicker">When and where</div>
                    <div className="mt-2 text-sm font-semibold text-foreground">
                      {formatSchedule(registration.event.startsAt, registration.event.endsAt)}
                    </div>
                    <div className="mt-1 text-sm text-muted-foreground">
                      {registration.event.venue ?? "Venue to be announced"}
                    </div>
                  </div>
                  <div className="rounded-[1.15rem] border border-border/70 bg-panel-muted px-4 py-4">
                    <div className="data-kicker">Registered</div>
                    <div className="mt-2 text-sm text-muted-foreground">
                      {formatDateTime(registration.createdAt)}
                    </div>
                    <Link className="focus-ring mt-1 inline-block rounded text-sm font-medium text-success hover:underline" href={`/events/${registration.event.slug}`}>
                      Event page
                    </Link>
                  </div>
                </CardContent>
              </Card>

              {registration.paymentProofs.length > 0 ? (
              <Card>
                <CardHeader>
                  <CardTitle className="text-2xl">Payments you sent</CardTitle>
                  <CardDescription>Only you and the event&apos;s finance team can see these.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {registration.paymentProofs.map((proof) => (
                      <div
                        key={proof.id}
                        className="rounded-[1.2rem] border border-border/70 bg-panel-muted p-5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex flex-wrap gap-2">
                            <Badge variant={getPaymentStateTone(proof.state)}>
                              {formatEnumLabel(proof.state)}
                            </Badge>
                            <Badge variant="neutral">{proof.externalChannel}</Badge>
                          </div>
                          <div className="text-sm text-muted-foreground">
                            Submitted {formatDateTime(proof.submittedAt)}
                          </div>
                        </div>
                        <div className="mt-4 grid gap-3 md:grid-cols-3">
                          <div>
                            <div className="data-kicker">Amount</div>
                            <div className="mt-2 text-sm font-semibold text-foreground">
                              {proof.amount ? formatMoney(proof.amount) : "Not given"}
                            </div>
                          </div>
                          <div>
                            <div className="data-kicker">Transaction number</div>
                            <div className="mt-2 break-all text-sm text-foreground">
                              {proof.transactionReference ?? "Not given"}
                            </div>
                          </div>
                          <div>
                            <div className="data-kicker">Files</div>
                            <div className="mt-2 text-sm text-foreground">
                              {proof.hasDocument
                                ? `${proof.documentCount ?? 0} attached`
                                : "None"}
                            </div>
                          </div>
                        </div>
                        {proof.referenceText ? (
                          <p className="mt-4 text-sm leading-6 text-muted-foreground">
                            {proof.referenceText}
                          </p>
                        ) : null}
                        {proof.reviewerRemark ? (
                          <div className="mt-4 rounded-[1rem] border border-border/70 bg-panel px-4 py-4 text-sm leading-6 text-muted-foreground">
                            <span className="font-medium text-foreground">Message from the Finance Controller:</span>{" "}
                            {proof.reviewerRemark}
                          </div>
                        ) : null}
                        {proof.documents && proof.documents.length > 0 ? (
                          <div className="mt-4 space-y-2 border-t border-border/70 pt-4">
                            {proof.documents.map((document) => (
                              <div
                                key={document.id}
                                className="flex flex-wrap items-center justify-between gap-3 rounded-[1rem] border border-border/70 bg-panel px-4 py-3"
                              >
                                <div className="min-w-0">
                                  <div className="break-all text-sm font-medium text-foreground">
                                    {document.originalName}
                                  </div>
                                  <div className="mt-1 text-xs text-muted-foreground">
                                    {formatFileSize(document.sizeBytes)} / {document.mimeType}
                                  </div>
                                </div>
                                <Button asChild variant="outline" size="sm">
                                  <a
                                    href={buildApiUrl(document.viewPath)}
                                    target="_blank"
                                    rel="noreferrer"
                                  >
                                    Open my proof
                                    <ExternalLink className="h-4 w-4" />
                                  </a>
                                </Button>
                              </div>
                            ))}
                          </div>
                        ) : null}
                      </div>
                  ))}
                </CardContent>
              </Card>
              ) : null}
            </div>

            <div className="space-y-6">
              <StudentSessionCard user={user} />

              {registration.canCancel ? (
                <CancelRegistrationCard registrationId={registration.id} eventSlug={registration.event.slug} />
              ) : null}

              {myRegistrations.length > 1 ? (
                <Card tone="muted">
                  <CardHeader>
                    <CardTitle className="text-xl">Your other registrations</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3 pt-0">
                    {myRegistrations
                      .filter((item) => item.id !== registration.id)
                      .map((item) => (
                        <Link
                          key={item.id}
                          href={`/registrations/${item.id}`}
                          className="block rounded-[1.1rem] border border-border/70 bg-panel px-4 py-4 text-sm transition-colors hover:border-primary/15 hover:bg-background"
                        >
                          <div className="font-semibold text-foreground">{item.event.title}</div>
                          <div className="mt-1 text-muted-foreground">{item.registrationCode}</div>
                        </Link>
                      ))}
                  </CardContent>
                </Card>
              ) : null}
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
            eyebrow="My registration"
            title="We could not open this registration"
            description="It may belong to another account, or it was cancelled."
          />
          <div className="mt-10">
            <StatePanel
              icon={AlertTriangle}
              tone="error"
              title="Registration not available"
              description={
                error instanceof ApiError
                  ? error.message
                  : "An unexpected error prevented the registration from loading."
              }
            />
          </div>
        </main>
      </PublicPageShell>
    );
  }
}
