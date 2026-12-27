"use client";

import { useState } from "react";

import type { AppRole, ComplaintState } from "@/types";
import { postJson } from "@/lib/api/client";
import { formatEnumLabel } from "@/lib/format";
import { FeedbackMessage, useActionState } from "@/components/internal/action-utils";
import { ConfirmButton } from "@/components/internal/confirm-button";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

type Props = { complaintId: string; state: ComplaintState };

/** Answering, and the steps that are possible right now. Nothing else is shown. */
export function ComplaintAnswerCard({ complaintId, state }: Props) {
  const [message, setMessage] = useState("");
  const [tooShort, setTooShort] = useState(false);
  const { feedback, isPending, clearFeedback, runAction } = useActionState();
  const send = (path: string, body: Record<string, string>, success: string) =>
    void runAction(async () => {
      await postJson(`/complaints/${complaintId}/${path}`, body);
      setMessage("");
    }, success);
  const withMessage = (action: (text: string) => void) => {
    const text = message.trim();
    setTooShort(text.length < 3);
    if (text.length >= 3) action(text);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Answer the student</CardTitle>
        <CardDescription>
          {state === "SUBMITTED" ? "Nobody has answered yet. Start the review to tell the student that somebody is looking into it." : "The student reads your message on their complaint page and can write back."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 pt-0">
        {state === "SUBMITTED" ? (
          <Button type="button" variant="outline" disabled={isPending} onClick={() => send("review", {}, "The student can see that the review has started.")}>
            Start review
          </Button>
        ) : null}
        <Field label="Message to the student" error={tooShort ? "Write your answer first." : undefined}>
          <Textarea
            rows={5}
            maxLength={3000}
            value={message}
            onChange={(event) => {
              setMessage(event.target.value);
              setTooShort(false);
              clearFeedback();
            }}
          />
        </Field>
        <FeedbackMessage feedback={feedback} />
        <div className="flex flex-wrap gap-3">
          <Button type="button" disabled={isPending} onClick={() => withMessage((body) => send("messages", { body }, "Your message was sent."))}>
            {isPending ? "Sending…" : "Send message"}
          </Button>
          {state === "RESOLVED" ? null : (
            <Button type="button" variant="secondary" disabled={isPending} onClick={() => withMessage((reply) => send("resolve", { reply }, "Sent and marked as answered."))}>
              Send as final answer
            </Button>
          )}
        </div>
        {state === "RESOLVED" ? (
          <ConfirmButton
            variant="outline"
            isPending={isPending}
            question="After closing, neither side can write here any more. The student can still read everything."
            confirmLabel="Close it"
            onConfirm={() => send("close", {}, "The complaint is closed.")}
          >
            Close complaint
          </ConfirmButton>
        ) : (
          <p className="text-xs leading-5 text-muted-foreground">A final answer marks the complaint as answered. If the student writes again, it opens again.</p>
        )}
      </CardContent>
    </Card>
  );
}

export function PassComplaintCard({ complaintId, passTo }: { complaintId: string; passTo: AppRole[] }) {
  const [toRoleCode, setToRoleCode] = useState<AppRole>(passTo[0]!);
  const [note, setNote] = useState("");
  const { feedback, isPending, clearFeedback, runAction } = useActionState();
  const toAdmin = toRoleCode === "SYSTEM_ADMIN";

  return (
    <details className="rounded-2xl border border-border bg-panel p-5">
      <summary className="focus-ring cursor-pointer rounded text-sm font-semibold">Pass it to somebody else</summary>
      <form
        className="mt-4 space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void runAction(
            () => postJson(`/complaints/${complaintId}/${toAdmin ? "escalate" : "route"}`, { ...(toAdmin ? {} : { toRoleCode }), note: note.trim() || undefined }),
            `Passed to the ${formatEnumLabel(toRoleCode)}.`,
          );
        }}
      >
        <Field label="To" description={toAdmin ? "The event team can still read it, but only the System Admin can answer until they hand it back." : undefined}>
          <Select
            value={toRoleCode}
            onChange={(event) => {
              setToRoleCode(event.target.value as AppRole);
              clearFeedback();
            }}
            options={passTo.map((role) => ({ value: role, label: formatEnumLabel(role) }))}
          />
        </Field>
        <Field label="Note for colleagues" description="The student does not see this.">
          <Textarea
            rows={3}
            minLength={toAdmin ? 3 : undefined}
            maxLength={1000}
            required={toAdmin}
            value={note}
            onChange={(event) => {
              setNote(event.target.value);
              clearFeedback();
            }}
          />
        </Field>
        <FeedbackMessage feedback={feedback} />
        <Button type="submit" variant="outline" disabled={isPending}>{isPending ? "Saving…" : "Pass it on"}</Button>
      </form>
    </details>
  );
}
