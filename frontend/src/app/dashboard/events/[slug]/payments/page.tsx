import Link from "next/link";
import { AlertTriangle, CheckCheck, SearchX, ShieldAlert } from "lucide-react";

import { getCurrentUser } from "@/lib/api/student";
import { listPaymentVerificationQueue } from "@/lib/api/internal";
import { queryPage } from "@/lib/api/list";
import { apiFetchServer } from "@/lib/api/server";
import { ApiError } from "@/lib/api/shared";
import { getEventRolesForEvent, isSystemAdmin } from "@/lib/access";
import { buildRelativeHref } from "@/lib/detail-query";
import { compareWithFee, formatDateTime, formatEnumLabel, formatFee, formatMoney, getPaymentStateTone } from "@/lib/format";
import type { ManagedEvent, PaymentProofState } from "@/types";
import { FilterCard } from "@/components/internal/filter-card";
import { PaymentDecisionForm, ReopenPaymentCard } from "@/components/internal/payments-actions";
import { SupportingDocumentList } from "@/components/internal/supporting-document-list";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { InfoItem } from "@/components/ui/info-item";
import { Input } from "@/components/ui/input";
import { ListPagination } from "@/components/ui/list-pagination";
import { Select } from "@/components/ui/select";
import { StatePanel } from "@/components/ui/state-panel";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Student payments" };
export const dynamic = "force-dynamic";

const views: Array<{ value: PaymentProofState | "ALL"; label: string }> = [
  { value: "PENDING_VERIFICATION", label: "Waiting for a decision" },
  { value: "VERIFIED", label: "Accepted" },
  { value: "REJECTED", label: "Not accepted" },
  { value: "ALL", label: "All payments" },
];

async function getEventBySlug(slug: string) {
  try {
    const response = await apiFetchServer<{ event: ManagedEvent }>(`/events/manage/${slug}`);
    return response.event;
  } catch {
    return null;
  }
}

