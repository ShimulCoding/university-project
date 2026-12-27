"use client";

import { useState } from "react";

import { postJson } from "@/lib/api/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { FeedbackMessage, useActionState } from "@/components/internal/action-utils";

export function PaymentDecisionForm({ paymentProofId }: { paymentProofId: string }) {
  const [remark, setRemark] = useState("");
  const [missingReason, setMissingReason] = useState(false);
  const { feedback, isPending, clearFeedback, runAction } = useActionState();

  const decide = (decision: "APPROVE" | "REJECT") => {
    if (decision === "REJECT" && remark.trim().length < 3) {
      setMissingReason(true);
      return;
    }
    void runAction(
      () => postJson(`/payments/proofs/${paymentProofId}/decision`, { decision, remark: remark.trim() || undefined }),
      decision === "APPROVE" ? "Payment accepted. The student can see it now." : "Sent back. The student can read your reason and send a new proof.",
    );
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Your decision</CardTitle>
        <CardDescription>Look for this payment in the event&apos;s own bKash or bank statement first.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 pt-0">
        <Field
          label="Message to the student"
          description="The student reads this. Needed when you do not accept the payment."
          error={missingReason ? "Tell the student what is wrong, so they can correct it." : undefined}
        >
          <Textarea
            rows={3}
            maxLength={1000}
            value={remark}
            onChange={(event) => {
              setRemark(event.target.value);
              setMissingReason(false);
              clearFeedback();
            }}
            placeholder="This transaction number is not in our statement. Please check it and send it again."
          />
        </Field>
        <FeedbackMessage feedback={feedback} />
        <div className="flex flex-wrap gap-3">
          <Button type="button" disabled={isPending} onClick={() => decide("APPROVE")}>
            {isPending ? "Saving…" : "Accept payment"}
          </Button>
          <Button type="button" variant="danger" disabled={isPending} onClick={() => decide("REJECT")}>
            Do not accept
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export function ReopenPaymentCard({ paymentProofId }: { paymentProofId: string }) {
  const [reason, setReason] = useState("");
  const { feedback, isPending, clearFeedback, runAction } = useActionState();

  return (
    <details className="rounded-2xl border border-border bg-panel p-5">
      <summary className="focus-ring cursor-pointer rounded text-sm font-semibold">Was this decision a mistake?</summary>
      <form
        className="mt-4 space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void runAction(
            () => postJson(`/payments/proofs/${paymentProofId}/reopen`, { reason: reason.trim() }),
            "The payment is waiting for a decision again.",
          );
        }}
      >
        <Field label="Why do you take it back?" description="Saved in the audit log. The student does not see it, but their payment shows as being checked again.">
          <Textarea
            rows={2}
            value={reason}
            minLength={3}
            maxLength={1000}
            onChange={(event) => {
              setReason(event.target.value);
              clearFeedback();
            }}
            required
          />
        </Field>
        <FeedbackMessage feedback={feedback} />
        <Button type="submit" variant="outline" disabled={isPending}>
          {isPending ? "Saving…" : "Take the decision back"}
        </Button>
      </form>
    </details>
  );
}
