"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Eye } from "lucide-react";

import type { ComplaintRecord, PublicEvent } from "@/types";
import { getApiErrorMessage } from "@/lib/api/shared";
import { postFormData } from "@/lib/api/client";
import { checkEvidence, evidenceAccept, evidenceLimitMb } from "@/lib/evidence";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

type FieldErrors = Partial<Record<"subject" | "description" | "evidence", string>>;
const maxFiles = 15;

export function ComplaintForm({ events, initialEventId = "" }: { events: PublicEvent[]; initialEventId?: string | undefined }) {
  const router = useRouter();
  const [eventId, setEventId] = useState(events.some((event) => event.id === initialEventId) ? initialEventId : "");
  const [aboutTeam, setAboutTeam] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRoutingPending, startTransition] = useTransition();
  const isBusy = isSubmitting || isRoutingPending;

  const clear = (field: keyof FieldErrors) => {
    setErrorMessage(null);
    setFieldErrors((current) => ({ ...current, [field]: undefined }));
  };

  const handleSubmit = async (submitEvent: React.FormEvent<HTMLFormElement>) => {
    submitEvent.preventDefault();
    const formData = new FormData(submitEvent.currentTarget);
    const subject = String(formData.get("subject") ?? "").trim();
    const description = String(formData.get("description") ?? "").trim();
    const files = formData.getAll("evidence").filter((file): file is File => file instanceof File && file.size > 0);
    const evidence = checkEvidence(files, maxFiles);
    const errors: FieldErrors = {
      ...(subject.length < 3 ? { subject: "Write at least 3 characters." } : {}),
      ...(description.length < 10 ? { description: "Write at least 10 characters, so the reviewer understands what happened." } : {}),
      ...(evidence ? { evidence } : {}),
    };
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setErrorMessage("Please correct the marked fields.");
      return;
    }

    const body = new FormData();
    if (eventId) body.set("eventId", eventId);
    if (eventId && aboutTeam) body.set("aboutEventTeam", "true");
    body.set("subject", subject);
    body.set("description", description);
    for (const file of files) body.append("evidence", file);
    try {
      setIsSubmitting(true);
      setErrorMessage(null);
      const { complaint } = await postFormData<{ complaint: ComplaintRecord }>("/complaints", body);
      startTransition(() => {
        router.push(`/complaints/${complaint.id}?submitted=1`);
        router.refresh();
      });
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, "Your complaint could not be sent. Nothing was saved, so please try again."));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-2xl">Submit a complaint</CardTitle>
        <CardDescription>You get a reference number, and the answer appears on this site under My complaints.</CardDescription>
      </CardHeader>
      <CardContent>
        <form className="grid gap-5" onSubmit={handleSubmit}>
          <Field label="What is it about?" description="Choose the event if it happened at one.">
            <Select
              name="eventId"
              value={eventId}
              onChange={(event) => {
                setEventId(event.target.value);
                setErrorMessage(null);
              }}
              options={[{ value: "", label: "Something else, not one event" }, ...events.map((event) => ({ value: event.id, label: event.title }))]}
            />
          </Field>
          {eventId ? (
            <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-border bg-panel p-4 text-sm leading-6">
              <input
                type="checkbox"
                name="aboutEventTeam"
                checked={aboutTeam}
                onChange={(event) => setAboutTeam(event.target.checked)}
                className="focus-ring mt-1 h-4 w-4 shrink-0 accent-current"
              />
              <span>
                <span className="font-medium">My complaint is about somebody in this event&apos;s team</span>
                <span className="block text-muted-foreground">The team will not see it. It goes straight to the System Admin.</span>
              </span>
            </label>
          ) : null}
          <p role="status" className="flex items-start gap-3 rounded-xl border border-primary/15 bg-primary/5 p-4 text-sm leading-6">
            <Eye className="mt-1 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span>
              <span className="font-medium">Who can read it: </span>
              {!eventId || aboutTeam
                ? "only you and the System Admin."
                : "you, this event's Event Admin, Approver and Complaint Reviewer, and the System Admin. They see your name."}
            </span>
          </p>
          <Field label="Subject" description="One line, for example: Refund not received." error={fieldErrors.subject}>
            <Input name="subject" minLength={3} maxLength={200} onChange={() => clear("subject")} required />
          </Field>
          <Field label="What happened?" description="When and where it happened, who was involved, and what you would like us to do." error={fieldErrors.description}>
            <Textarea name="description" rows={7} minLength={10} maxLength={5000} onChange={() => clear("description")} required />
          </Field>
          <Field
            label="Photos or documents"
            description={`Optional. JPG, PNG or PDF, up to ${maxFiles} files of ${evidenceLimitMb} MB each. You can add more later.`}
            error={fieldErrors.evidence}
          >
            <Input name="evidence" type="file" accept={evidenceAccept} multiple onChange={() => clear("evidence")} />
          </Field>
          {errorMessage ? (
            <div role="alert" className="rounded-[1rem] border border-destructive/15 bg-destructive/5 px-4 py-3 text-sm text-destructive">{errorMessage}</div>
          ) : null}
          <div>
            <Button type="submit" disabled={isBusy}>{isBusy ? "Sending…" : "Submit complaint"}</Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
