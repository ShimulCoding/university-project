import type { PublicEvent } from "@/types";
import { describeRegistration, formatFee, formatSchedule } from "@/lib/format";

/** The facts a student needs before deciding: when, where, how much, who to ask. */
export function EventFacts({ event }: { event: PublicEvent }) {
  const registration = describeRegistration(event);
  const isOver = event.status === "COMPLETED" || event.status === "CLOSED";
  const facts = [
    ["When", formatSchedule(event.schedule.startsAt, event.schedule.endsAt)],
    ["Where", event.venue ?? (isOver ? "Not stated" : "To be announced")],
    ["Entry fee", formatFee(event.registrationFee) ?? (isOver ? "Not stated" : "Not stated yet. Ask the organizers.")],
    ["Registration", [registration.label, registration.detail].filter(Boolean).join(". ")],
    ...(event.contactInfo ? [["Questions", event.contactInfo]] : []),
  ];
  return (
    <dl className="divide-y divide-border/60">
      {facts.map(([label, value]) => (
        <div key={label} className="grid gap-1 py-3 sm:grid-cols-[8rem_1fr] sm:gap-4">
          <dt className="text-sm text-muted-foreground">{label}</dt>
          <dd className="break-words text-sm font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
