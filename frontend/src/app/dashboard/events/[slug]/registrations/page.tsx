import Link from "next/link";
import { AlertTriangle, SearchX, ShieldAlert, UsersRound } from "lucide-react";

import { getEventRolesForEvent, isSystemAdmin } from "@/lib/access";
import { listEventRegistrations } from "@/lib/api/internal";
import { queryPage } from "@/lib/api/list";
import { apiFetchServer } from "@/lib/api/server";
import { ApiError } from "@/lib/api/shared";
import { getCurrentUser } from "@/lib/api/student";
import { formatDateTime, formatEnumLabel, formatMoney, getPaymentStateTone } from "@/lib/format";
import type { ManagedEvent, RegistrationPaymentState } from "@/types";
import { EventDownloads } from "@/components/internal/event-downloads";
import { FilterCard } from "@/components/internal/filter-card";
import { RemoveRegistrationForm } from "@/components/internal/remove-registration-form";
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
  const [{ slug }, query, user] = await Promise.all([params, searchParams, getCurrentUser()]);
  if (!user) return null;
  const search = typeof query.search === "string" ? query.search.trim() || undefined : undefined;
  const paymentState = paymentStates.find((state) => state === query.paymentState);
  const basePath = `/dashboard/events/${slug}/registrations`;

  try {
    const { event } = await apiFetchServer<{ event: ManagedEvent }>(`/events/manage/${slug}`);
    const roles = getEventRolesForEvent(user, event.id);
    if (!roles.some((role) => ["SYSTEM_ADMIN", "EVENT_ADMIN", "EVENT_MANAGEMENT_USER", "FINANCIAL_CONTROLLER"].includes(role))) {
      return <StatePanel icon={ShieldAlert} tone="warning" title="Not part of your role" description="The Event Admin, Event Manager and Finance Controller can see who registered." />;
    }
    const canRemove = !isSystemAdmin(user) && roles.some((role) => role === "EVENT_ADMIN" || role === "EVENT_MANAGEMENT_USER");
    const canOpenPayments = roles.some((role) => role !== "EVENT_MANAGEMENT_USER");
    const isFree = event.registrationFee !== null && Number(event.registrationFee) === 0;
    const { registrations, countsByPaymentState, pagination } = await listEventRegistrations(event.id, { page: queryPage(query.page), search, paymentState });

    return (
      <div className="flex flex-col gap-6 pb-8">
        <section className="workspace-intro">
          <h1 className="text-3xl font-semibold leading-tight tracking-tight lg:text-4xl">Registrations</h1>
          <p className="mt-3 leading-7 text-muted-foreground">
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
        </section>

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
                    <TableHead>Contact</TableHead>
                    <TableHead>Registered</TableHead>
                    {isFree ? null : <TableHead>Payment</TableHead>}
                    {canRemove ? <TableHead>Action</TableHead> : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {registrations.map((registration) => (
                    <TableRow key={registration.id}>
                      <TableCell className="align-top">
                        <div className="font-semibold">{registration.participantName}</div>
                        <div className="mt-1 text-xs text-muted-foreground">ID {registration.studentId}</div>
                        <div className="mt-1 font-mono text-xs text-muted-foreground">{registration.registrationCode}</div>
                      </TableCell>
                      <TableCell className="align-top text-sm">
                        <div className="break-all">{registration.email}</div>
                        <div className="mt-1 text-muted-foreground">{registration.phone ?? "No phone"}</div>
                      </TableCell>
                      <TableCell className="align-top text-sm text-muted-foreground">{formatDateTime(registration.createdAt)}</TableCell>
                      {isFree ? null : (
                        <TableCell className="align-top">
                          <Badge variant={getPaymentStateTone(registration.paymentState)}>{formatEnumLabel(registration.paymentState)}</Badge>
                          {registration.latestPaymentProof?.amount ? <div className="mt-2 text-xs text-muted-foreground">{formatMoney(registration.latestPaymentProof.amount)}</div> : null}
                          {canOpenPayments && registration.latestPaymentProof ? (
                            <Link
                              className="focus-ring mt-2 block w-fit rounded text-xs font-medium text-success hover:underline"
                              href={`/dashboard/events/${slug}/payments?state=ALL&search=${encodeURIComponent(registration.registrationCode)}`}
                            >
                              See payment
                            </Link>
                          ) : null}
                        </TableCell>
                      )}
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
    return (
      <StatePanel
        icon={AlertTriangle}
        tone="error"
        title="The registrations could not be loaded"
        description={error instanceof ApiError ? error.message : "Please try again in a moment."}
      />
    );
  }
}
