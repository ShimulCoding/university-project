"use client";

import { useRef, useState } from "react";
import { Send, ShieldCheck } from "lucide-react";

import type { BudgetRecord, BudgetRequestRecord, EventSummary, ExpenseRequestRecord } from "@/types";
import { apiFetchClient, postEmpty, postFormData, postJson } from "@/lib/api/client";
import { FinancialSubmission } from "@/lib/api/financial-submission";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { FeedbackMessage, useActionState } from "@/components/internal/action-utils";

type EventOption = Pick<EventSummary, "id" | "title">;

export function BudgetRequestForm({
  events,
}: {
  events: EventOption[];
}) {
  const formRef = useRef<HTMLFormElement | null>(null);
  const [submitNow, setSubmitNow] = useState(true);
  const { feedback, isPending, clearFeedback, runAction } = useActionState();

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Create budget request</CardTitle>
        <CardDescription>
          Use this when budget authority is needed before operational spending is approved.
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-0">
        <form
          ref={formRef}
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const formData = new FormData(event.currentTarget);

            if (submitNow) {
              formData.set("submit", "true");
            } else {
              formData.delete("submit");
            }

            void runAction(async () => {
              await postFormData("/requests/budget-requests", formData);
              formRef.current?.reset();
              setSubmitNow(true);
            }, "Budget request created.");
          }}
        >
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
            <Field label="Amount">
              <Input
                name="amount"
                type="number"
                min="0"
                step="0.01"
                onChange={clearFeedback}
                required
              />
            </Field>
            <Field label="Supporting document">
              <Input
                name="supportingDocument"
                type="file"
                multiple
                onChange={clearFeedback}
              />
            </Field>
          </div>
          <Field label="Purpose">
            <Input
              name="purpose"
              placeholder="Why is the budget request needed?"
              onChange={clearFeedback}
              required
            />
          </Field>
          <Field label="Justification">
            <Textarea
              name="justification"
              rows={4}
              placeholder="Add the protected internal context behind the request."
              onChange={clearFeedback}
            />
          </Field>
          <label className="flex items-center gap-3 rounded-lg border border-border bg-panel-muted px-4 py-3 text-sm text-muted-foreground">
            <input
              type="checkbox"
              checked={submitNow}
              onChange={(event) => {
                clearFeedback();
                setSubmitNow(event.target.checked);
              }}
            />
            Submit this request immediately after creation.
          </label>
          <FeedbackMessage feedback={feedback} />
          <Button type="submit" disabled={isPending}>
            {isPending ? "Saving request..." : "Create budget request"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

export function ExpenseRequestForm({
  events,
  controlled = false,
}: {
  events: EventOption[];
  // Controlled events pay vendors through finance, so a request starts as a draft and is submitted later.
  controlled?: boolean;
}) {
  const formRef = useRef<HTMLFormElement | null>(null);
  const [submitNow, setSubmitNow] = useState(true);
  const { feedback, isPending, clearFeedback, runAction } = useActionState();

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Create expense request</CardTitle>
        <CardDescription>
          {controlled
            ? "This event pays vendors through finance. Save a draft first, then choose its payment route and add quotations before you submit it."
            : "Request expense approval before any actual settlement is recorded."}
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-0">
        <form
          ref={formRef}
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const formData = new FormData(event.currentTarget);

            if (submitNow && !controlled) {
              formData.set("submit", "true");
            } else {
              formData.delete("submit");
            }

            void runAction(async () => {
              await postFormData("/requests/expense-requests", formData);
              formRef.current?.reset();
              setSubmitNow(true);
            }, controlled ? "Draft saved. Choose its payment route and add quotations, then submit it." : "Expense request created.");
          }}
        >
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
            <Field label="Amount">
              <Input
                name="amount"
                type="number"
                min="0"
                step="0.01"
                onChange={clearFeedback}
                required
              />
            </Field>
            <Field label="Category">
              <Input
                name="category"
                placeholder="e.g. Logistics"
                onChange={clearFeedback}
                required
              />
            </Field>
          </div>
          <Field label="Purpose">
            <Input
              name="purpose"
              placeholder="What is this expense for?"
              onChange={clearFeedback}
              required
            />
          </Field>
          <Field label="Justification">
            <Textarea
              name="justification"
              rows={4}
              placeholder="Add operational context for the approver."
              onChange={clearFeedback}
            />
          </Field>
          <Field label="Supporting document">
            <Input
              name="supportingDocument"
              type="file"
              multiple
              onChange={clearFeedback}
            />
          </Field>
          {controlled ? null : <label className="flex items-center gap-3 rounded-lg border border-border bg-panel-muted px-4 py-3 text-sm text-muted-foreground">
            <input
              type="checkbox"
              checked={submitNow}
              onChange={(event) => {
                clearFeedback();
                setSubmitNow(event.target.checked);
              }}
            />
            Submit this request immediately after creation.
          </label>}
          <FeedbackMessage feedback={feedback} />
          <Button type="submit" disabled={isPending}>
            {isPending ? "Saving request..." : controlled ? "Save draft request" : "Create expense request"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

export function SubmitRequestButton({
  endpoint,
  label,
}: {
  endpoint: string;
  label: string;
}) {
  const { feedback, isPending, runAction } = useActionState();

  return (
    <Card tone="muted">
      <CardHeader>
        <CardTitle className="text-xl">Move into review</CardTitle>
        <CardDescription>
          Submission makes the request visible to the next protected review step.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 pt-0">
        <FeedbackMessage feedback={feedback} />
        <Button
          disabled={isPending}
          onClick={() => void runAction(() => postEmpty(endpoint), `${label} submitted.`)}
        >
          <Send className="h-4 w-4" />
          {isPending ? "Submitting..." : `Submit ${label.toLowerCase()}`}
        </Button>
      </CardContent>
    </Card>
  );
}

export function RequestEditForm({ request, kind }: {
  request: BudgetRequestRecord | ExpenseRequestRecord;
  kind: "budget-requests" | "expense-requests";
}) {
  const { feedback, isPending, runAction } = useActionState();
  return (
    <Card><CardHeader><CardTitle>Edit {request.state === "RETURNED" ? "returned" : "draft"} request</CardTitle><CardDescription>Update the request and supporting evidence, then submit it for review.</CardDescription></CardHeader>
      <CardContent><form className="space-y-4" onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const evidence = data.getAll("supportingDocument").filter((file) => file instanceof File && file.size > 0);
        data.delete("supportingDocument");
        evidence.forEach((file) => data.append("supportingDocument", file));
        void runAction(() => apiFetchClient(`/requests/${kind}/${request.id}`, { method: "PATCH", body: data }), "Request updated. Submit it when ready for review.");
      }}>
        <Field label="Purpose"><Input name="purpose" defaultValue={request.purpose} required /></Field>
        <Field label="Amount"><Input name="amount" type="number" min="0.01" step="0.01" defaultValue={request.amount} required /></Field>
        {"category" in request ? <Field label="Category"><Input name="category" defaultValue={request.category} required /></Field> : null}
        <Field label="Justification"><Textarea name="justification" defaultValue={request.justification ?? ""} rows={3} /></Field>
        <Field label="Additional supporting documents"><Input name="supportingDocument" type="file" multiple /></Field>
        <FeedbackMessage feedback={feedback} />
        <Button type="submit" disabled={isPending}>{isPending ? "Saving..." : "Save request changes"}</Button>
      </form></CardContent>
    </Card>
  );
}

