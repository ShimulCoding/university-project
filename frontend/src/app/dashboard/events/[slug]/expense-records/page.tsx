import Link from "next/link";
import { ReceiptText } from "lucide-react";

import { getApprovedCategories, getExpenseRecord, listExpenseRecords, listOpenExpenseRequests } from "@/lib/api/internal";
import { queryPage } from "@/lib/api/list";
import { getEventWorkspace } from "@/lib/api/workspace";
import { buildRelativeHref } from "@/lib/detail-query";
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";
import { expenseStates, stateOptions } from "@/lib/money-states";
import { ExpenseActions, ExpenseForm } from "@/components/internal/expense-actions";
import { FilterCard } from "@/components/internal/filter-card";
import { SupportingDocumentList } from "@/components/internal/supporting-document-list";
import { ListAndDetails, LoadProblem, NotYourRole, RecordList, WorkspaceIntro } from "@/components/internal/workspace-page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { InfoItem } from "@/components/ui/info-item";
import { ListPagination } from "@/components/ui/list-pagination";
import { Select } from "@/components/ui/select";

export const metadata = { title: "Expenses" };
export const dynamic = "force-dynamic";

export default async function EventExpensesPage({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const workspace = await getEventWorkspace(slug);
  if (!workspace) return null;
  const { event, has, canSee } = workspace;
  if (!canSee("EVENT_ADMIN", "EVENT_MANAGEMENT_USER", "FINANCIAL_CONTROLLER", "ORGANIZATIONAL_APPROVER")) {
    return <NotYourRole>The people who organize the event and look after its money can see the expenses.</NotYourRole>;
  }
  const basePath = `${workspace.basePath}/expense-records`;
  const canWrite = has("FINANCIAL_CONTROLLER");
  const state = stateOptions(expenseStates).find((option) => option.value === query.state)?.value;

  try {
    const [records, openRequests] = await Promise.all([
      listExpenseRecords({ page: queryPage(query.page), eventId: event.id, state }),
      canWrite ? listOpenExpenseRequests(event.id) : [],
    ]);
    const isNew = canWrite && query.new === "1";
    const selectedId = isNew ? undefined : (records.find((record) => record.id === query.expenseRecordId)?.id ?? records[0]?.id);
    const [selected, categories] = await Promise.all([selectedId ? getExpenseRecord(selectedId) : null, isNew ? getApprovedCategories(event.id) : []]);

    return (
      <div className="flex flex-col gap-6 pb-8">
        <WorkspaceIntro title="Expenses" action={canWrite && !isNew ? <Button asChild><Link href={`${basePath}?new=1#details-panel`}>Write down an expense</Link></Button> : undefined}>
          <p>What the event really spent, with the receipts. The Finance Controller writes it down; only paid expenses count in the final accounts.</p>
        </WorkspaceIntro>

        {openRequests.length > 0 && !isNew ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-xl">Approved, but not written down yet</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="divide-y divide-border border-y border-border">
                {openRequests.map((request) => (
                  <li key={request.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                    <span className="min-w-0 break-words"><span className="font-semibold">{request.purpose}</span>, {formatMoney(request.amount)}</span>
                    <Button asChild size="sm" variant="outline"><Link href={`${basePath}?new=1&requestId=${request.id}#details-panel`}>Write it down<span className="sr-only">: {request.purpose}</span></Link></Button>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ) : null}

        {records.pagination.totalItems > 0 || state ? (
          <FilterCard resetHref={basePath}>
            <Field label="Show">
              <Select key={state ?? "all"} name="state" defaultValue={state ?? ""} options={[{ value: "", label: "Everything" }, ...stateOptions(expenseStates)]} />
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
                href: buildRelativeHref(basePath, query, { expenseRecordId: record.id, new: undefined, requestId: undefined }),
                title: record.description,
                detail: `${record.category}, ${record.paidAt ? `paid ${formatDate(record.paidAt)}` : `written down ${formatDate(record.createdAt)}`}`,
                amount: formatMoney(record.amount),
                status: expenseStates[record.state],
              }))}
              empty={{ icon: ReceiptText, title: state ? "Nothing found" : "No expense yet", description: state ? "Choose Everything under Show." : "Expenses appear here when the Finance Controller writes them down." }}
            />
          }
        >
          {isNew ? (
            <Card>
              <CardHeader><CardTitle className="text-xl">Write down an expense</CardTitle></CardHeader>
              <CardContent>
                <ExpenseForm eventId={event.id} requests={openRequests} startWith={typeof query.requestId === "string" ? query.requestId : undefined} categories={categories} goTo={basePath} />
              </CardContent>
            </Card>
          ) : selected ? (
            <div key={selected.id + selected.state} className="space-y-6">
              <Card>
                <CardHeader>
                  <Badge variant={expenseStates[selected.state].tone} className="w-fit">{expenseStates[selected.state].label}</Badge>
                  <CardTitle className="mt-2 whitespace-pre-line text-2xl">{selected.description}</CardTitle>
                  <CardDescription>{expenseStates[selected.state].text}</CardDescription>
                </CardHeader>
                <CardContent className="grid gap-3 sm:grid-cols-2">
                  <InfoItem label="Amount"><span className="text-lg font-semibold">{formatMoney(selected.amount)}</span></InfoItem>
                  <InfoItem label="Category">{selected.category}</InfoItem>
                  <InfoItem label="Paid on">{selected.paidAt ? formatDate(selected.paidAt) : "Not yet"}</InfoItem>
                  <InfoItem label="Written down by">{selected.recordedBy?.fullName ?? "Unknown person"}, {formatDateTime(selected.createdAt)}</InfoItem>
                  {selected.expenseRequest ? (
                    <InfoItem label="Approved request" className="sm:col-span-2">
                      <Link className="focus-ring rounded text-success hover:underline" href={`${workspace.basePath}/expense-requests?requestId=${selected.expenseRequest.id}`}>{selected.expenseRequest.purpose}</Link>, {formatMoney(selected.expenseRequest.amount)}
                    </InfoItem>
                  ) : null}
                </CardContent>
              </Card>
              <SupportingDocumentList documents={selected.documents} title="Receipts" />
              {canWrite && selected.state !== "VOIDED" ? <ExpenseActions expenseRecordId={selected.id} isPaid={selected.state === "SETTLED"} /> : null}
            </div>
          ) : null}
        </ListAndDetails>
        <ListPagination pagination={records.pagination} />
      </div>
    );
  } catch (error) {
    return <LoadProblem what="The expenses" error={error} />;
  }
}
