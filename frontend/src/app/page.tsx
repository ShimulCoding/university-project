import Link from "next/link";
import { LockKeyhole } from "lucide-react";
import {
  listPublicEvents,
  listPublicFinancialSummaries,
} from "@/lib/api/public";
import { PublicEventCard } from "@/components/public/public-event-card";
import { StatementPrintout } from "@/components/public/statement-printout";
import { PublicPageShell } from "@/components/shell/public-page-shell";
import { Button } from "@/components/ui/button";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const [eventResult, summaryResult] = await Promise.allSettled([
    listPublicEvents(),
    listPublicFinancialSummaries(),
  ]);
  const events = eventResult.status === "fulfilled" ? eventResult.value : [];
  const summaries =
    summaryResult.status === "fulfilled" ? summaryResult.value : [];
  const latestSummary = summaries[0] ?? null;
  const metrics = [
    {
      label: "Public events",
      value:
        eventResult.status === "fulfilled"
          ? eventResult.value.pagination.totalItems
          : "—",
      detail: "Published in the event directory",
    },
    {
      label: "Published reports",
      value:
        summaryResult.status === "fulfilled"
          ? summaryResult.value.pagination.totalItems
          : "—",
      detail: "Latest financial summary per event",
    },
    {
      label: "Open registrations",
      value:
        eventResult.status === "fulfilled"
          ? events.filter((event) => event.registrationWindow.state === "OPEN")
              .length
          : "—",
      detail: "Among the latest listed events",
    },
  ];
  return (
    <PublicPageShell>
      <main id="main-content" tabIndex={-1}>
        <section className="section-shell grid items-start gap-10 pb-12 pt-10 sm:pt-14 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:gap-14 lg:pb-16 lg:pt-16">
          <div className="min-w-0 lg:pt-6">
            <p className="text-base font-semibold text-primary">MU CSE Society</p>
            <h1 className="mt-3 font-display text-7xl leading-[0.92] sm:text-8xl xl:text-[8.5rem]">
              See where every taka went.
            </h1>
            <p className="mt-7 max-w-[52ch] text-lg leading-8 text-muted-foreground">
              Join society events, follow your registration, and read what each
              event collected and spent once its accounts are approved.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button asChild size="lg">
                <Link href="/events">Explore events</Link>
              </Button>
              <Button asChild variant="outline" size="lg">
                <Link href="/financial-summaries">View financial reports</Link>
              </Button>
            </div>
            <p className="mt-7 flex items-center gap-2 text-sm font-medium text-muted-foreground">
              <LockKeyhole className="h-4 w-4 text-success" aria-hidden="true" />
              Open summaries. Protected personal records.
            </p>
          </div>
          <StatementPrintout summary={latestSummary} />
        </section>

        <section
          className="border-y-2 border-foreground bg-panel"
          aria-label="Platform at a glance"
        >
          <dl className="section-shell grid sm:grid-cols-3">
            {metrics.map((metric) => (
              <div
                key={metric.label}
                className="border-b border-border py-6 last:border-b-0 sm:border-b-0 sm:border-r sm:px-6 sm:first:pl-0 sm:last:border-r-0"
              >
                <dt className="text-base font-bold">{metric.label}</dt>
                <dd className="print-figure mt-3 text-6xl">{metric.value}</dd>
                <dd className="mt-3 text-sm text-muted-foreground">{metric.detail}</dd>
              </div>
            ))}
          </dl>
        </section>
        {eventResult.status === "rejected" ||
        summaryResult.status === "rejected" ? (
          <p role="status" className="section-shell mt-4 text-sm text-muted-foreground">
            Some live information is temporarily unavailable. Please try again
            shortly.
          </p>
        ) : null}

        <section className="section-shell py-14 sm:py-20">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <h2 className="font-display text-5xl leading-none sm:text-6xl">
              Find your next event
            </h2>
            <Link
              className="focus-ring flex min-h-11 items-center rounded-md text-sm font-bold text-primary underline decoration-2 underline-offset-4 hover:text-primary-hover"
              href="/events"
            >
              Browse all events
            </Link>
          </div>
          <div className="mt-8 grid gap-5 lg:grid-cols-2">
            {events.slice(0, 4).map((event) => (
              <PublicEventCard key={event.id} event={event} />
            ))}
            {events.length === 0 ? (
              <div className="rounded-lg border border-dashed border-foreground/35 p-8 text-base leading-7 text-muted-foreground lg:col-span-2">
                {eventResult.status === "rejected"
                  ? "The event directory could not be loaded. Open the directory to try again."
                  : "New society events will appear here after publication."}
              </div>
            ) : null}
          </div>
        </section>

        <section className="section-shell grid gap-5 md:grid-cols-2">
          {[
            {
              title: "Your participation",
              detail:
                "Register for an event, submit payment evidence, and follow your own updates.",
              href: "/events",
              action: "Find an event",
            },
            {
              title: "The complete picture",
              detail:
                "Explore approved financial summaries, category breakdowns, and downloadable reports.",
              href: "/financial-summaries",
              action: "Explore the reports",
            },
          ].map(({ title, detail, href, action }) => (
            <div
              key={title}
              className="flex flex-col items-start rounded-lg border-2 border-foreground bg-panel p-6 sm:p-8"
            >
              <h2 className="font-display text-4xl leading-none">{title}</h2>
              <p className="mt-3 max-w-[46ch] flex-1 text-base leading-7 text-muted-foreground">
                {detail}
              </p>
              <Button asChild variant="outline" className="mt-6">
                <Link href={href}>{action}</Link>
              </Button>
            </div>
          ))}
        </section>
      </main>
    </PublicPageShell>
  );
}
