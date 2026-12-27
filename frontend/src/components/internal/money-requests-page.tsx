import Link from "next/link";
import { FileQuestion } from "lucide-react";

import { getApprovedCategories, getBudgetRequest, getExpenseRequest, listBudgetRequests, listExpenseRequests } from "@/lib/api/internal";
import { queryPage } from "@/lib/api/list";
import { getEventWorkspace } from "@/lib/api/workspace";
import { buildRelativeHref } from "@/lib/detail-query";
import { formatDateTime, formatMoney } from "@/lib/format";
import { expenseStates, requestStates, stateOptions } from "@/lib/money-states";
import type { ExpenseRequestRecord } from "@/types";
import { DecisionHistoryCard } from "@/components/internal/decision-history-card";
import { FilterCard } from "@/components/internal/filter-card";
import { MoneyRequestForm, type MoneyRequestKind } from "@/components/internal/money-request-form";
import { SupportingDocumentList } from "@/components/internal/supporting-document-list";
import { ListAndDetails, LoadProblem, NotYourRole, RecordList, WorkspaceIntro } from "@/components/internal/workspace-page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { InfoItem } from "@/components/ui/info-item";
import { ListPagination } from "@/components/ui/list-pagination";
import { Select } from "@/components/ui/select";

type Query = Record<string, string | string[] | undefined>;

const words: Record<MoneyRequestKind, { path: string; title: string; one: string; intro: string; approved: string }> = {
  "budget-requests": {
    path: "/funding-requests",
    title: "Funding requests",
    one: "funding request",
    intro: "Ask for money the event does not have yet. The Approver decides. When the money arrives, the Finance Controller writes it down under Other income.",
    approved: "The Approver agreed. When the money arrives, the Finance Controller writes it down under Other income.",
  },
  "expense-requests": {
    path: "/expense-requests",
    title: "Expense requests",
    one: "expense request",
    intro: "Ask before you spend. After the Approver agrees, the Finance Controller pays it and writes it down under Expenses.",
    approved: "The Approver agreed. The Finance Controller pays it and writes it down under Expenses.",
  },
};

