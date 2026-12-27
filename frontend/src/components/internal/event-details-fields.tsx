"use client";

import type { ManagedEvent } from "@/types";
import { fromDateTimeInput, toDateTimeInput } from "@/lib/format";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

type FeeChoice = "UNSTATED" | "FREE" | "PAID";

export type EventDetailsDraft = {
  title: string;
  description: string;
  venue: string;
  startsAt: string;
  endsAt: string;
  registrationOpensAt: string;
  registrationClosesAt: string;
  capacity: string;
  feeChoice: FeeChoice;
  fee: string;
  paymentInstructions: string;
  contactInfo: string;
};

export const emptyEventDetails: EventDetailsDraft = {
  title: "", description: "", venue: "", startsAt: "", endsAt: "", registrationOpensAt: "", registrationClosesAt: "",
  capacity: "", feeChoice: "UNSTATED", fee: "", paymentInstructions: "", contactInfo: "",
};

export function eventDetailsFrom(event: ManagedEvent): EventDetailsDraft {
  const fee = event.registrationFee;
  return {
    title: event.title,
    description: event.description ?? "",
    venue: event.venue ?? "",
    startsAt: toDateTimeInput(event.schedule.startsAt),
    endsAt: toDateTimeInput(event.schedule.endsAt),
    registrationOpensAt: toDateTimeInput(event.registrationWindow.opensAt),
    registrationClosesAt: toDateTimeInput(event.registrationWindow.closesAt),
    capacity: event.capacity === null ? "" : String(event.capacity),
    feeChoice: fee === null ? "UNSTATED" : Number(fee) === 0 ? "FREE" : "PAID",
    fee: fee === null || Number(fee) === 0 ? "" : fee,
    paymentInstructions: event.paymentInstructions ?? "",
    contactInfo: event.contactInfo ?? "",
  };
}

/** The details as the server expects them. Null means "not stated". */
export function toEventDetailsPayload(draft: EventDetailsDraft) {
  const paid = draft.feeChoice === "PAID";
  return {
    title: draft.title.trim(),
    description: draft.description.trim() || null,
    venue: draft.venue.trim() || null,
    startsAt: fromDateTimeInput(draft.startsAt),
    endsAt: fromDateTimeInput(draft.endsAt),
    registrationOpensAt: fromDateTimeInput(draft.registrationOpensAt),
    registrationClosesAt: fromDateTimeInput(draft.registrationClosesAt),
    capacity: draft.capacity ? Number(draft.capacity) : null,
    registrationFee: draft.feeChoice === "UNSTATED" ? null : paid ? draft.fee.trim() : "0",
    paymentInstructions: paid ? draft.paymentInstructions.trim() || null : null,
    contactInfo: draft.contactInfo.trim() || null,
  };
}

export function EventDetailsFields({
  draft,
  onChange,
}: {
  draft: EventDetailsDraft;
  onChange: (changes: Partial<EventDetailsDraft>) => void;
}) {
  const text = (key: Exclude<keyof EventDetailsDraft, "feeChoice">) => ({
    value: draft[key],
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange({ [key]: event.target.value }),
  });
  return (
    <>
      <Field label="Event title">
        <Input {...text("title")} placeholder="CSE Tech Fest 2027" minLength={3} maxLength={150} required />
      </Field>
      <Field label="Description" description="What happens at the event and who it is for. Everyone can read this.">
        <Textarea {...text("description")} rows={4} maxLength={5000} />
      </Field>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Venue" description="Building and room, or the online meeting place.">
          <Input {...text("venue")} placeholder="Gallery 1, Main Building" maxLength={200} />
        </Field>
        <Field label="Contact for questions" description="A name with a phone number or email. Shown on the public page.">
          <Input {...text("contactInfo")} placeholder="Rahim, 01XXXXXXXXX" maxLength={300} />
        </Field>
      </div>
      <fieldset className="min-w-0 space-y-3">
        <legend className="text-sm font-semibold">Dates (Bangladesh time)</legend>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Event starts"><Input type="datetime-local" {...text("startsAt")} /></Field>
          <Field label="Event ends"><Input type="datetime-local" {...text("endsAt")} /></Field>
          <Field label="Registration opens" description="Empty means as soon as the event is published.">
            <Input type="datetime-local" {...text("registrationOpensAt")} />
          </Field>
          <Field label="Registration closes" description="Empty means until you close it yourself.">
            <Input type="datetime-local" {...text("registrationClosesAt")} />
          </Field>
        </div>
      </fieldset>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Seat limit" description="Empty means no limit.">
          <Input type="number" min="1" max="100000" step="1" {...text("capacity")} placeholder="150" />
        </Field>
        <Field label="Entry fee" description="Students see this before they register.">
          <Select
            value={draft.feeChoice}
            onChange={(event) => onChange({ feeChoice: event.target.value as FeeChoice })}
            options={[
              { value: "UNSTATED", label: "Not decided yet" },
              { value: "FREE", label: "Free event" },
              { value: "PAID", label: "Students pay a fee" },
            ]}
          />
        </Field>
      </div>
      {draft.feeChoice === "PAID" ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Fee per student (BDT)">
            <Input type="number" inputMode="decimal" min="0.01" step="0.01" {...text("fee")} placeholder="500" required />
          </Field>
          <Field label="How to pay" description="The number or account, and what to write as reference. Only registered students see this.">
            <Textarea {...text("paymentInstructions")} rows={3} maxLength={1000} placeholder="bKash Send Money to 01XXXXXXXXX. Write your Student ID as the reference." required />
          </Field>
        </div>
      ) : null}
    </>
  );
}
