import Link from "next/link";
import { Coins } from "lucide-react";

import { getIncomeRecord, listIncomeRecords } from "@/lib/api/internal";
import { queryPage } from "@/lib/api/list";
import { getEventWorkspace } from "@/lib/api/workspace";
import { buildRelativeHref } from "@/lib/detail-query";
import { formatDate, formatDateTime, formatEnumLabel, formatMoney } from "@/lib/format";
import { incomeStates } from "@/lib/money-states";
import { FilterCard } from "@/components/internal/filter-card";
import { IncomeActions, IncomeForm } from "@/components/internal/income-actions";
import { SupportingDocumentList } from "@/components/internal/supporting-document-list";
import { ListAndDetails, LoadProblem, NotYourRole, RecordList, WorkspaceIntro } from "@/components/internal/workspace-page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { InfoItem } from "@/components/ui/info-item";
import { Input } from "@/components/ui/input";
import { ListPagination } from "@/components/ui/list-pagination";

export const metadata = { title: "Other income" };
export const dynamic = "force-dynamic";

export default async function EventIncomePage({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const workspace = await getEventWorkspace(slug);
  if (!workspace) return null;
  const { event, has, canSee } = workspace;
  if (!canSee("EVENT_ADMIN", "FINANCIAL_CONTROLLER")) {
    return <NotYourRole>Only the Finance Controller and the Event Admin can see the income entries. The totals are on the overview page.</NotYourRole>;
  }
  const basePath = `${workspace.basePath}/income-records`;
  const canWrite = has("FINANCIAL_CONTROLLER");
  const search = typeof query.search === "string" ? query.search.trim() || undefined : undefined;

  try {
    const records = await listIncomeRecords({ page: queryPage(query.page), eventId: event.id, search });
    const isNew = canWrite && (query.new === "1" || (records.pagination.totalItems === 0 && !search));
    const selectedId = isNew ? undefined : (records.find((record) => record.id === query.incomeRecordId)?.id ?? records[0]?.id);
    const selected = selectedId ? await getIncomeRecord(selectedId) : null;

    return (
      <div className="flex flex-col gap-6 pb-8">
        <WorkspaceIntro title="Other income" action={canWrite && !isNew ? <Button asChild><Link href={`${basePath}?new=1#details-panel`}>Write down income</Link></Button> : undefined}>
          <p>Money from sponsors, donations and the university. Student fees are counted from the accepted payments, so do not write them down here.</p>
        </WorkspaceIntro>

        {records.pagination.totalItems > 0 || search ? (
          <FilterCard resetHref={basePath}>
            <Field label="Find an entry">
              <Input key={search ?? ""} name="search" maxLength={120} defaultValue={search ?? ""} placeholder="Name of the giver" />
            </Field>
          </FilterCard>
        ) : null}

        <ListAndDetails
          list={
            <RecordList
              title="Written down"
              selectedId={selectedId}
              rows={records.map((record) => ({
                id: record.id,
                href: buildRelativeHref(basePath, query, { incomeRecordId: record.id, new: undefined }),
                title: record.sourceLabel,
                detail: `${formatEnumLabel(record.sourceType)}, ${formatDate(record.collectedAt ?? record.createdAt)}`,
                amount: formatMoney(record.amount),
                status: incomeStates[record.state],
              }))}
              empty={{ icon: Coins, title: search ? "Nothing found" : "No other income yet", description: search ? "Check the spelling, or press Reset." : "Entries of the Finance Controller appear here." }}
            />
          }
        >
          {isNew ? (
            <Card>
              <CardHeader><CardTitle className="text-xl">Write down income</CardTitle></CardHeader>
              <CardContent><IncomeForm eventId={event.id} goTo={basePath} /></CardContent>
            </Card>
          ) : selected ? (
            <div key={selected.id + selected.state} className="space-y-6">
              <Card>
                <CardHeader>
                  <Badge variant={incomeStates[selected.state].tone} className="w-fit">{incomeStates[selected.state].label}</Badge>
                  <CardTitle className="mt-2 text-2xl">{selected.sourceLabel}</CardTitle>
                  <CardDescription>{incomeStates[selected.state].text}</CardDescription>
                </CardHeader>
                <CardContent className="grid gap-3 sm:grid-cols-2">
                  <InfoItem label="Amount"><span className="text-lg font-semibold">{formatMoney(selected.amount)}</span></InfoItem>
                  <InfoItem label="Kind">{formatEnumLabel(selected.sourceType)}</InfoItem>
                  <InfoItem label="Received on">{selected.collectedAt ? formatDate(selected.collectedAt) : "Not stated"}</InfoItem>
                  <InfoItem label="Written down by">{selected.recordedBy?.fullName ?? "Unknown person"}, {formatDateTime(selected.createdAt)}</InfoItem>
                  {selected.verifiedBy ? <InfoItem label="Confirmed by">{selected.verifiedBy.fullName}</InfoItem> : null}
                  <InfoItem label="Note" className="sm:col-span-2"><span className="whitespace-pre-line">{selected.referenceText ?? "None"}</span></InfoItem>
                </CardContent>
              </Card>
              <SupportingDocumentList documents={selected.documents} title="Receipts" />
              {canWrite && selected.state !== "REJECTED" ? <IncomeActions incomeRecordId={selected.id} isConfirmed={selected.state === "VERIFIED"} /> : null}
            </div>
          ) : null}
        </ListAndDetails>
        <ListPagination pagination={records.pagination} />
      </div>
    );
  } catch (error) {
    return <LoadProblem what="The income entries" error={error} />;
  }
}