export async function MoneyRequestsPage({ kind, slug, query }: { kind: MoneyRequestKind; slug: string; query: Query }) {
  const workspace = await getEventWorkspace(slug);
  if (!workspace) return null;
  const { event, user, has, canSee } = workspace;
  const { path, title, one, intro, approved } = words[kind];
  if (!canSee("EVENT_ADMIN", "EVENT_MANAGEMENT_USER", "FINANCIAL_CONTROLLER", "ORGANIZATIONAL_APPROVER")) {
    return <NotYourRole>The people who organize the event and look after its money can see these requests.</NotYourRole>;
  }
  const basePath = workspace.basePath + path;
  const isExpense = kind === "expense-requests";
  const canAsk = has("EVENT_ADMIN", "EVENT_MANAGEMENT_USER");
  const state = stateOptions(requestStates).find((option) => option.value === query.state)?.value;

  try {
    const filters = { page: queryPage(query.page), eventId: event.id, state };
    const requests = await (isExpense ? listExpenseRequests(filters) : listBudgetRequests(filters));
    const isNew = canAsk && (query.new === "1" || (requests.pagination.totalItems === 0 && !state));
    const selectedId = isNew ? undefined : (requests.find((request) => request.id === query.requestId)?.id ?? requests[0]?.id);
    const selected = selectedId ? await (isExpense ? getExpenseRequest(selectedId) : getBudgetRequest(selectedId)) : null;
    const open = selected?.state === "DRAFT" || selected?.state === "RETURNED";
    const canChange = open && canAsk && selected?.requestedBy?.id === user.id;
    const categories = isExpense && (isNew || canChange) ? await getApprovedCategories(event.id) : [];
    const expense = isExpense ? (selected as ExpenseRequestRecord | null) : null;
    const records = expense?.expenseRecords.filter((record) => record.state !== "VOIDED") ?? [];

    return (
      <div className="flex flex-col gap-6 pb-8">
        <WorkspaceIntro title={title} action={canAsk && !isNew ? <Button asChild><Link href={`${basePath}?new=1#details-panel`}>New {one}</Link></Button> : undefined}>
          <p>{intro}</p>
        </WorkspaceIntro>

        {requests.pagination.totalItems > 0 || state ? (
          <FilterCard resetHref={basePath}>
            <Field label="Show">
              <Select key={state ?? "all"} name="state" defaultValue={state ?? ""} options={[{ value: "", label: "Everything" }, ...stateOptions(requestStates)]} />
            </Field>
          </FilterCard>
        ) : null}

        <ListAndDetails
          list={
            <RecordList
              title="Requests"
              selectedId={selectedId}
              rows={requests.map((request) => ({
                id: request.id,
                href: buildRelativeHref(basePath, query, { requestId: request.id, new: undefined }),
                title: request.purpose,
                detail: `${request.requestedBy?.fullName ?? "Unknown person"}, ${formatDateTime(request.createdAt)}`,
                amount: formatMoney(request.amount),
                status: requestStates[request.state],
              }))}
              empty={{ icon: FileQuestion, title: state ? "Nothing found" : "No request yet", description: state ? "Choose Everything under Show." : "Requests of the event team appear here." }}
            />
          }
        >
          {isNew ? (
            <Card>
              <CardHeader><CardTitle className="text-xl">New {one}</CardTitle></CardHeader>
              <CardContent><MoneyRequestForm kind={kind} eventId={event.id} categories={categories} goTo={basePath} /></CardContent>
            </Card>
          ) : selected ? (
            <div key={selected.id + selected.updatedAt} className="space-y-6">
              <Card>
                <CardHeader>
                  <Badge variant={requestStates[selected.state].tone} className="w-fit">{requestStates[selected.state].label}</Badge>
                  <CardTitle className="mt-2 text-2xl">{selected.purpose}</CardTitle>
                  <CardDescription>{selected.state === "APPROVED" ? approved : requestStates[selected.state].text}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <InfoItem label="Amount"><span className="text-lg font-semibold">{formatMoney(selected.amount)}</span></InfoItem>
                    {expense ? <InfoItem label="Category">{expense.category}</InfoItem> : null}
                    <InfoItem label="Asked by">{selected.requestedBy?.fullName ?? "Unknown person"}, {formatDateTime(selected.createdAt)}</InfoItem>
                    <InfoItem label="Why it is needed" className="sm:col-span-2"><span className="whitespace-pre-line">{selected.justification ?? "No reason was given."}</span></InfoItem>
                  </div>
                  {records.length > 0 ? (
                    <ul className="space-y-2 text-sm">
                      {records.map((record) => (
                        <li key={record.id}>
                          Written down: {formatMoney(record.amount)}, {expenseStates[record.state].label.toLowerCase()}.{" "}
                          <Link className="focus-ring rounded font-medium text-success hover:underline" href={`${workspace.basePath}/expense-records?expenseRecordId=${record.id}`}>Open</Link>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {isExpense && selected.state === "APPROVED" && records.length === 0 && has("FINANCIAL_CONTROLLER") ? (
                    <Button asChild><Link href={`${workspace.basePath}/expense-records?new=1&requestId=${selected.id}`}>Write down the expense</Link></Button>
                  ) : null}
                  {(selected.state === "SUBMITTED" || selected.state === "PENDING_REVIEW") && has("ORGANIZATIONAL_APPROVER") ? (
                    <Button asChild><Link href={`${workspace.basePath}/approvals?id=${selected.id}`}>Decide about this request</Link></Button>
                  ) : null}
                </CardContent>
              </Card>
              {selected.approvalDecisions.length > 0 ? <DecisionHistoryCard decisions={selected.approvalDecisions} /> : null}
              <SupportingDocumentList documents={selected.documents} />
              {canChange ? (
                <Card>
                  <CardHeader><CardTitle className="text-xl">{selected.state === "RETURNED" ? "Correct it and send it again" : "Change it or send it"}</CardTitle></CardHeader>
                  <CardContent>
                    <MoneyRequestForm kind={kind} eventId={event.id} request={selected} categories={categories} goTo={`${basePath}?requestId=${selected.id}`} />
                  </CardContent>
                </Card>
              ) : open && canAsk ? (
                <p className="px-1 text-sm leading-6 text-muted-foreground">Only {selected.requestedBy?.fullName ?? "the person who made it"} can change this request.</p>
              ) : null}
            </div>
          ) : null}
        </ListAndDetails>
        <ListPagination pagination={requests.pagination} />
      </div>
    );
  } catch (error) {
    return <LoadProblem what="The requests" error={error} />;
  }
}
