import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, ArrowLeft, CheckCircle2 } from "lucide-react";

import { ApiError } from "@/lib/api/shared";
import { getComplaint, getCurrentUser } from "@/lib/api/student";
import { complaintProgress } from "@/lib/complaints";
import { formatDateTime, formatEnumLabel, getComplaintStateTone } from "@/lib/format";
import { ComplaintConversation, ComplaintEvidence } from "@/components/complaints/conversation";
import { PublicPageShell } from "@/components/shell/public-page-shell";
import { ComplaintReplyForm } from "@/components/student/complaint-reply-form";
import { StudentAccessPanel } from "@/components/student/student-access-panel";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { StatePanel } from "@/components/ui/state-panel";

export const metadata = { title: "My complaint" };
export const dynamic = "force-dynamic";

export default async function MyComplaintPage({
  params,
  searchParams,
}: {
  params: Promise<{ complaintId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ complaintId }, query] = await Promise.all([params, searchParams]);
  try {
    const user = await getCurrentUser();
    if (!user) {
      return (
        <PublicPageShell>
          <main id="main-content" tabIndex={-1} className="section-shell py-12 sm:py-16">
            <PageHeader title="My complaint" description="Only you and the people who review a complaint can read it, so sign in first." />
            <div className="mt-8">
              <StudentAccessPanel title="Sign in to read your complaint" description="Use the account you sent the complaint with." />
            </div>
          </main>
        </PublicPageShell>
      );
    }
    const complaint = await getComplaint(complaintId);
    // Reviewers read complaints in their workspace; this page is the student's own.
    if (complaint.submittedBy?.id !== user.id) notFound();

    return (
      <PublicPageShell>
        <main id="main-content" tabIndex={-1} className="section-shell py-12 sm:py-16">
          <Link href="/complaints" className="focus-ring inline-flex min-h-11 items-center gap-2 rounded text-sm font-medium text-success hover:underline">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            My complaints
          </Link>
          <PageHeader
            title={complaint.subject}
            description={`${complaint.reference}, ${complaint.event?.title ?? "general complaint"}`}
            action={<Badge variant={getComplaintStateTone(complaint.state)}>{formatEnumLabel(complaint.state)}</Badge>}
          />

          {query.submitted === "1" && complaint.state === "SUBMITTED" ? (
            <StatePanel
              icon={CheckCircle2}
              tone="success"
              className="mt-8"
              title={`Complaint received: ${complaint.reference}`}
              description="Keep this number. The answer will appear on this page, and you find it again under My complaints."
            />
          ) : null}

          <div className="mt-8 grid items-start gap-6 xl:grid-cols-[minmax(0,1.1fr)_360px]">
            <div className="space-y-6">
              <ComplaintConversation complaint={complaint} reader="student" />
              {complaint.state === "CLOSED" ? (
                <p className="px-1 text-sm leading-6 text-muted-foreground">
                  This complaint is closed.{" "}
                  <Link className="focus-ring rounded font-medium text-success hover:underline" href="/complaints/new">Submit a new one</Link>{" "}
                  if the problem comes back, and mention {complaint.reference}.
                </p>
              ) : (
                <ComplaintReplyForm complaintId={complaint.id} state={complaint.state} />
              )}
            </div>
            <div className="space-y-6">
              <Card>
                <CardHeader>
                  <CardTitle className="text-xl">Where it stands</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4 pt-0 text-sm leading-6">
                  <p>{complaintProgress[complaint.state]}</p>
                  <ol className="space-y-3 border-l border-border pl-4">
                    {complaint.routingHistory.map((step) => (
                      <li key={step.id}>
                        <span className="font-medium">{formatEnumLabel(step.state)}</span>
                        <span className="block text-muted-foreground">
                          {formatDateTime(step.createdAt)}
                          {step.toRole ? `, to the ${formatEnumLabel(step.toRole.code)}` : ""}
                        </span>
                      </li>
                    ))}
                  </ol>
                  <p className="text-muted-foreground">
                    {!complaint.event || complaint.aboutEventTeam
                      ? "Only you and the System Admin can read this complaint."
                      : "You, this event's reviewers and the System Admin can read this complaint."}
                  </p>
                </CardContent>
              </Card>
              <ComplaintEvidence complaint={complaint} />
            </div>
          </div>
        </main>
      </PublicPageShell>
    );
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if ([400, 403, 404].includes(error.status)) notFound();
    return (
      <PublicPageShell>
        <main id="main-content" tabIndex={-1} className="section-shell py-12 sm:py-16">
          <StatePanel icon={AlertTriangle} tone="error" title="Your complaint could not be loaded" description={error.message} />
        </main>
      </PublicPageShell>
    );
  }
}
