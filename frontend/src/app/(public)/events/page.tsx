import { AlertTriangle, CalendarRange } from "lucide-react";

import { queryPage } from "@/lib/api/list";
import { listPublicEvents } from "@/lib/api/public";
import { ApiError } from "@/lib/api/shared";
import { getEventCardContext } from "@/lib/api/student";
import { FilterCard } from "@/components/internal/filter-card";
import { PublicEventCard } from "@/components/public/public-event-card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ListPagination } from "@/components/ui/list-pagination";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { StatePanel } from "@/components/ui/state-panel";

export const metadata = { title: "Events" };
export const dynamic = "force-dynamic";

const statusOptions = [
  { value: "", label: "All events" },
  { value: "PUBLISHED", label: "Open to students" },
  { value: "REGISTRATION_CLOSED", label: "Registration closed" },
  { value: "IN_PROGRESS", label: "Happening now" },
  { value: "COMPLETED", label: "Just finished" },
  { value: "CLOSED", label: "Finished, accounts closed" },
];

export default async function PublicEventsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const search = typeof params.search === "string" ? params.search.trim().slice(0, 120) || undefined : undefined;
  const status = statusOptions.find((option) => option.value && option.value === params.status)?.value;
  const isFiltered = Boolean(search || status);

  try {
    const [events, context] = await Promise.all([
      listPublicEvents({ page: queryPage(params.page), ...(search ? { search } : {}), ...(status ? { status } : {}) }),
      getEventCardContext(),
    ]);
    const { totalItems } = events.pagination;
    return (
      <main id="main-content" tabIndex={-1} className="section-shell py-10 sm:py-14">
        <PageHeader title="Events" description="Workshops, competitions and other events of the MU CSE Society. Open events come first." />
        <div className="mt-8">
          <FilterCard resetHref="/events">
            <Field label="Find an event">
              <Input key={search ?? ""} name="search" type="search" defaultValue={search ?? ""} maxLength={120} placeholder="Part of the event's name" />
            </Field>
            <Field label="Event status">
              <Select key={status ?? "all"} name="status" defaultValue={status ?? ""} options={statusOptions} />
            </Field>
          </FilterCard>
        </div>
        <div className="mt-8 flex items-baseline justify-between gap-4">
          <h2 className="text-xl font-semibold">{isFiltered ? "Matching events" : "All events"}</h2>
          <span className="text-xs text-muted-foreground">{totalItems} {totalItems === 1 ? "event" : "events"}</span>
        </div>
        <div className="mt-5">
          {events.length > 0 ? (
            <div className="grid gap-5 lg:grid-cols-2">
              {events.map((event) => <PublicEventCard key={event.id} event={event} context={context} />)}
            </div>
          ) : (
            <StatePanel
              icon={CalendarRange}
              title={isFiltered ? "No matching events" : "There is no event yet"}
              description={isFiltered ? "Check the spelling, or press Reset to see all events." : "New events appear here as soon as they are published."}
            />
          )}
        </div>
        <ListPagination pagination={events.pagination} />
      </main>
    );
  } catch (error) {
    return (
      <main id="main-content" tabIndex={-1} className="section-shell space-y-8 py-12">
        <PageHeader title="Events" description="Events of the MU CSE Society." />
        <StatePanel icon={AlertTriangle} tone="error" title="The events could not be loaded" description={error instanceof ApiError ? error.message : "Please try again in a moment."} />
      </main>
    );
  }
}
