"use client";

import { useState } from "react";

import { postJson } from "@/lib/api/client";
import { FeedbackMessage, useActionState } from "@/components/internal/action-utils";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";

export function RemoveRegistrationForm({ registrationId, name }: { registrationId: string; name: string }) {
  const [reason, setReason] = useState("");
  const { feedback, isPending, clearFeedback, runAction } = useActionState();

  return (
    <details>
      <summary className="focus-ring inline-block cursor-pointer rounded text-sm font-medium text-destructive hover:underline">
        Remove<span className="sr-only"> {name}</span>
      </summary>
      <form
        className="mt-3 w-64 space-y-3 whitespace-normal sm:w-80"
        onSubmit={(event) => {
          event.preventDefault();
          void runAction(async () => {
            await postJson(`/registrations/${registrationId}/remove`, { reason: reason.trim() });
          }, "Registration removed.");
        }}
      >
        <Field label="Reason for the student" description="The seat becomes free. The student sees this message and can register again if seats are left.">
          <Textarea
            rows={2}
            value={reason}
            minLength={3}
            maxLength={500}
            placeholder="No payment before the deadline."
            onChange={(event) => {
              setReason(event.target.value);
              clearFeedback();
            }}
            required
          />
        </Field>
        <FeedbackMessage feedback={feedback} />
        <Button type="submit" size="sm" variant="danger" disabled={isPending}>
          {isPending ? "Removing…" : "Remove registration"}
        </Button>
      </form>
    </details>
  );
}
