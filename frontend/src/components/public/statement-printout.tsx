import Link from "next/link";

import type { PublicFinancialSummary } from "@/types";
import { formatDate, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

function Row({
  label,
  value,
  emphasis = false,
}: {
  label: string;
  value: string;
  emphasis?: boolean;
}) {
  return (
    <div className="fanfold-row">
      <dt className={cn("text-sm", emphasis ? "font-bold" : "font-semibold text-muted-foreground")}>
        {label}
      </dt>
      <dd
        className={cn(
          "print-money text-foreground",
          emphasis ? "highlight-swipe px-1.5 py-1 text-3xl sm:text-4xl" : "text-2xl sm:text-3xl",
        )}
      >
        {value}
      </dd>
    </div>
  );
}

/** The latest published statement, fed from the printer once when the page opens. */
export function StatementPrintout({
  summary,
}: {
  summary: PublicFinancialSummary | null;
}) {
  return (
    <div className="printer">
      <div className="printer-head w-full" aria-hidden="true" />
      <div className="printer-window mx-3 sm:mx-5">
        <div className="printer-feed fanfold border-b border-b-border">
          <div className="sprocket-rail" aria-hidden="true" />
          <div className="fanfold-body">
            <div className="px-4 pb-4 pt-5 sm:px-6">
              <p className="text-sm font-semibold text-muted-foreground">
                {summary ? "Latest published statement" : "Statements print here"}
              </p>
              <h2 className="mt-1 text-3xl leading-[1.05] sm:text-4xl">
                {summary?.event.title ?? "No statement has been published yet"}
              </h2>
            </div>
            {summary ? (
              <>
                <dl>
                  <Row label="Collected" value={formatMoney(summary.totals.collected)} />
                  <Row label="Spent" value={formatMoney(summary.totals.spent)} />
                  <Row
                    label="Closing balance"
                    value={formatMoney(summary.totals.closingBalance)}
                    emphasis
                  />
                </dl>
                <div className="fanfold-tear mt-3" aria-hidden="true" />
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 sm:px-6">
                  <p className="text-sm text-muted-foreground">
                    Published {formatDate(summary.publishedAt)}
                  </p>
                  <Link
                    href={`/financial-summaries/${summary.event.slug}`}
                    className="focus-ring flex min-h-11 items-center rounded-md text-sm font-bold text-primary underline decoration-2 underline-offset-4 hover:text-primary-hover"
                  >
                    Read the full statement
                  </Link>
                </div>
              </>
            ) : (
              <p className="max-w-[46ch] px-4 pb-6 text-base leading-7 text-muted-foreground sm:px-6">
                An event&apos;s totals appear here after its accounts are
                reconciled and approved for publication.
              </p>
            )}
          </div>
          <div className="sprocket-rail" aria-hidden="true" />
        </div>
      </div>
    </div>
  );
}
