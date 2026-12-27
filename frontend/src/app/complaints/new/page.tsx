import Link from "next/link";
import { AlertTriangle } from "lucide-react";

import { apiOptions } from "@/lib/api/list";
import { ApiError } from "@/lib/api/shared";
import { getCurrentUser, listMyComplaints } from "@/lib/api/student";
import type { PublicEvent } from "@/types";
import { PublicPageShell } from "@/components/shell/public-page-shell";
import { ComplaintForm } from "@/components/student/complaint-form";
import { StudentAccessPanel } from "@/components/student/student-access-panel";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { StatePanel } from "@/components/ui/state-panel";

export const metadata = { title: "Submit a complaint" };
export const dynamic = "force-dynamic";

const steps = [
  "You send it and get a reference number.",
  "A reviewer reads it and answers here. You can write back as often as you need.",
  "When it is solved, it is closed. You can always read it again.",
];

export default async function ComplaintSubmissionPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  try {
    const [params, user] = await Promise.all([searchParams, getCurrentUser()]);
    const [events, complaints] = user ? await Promise.all([apiOptions<PublicEvent>("/events", "events"), listMyComplaints()]) : [[], null];

    return (
      <PublicPageShell>
        <main id="main-content" tabIndex={-1} className="section-shell py-12 sm:py-16">
          <PageHeader title="Report a problem" description="Tell us what went wrong. It stays private between you and the people who review it." />
          <div className="mt-8 grid items-start gap-6 xl:grid-cols-[minmax(0,1.1fr)_360px]">
            {user ? (
              <ComplaintForm events={events} initialEventId={typeof params.eventId === "string" ? params.eventId : undefined} />
            ) : (
              <StudentAccessPanel title="Sign in to submit a complaint" description="We need to know whom to answer. Nobody else sees that you wrote." />
            )}
            <Card tone="muted">
              <CardHeader>
                <CardTitle className="text-xl">What happens next</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-0 text-sm leading-6 text-muted-foreground">
                <ol className="list-decimal space-y-2 pl-5">
                  {steps.map((step) => <li key={step}>{step}</li>)}
                </ol>
                {complaints?.length ? (
                  <Link href="/complaints" className="focus-ring inline-block rounded font-medium text-success hover:underline">
                    My earlier complaints ({complaints.pagination.totalItems})
                  </Link>
                ) : null}
              </CardContent>
            </Card>
          </div>
        </main>
      </PublicPageShell>
    );
  } catch (error) {
    return (
      <PublicPageShell>
        <main id="main-content" tabIndex={-1} className="section-shell py-12 sm:py-16">
          <StatePanel icon={AlertTriangle} tone="error" title="The complaint form could not be loaded" description={error instanceof ApiError ? error.message : "Please try again in a moment."} />
        </main>
      </PublicPageShell>
    );
  }
}
