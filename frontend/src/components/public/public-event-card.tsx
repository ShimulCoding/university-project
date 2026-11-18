import Link from "next/link";
import { CheckCircle2, KeyRound, UsersRound } from "lucide-react";
import type { PublicEvent } from "@/types";
import {
  formatDate,
  formatEnumLabel,
  getEventStatusTone,
  getWindowStateTone,
  isRegistrationOpen,
} from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

type StudentEventContext = {
  isSignedIn: boolean;
  registrationByEventId: Record<string, string>;
};

/** An event listing laid out as a ticket, with its date on the tear-off stub. */
export function PublicEventCard({
  event,
  studentCtx,
}: {
  event: PublicEvent;
  studentCtx?: StudentEventContext | undefined;
}) {
  const registrationId = studentCtx?.registrationByEventId[event.id];
  const open = isRegistrationOpen(event);
  const [day, month, year] = formatDate(event.schedule.startsAt).split(" ");
  return (
    <article className="ticket h-full">
      <div className="ticket-stub">
        <span className="print-figure text-4xl sm:text-5xl">{day}</span>
        <span className="mt-2 text-sm font-bold leading-tight">{month}</span>
        <span className="text-sm leading-tight text-muted-foreground">{year}</span>
      </div>
      <div className="flex min-w-0 flex-col p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={getEventStatusTone(event.status)}>
            {formatEnumLabel(event.status)}
          </Badge>
          {event.status === "REGISTRATION_CLOSED" ? null : (
            <Badge variant={getWindowStateTone(event.registrationWindow.state)}>
              Registration {formatEnumLabel(event.registrationWindow.state)}
            </Badge>
          )}
        </div>
        <h3 className="mt-3 break-words text-3xl leading-[1.05]">
          <Link
            className="focus-ring rounded-sm hover:text-primary"
            href={`/events/${event.slug}`}
          >
            {event.title}
          </Link>
        </h3>
        <p className="mt-2 line-clamp-2 text-sm leading-6 text-muted-foreground">
          {event.description ??
            "Discover the program and check its registration details."}
        </p>
        <div className="mt-auto pt-4">
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
            <span className="flex items-center gap-1.5 font-semibold text-foreground">
              <UsersRound className="h-4 w-4" aria-hidden="true" />
              {event.seatsRemaining === null
                ? `${event.registeredCount} registrations`
                : `${event.seatsRemaining} seats remaining`}
            </span>
            <span>Window closes {formatDate(event.registrationWindow.closesAt)}</span>
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {registrationId ? (
              <Button asChild size="sm">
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
            <Button
              asChild
              variant={open || registrationId ? "outline" : "default"}
              size="sm"
            >
              <Link href={`/events/${event.slug}`}>View details</Link>
            </Button>
          </div>
          <Link
            className="focus-ring mt-2 flex min-h-11 w-fit items-center gap-2 rounded-md text-sm font-medium text-muted-foreground hover:text-foreground"
            href={`/dashboard/events/${event.slug}`}
          >
            <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
            Event team sign in
          </Link>
        </div>
      </div>
    </article>
  );
}
