import { ListPagination } from "@/components/ui/list-pagination";
import { queryPage } from "@/lib/api/list";
import Link from "next/link";
import { AlertTriangle, SearchSlash, ShieldAlert, Receipt, CheckCircle2, CalendarDays, FileText, Tag, TrendingDown } from "lucide-react";

import { getCurrentUser } from "@/lib/api/student";
import { getEventRolesForEvent, isSystemAdmin } from "@/lib/access";
import {
  getExpenseRequest,
  listEventVendors,
  listExpenseRequests,
} from "@/lib/api/internal";
import { apiFetchServer } from "@/lib/api/server";
import { buildRelativeHref } from "@/lib/detail-query";
import { ApiError } from "@/lib/api/shared";
import {
  formatDateTime,
  formatEnumLabel,
  formatMoney,
  getExpenseRecordStateTone,
  getRequestStateTone,
  sumExactMoney,
} from "@/lib/format";
import type { EventVendorRecord, ManagedEvent } from "@/types";
import { QuotationPanel, RouteSummary } from "@/components/internal/direct-payments/quotation-panel";
import { ExpenseRequestForm, RequestEditForm, SubmitRequestButton } from "@/components/internal/requests-actions";
import { DecisionHistoryCard } from "@/components/internal/decision-history-card";
import { FilterCard } from "@/components/internal/filter-card";
import { SupportingDocumentList } from "@/components/internal/supporting-document-list";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { StatePanel } from "@/components/ui/state-panel";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export const dynamic = "force-dynamic";

async function getEventBySlug(slug: string) {
  try {
    const response = await apiFetchServer<{ event: ManagedEvent }>(`/events/manage/${slug}`);
    return response.event;
  } catch {
    return null;
  }
}

