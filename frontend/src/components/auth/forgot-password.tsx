"use client";

import { useState } from "react";
import { KeyRound } from "lucide-react";

import { postJson } from "@/lib/api/client";
import { FeedbackMessage, useActionState } from "@/components/internal/action-utils";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

/** The same for students, event teams and System Admins: the email address is enough. */
export function ForgotPassword({ onBack, helper }: { onBack: () => void; helper: string }) {
  const [sent, setSent] = useState<string | null>(null);
  const { feedback, isPending, runAction } = useActionState({ refresh: false });
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3 rounded-[1rem] border border-border/70 bg-panel-muted px-4 py-3">
        <KeyRound className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        <div className="flex-1">
          <p className="text-sm font-medium">Reset your password</p>
          <p className="mt-0.5 text-xs leading-5 text-muted-foreground">We send a link to the email address of your account.</p>
        </div>
        <button type="button" onClick={onBack} className="focus-ring min-h-11 shrink-0 rounded-lg px-2 text-xs font-medium text-success hover:underline">
          Back to sign in
        </button>
      </div>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          const email = new FormData(event.currentTarget).get("email");
          setSent(null);
          void runAction(async () => {
            setSent((await postJson<{ message: string }>("/auth/forgot-password", { email })).message);
          }, "");
        }}
      >
        <Field label="Email of your account" description="The one you gave when you created your account, or the one your event team uses.">
          <Input name="email" type="email" maxLength={255} autoComplete="email" placeholder="name@example.com" required />
        </Field>
        <FeedbackMessage feedback={sent ? { tone: "success", message: sent } : feedback} />
        <Button type="submit" disabled={isPending}>{isPending ? "Sending…" : "Send reset link"}</Button>
        <p className="text-xs leading-6 text-muted-foreground">No email after a few minutes? {helper}</p>
      </form>
    </div>
  );
}
