"use client";

import { postEmpty, postJson } from "@/lib/api/client";
import { Button } from "@/components/ui/button";
import { FeedbackMessage, useActionState } from "@/components/internal/action-utils";
import { ConfirmButton } from "@/components/internal/confirm-button";

/** A button that does one thing on the server and tells how it went. */
export function PostButton({ endpoint, payload, done, question, variant, children }: {
  endpoint: string;
  payload?: Record<string, unknown>;
  done: string;
  /** Asked first when the step is hard to undo. */
  question?: string;
  variant?: "outline" | "danger";
  children: string;
}) {
  const { feedback, isPending, runAction } = useActionState();
  const run = () => void runAction(async () => { await (payload ? postJson(endpoint, payload) : postEmpty(endpoint)); }, done);
  return (
    <div className="space-y-3">
      <FeedbackMessage feedback={feedback} />
      {question ? (
        <ConfirmButton variant={variant} question={question} confirmLabel={`Yes, ${children.charAt(0).toLowerCase()}${children.slice(1)}`} isPending={isPending} onConfirm={run}>{children}</ConfirmButton>
      ) : (
        <Button type="button" variant={variant} disabled={isPending} onClick={run}>{isPending ? "Saving…" : children}</Button>
      )}
    </div>
  );
}
