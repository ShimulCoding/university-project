"use client";

import { useRef, useState } from "react";

import type { EventSummary } from "@/types";
import { postJson } from "@/lib/api/client";
import { FinancialSubmission } from "@/lib/api/financial-submission";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { FeedbackMessage, useActionState } from "@/components/internal/action-utils";

type EventOption = Pick<EventSummary, "id" | "title">;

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

export function IncomeRecordForm({
  events,
}: {
  events: EventOption[];
}) {
  const formRef = useRef<HTMLFormElement | null>(null);
  const submission = useRef(new FinancialSubmission());
  const [unconfirmed, setUnconfirmed] = useState(false);
  const { feedback, isPending, clearFeedback, runAction } = useActionState();

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Record manual income</CardTitle>
        <CardDescription>
          Create sponsor, donation, university support, or other approved event-linked income.
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-0">
        <form
          ref={formRef}
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const formData = new FormData(event.currentTarget);

            void runAction(async () => {
              try { await submission.current.submit("/payments/income-records", formData); }
              finally { setUnconfirmed(submission.current.isUnresolved); }
              formRef.current?.reset();
            }, "Income record created.");
          }}
        >
          <fieldset disabled={isPending || unconfirmed} className="grid min-w-0 gap-4">
          <Field label="Event">
            <Select
              name="eventId"
              onChange={clearFeedback}
              options={events.map((item) => ({
                value: item.id,
                label: item.title,
              }))}
            />
          </Field>
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Source type">
              <Select
                name="sourceType"
                onChange={clearFeedback}
                options={[
                  { value: "SPONSOR", label: "Sponsor" },
                  { value: "DONATION", label: "Donation" },
                  { value: "UNIVERSITY_SUPPORT", label: "University support" },
                  { value: "MANUAL_OTHER", label: "Other approved source" },
                ]}
              />
            </Field>
            <Field label="Amount">
              <Input
                name="amount"
                type="number"
                step="0.01"
                min="0"
                placeholder="e.g. 1500.00"
                onChange={clearFeedback}
                required
              />
            </Field>
          </div>
          <Field label="Source label">
            <Input
              name="sourceLabel"
              placeholder="e.g. Alumni donation batch"
              onChange={clearFeedback}
              required
            />
          </Field>
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Collected date">
              <Input name="collectedAt" type="date" onChange={clearFeedback} />
            </Field>
            <Field label="Evidence file">
              <Input
                name="evidenceFile"
                type="file"
                multiple
                onChange={clearFeedback}
              />
            </Field>
          </div>
          <Field label="Reference note">
            <Textarea
              name="referenceText"
              rows={4}
              placeholder="Add the protected context behind this income record."
              onChange={clearFeedback}
            />
          </Field>
          </fieldset>
          {unconfirmed ? <p role="status" className="text-sm text-muted-foreground">This submission is unconfirmed. Retry it before recording another entry; its details are preserved.</p> : null}
          <FeedbackMessage feedback={feedback} />
          <Button type="submit" disabled={isPending}>
            {isPending ? "Recording income..." : unconfirmed ? "Retry same submission" : "Create income record"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}


export function IncomeRecordStatePanel({
  incomeRecordId,
  allowVerify,
  allowVoid,
}: {
  incomeRecordId: string;
  allowVerify: boolean;
  allowVoid: boolean;
}) {
  const [reason, setReason] = useState("");
  const { feedback, isPending, clearFeedback, runAction } = useActionState();

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Income record state</CardTitle>
        <CardDescription>
          Verify trusted manual income before reconciliation, or void incorrect records without deleting evidence or history.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 pt-0">
        {allowVerify ? (
          <div className="rounded-[1rem] border border-success/15 bg-success-muted px-4 py-4 text-sm leading-6 text-success">
            <div className="font-semibold">Ready to verify</div>
            <div className="mt-1 text-success">
              Confirm this evidence-backed income so it can be counted in the next reconciliation report.
            </div>
            <Button
              type="button"
              className="mt-4"
              disabled={isPending}
              onClick={() => {
                void runAction(
                  () => postJson(`/payments/income-records/${incomeRecordId}/verify`, {}),
                  "Income record verified. Generate a fresh reconciliation report to include it.",
                );
              }}
            >
              {isPending ? "Verifying income..." : "Verify income record"}
            </Button>
          </div>
        ) : null}
        {allowVoid ? (
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();

              void runAction(
                () =>
                  postJson(`/payments/income-records/${incomeRecordId}/void`, {
                    reason: reason.trim(),
                  }),
                "Income record voided.",
              );
            }}
          >
            <Field
              label="Void reason"
              description="Keep the reason specific because this action remains audit-visible."
            >
              <Textarea
                rows={3}
                value={reason}
                onChange={(event) => {
                  setReason(event.target.value);
                  clearFeedback();
                }}
                placeholder="Explain why this income record should no longer count."
                required
              />
            </Field>
            <Button type="submit" variant="danger" disabled={isPending || reason.trim().length < 3}>
              {isPending ? "Voiding record..." : "Void income record"}
            </Button>
          </form>
        ) : (
          <div className="rounded-[1rem] border border-border/70 bg-panel-muted px-4 py-4 text-sm leading-6 text-muted-foreground">
            This income record is already voided or rejected. The audit trail remains available in protected views.
          </div>
        )}
        <FeedbackMessage feedback={feedback} />
      </CardContent>
    </Card>
  );
}
