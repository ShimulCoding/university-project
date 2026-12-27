import { AlertTriangle, FileCheck2 } from "lucide-react";

import { queryPage } from "@/lib/api/list";
import { listPublicFinancialSummaries } from "@/lib/api/public";
import { ApiError } from "@/lib/api/shared";
import { FilterCard } from "@/components/internal/filter-card";
import { PublicSummaryCard } from "@/components/public/public-summary-card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ListPagination } from "@/components/ui/list-pagination";
import { PageHeader } from "@/components/ui/page-header";
import { StatePanel } from "@/components/ui/state-panel";

export const metadata = { title: "Financial summaries" };
export const dynamic = "force-dynamic";

export default async function FinancialSummariesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const search = typeof params.search === "string" ? params.search.trim().slice(0, 200) || undefined : undefined;

  try {
    const summaries = await listPublicFinancialSummaries({ page: queryPage(params.page), ...(search ? { search } : {}) });
    const { totalItems } = summaries.pagination;
    return (
      <main id="main-content" tabIndex={-1} className="section-shell py-10 sm:py-14">
        <PageHeader title="Financial summaries" description="For each finished event: what was collected, what it was spent on, and what is left. An Approver checks the numbers before they appear here." />
        <div className="mt-8">
          <FilterCard resetHref="/financial-summaries">
            <Field label="Find a summary">
              <Input key={search ?? ""} type="search" name="search" defaultValue={search ?? ""} maxLength={200} placeholder="Part of the event's name" />
            </Field>
          </FilterCard>
        </div>
        <div className="mt-8 flex items-baseline justify-between gap-4">
          <h2 className="text-xl font-semibold">{search ? "Matching summaries" : "All summaries"}</h2>
          <span className="text-xs text-muted-foreground">{totalItems} {totalItems === 1 ? "event" : "events"}, amounts in taka</span>
        </div>
        <div className="mt-5">
          {summaries.length > 0 ? (
            <div className="grid gap-5 lg:grid-cols-2">
              {summaries.map((summary) => <PublicSummaryCard key={summary.id} summary={summary} />)}
            </div>
          ) : (
            <StatePanel
              icon={FileCheck2}
              title={search ? "No matching summaries" : "No summary is published yet"}
              description={search ? "Check the spelling, or press Reset to see all summaries." : "After an event, its accounts are checked and then appear here."}
            />
          )}
        </div>
        <ListPagination pagination={summaries.pagination} />
      </main>
    );
  } catch (error) {
    return (
      <main id="main-content" tabIndex={-1} className="section-shell space-y-8 py-12">
        <PageHeader title="Financial summaries" description="What was collected and spent for each event." />
        <StatePanel icon={AlertTriangle} tone="error" title="The summaries could not be loaded" description={error instanceof ApiError ? error.message : "Please try again in a moment."} />
      </main>
    );
  }
}
