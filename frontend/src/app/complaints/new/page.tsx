import { AlertTriangle, FileWarning } from "lucide-react";

import { apiOptions } from "@/lib/api/list";
import { getPublicFinancialSummary } from "@/lib/api/public";
import { formatMoney } from "@/lib/format";
import type { PublicEvent } from "@/types";
import { getCurrentUser, listMyComplaints } from "@/lib/api/student";
import { ApiError } from "@/lib/api/shared";
import { ComplaintForm } from "@/components/student/complaint-form";
import { ComplaintUpdateSummary } from "@/components/student/complaint-update-summary";
import { StudentAccessPanel } from "@/components/student/student-access-panel";
import { StudentSessionCard } from "@/components/student/student-session-card";
import { PublicPageShell } from "@/components/shell/public-page-shell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { StatePanel } from "@/components/ui/state-panel";

export const dynamic = "force-dynamic";

export default async function ComplaintSubmissionPage({
  searchParams,
}: {
  searchParams: Promise<{ expenseRecordId?: string | string[]; eventId?: string | string[] }>;
}) {
  const query = await searchParams;
  const expenseRecordId = typeof query.expenseRecordId === "string" ? query.expenseRecordId : "";
  const queryEventId = typeof query.eventId === "string" ? query.eventId : "";
  try {
    const [user, events] = await Promise.all([getCurrentUser(), apiOptions<PublicEvent>("/events", "events")]);
    // Name the expense line from the published summary; the form still works if it cannot be found.
    let expenseLabel: string | null = null;
    const concernEvent = expenseRecordId ? events.find((event) => event.id === queryEventId) : undefined;
    if (concernEvent) {
      try {
        const summary = await getPublicFinancialSummary(concernEvent.slug);
        const line = summary.payload?.expenseBreakdown.find((item) => item.expenseRecordId === expenseRecordId);
        if (line) expenseLabel = `${line.label}, ${formatMoney(line.amount)} (${concernEvent.title})`;
      } catch {
        expenseLabel = null;
      }
    }
    const complaints = user ? await listMyComplaints() : [];

    return (
      <PublicPageShell>
        <main id="main-content" tabIndex={-1} className="section-shell py-12 sm:py-16">
          <PageHeader
            eyebrow="Complaint submission"
            title="Submit a private complaint"
            description="Tell us what happened and attach any supporting evidence. Your complaint is private and visible to authorized review personnel."
          />

          {user && complaints.length > 0 ? (
            <details className="mt-6 rounded-2xl border border-border bg-panel p-5">
              <summary className="focus-ring cursor-pointer rounded-lg text-sm font-semibold">Review your previous complaints ({complaints.length} on this page)</summary>
              <div className="mt-5">
              <ComplaintUpdateSummary complaints={complaints} />
              </div>
            </details>
          ) : null}

          <div className="mt-8 grid gap-6 xl:grid-cols-[minmax(0,1.1fr)_360px]">
            <div className="space-y-6">
              {!user ? (
                <StudentAccessPanel
                  title="Sign in to submit a complaint"
                  description="Complaint submission requires a private session because evidence, routing history, and complaint details are protected."
                />
              ) : (
                <ComplaintForm events={events} expenseRecordId={expenseRecordId} expenseLabel={expenseLabel} />
              )}
            </div>

            <div className="space-y-6">
              {user ? (
                <StudentSessionCard user={user} />
              ) : (
                <Card tone="muted">
                  <CardHeader>
                    <div className="text-primary">
                      <FileWarning className="h-5 w-5" />
                    </div>
                    <CardTitle className="mt-4 text-xl">Protected complaint workflow</CardTitle>
                    <CardDescription>
                      Complaint submission is not public. Routing history and attached evidence remain protected after you submit.
                    </CardDescription>
                  </CardHeader>
                </Card>
              )}

              <Card>
                <CardHeader>
                  <CardTitle className="text-xl">What stays private</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 pt-0">
                  <div className="rounded-lg border border-border bg-panel-muted px-4 py-4 text-sm leading-6 text-muted-foreground">
                    Complaint subject, description, evidence metadata, and routing history.
                  </div>
                  <div className="rounded-lg border border-border bg-panel-muted px-4 py-4 text-sm leading-6 text-muted-foreground">
                    Reviewer-side actions such as routing, escalation, and closure notes.
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        </main>
      </PublicPageShell>
    );
  } catch (error) {
    return (
      <PublicPageShell>
        <main id="main-content" tabIndex={-1} className="section-shell py-12 sm:py-16">
          <PageHeader
            eyebrow="Complaint submission"
            title="Complaint submission is temporarily unavailable"
            description="We could not prepare the complaint form. Please try again shortly."
          />
          <div className="mt-10">
            <StatePanel
              icon={AlertTriangle}
              tone="error"
              title="Complaint submission could not be loaded"
              description={
                error instanceof ApiError
                  ? error.message
                  : "An unexpected error prevented the complaint form from loading."
              }
            />
          </div>
        </main>
      </PublicPageShell>
    );
  }
}
