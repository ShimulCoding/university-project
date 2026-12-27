import Link from "next/link";
import { ArrowRight, Banknote, CalendarDays, CheckCircle2, MapPin, UsersRound } from "lucide-react";
import type { PublicEvent } from "@/types";
import { describeRegistration, formatFee, formatSchedule, isRegistrationOpen } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

type StudentEventContext = {
  isSignedIn: boolean;
  registrationByEventId: Record<string, string>;
};
export function PublicEventCard({
  event,
  studentCtx,
}: {
  event: PublicEvent;
  studentCtx?: StudentEventContext | undefined;
}) {
  const registrationId = studentCtx?.registrationByEventId[event.id];
  const open = isRegistrationOpen(event);
  const registration = describeRegistration(event);
  const fee = formatFee(event.registrationFee);
  return (
    <article className="group flex h-full min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-panel shadow-panel transition-colors hover:border-success/40">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 bg-panel-muted px-6 py-4">
        <Badge variant={registration.tone}>{registration.label}</Badge>
        {fee ? (
          <span className="flex items-center gap-2 text-xs font-semibold">
            <Banknote className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            {fee}
          </span>
        ) : null}
      </div>
      <div className="flex flex-1 flex-col p-6">
        <h3 className=" text-2xl font-semibold leading-snug tracking-tight">
          <Link
            className="focus-ring rounded-lg hover:text-success"
            href={`/events/${event.slug}`}
          >
            {event.title}
          </Link>
        </h3>
        <p className="mt-3 line-clamp-3 text-sm leading-7 text-muted-foreground">
          {event.description ??
            "Discover the program and check its registration details."}
        </p>
        <div className="mt-auto pt-6">
          <div className="space-y-2 border-t border-border pt-4 text-xs text-muted-foreground">
            <div className="flex items-center gap-2">
              <CalendarDays className="h-4 w-4 shrink-0" aria-hidden="true" />
              {formatSchedule(event.schedule.startsAt, event.schedule.endsAt)}
            </div>
            {event.venue ? (
              <div className="flex items-center gap-2">
                <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
                {event.venue}
              </div>
            ) : null}
            {registration.detail ? (
              <div className="flex items-center gap-2">
                <UsersRound className="h-4 w-4 shrink-0" aria-hidden="true" />
                {registration.detail}
              </div>
            ) : null}
          </div>
          <div className="mt-5 flex flex-wrap gap-3">
            <Button
              asChild
              variant={open && !registrationId ? "outline" : "default"}
              size="sm"
            >
              <Link href={`/events/${event.slug}`}>
                View details <ArrowRight aria-hidden="true" />
              </Link>
            </Button>
            {registrationId ? (
              <Button asChild size="sm" variant="outline">
                <Link href={`/registrations/${registrationId}`}>
                  <CheckCircle2 aria-hidden="true" />
                  View my registration
                </Link>
              </Button>
            ) : open ? (
              <Button asChild size="sm">
                <Link href={`/events/${event.slug}/register`}>
                  {studentCtx?.isSignedIn
                    ? "Register now"
                    : "Sign in to register"}
                </Link>
              </Button>
            ) : null}
          </div>
        </div>
      </div>
    </article>
  );
}