export function ExpenseRecordForm({
  events,
  expenseRequests,
  budgets,
}: {
  events: EventOption[];
  expenseRequests: Pick<ExpenseRequestRecord, "id" | "purpose" | "event">[];
  budgets: Pick<BudgetRecord, "event" | "items">[];
}) {
  const formRef = useRef<HTMLFormElement | null>(null);
  const submission = useRef(new FinancialSubmission());
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [selectedEventId, setSelectedEventId] = useState<string>(events[0]?.id ?? "");
  const { feedback, isPending, clearFeedback, runAction } = useActionState();

  const activeBudget = budgets.find((b) => b.event.id === selectedEventId);
  const budgetCategories = activeBudget
    ? Array.from(new Set(activeBudget.items.map((item) => item.category)))
    : [];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Create expense record</CardTitle>
        <CardDescription>
          Record actual spending separately from the earlier request and attach settlement evidence.
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-0">
        <form
          ref={formRef}
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const formData = new FormData(event.currentTarget);

            if (!formData.get("expenseRequestId")) {
              formData.delete("expenseRequestId");
            }

            void runAction(async () => {
              try { await submission.current.submit("/requests/expense-records", formData); }
              finally { setUnconfirmed(submission.current.isUnresolved); }
              formRef.current?.reset();
            }, "Expense record created.");
          }}
        >
          <fieldset disabled={isPending || unconfirmed} className="grid min-w-0 gap-4">
          <Field label="Event">
            <Select
              name="eventId"
              defaultValue={selectedEventId}
              onChange={(e) => {
                setSelectedEventId(e.target.value);
                clearFeedback();
              }}
              options={events.map((item) => ({
                value: item.id,
                label: item.title,
              }))}
            />
          </Field>
          <Field label="Related approved expense request">
            <Select
              name="expenseRequestId"
              onChange={clearFeedback}
              options={[
                { value: "", label: "No linked request" },
                ...expenseRequests.map((request) => ({
                  value: request.id,
                  label: `${request.event.title} - ${request.purpose}`,
                })),
              ]}
            />
          </Field>
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Amount">
              <Input
                name="amount"
                type="number"
                min="0"
                step="0.01"
                onChange={clearFeedback}
                required
              />
            </Field>
            <Field label="Category">
              <Input
                name="category"
                list="budget-categories-list"
                placeholder="e.g. Operations"
                onChange={clearFeedback}
                required
              />
              <datalist id="budget-categories-list">
                {budgetCategories.map((category) => (
                  <option key={category} value={category} />
                ))}
              </datalist>
            </Field>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Paid date">
              <Input name="paidAt" type="date" onChange={clearFeedback} />
            </Field>
            <Field label="Supporting document">
              <Input
                name="supportingDocument"
                type="file"
                multiple
                onChange={clearFeedback}
              />
            </Field>
          </div>
          <Field label="Description">
            <Textarea
              name="description"
              rows={4}
              placeholder="Describe the actual settlement or disbursement."
              onChange={clearFeedback}
              required
            />
          </Field>
          </fieldset>
          {unconfirmed ? <p role="status" className="text-sm text-muted-foreground">This submission is unconfirmed. Retry it before recording another entry; its details are preserved.</p> : null}
          <FeedbackMessage feedback={feedback} />
          <Button type="submit" disabled={isPending}>
            {isPending ? "Creating expense record..." : unconfirmed ? "Retry same submission" : "Create expense record"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

export function ExpenseRecordStatePanel({
  expenseRecordId,
  allowSettle,
  allowVoid,
}: {
  expenseRecordId: string;
  allowSettle: boolean;
  allowVoid: boolean;
}) {
  const [paidAt, setPaidAt] = useState("");
  const [voidReason, setVoidReason] = useState("");
  const { feedback, isPending, clearFeedback, runAction } = useActionState();

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Expense record controls</CardTitle>
        <CardDescription>
          Settlement and voiding remain explicit because the expense ledger feeds reconciliation.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 pt-0">
        {allowSettle ? (
          <div className="grid gap-3 rounded-lg border border-border bg-panel-muted p-4">
            <Field label="Settlement date">
              <Input
                type="date"
                value={paidAt}
                onChange={(event) => {
                  clearFeedback();
                  setPaidAt(event.target.value);
                }}
              />
            </Field>
            <Button
              disabled={isPending}
              onClick={() =>
                void runAction(
                  () =>
                    postJson(`/requests/expense-records/${expenseRecordId}/settle`, {
                      paidAt: paidAt || undefined,
                    }),
                  "Expense record settled.",
                )
              }
            >
              <ShieldCheck className="h-4 w-4" />
              {isPending ? "Settling..." : "Mark as settled"}
            </Button>
          </div>
        ) : null}
        {allowVoid ? (
          <div className="grid gap-3 rounded-lg border border-border bg-panel-muted p-4">
            <Field label="Void reason">
              <Textarea
                rows={3}
                value={voidReason}
                onChange={(event) => {
                  clearFeedback();
                  setVoidReason(event.target.value);
                }}
                placeholder="Explain why this record must be voided."
              />
            </Field>
            <Button
              variant="outline"
              disabled={isPending}
              onClick={() =>
                void runAction(
                  () =>
                    postJson(`/requests/expense-records/${expenseRecordId}/void`, {
                      reason: voidReason,
                    }),
                  "Expense record voided.",
                )
              }
            >
              {isPending ? "Voiding..." : "Void expense record"}
            </Button>
          </div>
        ) : null}
        <FeedbackMessage feedback={feedback} />
      </CardContent>
    </Card>
  );
}
