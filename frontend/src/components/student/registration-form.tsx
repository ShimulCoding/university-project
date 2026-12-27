"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import type { PublicEvent } from "@/types";
import { getApiErrorMessage } from "@/lib/api/shared";
import { postJson } from "@/lib/api/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

type RegistrationFieldErrors = Partial<Record<"studentId" | "phone", string>>;

export function RegistrationForm({ event, accountStudentId }: { event: PublicEvent; accountStudentId: string }) {
  const router = useRouter();
  const [studentId, setStudentId] = useState(accountStudentId);
  const [phone, setPhone] = useState("");
  const [fieldErrors, setFieldErrors] = useState<RegistrationFieldErrors>({});
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRoutingPending, startTransition] = useTransition();
  const isBusy = isSubmitting || isRoutingPending;

  const clearFieldError = (field: keyof RegistrationFieldErrors) => {
    setErrorMessage(null);
    setSuccessMessage(null);
    setFieldErrors((current) => ({
      ...current,
      [field]: undefined,
    }));
  };

  const handleSubmit = async (submitEvent: React.FormEvent<HTMLFormElement>) => {
    submitEvent.preventDefault();
    const trimmedStudentId = studentId.trim();
    const trimmedPhone = phone.trim();
    const nextFieldErrors: RegistrationFieldErrors = {};

    if (trimmedStudentId.length < 3) {
      nextFieldErrors.studentId = "Student ID must be at least 3 characters long.";
    }

    if (trimmedPhone && trimmedPhone.length < 6) {
      nextFieldErrors.phone = "Phone number must be at least 6 characters if provided.";
    }

    if (Object.keys(nextFieldErrors).length > 0) {
      setFieldErrors(nextFieldErrors);
      setErrorMessage("Please correct the highlighted registration details.");
      return;
    }

    try {
      setIsSubmitting(true);
      setErrorMessage(null);
      setSuccessMessage(null);
      setFieldErrors({});
      const response = await postJson<{ registration: { id: string } }>("/registrations", {
        eventId: event.id,
        studentId: trimmedStudentId,
        phone: trimmedPhone || undefined,
      });

      setSuccessMessage("You are registered. Opening your registration…");
      setIsSubmitting(false);

      startTransition(() => {
        router.push(`/registrations/${response.registration.id}`);
        router.refresh();
      });
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, "Unable to create the registration."));
      setIsSubmitting(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-2xl">Create your registration</CardTitle>
        <CardDescription>
          {event.registrationFee !== null && Number(event.registrationFee) === 0
            ? "Check your details. Your seat is confirmed as soon as you register."
            : "Check your details. After registering you will see how to pay and where to send your payment proof."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form className="grid gap-5" onSubmit={handleSubmit}>
          <Field
            label="Student ID"
            description="Use the Student ID registered to your account."
            error={fieldErrors.studentId}
          >
            <Input
              value={studentId}
              onChange={(event) => {
                clearFieldError("studentId");
                setStudentId(event.target.value);
              }}
              placeholder="e.g. 221-15-0001"
              minLength={3}
              maxLength={30}
              aria-invalid={Boolean(fieldErrors.studentId)}
              required
            />
          </Field>
          <Field
            label="Phone number"
            description="Optional. The event team uses it only if they need to reach you."
            error={fieldErrors.phone}
          >
            <Input
              type="tel"
              autoComplete="tel"
              value={phone}
              onChange={(event) => {
                clearFieldError("phone");
                setPhone(event.target.value);
              }}
              placeholder="01XXXXXXXXX"
              minLength={6}
              maxLength={30}
              aria-invalid={Boolean(fieldErrors.phone)}
            />
          </Field>
          {errorMessage ? (
            <div role="alert" className="rounded-[1rem] border border-destructive/15 bg-destructive/5 px-4 py-3 text-sm text-destructive">
              {errorMessage}
            </div>
          ) : null}
          {successMessage ? (
            <div role="status" className="rounded-[1rem] border border-success/15 bg-success-muted px-4 py-3 text-sm text-success">
              {successMessage}
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={isBusy}>
              {isBusy ? "Registering…" : "Register for this event"}
            </Button>
            <span className="text-sm text-muted-foreground">
              Only you and the event team can see this.
            </span>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
