"use client";

import { useState } from "react";
import { ExternalLink } from "lucide-react";

import type { ExpenseRecord } from "@/types";
import { confirmPayment, rejectPayment } from "@/lib/api/direct-payments";
import { buildApiUrl } from "@/lib/api/shared";
import { paymentMethodLabel } from "@/lib/direct-payments";
import { formatDateTime, formatMoney } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { FeedbackMessage, useActionState } from "@/components/internal/action-utils";

// Cash advance receipts are settled by the advance itself, so only a transfer paid by finance waits for confirmation.
export function isPaymentAwaitingConfirmation(record: Pick<ExpenseRecord, "state" | "paymentMethod">) {
  return record.state === "RECORDED" && record.paymentMethod !== null && record.paymentMethod !== "CASH_ADVANCE";
}

function DocumentLink({ label, document }: { label: string; document: { originalName: string; viewPath: string } | undefined }) {
  if (!document) return null;
  return (
    <a
      className="inline-flex min-h-11 min-w-0 items-center gap-2 break-all font-semibold text-primary underline underline-offset-2"
      href={buildApiUrl(document.viewPath)}
      target="_blank"
      rel="noreferrer"
    >
      {label}: {document.originalName}
      <ExternalLink className="h-4 w-4 shrink-0" />
    </a>
  );
}

// Evidence links are shown only to the Finance Controller and Approver; the backend refuses everyone else.
export function PaymentDetails({ record, canSeeEvidence }: { record: ExpenseRecord; canSeeEvidence: boolean }) {
  if (!record.paymentMethod) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Payment details</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4 pt-0 text-sm">
        <dl className="grid gap-3 sm:grid-cols-2">
          <div>
            <dt className="font-semibold text-muted-foreground">Method</dt>
            <dd>{paymentMethodLabel(record.paymentMethod)}</dd>
          </div>
          <div>
            <dt className="font-semibold text-muted-foreground">Reference</dt>
            <dd className="print-money break-all">{record.transactionReference ?? "None"}</dd>
          </div>
          {record.invoice ? (
            <>
              <div>
                <dt className="font-semibold text-muted-foreground">Invoice</dt>
                <dd className="print-money break-all">{record.invoice.invoiceNumber}</dd>
              </div>
              <div>
                <dt className="font-semibold text-muted-foreground">Invoice total</dt>
                <dd className="print-money">{formatMoney(record.invoice.totalAmount)}</dd>
              </div>
            </>
          ) : null}
          {record.confirmedBy ? (
            <div>
              <dt className="font-semibold text-muted-foreground">Confirmed by</dt>
              <dd className="break-words">
                {record.confirmedBy.fullName}
                {record.confirmedAt ? `, ${formatDateTime(record.confirmedAt)}` : ""}
              </dd>
            </div>
          ) : null}
        </dl>
        {record.voidReason ? (
          <p className="rounded-md border border-destructive/50 bg-destructive/5 px-4 py-3 leading-6 text-destructive">
            <span className="font-semibold">Why it was voided:</span> {record.voidReason}
          </p>
        ) : null}
        {canSeeEvidence ? (
          <div className="grid gap-1">
            <DocumentLink label="Payment proof" document={record.documents[0]} />
            <DocumentLink label="Invoice" document={record.invoice?.documents[0]} />
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function PaymentDecision({ expenseRecordId }: { expenseRecordId: string }) {
  const [reason, setReason] = useState("");
  const { feedback, isPending, clearFeedback, runAction } = useActionState();

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Your decision on this payment</CardTitle>
        <CardDescription>
          Check the proof and invoice against the amount, then confirm it. A rejection voids the payment and needs a reason.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 pt-0">
        <Button
          disabled={isPending}
          onClick={() => void runAction(() => confirmPayment(expenseRecordId).then(() => undefined), "Payment confirmed.")}
        >
          {isPending ? "Saving..." : "Confirm payment"}
        </Button>
        <form
          className="grid gap-3 border-t border-border pt-4"
          onSubmit={(event) => {
            event.preventDefault();
            void runAction(async () => {
              await rejectPayment(expenseRecordId, reason.trim());
              setReason("");
            }, "Payment rejected.");
          }}
        >
          <Field label="Reason for rejecting">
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
          <Button type="submit" variant="danger" disabled={isPending || !reason.trim()}>
            {isPending ? "Saving..." : "Reject payment"}
          </Button>
        </form>
        <FeedbackMessage feedback={feedback} />
      </CardContent>
    </Card>
  );
}
