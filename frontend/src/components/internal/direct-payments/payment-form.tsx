"use client";

import { useRef, useState } from "react";

import type { ExpenseRequestRecord, VendorPayoutMethod } from "@/types";
import { closeOutRequest } from "@/lib/api/direct-payments";
import { FinancialSubmission } from "@/lib/api/financial-submission";
import { paymentMethodLabel } from "@/lib/direct-payments";
import { formatMoney } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { FeedbackMessage, useActionState } from "@/components/internal/action-utils";

type PayableRequest = Pick<ExpenseRequestRecord, "id" | "purpose" | "amount" | "eventVendor">;

const methods: VendorPayoutMethod[] = ["BANK_TRANSFER", "BKASH", "NAGAD"];

// The time field has no zone. Finance works in Dhaka, which has no daylight saving, so the offset is fixed.
function withDhakaOffset(local: string) {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local) ? `${local}:00+06:00` : local;
}

export function PaymentForm({ requests }: { requests: PayableRequest[] }) {
  const formRef = useRef<HTMLFormElement | null>(null);
  const submission = useRef(new FinancialSubmission());
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [reuseInvoice, setReuseInvoice] = useState(false);
  const { feedback, isPending, clearFeedback, runAction } = useActionState();

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Record a vendor payment</CardTitle>
        <CardDescription>
          Pay the approved vendor from the university account, then record the invoice and proof here. The Approver confirms the payment before it counts as settled.
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-0">
        {requests.length === 0 ? (
          <p className="text-sm text-muted-foreground">No approved vendor requests are waiting for payment.</p>
        ) : (
          <form
            ref={formRef}
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              data.set("paidAt", withDhakaOffset(String(data.get("paidAt") ?? "")));
              // An empty file input still sends a part, and a reused invoice sends no new file at all.
              for (const name of ["invoiceDocument", "paymentProof"]) {
                const file = data.get(name);
                if ((name === "invoiceDocument" && reuseInvoice) || (file instanceof File && file.size === 0)) data.delete(name);
              }
              void runAction(async () => {
                try {
                  await submission.current.submit("/direct-payments/payments", data);
                } finally {
                  setUnconfirmed(submission.current.isUnresolved);
                }
                formRef.current?.reset();
                setReuseInvoice(false);
              }, "Payment recorded. The Approver will confirm it next.");
            }}
          >
            <fieldset disabled={isPending || unconfirmed} className="grid min-w-0 gap-4">
              <Field label="Approved request">
                <Select
                  name="expenseRequestId"
                  onChange={clearFeedback}
                  options={requests.map((request) => ({
                    value: request.id,
                    label: `${request.eventVendor?.vendor.legalName ?? "Vendor"} - ${request.purpose} - ${formatMoney(request.amount)}`,
                  }))}
                />
              </Field>
              <div className="grid gap-4 md:grid-cols-3">
                <Field label="Invoice number">
                  <Input name="invoiceNumber" maxLength={80} onChange={clearFeedback} required />
                </Field>
                <Field label="Invoice date">
                  <Input name="invoiceDate" type="date" onChange={clearFeedback} required />
                </Field>
                <Field label="Invoice total (BDT)">
                  <Input name="invoiceTotal" className="print-money" type="number" min="0.01" step="0.01" inputMode="decimal" onChange={clearFeedback} required />
                </Field>
              </div>
              <label className="flex min-h-11 items-center gap-3 text-sm">
                <input
                  type="checkbox"
                  checked={reuseInvoice}
                  onChange={(event) => {
                    clearFeedback();
                    setReuseInvoice(event.target.checked);
                  }}
                />
                This invoice is already on this request from an earlier payment
              </label>
              {reuseInvoice ? null : (
                <Field label="Invoice file" description="Attach the invoice from the vendor when it is new to this request.">
                  <Input name="invoiceDocument" type="file" onChange={clearFeedback} required />
                </Field>
              )}
              <div className="grid gap-4 md:grid-cols-2">
                <Field label="Amount paid now (BDT)">
                  <Input name="amount" className="print-money" type="number" min="0.01" step="0.01" inputMode="decimal" onChange={clearFeedback} required />
                </Field>
                <Field label="Payment method">
                  <Select
                    name="paymentMethod"
                    onChange={clearFeedback}
                    options={methods.map((method) => ({ value: method, label: paymentMethodLabel(method) }))}
                  />
                </Field>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <Field label="Transaction reference">
                  <Input name="transactionReference" className="print-money" maxLength={120} onChange={clearFeedback} required />
                </Field>
                <Field label="Paid on (Dhaka time)">
                  <Input name="paidAt" type="datetime-local" onChange={clearFeedback} required />
                </Field>
              </div>
              <Field label="Payment proof" description="The bank or wallet confirmation for this transfer.">
                <Input name="paymentProof" type="file" onChange={clearFeedback} required />
              </Field>
              <Field label="What was paid for">
                <Textarea name="description" rows={3} maxLength={2000} onChange={clearFeedback} required />
              </Field>
            </fieldset>
            {unconfirmed ? (
              <p role="status" className="text-sm text-muted-foreground">
                This payment is unconfirmed. Retry it before recording another one; its details are kept.
              </p>
            ) : null}
            <FeedbackMessage feedback={feedback} />
            <Button type="submit" disabled={isPending}>
              {isPending ? "Recording payment..." : unconfirmed ? "Retry same payment" : "Record payment"}
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

// For an approved request that will never be spent in full, such as a cancelled purchase or a cash request
// whose advance was never issued. The page passes only the requests the backend will still close out.
export function CloseOutForm({ requests }: { requests: PayableRequest[] }) {
  const [requestId, setRequestId] = useState(requests[0]?.id ?? "");
  const [reason, setReason] = useState("");
  const { feedback, isPending, clearFeedback, runAction } = useActionState();

  if (requests.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Close out a request</CardTitle>
        <CardDescription>
          Use this when an approved request will not be paid in full, or a cash request will not be funded. The event cannot be finalized while an approved request is still open.
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-0">
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void runAction(async () => {
              await closeOutRequest(requestId, reason.trim());
              setReason("");
            }, "Request closed out.");
          }}
        >
          <Field label="Approved request">
            <Select
              value={requestId}
              onChange={(event) => {
                clearFeedback();
                setRequestId(event.target.value);
              }}
              options={requests.map((request) => ({
                value: request.id,
                label: `${request.purpose} - ${formatMoney(request.amount)}`,
              }))}
            />
          </Field>
          <Field label="Why is it being closed out?">
            <Textarea
              rows={3}
              maxLength={1000}
              value={reason}
              onChange={(event) => {
                clearFeedback();
                setReason(event.target.value);
              }}
              required
            />
          </Field>
          <FeedbackMessage feedback={feedback} />
          <Button type="submit" variant="outline" disabled={isPending || !reason.trim() || !requestId}>
            {isPending ? "Closing out..." : "Close out request"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
