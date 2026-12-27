import Link from "next/link";
import { ArrowRight } from "lucide-react";

import type { RegistrationRecord } from "@/types";
import { formatFee } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

/** How to pay, exactly as the organizers wrote it. */
export function PaymentInstructions({ event }: { event: RegistrationRecord["event"] }) {
  const fee = formatFee(event.registrationFee);
  return (
    <dl className="space-y-4 rounded-[1rem] border border-border/70 bg-panel p-4">
      <div>
        <dt className="text-xs text-muted-foreground">Amount to pay</dt>
        <dd className="mt-1 text-2xl font-semibold">{fee ?? "Not stated"}</dd>
      </div>
      <div>
        <dt className="text-xs text-muted-foreground">How to pay</dt>
        <dd className="mt-1 whitespace-pre-line break-words text-sm leading-6">
          {event.paymentInstructions ?? "The organizers have not written this yet. Ask them before you pay anything."}
        </dd>
      </div>
      {event.contactInfo ? (
        <div>
          <dt className="text-xs text-muted-foreground">Questions about paying</dt>
          <dd className="mt-1 break-words text-sm leading-6">{event.contactInfo}</dd>
        </div>
      ) : null}
    </dl>
  );
}

/** What the student has to do next, in words. */
export function describeNextStep(registration: RegistrationRecord): { title: string; text: string; canPay: boolean; tone: "default" | "success" | "muted" } {
  const { event } = registration;
  if (event.status === "ARCHIVED") {
    return { title: "This event was cancelled or put away", text: "Ask the organizers if you have already paid something.", canPay: false, tone: "muted" };
  }
  if (!registration.paymentRequired) {
    return { title: "Your seat is confirmed", text: "This event is free, so there is nothing to pay. Bring your registration code.", canPay: false, tone: "success" };
  }
  switch (registration.paymentState) {
    case "VERIFIED":
      return { title: "Your payment is confirmed", text: "You are all set. Bring your registration code to the event.", canPay: false, tone: "success" };
    case "PENDING_VERIFICATION":
      return { title: "The Finance Controller is checking your payment", text: "You do not have to do anything now. The result appears on this page.", canPay: false, tone: "muted" };
    case "REJECTED":
      return { title: "Your payment proof was not accepted", text: "Read the reason below, correct it and send a new proof.", canPay: true, tone: "default" };
    default:
      return event.registrationFee === null
        ? { title: "Do you have to pay?", text: "The organizers have not stated a fee. Ask them; if you have to pay, send your payment proof here afterwards.", canPay: true, tone: "default" }
        : { title: "Next: pay the fee and send your proof", text: "Pay first, then send the transaction number or a photo of the receipt.", canPay: true, tone: "default" };
  }
}

export function NextStepCard({ registration }: { registration: RegistrationRecord }) {
  const step = describeNextStep(registration);
  return (
    <Card tone={step.tone}>
      <CardHeader>
        <CardTitle className="text-2xl">{step.title}</CardTitle>
        <p className="text-sm leading-6 text-muted-foreground">{step.text}</p>
      </CardHeader>
      {step.canPay ? (
        <CardContent className="space-y-4 pt-0">
          <PaymentInstructions event={registration.event} />
          <Button asChild>
            <Link href={`/registrations/${registration.id}/payment-proof`}>
              Submit payment proof
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Button>
        </CardContent>
      ) : null}
    </Card>
  );
}