export default async function EventPaymentsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const sParams = await searchParams;
  const search = typeof sParams.search === "string" ? sParams.search : undefined;
  const proofId = typeof sParams.proofId === "string" ? sParams.proofId : undefined;
  const view = views.find((item) => item.value === sParams.state)?.value ?? "PENDING_VERIFICATION";

  const [user, event] = await Promise.all([getCurrentUser(), getEventBySlug(slug)]);
  if (!user || !event) return null;

  const eventRoles = getEventRolesForEvent(user, event.id);
  const canDecide = eventRoles.includes("FINANCIAL_CONTROLLER");
  if (!isSystemAdmin(user) && !canDecide && !eventRoles.includes("EVENT_ADMIN")) {
    return <StatePanel icon={ShieldAlert} tone="warning" title="Not part of your role" description="The Finance Controller and the Event Admin look after student payments." />;
  }

  const basePath = `/dashboard/events/${slug}/payments`;
  const fee = formatFee(event.registrationFee);

  try {
    const proofs = await listPaymentVerificationQueue({ page: queryPage(sParams.page), eventId: event.id, search, state: view });
    const selected = proofs.find((item) => item.id === proofId) ?? proofs[0] ?? null;
    const comparison = selected ? compareWithFee(selected.amount, selected.expectedAmount) : null;

    return (
      <div className="flex flex-col gap-6 pb-8">
        <section className="workspace-intro">
          <h1 className="text-3xl font-semibold leading-tight tracking-tight lg:text-4xl">Student payments</h1>
          <p className="mt-3 max-w-3xl leading-7 text-muted-foreground">
            Compare each proof with the money that really arrived, then accept it or send it back.
            {fee === null ? " This event has no stated fee, so there is no amount to compare with." : ` The fee is ${fee}.`}
          </p>
        </section>

        <FilterCard resetHref={basePath}>
          <Field label="Show">
            <Select key={view} name="state" defaultValue={view} options={views} />
          </Field>
          <Field label="Search">
            <Input name="search" defaultValue={search ?? ""} placeholder="Name, email, registration code or transaction number" />
          </Field>
        </FilterCard>

        <div className="grid items-start gap-6 2xl:grid-cols-[minmax(0,1fr)_400px]">
          <Card className="overflow-hidden">
            <CardHeader>
              <CardTitle className="text-xl">{views.find((item) => item.value === view)?.label} ({proofs.pagination.totalItems})</CardTitle>
              <CardDescription>
                {view === "PENDING_VERIFICATION" ? "The student who has waited longest comes first." : "The newest comes first."}
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {proofs.length === 0 ? (
                <div className="p-6">
                  <StatePanel
                    icon={search ? SearchX : CheckCheck}
                    title={search ? "Nothing found" : view === "PENDING_VERIFICATION" ? "All payments are checked" : "No payments here yet"}
                    description={search ? "Check the spelling or choose another list under Show." : "New payment proofs appear here when students send them."}
                  />
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Student</TableHead>
                      <TableHead>Paid with</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {proofs.map((item) => {
                      const isSelected = item.id === selected?.id;
                      const difference = compareWithFee(item.amount, item.expectedAmount);
                      return (
                        <TableRow key={item.id} className={isSelected ? "bg-primary/5" : undefined}>
                          <TableCell>
                            <Link
                              href={`${buildRelativeHref(basePath, sParams, { proofId: item.id })}#details-panel`}
                              aria-current={isSelected ? "true" : undefined}
                              className="focus-ring rounded font-semibold hover:text-primary"
                            >
                              {item.registration.participantName}
                            </Link>
                            <div className="mt-1 font-mono text-xs text-muted-foreground">{item.registration.registrationCode}</div>
                            {item.sameReference.length > 0 ? <Badge variant="danger" className="mt-2">Same transaction number</Badge> : null}
                          </TableCell>
                          <TableCell>{item.externalChannel}</TableCell>
                          <TableCell className="text-right font-mono font-semibold">
                            {item.amount ? formatMoney(item.amount) : <span className="font-sans text-xs font-normal text-muted-foreground">Not given</span>}
                            {difference && difference.tone !== "success" ? <div className="mt-1 font-sans text-xs font-normal text-destructive">{difference.text}</div> : null}
                          </TableCell>
                          <TableCell>
                            <Badge variant={getPaymentStateTone(item.state)}>{formatEnumLabel(item.state)}</Badge>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          <div id="details-panel" className="scroll-mt-6 space-y-6">
            {selected ? (
              <div key={selected.id} className="space-y-6">
                {selected.sameReference.length > 0 ? (
                  <StatePanel
                    icon={AlertTriangle}
                    tone="error"
                    title="This transaction number was used before"
                    description={`One transfer cannot pay for two registrations. Also used by: ${selected.sameReference
                      .map((use) => (use ? `${use.participantName} (${use.registrationCode}, ${formatEnumLabel(use.state).toLowerCase()})` : "a registration in another event"))
                      .join("; ")}.`}
                  />
                ) : null}
                <Card>
                  <CardHeader>
                    <Badge variant={getPaymentStateTone(selected.state)} className="w-fit">{formatEnumLabel(selected.state)}</Badge>
                    <CardTitle className="mt-2 text-2xl">{selected.registration.participantName}</CardTitle>
                    <CardDescription className="break-all">
                      {selected.registration.registrationCode}, {selected.registration.email}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="grid gap-3 pt-0 sm:grid-cols-2">
                    <InfoItem label="Amount the student paid">
                      <span className="text-lg font-semibold">{selected.amount ? formatMoney(selected.amount) : "Not given"}</span>
                      {comparison ? <span className={`block text-xs ${comparison.tone === "success" ? "text-success" : "text-destructive"}`}>{comparison.text}</span> : null}
                    </InfoItem>
                    <InfoItem label="Event fee">{formatFee(selected.expectedAmount) ?? "Not stated"}</InfoItem>
                    <InfoItem label="Paid with">{selected.externalChannel}</InfoItem>
                    <InfoItem label="Transaction number">
                      <span className="break-all font-mono">{selected.transactionReference ?? "Not given"}</span>
                    </InfoItem>
                    <InfoItem label="Sent">{formatDateTime(selected.submittedAt)}</InfoItem>
                    {selected.reviewedAt ? (
                      <InfoItem label="Decided">
                        {formatDateTime(selected.reviewedAt)}
                        {selected.reviewedBy ? ` by ${selected.reviewedBy.fullName}` : ""}
                      </InfoItem>
                    ) : null}
                    {selected.referenceText ? <InfoItem label="Note from the student" className="sm:col-span-2">{selected.referenceText}</InfoItem> : null}
                    {selected.reviewerRemark ? <InfoItem label="Message sent to the student" className="sm:col-span-2">{selected.reviewerRemark}</InfoItem> : null}
                  </CardContent>
                </Card>

                <SupportingDocumentList documents={selected.documents} title="Receipt" emptyMessage="The student did not attach a file." />

                {!canDecide ? (
                  <p className="px-1 text-sm leading-6 text-muted-foreground">Only this event&apos;s Finance Controller can decide about a payment.</p>
                ) : selected.state === "PENDING_VERIFICATION" ? (
                  <PaymentDecisionForm paymentProofId={selected.id} />
                ) : (
                  <ReopenPaymentCard paymentProofId={selected.id} />
                )}
              </div>
            ) : null}
          </div>
        </div>
        <ListPagination pagination={proofs.pagination} />
      </div>
    );
  } catch (error) {
    return (
      <StatePanel
        icon={AlertTriangle}
        tone="error"
        title="The payments could not be loaded"
        description={error instanceof ApiError ? error.message : "Please try again in a moment."}
      />
    );
  }
}
