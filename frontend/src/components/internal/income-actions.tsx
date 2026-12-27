"use client";

import { useRef, useState } from "react";

import { postJson } from "@/lib/api/client";
import { FinancialSubmission } from "@/lib/api/financial-submission";
import { readForm } from "@/lib/form-data";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { FeedbackMessage, UnconfirmedNote, useActionState } from "@/components/internal/action-utils";
import { CancelEntry } from "@/components/internal/cancel-entry";
import { DocumentField } from "@/components/internal/document-field";

export function IncomeForm({ eventId, goTo }: { eventId: string; goTo: string }) {
  const submission = useRef(new FinancialSubmission());
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [missingProof, setMissingProof] = useState(false);
  const { feedback, isPending, clearFeedback, runAction } = useActionState();

  return (
    <form
      className="space-y-5"
      onChange={() => { clearFeedback(); setMissingProof(false); }}
      onSubmit={(event) => {
        event.preventDefault();
        const data = readForm(event.currentTarget);
        // While unconfirmed the fields are locked and the first entry is sent again as it was.
        if (!unconfirmed && !String(data.get("referenceText") ?? "").trim() && !data.has("evidenceFile")) {
          setMissingProof(true);
          return;
        }
        data.set("eventId", eventId);
        void runAction(async () => {
          try { await submission.current.submit("/payments/income-records", data); }
          finally { setUnconfirmed(submission.current.isUnresolved); }
        }, "Income record created.", goTo);
      }}
    >
      <fieldset disabled={isPending || unconfirmed} className="grid min-w-0 gap-5">
        <Field label="Who gave the money?" description="Everybody can read this name after the accounts are published. Write “A donor” for somebody who does not want that.">
          <Input name="sourceLabel" minLength={2} maxLength={150} placeholder="Alumni Association" required />
        </Field>
        <div className="grid gap-5 md:grid-cols-2">
          <Field label="What kind of money is it?">
            <Select
              name="sourceType"
              options={[
                { value: "SPONSOR", label: "Sponsor" },
                { value: "DONATION", label: "Donation" },
                { value: "UNIVERSITY_SUPPORT", label: "University support" },
                { value: "MANUAL_OTHER", label: "Something else" },
              ]}
            />
          </Field>
          <Field label="Amount (taka)">
            <Input name="amount" type="number" inputMode="decimal" min="0.01" step="0.01" required />
          </Field>
        </div>
        <Field label="Received on">
          <Input name="collectedAt" type="date" />
        </Field>
        <DocumentField name="evidenceFile" label="Receipt or bank slip" hint="A file or a note is needed." />
        <Field label="Note" description="For example the receipt number, or who received the cash." error={missingProof ? "Add a file or write a note, so others can check this entry." : undefined}>
          <Textarea name="referenceText" rows={3} maxLength={2000} />
        </Field>
      </fieldset>
      {unconfirmed ? <UnconfirmedNote /> : null}
      <FeedbackMessage feedback={feedback} />
      <Button type="submit" disabled={isPending}>{isPending ? "Saving…" : unconfirmed ? "Retry same submission" : "Create income record"}</Button>
    </form>
  );
}

export function IncomeActions({ incomeRecordId, isConfirmed }: { incomeRecordId: string; isConfirmed: boolean }) {
  const { feedback, isPending, runAction } = useActionState();
  return (
    <>
      {isConfirmed ? null : (
        <Card>
          <CardHeader>
            <CardTitle className="text-xl">Did the money arrive?</CardTitle>
            <CardDescription>Compare it with the receipt or the bank account first. Only confirmed income counts.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <FeedbackMessage feedback={feedback} />
            <Button type="button" disabled={isPending} onClick={() => void runAction(() => postJson(`/payments/income-records/${incomeRecordId}/verify`, {}), "Confirmed. It counts as received now.")}>
              {isPending ? "Saving…" : "Yes, confirm it"}
            </Button>
          </CardContent>
        </Card>
      )}
      <CancelEntry endpoint={`/payments/income-records/${incomeRecordId}/void`} done="The income was cancelled and does not count any more." />
    </>
  );
}
