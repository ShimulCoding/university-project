"use client";

import type { BudgetRequestRecord, ExpenseRequestRecord } from "@/types";
import { apiFetchClient, postEmpty, postFormData } from "@/lib/api/client";
import { pressedButton, readForm } from "@/lib/form-data";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FeedbackMessage, useActionState } from "@/components/internal/action-utils";
import { CategoryField } from "@/components/internal/category-field";
import { DocumentField } from "@/components/internal/document-field";

export type MoneyRequestKind = "budget-requests" | "expense-requests";

/** Makes a request, or corrects `request` while it is a draft or was sent back. */
export function MoneyRequestForm({ kind, eventId, request, categories = [], goTo }: {
  kind: MoneyRequestKind;
  eventId: string;
  request?: BudgetRequestRecord | ExpenseRequestRecord;
  categories?: string[];
  goTo: string;
}) {
  const { feedback, isPending, clearFeedback, runAction } = useActionState();
  const isExpense = kind === "expense-requests";
  const hasDocuments = Boolean(request?.documents.length);

  return (
    <form
      className="grid gap-5"
      onChange={clearFeedback}
      onSubmit={(event) => {
        event.preventDefault();
        const send = pressedButton(event) === "send";
        const data = readForm(event.currentTarget);
        void runAction(
          async () => {
            if (!request) {
              data.set("eventId", eventId);
              if (send) data.set("submit", "true");
              await postFormData(`/requests/${kind}`, data);
              return;
            }
            await apiFetchClient(`/requests/${kind}/${request.id}`, { method: "PATCH", body: data });
            if (send) await postEmpty(`/requests/${kind}/${request.id}/submit`);
          },
          send ? "The request was sent to the Approver." : "Saved. Send it to the Approver when it is ready.",
          goTo,
        );
      }}
    >
      <Field label={isExpense ? "What do you want to buy or pay?" : "What do you need the money for?"}>
        <Input name="purpose" minLength={3} maxLength={200} defaultValue={request?.purpose} placeholder={isExpense ? "Sound system for one day" : "Prizes for the contest"} required />
      </Field>
      <div className="grid gap-5 md:grid-cols-2">
        <Field label="Amount (taka)">
          <Input name="amount" type="number" inputMode="decimal" min="0.01" step="0.01" defaultValue={request?.amount} required />
        </Field>
        {isExpense ? <CategoryField categories={categories} defaultValue={request && "category" in request ? request.category : undefined} /> : null}
      </div>
      <Field label="Why is it needed?" description="Optional, but it helps the Approver to decide.">
        <Textarea name="justification" rows={3} maxLength={2000} defaultValue={request?.justification ?? undefined} />
      </Field>
      <DocumentField
        name="supportingDocument"
        label={hasDocuments ? "More documents" : "Documents"}
        hint={isExpense ? (hasDocuments ? "Optional." : "A price list or an offer.") : "Optional."}
        required={isExpense && !hasDocuments}
      />
      <FeedbackMessage feedback={feedback} />
      <div className="flex flex-wrap gap-3">
        <Button type="submit" value="send" disabled={isPending}>{isPending ? "Saving…" : "Send to the Approver"}</Button>
        <Button type="submit" value="draft" variant="outline" disabled={isPending}>Save for later</Button>
      </div>
    </form>
  );
}
