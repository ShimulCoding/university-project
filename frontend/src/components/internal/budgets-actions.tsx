"use client";

import { useState } from "react";
import { Plus } from "lucide-react";

import type { BudgetRecord } from "@/types";
import { patchJson, postJson } from "@/lib/api/client";
import { pressedButton } from "@/lib/form-data";
import { formatMoney, sumExactMoney } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { FeedbackMessage, useActionState } from "@/components/internal/action-utils";

type DraftItem = { key: number; category: string; label: string; amount: string; notes: string };

const commonCategories = ["Venue", "Food", "Decoration", "Printing", "Sound and light", "Transport", "Gifts and prizes", "Guests", "Other"];
const isAmount = (value: string) => /^\d+(\.\d{1,2})?$/.test(value.trim());

/** Makes the first budget, or the next version of `budget`. Saving never changes an earlier version. */
export function BudgetForm({ eventId, budget, goTo }: { eventId: string; budget?: BudgetRecord | undefined; goTo: string }) {
  const [title, setTitle] = useState(budget?.title ?? "");
  const [items, setItems] = useState<DraftItem[]>(() =>
    budget?.items.length
      ? budget.items.map((item, key) => ({ key, category: item.category, label: item.label, amount: item.amount, notes: item.notes ?? "" }))
      : [{ key: 0, category: "", label: "", amount: "", notes: "" }],
  );
  const { feedback, isPending, clearFeedback, runAction } = useActionState();
  const total = sumExactMoney(items.map((item) => (isAmount(item.amount) ? item.amount.trim() : "0")));

  const change = (key: number, values: Partial<DraftItem>) => {
    clearFeedback();
    setItems((current) => current.map((item) => (item.key === key ? { ...item, ...values } : item)));
  };

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        const submit = pressedButton(event) === "send";
        const payload = {
          title: title.trim() || undefined,
          items: items.map((item) => ({ category: item.category.trim(), label: item.label.trim(), amount: item.amount.trim(), notes: item.notes.trim() || undefined })),
          submit,
        };
        void runAction(
          () => (budget ? postJson(`/budgets/${budget.id}/revisions`, payload) : postJson("/budgets", { eventId, ...payload })),
          submit ? "The budget was sent to the Approver." : "Saved as a draft. Send it to the Approver when it is ready.",
          goTo,
        );
      }}
    >
      <Field label="Name of this budget" description="Optional, for example: Tech Symposium 2027.">
        <Input value={title} maxLength={160} onChange={(event) => { clearFeedback(); setTitle(event.target.value); }} />
      </Field>
      <datalist id="budget-categories">
        {commonCategories.map((category) => <option key={category} value={category} />)}
      </datalist>
      <ol className="space-y-4">
        {items.map((item, index) => (
          <li key={item.key} className="rounded-xl border border-border bg-panel-muted p-4">
            <div className="flex min-h-11 items-center justify-between gap-3">
              <span className="text-sm font-semibold">Line {index + 1}</span>
              {items.length > 1 ? (
                <Button type="button" variant="outline" size="sm" onClick={() => { clearFeedback(); setItems((current) => current.filter((other) => other.key !== item.key)); }}>
                  Remove<span className="sr-only"> line {index + 1}</span>
                </Button>
              ) : null}
            </div>
            <div className="mt-3 grid gap-4 md:grid-cols-2">
              <Field label="What is it for?">
                <Input value={item.label} maxLength={160} placeholder="Auditorium for one day" onChange={(event) => change(item.key, { label: event.target.value })} required />
              </Field>
              <Field label="Category">
                <Input value={item.category} maxLength={100} list="budget-categories" placeholder="Venue" onChange={(event) => change(item.key, { category: event.target.value })} required />
              </Field>
              <Field label="Amount (taka)">
                <Input type="number" inputMode="decimal" min="0.01" step="0.01" value={item.amount} onChange={(event) => change(item.key, { amount: event.target.value })} required />
              </Field>
              <Field label="Note">
                <Input value={item.notes} maxLength={500} placeholder="Optional" onChange={(event) => change(item.key, { notes: event.target.value })} />
              </Field>
            </div>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            clearFeedback();
            setItems((current) => [...current, { key: Math.max(...current.map((item) => item.key)) + 1, category: "", label: "", amount: "", notes: "" }]);
          }}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add a line
        </Button>
        <p className="text-sm font-semibold">Total <span className="ml-2 font-mono text-lg">{formatMoney(total)}</span></p>
      </div>
      <FeedbackMessage feedback={feedback} />
      <div className="flex flex-wrap gap-3">
        <Button type="submit" value="send" disabled={isPending}>{isPending ? "Saving…" : "Send to the Approver"}</Button>
        <Button type="submit" value="draft" variant="outline" disabled={isPending}>Save as a draft</Button>
      </div>
    </form>
  );
}

export function SendBudgetCard({ budgetId }: { budgetId: string }) {
  const { feedback, isPending, runAction } = useActionState();
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Is it ready?</CardTitle>
        <CardDescription>The Approver can only decide after you send it.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 pt-0">
        <FeedbackMessage feedback={feedback} />
        <Button type="button" disabled={isPending} onClick={() => void runAction(() => patchJson(`/budgets/${budgetId}/state`, { state: "SUBMITTED" }), "The budget was sent to the Approver.")}>
          {isPending ? "Sending…" : "Send to the Approver"}
        </Button>
      </CardContent>
    </Card>
  );
}
