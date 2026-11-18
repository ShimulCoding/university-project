import Link from "next/link";
import type { PublicFinancialSummary } from "@/types";
import { formatDate, formatMoney } from "@/lib/format";
import { Button } from "@/components/ui/button";

export function PublicSummaryCard({
  summary,
}: {
  summary: PublicFinancialSummary;
}) {
  return (
    <article className="fanfold h-full rounded-sm border-y transition-shadow duration-150 focus-within:shadow-lift hover:shadow-lift">
      <div className="sprocket-rail" aria-hidden="true" />
      <div className="fanfold-body flex min-w-0 flex-col">
        <div className="px-4 pb-4 pt-5 sm:px-6">
          <p className="text-sm text-muted-foreground">
            Published {formatDate(summary.publishedAt)}
          </p>
          <h3 className="mt-1 break-words text-3xl leading-[1.05]">
            <Link
              className="focus-ring rounded-sm hover:text-primary"
              href={`/financial-summaries/${summary.event.slug}`}
            >
              {summary.event.title}
            </Link>
          </h3>
        </div>
        <dl className="flex-1">
          <div className="fanfold-row">
            <dt className="text-sm font-semibold text-muted-foreground">Collected</dt>
            <dd className="print-money text-2xl">{formatMoney(summary.totals.collected)}</dd>
          </div>
          <div className="fanfold-row">
            <dt className="text-sm font-semibold text-muted-foreground">Spent</dt>
            <dd className="print-money text-2xl">{formatMoney(summary.totals.spent)}</dd>
          </div>
          <div className="fanfold-row">
            <dt className="text-sm font-bold">Closing balance</dt>
            <dd className="print-money highlighted px-1.5 py-1 text-2xl">
              {formatMoney(summary.totals.closingBalance)}
            </dd>
          </div>
        </dl>
        <div className="px-4 py-4 sm:px-6">
          <Button asChild variant="outline" size="sm">
            <Link href={`/financial-summaries/${summary.event.slug}`}>Open details</Link>
          </Button>
        </div>
      </div>
      <div className="sprocket-rail" aria-hidden="true" />
    </article>
  );
}
