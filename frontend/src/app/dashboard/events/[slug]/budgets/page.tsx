import Link from "next/link";
import { WalletCards } from "lucide-react";

import { getBudget, listBudgets } from "@/lib/api/internal";
import { queryPage } from "@/lib/api/list";
import { getEventWork, getEventWorkspace } from "@/lib/api/workspace";
import { describeBudget } from "@/lib/budgets";
import { buildRelativeHref } from "@/lib/detail-query";
import { formatDateTime, formatMoney } from "@/lib/format";
import type { BudgetRecord } from "@/types";
import { BudgetItemsCard } from "@/components/internal/budget-items";
import { BudgetPdfDownloadButton } from "@/components/internal/budget-pdf-download-button";
import { BudgetForm, SendBudgetCard } from "@/components/internal/budgets-actions";
import { ListAndDetails, LoadProblem, NotYourRole, RecordList, WorkspaceIntro } from "@/components/internal/workspace-page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { InfoItem } from "@/components/ui/info-item";
import { ListPagination } from "@/components/ui/list-pagination";

export const metadata = { title: "Budget" };
export const dynamic = "force-dynamic";

const nameOf = (budget: BudgetRecord) => (budget.title ? `${budget.title} (version ${budget.version})` : `Version ${budget.version}`);

export default async function EventBudgetPage({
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
  if (!canSee("EVENT_ADMIN", "EVENT_MANAGEMENT_USER", "FINANCIAL_CONTROLLER", "ORGANIZATIONAL_APPROVER")) {
    return <NotYourRole>The people who organize the event and look after its money can see the budget.</NotYourRole>;
  }
  const basePath = `${workspace.basePath}/budgets`;
  const organizes = has("EVENT_ADMIN", "EVENT_MANAGEMENT_USER");

  try {
    const [budgets, work] = await Promise.all([listBudgets({ page: queryPage(query.page), eventId: event.id }), getEventWork(slug)]);
    // Newest first, so the first line of the first page is the version people work on.
    const latest = budgets.pagination.page === 1 ? budgets[0] : undefined;
    const selectedId = budgets.find((budget) => budget.id === query.budgetId)?.id ?? budgets[0]?.id;
    const selected = selectedId ? await getBudget(selectedId) : null;
    const status = selected ? describeBudget(selected) : null;
    const canChange = organizes && selected !== null && selected.id === latest?.id;

    return (
      <div className="flex flex-col gap-6 pb-8">
        <WorkspaceIntro title="Budget">
          <p>
            The event team plans what each thing may cost, and the Approver decides.
            {work?.money?.budget ? ` The event may spend ${formatMoney(work.money.budget)} now.` : " No budget is approved yet."}
          </p>
        </WorkspaceIntro>

        {organizes && budgets.pagination.totalItems === 0 ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-xl">Plan the budget</CardTitle>
              <CardDescription>Write one line for each thing the event has to pay for.</CardDescription>
            </CardHeader>
            <CardContent><BudgetForm eventId={event.id} goTo={basePath} /></CardContent>
          </Card>
        ) : (
          <ListAndDetails
            list={
              <RecordList
                title="Versions"
                description="Every version is kept, so everybody can see what changed."
                selectedId={selectedId}
                rows={budgets.map((budget) => ({
                  id: budget.id,
                  href: buildRelativeHref(basePath, query, { budgetId: budget.id }),
                  title: nameOf(budget),
                  detail: `${budget.createdBy?.fullName ?? "Unknown person"}, ${formatDateTime(budget.createdAt)}`,
                  amount: budget.totalAmount === null ? "Not calculated" : formatMoney(budget.totalAmount),
                  status: describeBudget(budget),
                }))}
                empty={{ icon: WalletCards, title: "No budget yet", description: "The Event Admin or Event Manager plans it and sends it to the Approver." }}
              />
            }
          >
            {selected && status ? (
              <div key={selected.id + selected.state} className="space-y-6">
                <Card>
                  <CardHeader>
                    <Badge variant={status.tone} className="w-fit">{status.label}</Badge>
                    <CardTitle className="mt-2 text-2xl">{nameOf(selected)}</CardTitle>
                    <CardDescription>{status.text}</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <InfoItem label="Total"><span className="text-lg font-semibold">{selected.totalAmount === null ? "Not calculated" : formatMoney(selected.totalAmount)}</span></InfoItem>
                      <InfoItem label="Made by">{selected.createdBy?.fullName ?? "Unknown person"}, {formatDateTime(selected.createdAt)}</InfoItem>
                      {selected.decision ? (
                        <InfoItem label={selected.decision.state === "APPROVED" ? "Approved by" : "Sent back by"} className="sm:col-span-2">
                          {selected.decision.decidedBy?.fullName ?? "Unknown person"}, {formatDateTime(selected.decision.decidedAt)}
                          {selected.decision.comment ? <span className="mt-2 block whitespace-pre-line font-normal">{selected.decision.comment}</span> : null}
                        </InfoItem>
                      ) : null}
                    </div>
                    {selected.state === "APPROVED" ? <BudgetPdfDownloadButton key={selected.id} budget={selected} /> : null}
                    {selected.state === "SUBMITTED" && has("ORGANIZATIONAL_APPROVER") ? (
                      <Button asChild><Link href={`${workspace.basePath}/approvals?id=${selected.id}`}>Decide about this budget</Link></Button>
                    ) : null}
                  </CardContent>
                </Card>
                <BudgetItemsCard budget={selected} />
                {canChange && selected.state === "DRAFT" ? <SendBudgetCard budgetId={selected.id} /> : null}
                {canChange ? (
                  <details open={selected.state === "REVISED"} className="rounded-2xl border border-border bg-panel p-5">
                    <summary className="focus-ring cursor-pointer rounded font-semibold">
                      {selected.state === "DRAFT" ? "Change it" : "Make a new version"}
                    </summary>
                    <p className="mb-6 mt-3 text-sm leading-6 text-muted-foreground">
                      {selected.state === "APPROVED"
                        ? "The approved budget stays valid until the Approver accepts the new version."
                        : `This makes version ${selected.version + 1}. Version ${selected.version} stays in the list.`}
                    </p>
                    <BudgetForm eventId={event.id} budget={selected} goTo={basePath} />
                  </details>
                ) : null}
              </div>
            ) : null}
          </ListAndDetails>
        )}
        <ListPagination pagination={budgets.pagination} />
      </div>
    );
  } catch (error) {
    return <LoadProblem what="The budget" error={error} />;
  }
}
