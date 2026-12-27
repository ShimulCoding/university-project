import Link from "next/link";
import { SearchX, UsersRound } from "lucide-react";

import { listEventRegistrations } from "@/lib/api/internal";
import { queryPage } from "@/lib/api/list";
import { getEventWorkspace } from "@/lib/api/workspace";
import { formatDateTime, formatEnumLabel, formatMoney, getPaymentStateTone } from "@/lib/format";
import type { RegistrationPaymentState } from "@/types";
import { EventDownloads } from "@/components/internal/event-downloads";
import { FilterCard } from "@/components/internal/filter-card";
import { RemoveRegistrationForm } from "@/components/internal/remove-registration-form";
import { LoadProblem, NotYourRole, WorkspaceIntro } from "@/components/internal/workspace-page";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ListPagination } from "@/components/ui/list-pagination";
import { Select } from "@/components/ui/select";
import { StatePanel } from "@/components/ui/state-panel";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Registrations" };
export const dynamic = "force-dynamic";

const paymentStates: RegistrationPaymentState[] = ["PAYMENT_PENDING", "PENDING_VERIFICATION", "VERIFIED", "REJECTED"];

export default async function EventRegistrationsPage({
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
  if (!canSee("EVENT_ADMIN", "EVENT_MANAGEMENT_USER", "FINANCIAL_CONTROLLER")) {
    return <NotYourRole>The Event Admin, Event Manager and Finance Controller can see who registered.</NotYourRole>;
  }
  const search = typeof query.search === "string" ? query.search.trim() || undefined : undefined;
  const paymentState = paymentStates.find((state) => state === query.paymentState);
  const basePath = `${workspace.basePath}/registrations`;

  try {
    const canRemove = has("EVENT_ADMIN", "EVENT_MANAGEMENT_USER");
    const canOpenPayments = canSee("EVENT_ADMIN", "FINANCIAL_CONTROLLER");
    const isFree = event.registrationFee !== null && Number(event.registrationFee) === 0;
    const { registrations, countsByPaymentState, pagination } = await listEventRegistrations(event.id, { page: queryPage(query.page), search, paymentState });

    return (
      <div className="flex flex-col gap-6 pb-8">
        <WorkspaceIntro title="Registrations">
          <p>
            {event.registeredCount} registered{event.capacity === null ? "" : ` of ${event.capacity} seats`}.
            {isFree ? " This event is free, so everyone listed here is confirmed." : ""}
          </p>
          {!isFree ? (
            <ul className="mt-5 flex flex-wrap gap-2">
              {paymentStates.map((state) => (
                <li key={state}>
                  <Link
                    href={paymentState === state ? basePath : `${basePath}?paymentState=${state}`}
                    aria-current={paymentState === state ? "true" : undefined}
                    className={`focus-ring flex min-h-11 items-center gap-2 rounded-xl border px-4 text-sm ${paymentState === state ? "border-primary bg-primary/5 font-semibold" : "border-border bg-panel hover:border-primary/30"}`}
                  >
                    <span className="font-semibold tabular-nums">{countsByPaymentState[state] ?? 0}</span>
                    {formatEnumLabel(state)}
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
        </WorkspaceIntro>

        <FilterCard resetHref={basePath}>
          <Field label="Find a student">
            <Input name="search" type="search" defaultValue={search ?? ""} maxLength={120} placeholder="Name, Student ID, email, phone or code" />
          </Field>
          <Field label="Payment">
            <Select
              key={paymentState ?? "all"}
              name="paymentState"
              defaultValue={paymentState ?? ""}
              options={[{ value: "", label: "All" }, ...paymentStates.map((state) => ({ value: state, label: formatEnumLabel(state) }))]}
            />
          </Field>
        </FilterCard>

        <Card className="overflow-hidden">
          <CardHeader>
            <CardTitle className="text-xl">{search || paymentState ? "Matching students" : "Registered students"} ({pagination.totalItems})</CardTitle>
          </CardHeader>
          <CardContent>
            {registrations.length === 0 ? (
              <div>
                <StatePanel
                  icon={search || paymentState ? SearchX : UsersRound}
                  title={search || paymentState ? "Nobody matches" : "Nobody has registered yet"}
                  description={search || paymentState ? "Check the spelling, or press Reset to see everyone." : "Students appear here as soon as they register."}
                />
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Student</TableHead>
                    {isFree ? null : <TableHead>Payment</TableHead>}
                    <TableHead>Contact</TableHead>
                    <TableHead>Registered</TableHead>
                    {canRemove ? <TableHead>Action</TableHead> : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {registrations.map((registration) => (
                    <TableRow key={registration.id}>
                      <TableCell className="min-w-40 align-top">
                        <div className="font-semibold">{registration.participantName}</div>
                        <div className="mt-1 text-xs text-muted-foreground">ID {registration.studentId}</div>
                        <div className="mt-1 font-mono text-xs text-muted-foreground">{registration.registrationCode}</div>
                      </TableCell>
                      {isFree ? null : (
                        <TableCell className="min-w-32 align-top">
                          <Badge variant={getPaymentStateTone(registration.paymentState)}>{formatEnumLabel(registration.paymentState)}</Badge>
                          {registration.latestPaymentProof?.amount ? <div className="mt-2 text-xs text-muted-foreground">{formatMoney(registration.latestPaymentProof.amount)}</div> : null}
                          {canOpenPayments && registration.latestPaymentProof ? (
                            <Link
                              className="focus-ring mt-2 block w-fit rounded text-xs font-medium text-success hover:underline"
                              href={`${workspace.basePath}/payments?state=ALL&search=${encodeURIComponent(registration.registrationCode)}`}
                            >
                              See payment
                            </Link>
                          ) : null}
                        </TableCell>
                      )}
                      <TableCell className="min-w-44 align-top text-sm">
                        <div className="break-all">{registration.email}</div>
                        <div className="mt-1 text-muted-foreground">{registration.phone ?? "No phone"}</div>
                      </TableCell>
                      <TableCell className="align-top text-sm text-muted-foreground">{formatDateTime(registration.createdAt)}</TableCell>
                      {canRemove ? (
                        <TableCell className="align-top">
                          {registration.canRemove ? <RemoveRegistrationForm registrationId={registration.id} name={registration.participantName} /> : <span className="text-xs text-muted-foreground">None</span>}
                        </TableCell>
                      ) : null}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
        <ListPagination pagination={pagination} />
        <EventDownloads downloads={[{ label: "Registrations", path: `/registrations/event/${event.id}/export`, fileName: `registrations-${event.slug}.csv` }]} />
      </div>
    );
  } catch (error) {
    return <LoadProblem what="The registrations" error={error} />;
  }
}
