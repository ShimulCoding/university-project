import Link from "next/link";
import { ArrowRight, CalendarClock, Check, Hourglass } from "lucide-react";

import { getReconciliationReport, listReconciliationReports } from "@/lib/api/internal";
import { queryPage } from "@/lib/api/list";
import { getEventWorkspace } from "@/lib/api/workspace";
import { buildRelativeHref } from "@/lib/detail-query";
import { formatDateTime, formatMoney } from "@/lib/format";
import { describeReport } from "@/lib/money-states";
import { describeWarning } from "@/lib/report-warnings";
import type { ReconciliationReport } from "@/types";
import { ReportLines, ReportTotals } from "@/components/internal/money-lines";
import { PostButton } from "@/components/internal/post-button";
import { LoadProblem, NotYourRole, RecordList, WorkspaceIntro } from "@/components/internal/workspace-page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ListPagination } from "@/components/ui/list-pagination";
import { StatePanel } from "@/components/ui/state-panel";

export const metadata = { title: "Final accounts" };
export const dynamic = "force-dynamic";

const steps = ["Finance Controller prepares", "Finance Controller checks", "Approver confirms", "Approver publishes"];

/** How many of the four steps are done. */
function doneSteps(report: ReconciliationReport | null) {
  if (!report || report.isStale) return 0;
  if (report.publicSummarySnapshots.some((snapshot) => snapshot.status === "PUBLISHED")) return 4;
  return { DRAFT: 1, REVIEWED: 2, FINALIZED: 3 }[report.status];
}

