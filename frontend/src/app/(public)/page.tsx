import Link from "next/link";
import { ArrowRight, FileCheck2, LockKeyhole, ReceiptText, UsersRound } from "lucide-react";

import { listPublicEvents, listPublicFinancialSummaries } from "@/lib/api/public";
import { getEventCardContext } from "@/lib/api/student";
import { formatDate, formatMoney } from "@/lib/format";
import type { PublicFinancialSummary } from "@/types";
import { PublicEventCard } from "@/components/public/public-event-card";
import { Button } from "@/components/ui/button";

export const dynamic = "force-dynamic";

const steps = [
  { icon: UsersRound, title: "Register", text: "Choose an event and sign in with your Student ID. You get a registration code straight away.", href: "/events", action: "Find an event" },
  { icon: ReceiptText, title: "Pay and send the proof", text: "Pay the way the organizers tell you and upload your receipt. Your page shows when it was accepted.", href: "/my", action: "Open my page" },
  { icon: FileCheck2, title: "See where the money went", text: "After the event everybody can read what was collected and spent, and download the report.", href: "/financial-summaries", action: "Read the summaries" },
];

function LatestSummary({ summary }: { summary: PublicFinancialSummary | null }) {
  const bars = summary
    ? [
        { label: "Collected", value: summary.totals.collected, color: "#b0dbc8" },
        { label: "Spent", value: summary.totals.spent, color: "#cbb992" },
      ]
    : [];
  const maximum = Math.max(...bars.map((bar) => Number(bar.value)), 1);
  return (
    <div className="ledger-scene relative isolate overflow-hidden rounded-[2rem] p-6 text-white shadow-lift sm:p-8">
      <div className="ledger-grid pointer-events-none absolute inset-0 -z-10" />
      <div className="flex items-center justify-between gap-4">
        <div className="text-xs font-medium text-white/65">{summary ? "Newest published accounts" : "Published accounts"}</div>
        <FileCheck2 className="h-5 w-5 text-[#a6dac6]" aria-hidden="true" />
      </div>
      <h2 className="mt-8 max-w-sm font-display text-3xl font-normal leading-tight text-white">
        {summary?.event.title ?? "Nothing is published yet"}
      </h2>
      <p className="mt-3 text-xs leading-6 text-white/65">
        {summary ? `Published ${formatDate(summary.publishedAt)}, amounts in taka` : "After an event, its approved accounts appear here for everybody."}
      </p>
      {summary ? (
        <>
          <div className="mt-7 space-y-5 rounded-2xl border border-white/10 bg-white/[.06] p-5">
            {bars.map((bar) => (
              <div key={bar.label}>
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                  <span className="text-white/70">{bar.label}</span>
                  <span className="font-mono text-base text-white">{formatMoney(bar.value)}</span>
                </div>
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10" aria-hidden="true">
                  <div className="h-full rounded-full" style={{ width: `${(Number(bar.value) / maximum) * 100}%`, backgroundColor: bar.color }} />
                </div>
              </div>
            ))}
          </div>
          <div className="mt-6 flex flex-wrap items-end justify-between gap-4 border-t border-white/15 pt-6">
            <div>
              <div className="text-xs text-white/65">Left over</div>
              <div className="mt-2 break-words text-3xl font-semibold tabular-nums tracking-tight text-[#bde7d6]">{formatMoney(summary.totals.closingBalance)}</div>
            </div>
            <Link
              href={`/financial-summaries/${summary.event.slug}`}
              className="focus-ring flex min-h-11 items-center gap-2 rounded-full border border-white/25 px-4 text-sm font-medium text-white transition-colors hover:bg-white/10"
            >
              See the details
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </>
      ) : null}
    </div>
  );
}

export default async function HomePage() {
  const [eventResult, summaryResult, contextResult] = await Promise.allSettled([listPublicEvents(), listPublicFinancialSummaries(), getEventCardContext()]);
  const events = eventResult.status === "fulfilled" ? eventResult.value : [];
  const summaries = summaryResult.status === "fulfilled" ? summaryResult.value : [];
  const context = contextResult.status === "fulfilled" ? contextResult.value : { isSignedIn: false, registrationByEventId: {} };

  return (
    <main id="main-content" tabIndex={-1}>
      <section className="section-shell grid items-center gap-12 !py-12 sm:!py-16 lg:grid-cols-[1.1fr_1fr] lg:gap-16 lg:!py-20">
        <div>
          <div className="editorial-rule">MU CSE Society</div>
          <h1 className="mt-7 max-w-xl font-display text-5xl font-normal leading-[1.08] tracking-tight sm:text-6xl lg:text-[4.4rem]">
            Great events.
            <br />
            Clear finances.
            <br />
            <span className="italic text-success">Shared trust.</span>
          </h1>
          <p className="mt-7 max-w-lg text-base leading-8 text-muted-foreground sm:text-lg">
            Find an event, register and pay for it, and see how the society&apos;s money was collected and spent.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild size="lg">
              <Link href="/events">See the events <ArrowRight aria-hidden="true" /></Link>
            </Button>
            <Button asChild variant="outline" size="lg">
              <Link href="/financial-summaries">Financial summaries</Link>
            </Button>
          </div>
          <p className="mt-8 flex items-center gap-2 text-xs text-muted-foreground">
            <LockKeyhole className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
            Everybody can read the totals. Students&apos; names and payments stay private.
          </p>
        </div>
        <LatestSummary summary={summaries[0] ?? null} />
      </section>

      <section className="section-shell border-t border-border py-14 sm:py-20">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 className="font-display text-3xl font-normal sm:text-4xl">Events</h2>
          <Link className="focus-ring flex min-h-11 items-center gap-2 rounded-lg text-sm font-semibold text-success" href="/events">
            All events
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
        {events.length > 0 ? (
          <div className="mt-8 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {events.slice(0, 3).map((event) => <PublicEventCard key={event.id} event={event} context={context} />)}
          </div>
        ) : (
          <p className="mt-8 rounded-2xl border border-dashed border-border p-8 text-sm leading-7 text-muted-foreground">
            {eventResult.status === "rejected" ? "The events could not be loaded. Please try again in a moment." : "There is no event yet. New events appear here."}
          </p>
        )}
      </section>

      <section className="border-t border-border bg-panel">
        <div className="section-shell py-14 sm:py-20">
          <h2 className="font-display text-3xl font-normal sm:text-4xl">How it works</h2>
          <ol className="mt-8 grid gap-5 md:grid-cols-3">
            {steps.map(({ icon: Icon, title, text, href, action }) => (
              <li key={title} className="flex flex-col rounded-2xl border border-border bg-canvas p-6">
                <Icon className="h-6 w-6 text-success" aria-hidden="true" />
                <h3 className="mt-5 text-base font-semibold">{title}</h3>
                <p className="mb-4 mt-3 text-sm leading-7 text-muted-foreground">{text}</p>
                <Link href={href} className="focus-ring mt-auto flex min-h-11 w-fit items-center gap-2 rounded-lg text-sm font-semibold text-success">
                  {action}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ol>
        </div>
      </section>
    </main>
  );
}
