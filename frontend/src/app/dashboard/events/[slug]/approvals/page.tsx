import { AlertTriangle, CheckCheck } from "lucide-react";

import { getBudget, getBudgetRequest, getExpenseRequest, listApprovalQueue } from "@/lib/api/internal";
import { queryPage } from "@/lib/api/list";
import { getEventWork, getEventWorkspace } from "@/lib/api/workspace";
import { approvalKinds } from "@/lib/approvals";
import { buildRelativeHref } from "@/lib/detail-query";
import { formatDateTime, formatMoney } from "@/lib/format";
import type { ApprovalQueueItem } from "@/types";
import { ApprovalDecisionForm } from "@/components/internal/approvals-actions";
import { BudgetItemsCard } from "@/components/internal/budget-items";
import { DecisionHistoryCard } from "@/components/internal/decision-history-card";
import { FilterCard } from "@/components/internal/filter-card";
import { amountAboveBudget, MoneySoFar } from "@/components/internal/money-so-far";
import { SupportingDocumentList } from "@/components/internal/supporting-document-list";
import { ListAndDetails, LoadProblem, NotYourRole, RecordList, WorkspaceIntro } from "@/components/internal/workspace-page";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { InfoItem } from "@/components/ui/info-item";
import { ListPagination } from "@/components/ui/list-pagination";
import { Select } from "@/components/ui/select";
import { StatePanel } from "@/components/ui/state-panel";

export const metadata = { title: "Approvals" };
export const dynamic = "force-dynamic";

const kinds = Object.entries(approvalKinds).map(([value, { label }]) => ({ value, label }));

/** What belongs to the chosen item: the plan's lines, or the request's papers and earlier decisions. */
async function ItemPapers({ item }: { item: ApprovalQueueItem }) {
  if (item.entityType === "BUDGET") return <BudgetItemsCard budget={await getBudget(item.entityId)} />;
  const request = item.entityType === "BUDGET_REQUEST" ? await getBudgetRequest(item.entityId) : await getExpenseRequest(item.entityId);
  return (
    <>
      <SupportingDocumentList documents={request.documents} emptyMessage="No document was attached." />
      {request.approvalDecisions.length > 0 ? <DecisionHistoryCard decisions={request.approvalDecisions} /> : null}
    </>
  );
}

export default async function EventApprovalsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const workspace = await getEventWorkspace(slug);
  if (!workspace) return null;
  const { event, has, canSee } = workspace;
  if (!canSee("ORGANIZATIONAL_APPROVER")) return <NotYourRole>Only this event&apos;s Approver decides about budgets and requests.</NotYourRole>;
  const basePath = `${workspace.basePath}/approvals`;
  const kind = kinds.find((item) => item.value === query.kind)?.value;

  try {
    const [queue, work] = await Promise.all([
      listApprovalQueue({ page: queryPage(query.page), eventId: event.id, entityType: kind }),
      getEventWork(slug),
    ]);
    const selected = queue.find((item) => item.entityId === query.id) ?? queue[0] ?? null;
    const above = selected && selected.entityType === "EXPENSE_REQUEST" ? amountAboveBudget(work?.money, selected.amount) : null;

    return (
      <div className="flex flex-col gap-6 pb-8">
        <WorkspaceIntro title="Approvals">
          <p>Budgets and requests that wait for a decision, the oldest first. Read what the money is for, then approve it, send it back, or reject it.</p>
        </WorkspaceIntro>

        {work?.money ? <MoneySoFar money={work.money} /> : null}

        <FilterCard resetHref={basePath}>
          <Field label="Show">
            <Select key={kind ?? "all"} name="kind" defaultValue={kind ?? ""} options={[{ value: "", label: "Everything" }, ...kinds]} />
          </Field>
        </FilterCard>

        <ListAndDetails
          list={
            <RecordList
              title={`Waiting for a decision (${queue.pagination.totalItems})`}
              statusTitle="Kind"
              selectedId={selected?.entityId}
              rows={queue.map((item) => ({
                id: item.entityId,
                href: buildRelativeHref(basePath, query, { id: item.entityId }),
                title: item.summary.purpose,
                detail: `${item.requestedBy?.fullName ?? "Unknown person"}, ${formatDateTime(item.createdAt)}`,
                amount: formatMoney(item.amount),
                status: { label: approvalKinds[item.entityType].label, tone: "info" },
              }))}
              empty={{ icon: CheckCheck, title: "Everything is decided", description: "New budgets and requests appear here when the event team sends them." }}
            />
          }
        >
          {selected ? (
            <div key={selected.entityId} className="space-y-6">
              <Card>
                <CardHeader>
                  <p className="text-sm text-muted-foreground">{approvalKinds[selected.entityType].label}</p>
                  <CardTitle className="text-2xl">{selected.summary.purpose}</CardTitle>
                </CardHeader>
                <CardContent className="grid gap-3 sm:grid-cols-2">
                  <InfoItem label="Amount"><span className="text-lg font-semibold">{formatMoney(selected.amount)}</span></InfoItem>
                  {"category" in selected.summary ? <InfoItem label="Category">{selected.summary.category ?? "Not stated"}</InfoItem> : null}
                  <InfoItem label="Asked by">{selected.requestedBy?.fullName ?? "Unknown person"}</InfoItem>
                  <InfoItem label="Sent">{formatDateTime(selected.createdAt)}</InfoItem>
                  {selected.entityType === "BUDGET" ? null : (
                    <InfoItem label="Why it is needed" className="sm:col-span-2">{selected.summary.justification ?? "No reason was given."}</InfoItem>
                  )}
                </CardContent>
              </Card>
              {above ? (
                <StatePanel icon={AlertTriangle} tone="warning" title="This goes beyond the budget" description={`With this expense the event would spend ${formatMoney(above)} more than the approved budget.`} />
              ) : null}
              <ItemPapers item={selected} />
              {has("ORGANIZATIONAL_APPROVER") ? (
                <ApprovalDecisionForm item={selected} />
              ) : (
                <p className="px-1 text-sm leading-6 text-muted-foreground">Only this event&apos;s Approver can decide.</p>
              )}
            </div>
          ) : null}
        </ListAndDetails>
        <ListPagination pagination={queue.pagination} />
      </div>
    );
  } catch (error) {
    return <LoadProblem what="The approvals" error={error} />;
  }
}