function Steps({ done }: { done: number }) {
  return (
    <ol aria-label="Steps of the final accounts" className="grid gap-3 rounded-2xl border border-border bg-panel p-5 sm:grid-cols-2 xl:grid-cols-4">
      {steps.map((label, index) => (
        <li key={label} aria-current={index === done ? "step" : undefined} className="flex items-center gap-3">
          <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${index < done ? "bg-success text-white" : index === done ? "bg-primary text-white" : "border border-border bg-canvas text-muted-foreground"}`}>
            {index < done ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : index + 1}
          </span>
          <span className={`text-sm ${index <= done ? "font-medium" : "text-muted-foreground"}`}>
            {label}
            {index < done ? <span className="sr-only">: done</span> : null}
          </span>
        </li>
      ))}
    </ol>
  );
}

export default async function EventFinalAccountsPage({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const workspace = await getEventWorkspace(slug);
  if (!workspace) return null;
  const { event, has, canSee } = workspace;
  if (!canSee("EVENT_ADMIN", "EVENT_MANAGEMENT_USER", "FINANCIAL_CONTROLLER", "ORGANIZATIONAL_APPROVER")) {
    return <NotYourRole>The people who organize the event and look after its money can see the final accounts.</NotYourRole>;
  }
  const basePath = `${workspace.basePath}/reconciliation`;
  const isOver = event.status === "COMPLETED" || event.status === "CLOSED";
  const isFinance = has("FINANCIAL_CONTROLLER");
  const isApprover = has("ORGANIZATIONAL_APPROVER");

  try {
    const reports = await listReconciliationReports({ page: queryPage(query.page), eventId: event.id });
    // Newest first: only the newest version can move on.
    const latest = reports.pagination.page === 1 ? reports[0] : undefined;
    const selectedId = reports.find((report) => report.id === query.reportId)?.id ?? reports[0]?.id;
    const selected = selectedId ? await getReconciliationReport(selectedId) : null;
    const isLatest = selected !== null && selected.id === latest?.id;
    const status = selected ? describeReport(selected) : null;
    const mustPrepare = isOver && reports.pagination.page === 1 && (!latest || latest.isStale);
    const prepare = (
      <PostButton endpoint="/reconciliation/generate" payload={{ eventId: event.id }} done="The final accounts are ready to be checked.">
        {latest ? "Prepare them again" : "Prepare the final accounts"}
      </PostButton>
    );

    return (
      <div className="flex flex-col gap-6 pb-8">
        <WorkspaceIntro title="Final accounts">
          <p>What the event received, what it spent and what is left. The Finance Controller prepares and checks the totals, and the Approver confirms them. After that everybody can read them.</p>
        </WorkspaceIntro>

        {!isOver ? (
          <StatePanel icon={CalendarClock} title="The event is not over yet" description="The Event Admin or the Event Manager finishes the event on the overview page. After that the final accounts can be prepared here." />
        ) : reports.pagination.page === 1 ? (
          <Steps done={doneSteps(latest ?? null)} />
        ) : null}

        {mustPrepare && !latest ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-xl">Nothing is prepared yet</CardTitle>
              <CardDescription>The system adds up the accepted student payments, the confirmed other income and the paid expenses.</CardDescription>
            </CardHeader>
            <CardContent>{isFinance ? prepare : <p className="text-sm">The Finance Controller does this.</p>}</CardContent>
          </Card>
        ) : null}

        {selected && status ? (
          <div id="details-panel" key={selected.id + selected.status} className="scroll-mt-6 space-y-6">
            <Card>
              <CardHeader>
                <Badge variant={status.tone} className="w-fit">{status.label}</Badge>
                <CardTitle className="mt-2 text-2xl">{isLatest ? "The totals" : `Totals of ${formatDateTime(selected.createdAt)}`}</CardTitle>
                <CardDescription>
                  {status.text}
                  {selected.isStale && selected.staleReason ? ` ${selected.staleReason}` : ""}
                  {isLatest || selected.isStale ? "" : " There is a newer version."}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                <ReportTotals report={selected} />
                <p className="text-sm leading-6 text-muted-foreground">
                  Prepared by {selected.generatedBy?.fullName ?? "an unknown person"}, {formatDateTime(selected.createdAt)}.
                  {selected.finalizedAt ? ` Confirmed ${formatDateTime(selected.finalizedAt)}.` : ""}
                </p>
                {isLatest ? (
                  selected.isStale ? (isFinance && isOver ? prepare : <p className="text-sm font-medium">The Finance Controller has to prepare them again.</p>)
                    : selected.status === "DRAFT" ? (isFinance ? (
                      <div className="space-y-3">
                        <p className="text-sm leading-6">Compare the lines below with the bank account, the cash and the receipts. If something is wrong, correct it on its own page and prepare the totals again.</p>
                        <PostButton endpoint={`/reconciliation/${selected.id}/review`} done="Checked. The Approver can confirm the totals now.">I checked them, send to the Approver</PostButton>
                      </div>
                    ) : null)
                    : selected.status === "REVIEWED" ? (isApprover ? (
                      <PostButton endpoint={`/reconciliation/${selected.id}/finalize`} done="Confirmed. You can publish the totals now." question="Are these totals right? A confirmed version cannot be changed; a correction needs a new version.">Confirm the totals</PostButton>
                    ) : null)
                    : <Button asChild variant={isApprover ? undefined : "outline"}><Link href={`${workspace.basePath}/publications`}>Open the public summary <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link></Button>
                ) : null}
              </CardContent>
            </Card>

            {selected.warnings.length > 0 ? (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-xl"><Hourglass className="h-5 w-5 text-warning" aria-hidden="true" />Look at these first</CardTitle>
                  <CardDescription>They can be right, but usually something was forgotten.</CardDescription>
                </CardHeader>
                <CardContent>
                  <ul className="divide-y divide-border border-y border-border">
                    {selected.warnings.map((warning) => {
                      const { href, text } = describeWarning(warning);
                      return (
                        <li key={warning.code} className="py-3 text-sm leading-6">
                          {href ? <Link className="focus-ring flex items-center justify-between gap-3 rounded hover:text-success" href={workspace.basePath + href}>{text}<ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" /></Link> : text}
                        </li>
                      );
                    })}
                  </ul>
                </CardContent>
              </Card>
            ) : null}

            <ReportLines report={selected} title="What the totals are made of" />
          </div>
        ) : null}

        {reports.pagination.totalItems > 1 ? (
          <RecordList
            title="All versions"
            description="Every version is kept. The newest one counts."
            selectedId={selectedId}
            rows={reports.map((report) => ({
              id: report.id,
              href: buildRelativeHref(basePath, query, { reportId: report.id }),
              title: formatDateTime(report.createdAt),
              detail: `Received ${formatMoney(report.totalIncome)}, spent ${formatMoney(report.totalExpense)}`,
              amount: formatMoney(report.closingBalance),
              status: describeReport(report),
            }))}
            empty={{ icon: Hourglass, title: "No version", description: "" }}
          />
        ) : null}
        <ListPagination pagination={reports.pagination} />
      </div>
    );
  } catch (error) {
    return <LoadProblem what="The final accounts" error={error} />;
  }
}
