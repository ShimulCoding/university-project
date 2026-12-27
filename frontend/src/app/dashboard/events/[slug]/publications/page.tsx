import Link from "next/link";
import { ArrowRight, ExternalLink, Eye, Lock } from "lucide-react";

import { getReconciliationReport, listReconciliationReports } from "@/lib/api/internal";
import { getPublicFinancialSummary } from "@/lib/api/public";
import { ApiError } from "@/lib/api/shared";
import { getEventWorkspace } from "@/lib/api/workspace";
import { formatDateTime } from "@/lib/format";
import { ReportLines, ReportTotals } from "@/components/internal/money-lines";
import { PostButton } from "@/components/internal/post-button";
import { LoadProblem, NotYourRole, WorkspaceIntro } from "@/components/internal/workspace-page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = { title: "Public summary" };
export const dynamic = "force-dynamic";

const isPublic = ["What was received, spent and left", "Where the money came from: student fees together, and each sponsor or donor by name", "Each expense with its description and amount", "The planned budget of each category"];
const staysPrivate = ["Names, IDs and payments of students", "Receipts and other files", "Requests, decisions and messages of the team", "Complaints"];

/** The published summary, or null while there is none. */
async function findPublished(slug: string) {
  try {
    return await getPublicFinancialSummary(slug);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export default async function EventPublicSummaryPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const workspace = await getEventWorkspace(slug);
  if (!workspace) return null;
  const { event, has, canSee } = workspace;
  if (!canSee("EVENT_ADMIN", "EVENT_MANAGEMENT_USER", "FINANCIAL_CONTROLLER", "ORGANIZATIONAL_APPROVER")) {
    return <NotYourRole>The people who organize the event and look after its money can see this page.</NotYourRole>;
  }
  const isApprover = has("ORGANIZATIONAL_APPROVER");

  try {
    const [published, [latest]] = await Promise.all([findPublished(event.slug), listReconciliationReports({ eventId: event.id })]);
    const canPublish = latest?.status === "FINALIZED" && !latest.isStale && published?.reconciliation.reportId !== latest.id;
    const report = canPublish ? await getReconciliationReport(latest.id) : null;
    const isOutdated = published !== null && latest !== undefined && !canPublish && (latest.isStale || latest.id !== published.reconciliation.reportId);

    return (
      <div className="flex flex-col gap-6 pb-8">
        <WorkspaceIntro title="Public summary">
          <p>After the event everybody may read what happened to the money. The Approver publishes the confirmed final accounts here.</p>
        </WorkspaceIntro>

        <Card>
          <CardHeader>
            <Badge variant={published ? "success" : "neutral"} className="w-fit">{published ? "Public" : "Not public"}</Badge>
            <CardTitle className="mt-2 text-2xl">{published ? "Everybody can read the summary" : "Nobody outside the team can read the totals"}</CardTitle>
            <CardDescription>
              {published
                ? `Published ${formatDateTime(published.publishedAt)}.${isOutdated ? " Something changed since then. The public page shows the old totals until new final accounts are confirmed and published." : ""}`
                : report ? "The final accounts are confirmed, so they can be published now." : "First the final accounts have to be prepared, checked and confirmed."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {published ? <ReportTotals report={{ totalIncome: published.totals.collected, totalExpense: published.totals.spent, closingBalance: published.totals.closingBalance }} /> : null}
            <div className="flex flex-wrap items-start gap-3">
              {published ? (
                <Button asChild variant="outline"><Link href={`/financial-summaries/${event.slug}`} target="_blank">Open the public page <ExternalLink className="h-4 w-4" aria-hidden="true" /></Link></Button>
              ) : null}
              {!report && (!published || isOutdated) ? (
                <Button asChild variant="outline"><Link href={`${workspace.basePath}/reconciliation`}>Open the final accounts <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link></Button>
              ) : null}
              {published && isApprover ? (
                <PostButton variant="outline" endpoint={`/public/manage/financial-summaries/${published.id}/unpublish`} done="The summary is not public any more." question="Visitors will not find the money of this event any more. You can publish the final accounts again later.">Take it off the public site</PostButton>
              ) : null}
            </div>
          </CardContent>
        </Card>

        {report ? (
          <>
            <Card>
              <CardHeader>
                <CardTitle className="text-xl">{published ? "New totals can replace them" : "Ready to publish"}</CardTitle>
                <CardDescription>Read the lines below first. Everybody will see them exactly like this.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                <ReportTotals report={report} />
                {isApprover ? (
                  <PostButton endpoint={`/public/manage/financial-summaries/${report.id}/publish`} done="Published. Everybody can read the summary now.">Publish the summary</PostButton>
                ) : <p className="text-sm font-medium">The Approver publishes it.</p>}
              </CardContent>
            </Card>
            <ReportLines report={report} title="What visitors will read" />
          </>
        ) : null}

        <div className="grid gap-6 lg:grid-cols-2">
          {[{ title: "Visitors see", icon: Eye, lines: isPublic }, { title: "Always private", icon: Lock, lines: staysPrivate }].map(({ title, icon: Icon, lines }) => (
            <Card key={title}>
              <CardHeader><CardTitle className="flex items-center gap-2 text-lg"><Icon className="h-4 w-4 text-success" aria-hidden="true" />{title}</CardTitle></CardHeader>
              <CardContent>
                <ul className="list-disc space-y-2 pl-5 text-sm leading-6 text-muted-foreground">{lines.map((line) => <li key={line}>{line}</li>)}</ul>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    );
  } catch (error) {
    return <LoadProblem what="The public summary" error={error} />;
  }
}
