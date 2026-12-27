import Link from "next/link";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { notFound } from "next/navigation";

import { SummaryPdfDownloadButton } from "@/components/public/summary-pdf-download-button";
import { getPublicFinancialSummary } from "@/lib/api/public";
import { ApiError } from "@/lib/api/shared";
import { expenseLineDetails } from "@/lib/direct-payments";
import { formatDate, formatEnumLabel, formatMoney } from "@/lib/format";
import { PublicPageShell } from "@/components/shell/public-page-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { IncomePieChart } from "@/components/public/income-pie-chart";
import { ExpenseBudgetActualChart } from "@/components/public/expense-budget-actual-chart";
import { SummaryBreakdownChart } from "@/components/public/summary-breakdown-chart";
import { StatePanel } from "@/components/ui/state-panel";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const dynamic = "force-dynamic";

function Figure({
  label,
  value,
  operator,
  emphasis = false,
}: {
  label: string;
  value: string;
  operator?: string;
  emphasis?: boolean;
}) {
  return (
    <div className="min-w-0 flex-1 border-b border-dashed border-border px-4 py-5 last:border-b-0 sm:px-6 lg:border-b-0 lg:border-r lg:last:border-r-0">
      <dt className={`flex items-center gap-2 text-sm ${emphasis ? "font-bold" : "font-semibold text-muted-foreground"}`}>
        {operator ? (
          <span className="print-money text-xl leading-none" aria-hidden="true">
            {operator}
          </span>
        ) : null}
        {label}
      </dt>
      <dd className={`print-money mt-2 w-fit text-3xl xl:text-4xl ${emphasis ? "highlight-swipe px-1.5 py-1" : ""}`}>
        {value}
      </dd>
    </div>
  );
}