export default async function EventExpenseRequestsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const sParams = await searchParams;
  const state = typeof sParams.state === "string" ? sParams.state : undefined;
  const expenseRequestId =
    typeof sParams.expenseRequestId === "string" ? sParams.expenseRequestId : undefined;

  const [user, event] = await Promise.all([getCurrentUser(), getEventBySlug(slug)]);

  if (!user || !event) return null;

  const eventRoles = isSystemAdmin(user) ? ["SYSTEM_ADMIN" as const] : getEventRolesForEvent(user, event.id);
  const canSeeExpenseRequests = isSystemAdmin(user) || eventRoles.includes("EVENT_ADMIN") || eventRoles.includes("ORGANIZATIONAL_APPROVER") || eventRoles.includes("EVENT_MANAGEMENT_USER") || eventRoles.includes("FINANCIAL_CONTROLLER");

  if (!canSeeExpenseRequests) {
    return <StatePanel icon={ShieldAlert} tone="warning" title="Access restricted" description="Your event role does not include access to view expense requests." />;
  }

  const canSubmitRequests = eventRoles.includes("EVENT_ADMIN") || eventRoles.includes("EVENT_MANAGEMENT_USER");

  try {
    const expenseRequests = await listExpenseRequests({ page: queryPage(sParams.page), eventId: event.id, state });
    const eventsArray = [event]; // Lock composer to this event

    const selectedExpenseRequestId =
      expenseRequests.find((request) => request.id === expenseRequestId)?.id ?? expenseRequests[0]?.id;
    const selectedRequest = selectedExpenseRequestId
      ? await getExpenseRequest(selectedExpenseRequestId)
      : null;

    const approvedCount = expenseRequests.filter((r) => r.state === "APPROVED").length;
    const pendingCount = expenseRequests.filter((r) => r.state === "SUBMITTED" || r.state === "PENDING_REVIEW").length;

    const basePath = `/dashboard/events/${slug}/expense-requests`;

    // Controlled events pay vendors through finance, so the owner of an editable draft also needs the approved vendors.
    const controlled = event.directPaymentRequired;
    const editableByUser = Boolean(
      selectedRequest &&
        canSubmitRequests &&
        selectedRequest.requestedBy?.id === user.id &&
        (selectedRequest.state === "DRAFT" || selectedRequest.state === "RETURNED"),
    );
    let approvedVendors: EventVendorRecord[] = [];
    if (controlled && editableByUser) {
      try {
        approvedVendors = (await listEventVendors(event.id)).filter((entry) => entry.state === "APPROVED");
      } catch {
        // The backend stays the authority; the route form explains that no vendor can be chosen.
      }
    }
    // Same counting as finance: other submitted or approved requests for this vendor and category (this page only).
    const countedStates = ["SUBMITTED", "PENDING_REVIEW", "APPROVED"];
    const priorTotal = selectedRequest?.eventVendor
      ? sumExactMoney(
          expenseRequests
            .filter((other) =>
              other.id !== selectedRequest.id &&
              other.route === "VENDOR" &&
              other.eventVendor?.id === selectedRequest.eventVendor?.id &&
              other.category.trim().toLowerCase() === selectedRequest.category.trim().toLowerCase() &&
              countedStates.includes(other.state))
            .map((other) => other.amount),
        )
      : "0.00";

    return (
      <div className="flex flex-col gap-6 pb-8">
        {/* HERO SECTION */}
        <section className="workspace-intro">



          <div className="relative z-10 flex flex-col gap-6 max-w-3xl">
            <div className="flex items-center gap-3 flex-wrap">
              <Badge variant="danger" className="px-3 py-1 font-semibold border-destructive/30 bg-destructive/10 text-destructive">
                <Receipt className="w-3 h-3 mr-1.5 inline-block" />
                Expenditure Pipeline
              </Badge>
              <Badge variant="neutral" className="px-3 py-1 font-semibold border-info/30 bg-info/10 text-info">
                {event.title}
              </Badge>
            </div>

            <h1 className="text-3xl font-semibold leading-tight tracking-tight text-foreground lg:text-4xl">
              Expense Requests
            </h1>

            <p className="text-muted-foreground text-lg leading-relaxed font-normal">
              Initiate, justify, and route expenditure proposals for this event through the multi-tier approval pipeline. Approved requests become the basis for settled expense records in the financial ledger.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Badge variant="neutral" className="bg-panel border-border text-sm py-1.5">
                <TrendingDown className="w-4 h-4 mr-2 inline-block text-destructive" />
                {expenseRequests.length} Request(s)
              </Badge>
              {approvedCount > 0 && (
                <Badge variant="success" className="text-sm py-1.5 border-success/30 bg-success/10">
                  <CheckCircle2 className="w-4 h-4 mr-2 inline-block" />
                  {approvedCount} Approved
                </Badge>
              )}
              {pendingCount > 0 && (
                <Badge variant="warning" className="text-sm py-1.5 border-warning/30 bg-warning/10">
                  {pendingCount} Awaiting Decision
                </Badge>
              )}
            </div>
          </div>
        </section>

        {/* FILTERS */}
        <FilterCard resetHref={basePath}>
          <Field label="Pipeline Stage">
            <Select
              name="state"
              defaultValue={state ?? ""}
              options={[
                { value: "", label: "All Stages" },
                { value: "DRAFT", label: "Draft" },
                { value: "SUBMITTED", label: "Submitted" },
                { value: "PENDING_REVIEW", label: "Pending Review" },
                { value: "APPROVED", label: "Approved" },
                { value: "RETURNED", label: "Returned" },
                { value: "REJECTED", label: "Rejected" },
              ]}
            />
          </Field>
        </FilterCard>

        {/* WORKSPACE */}
        <div className="grid gap-6 2xl:grid-cols-[minmax(0,1fr)_360px] items-start">

          {/* REQUEST QUEUE TABLE */}
          <Card className="border-border bg-panel overflow-hidden flex flex-col h-full">
            <CardHeader className="border-b border-border pb-5">
              <CardTitle className="text-xl tracking-tight">Expenditure Queue</CardTitle>
              <CardDescription>Select a request to review its justification, linked settlements, and approval history.</CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {expenseRequests.length === 0 ? (
                <div className="p-12">
                  <StatePanel
                    icon={SearchSlash}
                    title="No Matching Requests"
                    description="No expense requests match the current filter criteria. Use the form below to initiate a new expenditure proposal."
                    tone="empty"
                  />
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="px-6">Purpose</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                      <TableHead className="text-center">Stage</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {expenseRequests.map((request) => {
                      const isSelected = request.id === selectedExpenseRequestId;
                      return (
                        <TableRow
                          key={request.id}
                          className={`transition-colors ${isSelected ? "bg-highlight-soft hover:bg-highlight-soft border-l-4 border-l-primary" : "hover:bg-muted/30 border-l-4 border-l-transparent"}`}
                        >
                          <TableCell className="align-top px-6 py-4">
                            <Link
                              href={`${buildRelativeHref(basePath, sParams, { expenseRequestId: request.id })}#details-panel`}
                              className={`font-bold transition-colors ${isSelected ? "text-primary" : "text-foreground hover:text-primary"}`}
                              aria-current={isSelected ? "page" : undefined}
                            >
                              {request.purpose}
                            </Link>
                          </TableCell>
                          <TableCell>
                            <span className="font-mono text-xs text-muted-foreground bg-panel-muted px-1.5 py-0.5 rounded">
                              {request.category}
                            </span>
                          </TableCell>
                          <TableCell className="text-right font-mono font-semibold">
                            {formatMoney(request.amount)}
                          </TableCell>
                          <TableCell className="text-center">
                            <Badge variant={getRequestStateTone(request.state)} className="text-xs px-2 py-0.5">
                              {formatEnumLabel(request.state)}
                            </Badge>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          {/* DETAIL PANEL */}
          <div id="details-panel" className="space-y-6">
            {selectedRequest ? (
              <div key={selectedRequest.id} className="space-y-6">

                {/* REQUEST DETAIL CARD */}
                <Card className="border-primary/20 bg-panel relative overflow-hidden">
                  <CardHeader className="pb-4">
                    <div className="flex items-center gap-2 mb-2 flex-wrap">
                      <Badge variant={getRequestStateTone(selectedRequest.state)} className="text-xs px-2 py-1">
                        {formatEnumLabel(selectedRequest.state)}
                      </Badge>
                      <Badge variant="neutral" className="text-xs px-2 py-1">
                        {selectedRequest.category}
                      </Badge>
                    </div>
                    <CardTitle className="text-2xl tracking-tight">Request Detail</CardTitle>
                    <CardDescription className="text-primary/80 font-medium">
                      {selectedRequest.event.title}
                    </CardDescription>
                  </CardHeader>

                  <CardContent className="space-y-5">
                    {/* PURPOSE & JUSTIFICATION */}
                    <div className="rounded-xl border border-border bg-panel p-5">
                      <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground mb-3">
                        <FileText className="h-3 w-3" /> Purpose &amp; Justification
                      </div>
                      <div className="text-base font-semibold text-foreground">
                        {selectedRequest.purpose}
                      </div>
                      <div className="mt-3 text-sm leading-relaxed text-muted-foreground font-normal">
                        {selectedRequest.justification ?? <span className="italic">No additional justification provided.</span>}
                      </div>
                    </div>

                    {/* AMOUNT & DATE */}
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="rounded-xl border border-destructive/20 bg-destructive/5 p-4">
                        <div className="flex items-center gap-2 text-xs font-semibold text-destructive mb-2">
                          <TrendingDown className="h-3 w-3" /> Requested Amount
                        </div>
                        <div className="text-2xl font-semibold text-destructive tracking-tight">
                          {formatMoney(selectedRequest.amount)}
                        </div>
                      </div>
                      <div className="rounded-xl border border-border bg-panel p-4">
                        <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground mb-2">
                          <CalendarDays className="h-3 w-3" /> Filed On
                        </div>
                        <div className="font-mono text-sm text-foreground mt-3">
                          {formatDateTime(selectedRequest.createdAt)}
                        </div>
                      </div>
                    </div>

                    {/* LINKED EXPENSE RECORDS */}
                    {selectedRequest.expenseRecords.length > 0 && (
                      <div>
                        <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground mb-4">
                          <Tag className="h-3 w-3" /> Linked Settlements ({selectedRequest.expenseRecords.length})
                        </div>
                        <div className="space-y-3">
                          {selectedRequest.expenseRecords.map((record) => (
                            <div
                              key={record.id}
                              className="rounded-xl border border-border bg-panel p-4 hover:bg-muted/20 transition-colors"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-3">
                                <div className="font-semibold text-foreground text-sm">{record.category}</div>
                                <Badge variant={getExpenseRecordStateTone(record.state)} className="text-xs px-2 py-0.5">
                                  {formatEnumLabel(record.state)}
                                </Badge>
                              </div>
                              <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                                <span className="font-mono font-semibold text-foreground">{formatMoney(record.amount)}</span>
                                <span className="text-border">•</span>
                                <span>{formatDateTime(record.createdAt)}</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>

                {controlled && !editableByUser ? <RouteSummary request={selectedRequest} /> : null}
                <SupportingDocumentList documents={selectedRequest.documents} />
                <DecisionHistoryCard decisions={selectedRequest.approvalDecisions} />

                {canSubmitRequests &&
                selectedRequest.requestedBy?.id === user.id &&
                (selectedRequest.state === "DRAFT" || selectedRequest.state === "RETURNED") ? (
                  <>
                  {controlled ? (
                    <QuotationPanel
                      key={`${selectedRequest.id}-${selectedRequest.updatedAt}-${selectedRequest.quotations.length}`}
                      request={selectedRequest}
                      approvedVendors={approvedVendors}
                      priorTotal={priorTotal}
                    />
                  ) : null}
                  <RequestEditForm key={selectedRequest.id + selectedRequest.updatedAt} request={selectedRequest} kind="expense-requests" />
                  <SubmitRequestButton
                    endpoint={`/requests/expense-requests/${selectedRequest.id}/submit`}
                    label="Expense request"
                  />
                  </>
                ) : !canSubmitRequests ? (
                  <Card className="border-border bg-panel relative overflow-hidden">
                    <CardHeader>
                      <Badge variant="warning" className="w-fit mb-3 text-xs px-2 py-1">Restricted</Badge>
                      <CardTitle className="text-xl tracking-tight">Read-only overview</CardTitle>
                      <CardDescription className="text-muted-foreground leading-relaxed">
                        Your current role permits inspection of expenditure history and linked settlements, but request creation and submission require Event Management privileges.
                      </CardDescription>
                    </CardHeader>
                  </Card>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>

        {canSubmitRequests ? <ExpenseRequestForm events={eventsArray} controlled={controlled} /> : null}
      <ListPagination pagination={expenseRequests.pagination} />
        </div>
    );
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) {
      return (
        <div className="pt-12">
          <StatePanel
            icon={ShieldAlert}
            title="Access restricted"
            description="Expense request management is restricted to authorized internal operational roles."
            tone="warning"
          />
        </div>
      );
    }

    return (
      <div className="pt-12">
        <StatePanel
          icon={AlertTriangle}
          title="Unable to load this page"
          description={
            error instanceof ApiError
              ? error.message
              : "An unexpected error disrupted the connection to the expenditure pipeline."
          }
          tone="error"
        />
      </div>
    );
  }
}
