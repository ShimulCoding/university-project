"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import type { ComplaintRecord, PublicEvent } from "@/types";
import { getApiErrorMessage } from "@/lib/api/shared";
import { postFormData } from "@/lib/api/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

type ComplaintFieldErrors = Partial<Record<"eventId" | "subject" | "description" | "evidence", string>>;

export function ComplaintForm({ events, expenseRecordId = "", expenseLabel = null }: { events: PublicEvent[]; expenseRecordId?: string; expenseLabel?: string | null }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const formRef = useRef<HTMLFormElement | null>(null);
  const [fieldErrors, setFieldErrors] = useState<ComplaintFieldErrors>({});
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRoutingPending, startTransition] = useTransition();
  const isBusy = isSubmitting || isRoutingPending;

  const initialEventId = searchParams.get("eventId") ?? "";
  // A concern about one expense line belongs to that line's event, so the event is fixed.
  const linkedEvent = expenseRecordId ? events.find((event) => event.id === initialEventId) : undefined;

  const clearFieldError = (field: keyof ComplaintFieldErrors) => {
    setErrorMessage(null);
    setSuccessMessage(null);
    setFieldErrors((current) => ({
      ...current,
      [field]: undefined,
    }));
  };

  const handleSubmit = async (submitEvent: React.FormEvent<HTMLFormElement>) => {
    submitEvent.preventDefault();

    const formData = new FormData(submitEvent.currentTarget);
    const selectedEventId = formData.get("eventId")?.toString().trim() ?? "";
    const subject = formData.get("subject")?.toString().trim() ?? "";
    const description = formData.get("description")?.toString().trim() ?? "";
    const nextFieldErrors: ComplaintFieldErrors = {};

    if (subject.length < 3) {
      nextFieldErrors.subject = "Subject must be at least 3 characters long.";
    }

    if (description.length < 10) {
      nextFieldErrors.description = "Description must be at least 10 characters long.";
    }

    if (Object.keys(nextFieldErrors).length > 0) {
      setFieldErrors(nextFieldErrors);
      setErrorMessage("Please correct the highlighted complaint details.");
      return;
    }

    if (!selectedEventId) {
      formData.delete("eventId");
    } else {
      formData.set("eventId", selectedEventId);
    }

    // The concern is about one published expense line; the backend checks it belongs to the event.
    if (linkedEvent) {
      formData.set("expenseRecordId", expenseRecordId);
    }

    try {
      setIsSubmitting(true);
      setErrorMessage(null);
      setSuccessMessage(null);
      setFieldErrors({});
      formData.set("subject", subject);
      formData.set("description", description);
      const response = await postFormData<{ complaint: ComplaintRecord }>("/complaints", formData);

      formRef.current?.reset();
      setSuccessMessage("Complaint received. Opening your tracking page...");
      setIsSubmitting(false);
      startTransition(() => {
        router.push(`/complaints?submittedComplaintId=${response.complaint.id}`);
        router.refresh();
      });
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, "Unable to submit the complaint."));
      setIsSubmitting(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-2xl">Submit a complaint</CardTitle>
        <CardDescription>
          Complaints stay private, evidence stays protected, and the routing history is
          preserved internally after submission.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form ref={formRef} className="grid gap-5" onSubmit={handleSubmit}>
          {linkedEvent ? (
            <p className="rounded-lg border border-border bg-panel-muted px-4 py-3 text-sm leading-6">
              This concern is about {expenseLabel ? <strong>{expenseLabel}</strong> : "one expense line"} on the published financial summary. Describe what looks wrong with it.
            </p>
          ) : null}
          <Field
            label="Related event"
            description={linkedEvent ? "This is the event the expense belongs to." : "Optional. Choose an event if your complaint is tied to a specific activity."}
            error={fieldErrors.eventId}
          >
            <Select
              name="eventId"
              defaultValue={initialEventId}
              onChange={() => clearFieldError("eventId")}
              aria-invalid={Boolean(fieldErrors.eventId)}
              options={[
                ...(linkedEvent ? [] : [{ value: "", label: "No specific event selected" }]),
                ...(linkedEvent ? [linkedEvent] : events).map((event) => ({
                  value: event.id,
                  label: event.title,
                })),
              ]}
            />
          </Field>
          <Field
            label="Subject"
            description="Keep the title concise and specific."
            error={fieldErrors.subject}
          >
            <Input
              name="subject"
              placeholder="Summarize the issue"
              minLength={3}
              maxLength={200}
              onChange={() => clearFieldError("subject")}
              aria-invalid={Boolean(fieldErrors.subject)}
              required
            />
          </Field>
          <Field
            label="Description"
            description="Explain what happened, why it matters, and any details the reviewer should consider."
            error={fieldErrors.description}
          >
            <Textarea
              name="description"
              rows={6}
              placeholder="Describe the issue clearly and factually."
              minLength={10}
              maxLength={5000}
              onChange={() => clearFieldError("description")}
              aria-invalid={Boolean(fieldErrors.description)}
              required
            />
          </Field>
          <Field
            label="Evidence file"
            description="Optional. Supported files are handled privately and not exposed in public pages."
            error={fieldErrors.evidence}
          >
            <Input
              name="evidence"
              type="file"
              accept="image/jpeg,image/png,application/pdf"
              multiple
              onChange={() => clearFieldError("evidence")}
              aria-invalid={Boolean(fieldErrors.evidence)}
            />
          </Field>
          {errorMessage ? (
            <div role="alert" className="rounded-lg border border-destructive/15 bg-destructive/5 px-4 py-3 text-sm text-destructive">
              {errorMessage}
            </div>
          ) : null}
          {successMessage ? (
            <div role="status" className="rounded-lg border border-success/15 bg-success-muted px-4 py-3 text-sm text-success">
              {successMessage}
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={isBusy}>
              {isBusy ? "Submitting complaint..." : "Submit complaint"}
            </Button>
            <span className="text-sm text-muted-foreground">
              Complaint evidence and routing notes remain protected after submission.
            </span>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