export default async function PublicFinancialSummaryDetailsPage({
  params,
}: {
  params: Promise<{ eventLookup: string }>;
}) {
  const { eventLookup } = await params;

  try {
    const summary = await getPublicFinancialSummary(eventLookup);
    const collected = Number(summary.totals.collected);
    const spent = Number(summary.totals.spent);
    const itemizedLines = (summary.payload?.expenseBreakdown ?? []).filter((line) => line.expenseRecordId);
    const spentShare = collected > 0 ? Math.min(100, (spent / collected) * 100) : 0;

    return (
      <PublicPageShell>
        <main id="main-content" tabIndex={-1}>
          <section className="section-shell pt-10 sm:pt-14">
            <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
              <div className="min-w-0 max-w-4xl">
                <p className="flex items-center gap-2 text-sm font-semibold text-success">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  Published {formatDate(summary.publishedAt)}
                </p>
                <h1 className="mt-2 break-words font-display text-5xl leading-[1] sm:text-6xl lg:text-7xl">
                  {summary.event.title}
                </h1>
                <p className="mt-4 max-w-[62ch] text-lg leading-8 text-muted-foreground">
                  An approved account of this event’s collected funds and
                  settled expenses.
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap gap-3">
                <SummaryPdfDownloadButton summary={summary} />
                <Button asChild variant="outline">
                  <Link href={`/events/${summary.event.slug}`}>View event page</Link>
                </Button>
              </div>
            </div>

            <div className="printer mt-8">
              <div className="printer-head w-full" aria-hidden="true" />
              <div className="printer-window mx-2 sm:mx-4">
                <div className="printer-feed fanfold border-b border-b-border">
                  <div className="sprocket-rail" aria-hidden="true" />
                  <div className="fanfold-body">
                    <dl className="flex flex-col lg:flex-row">
                      <Figure label="Total collected" value={formatMoney(summary.totals.collected)} />
                      <Figure label="Total spent" value={formatMoney(summary.totals.spent)} operator="−" />
                      <Figure label="Closing balance" value={formatMoney(summary.totals.closingBalance)} operator="=" emphasis />
                    </dl>
                    <div className="border-t border-dashed border-border bg-panel-muted px-4 py-4 sm:px-6">
                      <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                        <span className="font-semibold">Share of collected funds spent</span>
                        <span className="font-bold tabular-nums">{spentShare.toFixed(1)}%</span>
                      </div>
                      <div className="mt-2 h-3 overflow-hidden rounded-sm border border-foreground bg-panel" aria-hidden="true">
                        <div className="h-full bg-primary" style={{ width: `${spentShare}%` }} />
                      </div>
                    </div>
                  </div>
                  <div className="sprocket-rail" aria-hidden="true" />
                </div>
              </div>
            </div>
          </section>

          <section className="section-shell grid gap-8 py-12 xl:grid-cols-[minmax(0,1fr)_320px] xl:items-start">
            <div className="min-w-0 space-y-10">
              <div>
                <h2 className="font-display text-4xl leading-none">Ledger summary</h2>
                <p className="mt-2 text-base leading-7 text-muted-foreground">
                  Totals by type of record.
                </p>
                <div className="mt-5">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Record type</TableHead>
                        <TableHead className="text-right">Amount</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      <TableRow>
                        <TableCell className="font-semibold">Verified registration income</TableCell>
                        <TableCell className="whitespace-nowrap text-right font-bold">
                          {formatMoney(summary.payload?.breakdown.registrationIncome ?? "0")}
                        </TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell className="font-semibold">Manual income records</TableCell>
                        <TableCell className="whitespace-nowrap text-right font-bold">
                          {formatMoney(summary.payload?.breakdown.manualIncome ?? "0")}
                        </TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell className="font-semibold">Settled expense records</TableCell>
                        <TableCell className="whitespace-nowrap text-right font-bold">
                          {formatMoney(summary.payload?.breakdown.settledExpense ?? "0")}
                        </TableCell>
                      </TableRow>
                    </TableBody>
                  </Table>
                </div>
              </div>

              {itemizedLines.length > 0 ? (
                <div>
                  <h2 className="font-display text-4xl leading-none">Itemized spending</h2>
                  <p className="mt-2 max-w-[62ch] text-base leading-7 text-muted-foreground">
                    {itemizedLines.length < (summary.payload?.expenseBreakdown ?? []).length
                      ? "Expenses recorded one by one. Older expenses are only in the category totals above."
                      : "Each expense paid for this event."}{" "}
                    If something looks wrong, tell us about that line.
                  </p>
                  {/* Phones: one card per expense, so nothing is cut off or scrolls sideways. */}
                  <ul className="mt-5 space-y-3 sm:hidden">
                    {itemizedLines.map((line) => {
                      const details = expenseLineDetails(line, summary.event.id);
                      return (
                        <li key={line.key} className="rounded-lg border border-border bg-panel p-4">
                          <div className="flex items-start justify-between gap-4">
                            <span className="min-w-0 break-words font-semibold">{line.label}</span>
                            <span className="print-money shrink-0 whitespace-nowrap font-bold">{formatMoney(line.amount)}</span>
                          </div>
                          <dl className="mt-3 space-y-1.5 text-sm leading-6">
                            {[
                              ["Category", line.segment],
                              ["Vendor or merchant", details.vendor ?? "Not recorded"],
                              ["Paid by", details.paymentType ?? "Not recorded"],
                              ["Paid on", details.paidOn ? formatDate(details.paidOn) : "Not recorded"],
                            ].map(([term, value]) => (
                              <div key={term} className="flex flex-wrap justify-between gap-x-4">
                                <dt className="text-muted-foreground">{term}</dt>
                                <dd className="min-w-0 break-words text-right">{value}</dd>
                              </div>
                            ))}
                          </dl>
                          {details.concernHref ? (
                            <Link href={details.concernHref} className="focus-ring mt-3 inline-flex min-h-11 items-center rounded-sm text-sm font-semibold underline underline-offset-4">
                              Report a concern<span className="sr-only"> about {line.label}</span>
                            </Link>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                  <div className="mt-5 hidden sm:block">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Item</TableHead>
                          <TableHead>Category</TableHead>
                          <TableHead>Vendor or merchant</TableHead>
                          <TableHead>Paid by</TableHead>
                          <TableHead>Paid on</TableHead>
                          <TableHead className="text-right">Amount</TableHead>
                          <TableHead>Concern</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {itemizedLines.map((line) => {
                          const details = expenseLineDetails(line, summary.event.id);
                          return (
                            <TableRow key={line.key}>
                              <TableCell className="font-semibold">{line.label}</TableCell>
                              <TableCell>{line.segment}</TableCell>
                              <TableCell>{details.vendor ?? "Not recorded"}</TableCell>
                              <TableCell>{details.paymentType ?? "Not recorded"}</TableCell>
                              <TableCell className="whitespace-nowrap">{details.paidOn ? formatDate(details.paidOn) : "Not recorded"}</TableCell>
                              <TableCell className="print-money whitespace-nowrap text-right font-bold">{formatMoney(line.amount)}</TableCell>
                              <TableCell>
                                {details.concernHref ? (
                                  <Link href={details.concernHref} className="focus-ring whitespace-nowrap rounded-sm font-semibold underline underline-offset-4">
                                    Report a concern<span className="sr-only"> about {line.label}</span>
                                  </Link>
                                ) : null}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              ) : null}

              <IncomePieChart
                title="Where the money came from"
                description="Verified registration payments and other income, by source."
                total={summary.totals.collected}
                items={summary.payload?.incomeBreakdown ?? []}
              />

              <ExpenseBudgetActualChart
                title="Budget against actual spending"
                description="What each category planned to spend and what it settled."
                expenseItems={summary.payload?.expenseBreakdown ?? []}
                budgetItems={summary.payload?.budgetBreakdown ?? []}
              />

              <div className="grid gap-6 lg:grid-cols-2">
                <SummaryBreakdownChart
                  title="Income by source"
                  description="Each source and its share of funds collected."
                  total={summary.totals.collected}
                  items={summary.payload?.incomeBreakdown ?? []}
                />
                <SummaryBreakdownChart
                  title="Spending by item"
                  description="Each settled expense and its share of total spending."
                  total={summary.totals.spent}
                  items={summary.payload?.expenseBreakdown ?? []}
                />
              </div>
            </div>

            <aside className="rounded-lg border-2 border-foreground bg-panel p-5 xl:sticky xl:top-24">
              <Badge variant="success">{formatEnumLabel(summary.reconciliation.status)}</Badge>
              <h2 className="mt-3 text-2xl leading-tight">How this report was checked</h2>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">
                These totals come from the finalized reconciliation report below.
              </p>
              <p className="mt-3 break-all rounded-sm bg-panel-muted px-2 py-1.5 font-mono text-xs text-foreground">
                {summary.reconciliation.reportId}
              </p>
            </aside>
          </section>
        </main>
      </PublicPageShell>
    );
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      notFound();
    }

    return (
      <PublicPageShell>
        <main id="main-content" tabIndex={-1} className="section-shell space-y-8 py-12">
          <h1 className="font-display text-5xl leading-none sm:text-6xl">
            This report is unavailable
          </h1>
          <StatePanel
            icon={AlertTriangle}
            tone="error"
            title="The report could not be loaded"
            description={
              error instanceof Error
                ? error.message
                : "An unexpected error prevented the summary from loading."
            }
          />
        </main>
      </PublicPageShell>
    );
  }
}
