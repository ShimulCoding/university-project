"use client";

import { useState } from "react";

import { postJson } from "@/lib/api/client";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { FeedbackMessage, useActionState } from "@/components/internal/action-utils";

/** Takes a wrong money entry out of the totals. It stays in the list with the reason. */
export function CancelEntry({ endpoint, done }: { endpoint: string; done: string }) {
  const [reason, setReason] = useState("");
  const { feedback, isPending, clearFeedback, runAction } = useActionState();
  return (
    <details className="rounded-2xl border border-border bg-panel p-5">
      <summary className="focus-ring cursor-pointer rounded font-semibold">This entry is wrong</summary>
      <form
        className="mt-4 space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void runAction(() => postJson(endpoint, { reason: reason.trim() }), done);
        }}
      >
        <p className="text-sm leading-6 text-muted-foreground">Cancel it and write it down again. The cancelled entry stays in the list, and this cannot be undone.</p>
        <Field label="What is wrong with it?">
          <Textarea rows={2} minLength={3} maxLength={1000} value={reason} onChange={(event) => { clearFeedback(); setReason(event.target.value); }} required />
        </Field>
        <FeedbackMessage feedback={feedback} />
        <Button type="submit" variant="danger" disabled={isPending}>{isPending ? "Saving…" : "Cancel this entry"}</Button>
      </form>
    </details>
  );
}
