import Link from "next/link";
import { CalendarRange } from "lucide-react";

import { getMissingEventTeamRoles, isSystemAdmin } from "@/lib/access";
import { listManagedEvents } from "@/lib/api/internal";
import { queryPage } from "@/lib/api/list";
import { getCurrentUser } from "@/lib/api/student";
import { getManagedEvent } from "@/lib/api/workspace";
import { buildRelativeHref } from "@/lib/detail-query";
import { describeRegistration, formatEnumLabel, formatFee, formatSchedule, getEventStatusTone } from "@/lib/format";
import { EventEditForm, EventStatusControl, EventTeamManagement } from "@/components/internal/events-actions";
import { FilterCard } from "@/components/internal/filter-card";
import { ListAndDetails, LoadProblem, RecordList, WorkspaceIntro } from "@/components/internal/workspace-page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { InfoItem } from "@/components/ui/info-item";
import { Input } from "@/components/ui/input";
import { ListPagination } from "@/components/ui/list-pagination";
import { Select } from "@/components/ui/select";

export const metadata = { title: "Events and teams" };
export const dynamic = "force-dynamic";

const basePath = "/dashboard/events";
const statusOptions = [
  { value: "", label: "All events" },
  ...["DRAFT", "PUBLISHED", "REGISTRATION_CLOSED", "IN_PROGRESS", "COMPLETED", "CLOSED", "ARCHIVED"].map((value) => ({ value, label: formatEnumLabel(value) })),
];

export default async function DashboardEventsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!isSystemAdmin(await getCurrentUser())) return null;
  const params = await searchParams;
  const status = statusOptions.find((option) => option.value && option.value === params.status)?.value;
  const search = typeof params.search === "string" ? params.search.trim() || undefined : undefined;

  try {
    const events = await listManagedEvents({ page: queryPage(params.page), status, search });
    const selected = typeof params.eventId === "string"
      ? events.find((event) => event.id === params.eventId) ?? (await getManagedEvent(params.eventId))
      : events[0] ?? null;

    return (
      <div className="flex flex-col gap-6 pb-8">
        <WorkspaceIntro title="Events and teams" action={<Button asChild><Link href="/dashboard/new-event">Create new event</Link></Button>}>
          <p>Create an event, choose its team, and publish it when the details are right. From then on the team runs it from its own pages.</p>
        </WorkspaceIntro>

        <FilterCard resetHref={basePath}>
          <Field label="Search events">
            <Input key={search ?? ""} name="search" type="search" defaultValue={search ?? ""} maxLength={120} placeholder="Part of the event's name" />
          </Field>
          <Field label="Event status">
            <Select key={status ?? "all"} name="status" defaultValue={status ?? ""} options={statusOptions} />
          </Field>
        </FilterCard>

        <ListAndDetails
          list={
            <RecordList
              title="Events"
              description="Choose one to see its details and its team."
              amountTitle="Registered"
              selectedId={selected?.id}
              rows={events.map((event) => {
                const missing = getMissingEventTeamRoles(event);
                return {
                  id: event.id,
                  href: buildRelativeHref(basePath, params, { eventId: event.id }),
                  title: event.title,
                  detail: missing.length > 0 ? `Nobody is ${missing.map(formatEnumLabel).join(", ")} yet` : formatSchedule(event.schedule.startsAt, event.schedule.endsAt),
                  amount: event.registeredCount,
                  status: { label: formatEnumLabel(event.status), tone: getEventStatusTone(event.status) },
                };
              })}
              empty={{
                icon: CalendarRange,
                title: search || status ? "No matching events" : "There is no event yet",
                description: search || status ? "Check the spelling, or press Reset to see all events." : "Press Create new event to make the first one.",
              }}
            />
          }
        >
          {selected ? (
            <>
              <Card>
                <CardHeader>
                  <Badge variant={getEventStatusTone(selected.status)} className="w-fit">{formatEnumLabel(selected.status)}</Badge>
                  <CardTitle className="mt-2 break-words text-2xl">{selected.title}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-5 pt-0">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <InfoItem label="When">{formatSchedule(selected.schedule.startsAt, selected.schedule.endsAt)}</InfoItem>
                    <InfoItem label="Where">{selected.venue ?? "Not stated yet"}</InfoItem>
                    <InfoItem label="Entry fee">{formatFee(selected.registrationFee) ?? "Not stated yet"}</InfoItem>
                    <InfoItem label="Registration">
                      {describeRegistration(selected).label}
                      <span className="block text-xs font-normal text-muted-foreground">
                        {selected.registeredCount} registered{selected.capacity === null ? ", no seat limit" : ` of ${selected.capacity} seats`}
                      </span>
                    </InfoItem>
                  </div>
                  <div className="flex flex-wrap gap-3">
                    <Button asChild size="sm" variant="outline"><Link href={`/dashboard/events/${selected.slug}`}>Look inside</Link></Button>
                    {selected.status !== "DRAFT" && selected.status !== "ARCHIVED" ? (
                      <Button asChild size="sm" variant="outline"><Link href={`/events/${selected.slug}`}>Public page</Link></Button>
                    ) : null}
                  </div>
                </CardContent>
              </Card>
              {selected.status === "DRAFT" ? <EventStatusControl key={`status-${selected.id}`} event={selected} /> : null}
              <EventTeamManagement key={`team-${selected.id}`} event={selected} />
              {selected.status === "DRAFT" ? <EventEditForm key={`edit-${selected.id}`} event={selected} /> : null}
            </>
          ) : null}
        </ListAndDetails>
        <ListPagination pagination={events.pagination} />
      </div>
    );
  } catch (error) {
    return <LoadProblem what="The events" error={error} />;
  }
}
