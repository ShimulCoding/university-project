"use client";

import { useRef, useState } from "react";

import type { ExpenseRequestRecord } from "@/types";
import { postJson } from "@/lib/api/client";
import { FinancialSubmission } from "@/lib/api/financial-submission";
import { readForm } from "@/lib/form-data";
import { formatMoney } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { FeedbackMessage, UnconfirmedNote, useActionState } from "@/components/internal/action-utils";
import { CancelEntry } from "@/components/internal/cancel-entry";
import { CategoryField } from "@/components/internal/category-field";
import { DocumentField } from "@/components/internal/document-field";

type OpenRequest = Pick<ExpenseRequestRecord, "id" | "purpose" | "amount" | "category">;

/** Writes down an expense. Choosing an approved request fills in what was agreed. */
export function ExpenseForm({ eventId, requests, startWith, categories, goTo }: {
  eventId: string;
  requests: OpenRequest[];
  startWith?: string | undefined;
  categories: string[];
  goTo: string;
}) {
  const submission = useRef(new FinancialSubmission());
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [requestId, setRequestId] = useState(requests.find((request) => request.id === startWith)?.id ?? "");
  const { feedback, isPending, clearFeedback, runAction } = useActionState();
  const request = requests.find((item) => item.id === requestId);

  return (
    <form
      onChange={clearFeedback}
      onSubmit={(event) => {
        event.preventDefault();
        const data = readForm(event.currentTarget);
        data.set("eventId", eventId);
        if (!requestId) data.delete("expenseRequestId");
        void runAction(async () => {
          try { await submission.current.submit("/requests/expense-records", data); }
          finally { setUnconfirmed(submission.current.isUnresolved); }
        }, "Expense record created.", goTo);
      }}
      className="space-y-5"
    >
      <fieldset disabled={isPending || unconfirmed} className="grid min-w-0 gap-5">
        <Field label="Which approved request is it for?">
          <Select
            name="expenseRequestId"
            value={requestId}
            onChange={(event) => setRequestId(event.target.value)}
            options={[
              { value: "", label: "None, nobody asked for it before" },
              ...requests.map((item) => ({ value: item.id, label: `${item.purpose}, ${formatMoney(item.amount)}` })),
            ]}
          />
        </Field>
        <div key={requestId} className="grid min-w-0 gap-5">
          <Field label="What was bought or paid?" description="Everybody can read this after the accounts are published, so leave out names and phone numbers.">
            <Textarea name="description" rows={2} minLength={3} maxLength={2000} defaultValue={request?.purpose} required />
          </Field>
          <div className="grid gap-5 md:grid-cols-2">
            <Field label="Amount (taka)" description={request ? `${formatMoney(request.amount)} was approved. Write what it really cost.` : undefined}>
              <Input name="amount" type="number" inputMode="decimal" min="0.01" step="0.01" defaultValue={request?.amount} required />
            </Field>
            <CategoryField categories={categories} defaultValue={request?.category} />
          </div>
        </div>
        <Field label="Paid on" description="Leave it empty if it is not paid yet.">
          <Input name="paidAt" type="date" />
        </Field>
        <DocumentField key={request ? "optional" : "needed"} name="supportingDocument" label="Receipt or bill" hint={request ? "You can also leave it out." : "Needed, because there is no approved request."} required={!request} />
      </fieldset>
      {unconfirmed ? <UnconfirmedNote /> : null}
      <FeedbackMessage feedback={feedback} />
      <Button type="submit" disabled={isPending}>{isPending ? "Saving…" : unconfirmed ? "Retry same submission" : "Create expense record"}</Button>
    </form>
  );
}

export function ExpenseActions({ expenseRecordId, isPaid }: { expenseRecordId: string; isPaid: boolean }) {
  const [paidAt, setPaidAt] = useState("");
  const { feedback, isPending, clearFeedback, runAction } = useActionState();
  return (
    <>
      {isPaid ? null : (
        <Card>
          <CardHeader>
            <CardTitle className="text-xl">Is it paid?</CardTitle>
            <CardDescription>Only paid expenses count in the final accounts.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Field label="Paid on" description="Empty means today.">
              <Input type="date" value={paidAt} onChange={(event) => { clearFeedback(); setPaidAt(event.target.value); }} />
            </Field>
            <FeedbackMessage feedback={feedback} />
            <Button
              type="button"
              disabled={isPending}
              onClick={() => void runAction(() => postJson(`/requests/expense-records/${expenseRecordId}/settle`, { paidAt: paidAt || undefined }), "Marked as paid.")}
            >
              {isPending ? "Saving…" : "Mark as paid"}
            </Button>
          </CardContent>
        </Card>
      )}
      <CancelEntry endpoint={`/requests/expense-records/${expenseRecordId}/void`} done="The expense was cancelled and does not count any more." />
    </>
  );
}
