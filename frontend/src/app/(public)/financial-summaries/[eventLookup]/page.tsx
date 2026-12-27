import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, ArrowRight, ShieldCheck } from "lucide-react";

import { getPublicFinancialSummary } from "@/lib/api/public";
import { ApiError } from "@/lib/api/shared";
import { formatDate, formatMoney } from "@/lib/format";
import { ExpenseBudgetActualChart } from "@/components/public/expense-budget-actual-chart";
import { IncomePieChart } from "@/components/public/income-pie-chart";
import { SummaryBreakdownChart } from "@/components/public/summary-breakdown-chart";
import { SummaryPdfDownloadButton } from "@/components/public/summary-pdf-download-button";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { StatePanel } from "@/components/ui/state-panel";

export const dynamic = "force-dynamic";

type SummaryPageProps = { params: Promise<{ eventLookup: string }> };

export async function generateMetadata({ params }: SummaryPageProps) {
  const summary = await getPublicFinancialSummary((await params).eventLookup).catch(() => null);
  return { title: summary ? `Accounts of ${summary.event.title}` : "Financial summary" };
}

export default async function PublicFinancialSummaryDetailsPage({ params }: SummaryPageProps) {
  const { eventLookup } = await params;

  try {
    const summary = await getPublicFinancialSummary(eventLookup);
    const { collected, spent, closingBalance } = summary.totals;
    const totals = [
      { label: "Collected", value: collected },
      { label: "Spent", value: spent },
      { label: "Left over", value: closingBalance },
    ];

    return (
      <main id="main-content" tabIndex={-1} className="section-shell py-12 sm:py-16">
        <PageHeader
          eyebrow="Financial summary"
          title={summary.event.title}
          description={`What was collected for this event, what it was spent on, and what is left. Published ${formatDate(summary.publishedAt)}, amounts in taka.`}
          action={<SummaryPdfDownloadButton summary={summary} />}
        />

        <dl className="mt-8 grid gap-4 sm:grid-cols-3">
          {totals.map((total) => (
            <div key={total.label} className="rounded-2xl border border-border bg-panel p-5 shadow-panel last:border-success/30 last:bg-accent last:text-success">
              <dt className="text-sm font-medium">{total.label}</dt>
              <dd className="mt-2 break-words text-2xl font-semibold tabular-nums tracking-tight sm:text-3xl">{formatMoney(total.value)}</dd>
            </div>
          ))}
        </dl>

        <div className="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0 space-y-6">
            <IncomePieChart
              title="Where the money came from"
              description="Student fees are shown together; sponsors and donors by name."
              total={collected}
              items={summary.payload?.incomeBreakdown ?? []}
            />
            <SummaryBreakdownChart title="What it was spent on" description="Every paid expense." total={spent} items={summary.payload?.expenseBreakdown ?? []} />
            <ExpenseBudgetActualChart
              title="Planned and spent"
              description="The approved budget of each category next to what was really spent."
              expenseItems={summary.payload?.expenseBreakdown ?? []}
              budgetItems={summary.payload?.budgetBreakdown ?? []}
            />
          </div>

          <Card className="xl:sticky xl:top-28">
            <CardHeader>
              <ShieldCheck className="h-6 w-6 text-success" aria-hidden="true" />
              <CardTitle>How these numbers were checked</CardTitle>
            </CardHeader>
            <CardContent className="mt-4 space-y-4 text-sm leading-7 text-muted-foreground">
              <p>The event&apos;s Finance Controller prepared them from the accepted payments and paid receipts. An Approver confirmed them before they were published.</p>
              <p>Receipts and students&apos; names are not public.</p>
              <Button asChild variant="outline" className="w-full">
                <Link href={`/events/${summary.event.slug}`}>
                  About the event
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </Button>
              <p>Something looks wrong? <Link href="/complaints/new" className="focus-ring rounded font-medium text-foreground underline underline-offset-4">Tell us</Link>.</p>
            </CardContent>
          </Card>
        </div>
      </main>
    );
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();

    return (
      <main id="main-content" tabIndex={-1} className="section-shell space-y-8 py-12 sm:py-16">
        <PageHeader title="Financial summary" description="What was collected and spent for one event." />
        <StatePanel icon={AlertTriangle} tone="error" title="The summary could not be loaded" description={error instanceof ApiError ? error.message : "Please try again in a moment."} />
      </main>
    );
  }
}
