"use client";

import { useState } from "react";

import type { EventVendorRecord, VendorPayoutMethod, VendorState } from "@/types";
import { checkVendor, decideVendor, proposeVendor } from "@/lib/api/direct-payments";
import { canReviewVendor, paymentMethodLabel, vendorContactLine, vendorStateLabel } from "@/lib/direct-payments";
import { formatDateTime } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { FeedbackMessage, useActionState } from "@/components/internal/action-utils";

const proposerRoles = ["EVENT_ADMIN", "EVENT_MANAGEMENT_USER", "FINANCIAL_CONTROLLER"];

const stateVariant: Record<VendorState, "neutral" | "info" | "success" | "danger"> = {
  PROPOSED: "neutral",
  FINANCE_CHECKED: "info",
  APPROVED: "success",
  REJECTED: "danger",
};

export function VendorPanel({
  eventId,
  vendors,
  roles,
}: {
  eventId: string;
  vendors: EventVendorRecord[];
  roles: string[];
}) {
  const canPropose = roles.some((role) => proposerRoles.includes(role));

  return (
    <div className="grid gap-6">
      <Card className="p-0 sm:p-0">
        <CardHeader className="border-b border-border p-5 sm:p-6">
          <CardTitle>Vendors for this event</CardTitle>
          <CardDescription>
            Finance pays approved vendors directly. The Finance Controller checks each vendor and the Approver decides before any request can use it.
          </CardDescription>
        </CardHeader>
        {vendors.length === 0 ? (
          <p className="p-5 text-sm text-muted-foreground sm:p-6">No vendors have been proposed for this event yet.</p>
        ) : (
          <ul className="divide-y divide-border">
            {vendors.map((entry) => (
              <li key={entry.id}>
                <VendorRow entry={entry} roles={roles} />
              </li>
            ))}
          </ul>
        )}
      </Card>
      {canPropose ? <ProposeVendorForm eventId={eventId} /> : null}
    </div>
  );
}

function VendorRow({ entry, roles }: { entry: EventVendorRecord; roles: string[] }) {
  const { vendor } = entry;
  const next = canReviewVendor(roles, entry.state);
  // The backend sends payout details and the contact phone only to the Finance Controller and Approver.
  const hasPayout = vendor.payoutAccountNumber !== null;

  return (
    <div className="grid gap-4 p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h4 className="break-words text-lg font-bold leading-snug">{vendor.legalName}</h4>
          <p className="mt-1 text-sm text-muted-foreground">{vendorContactLine(vendor)}</p>
        </div>
        <Badge variant={stateVariant[entry.state]}>{vendorStateLabel(entry.state)}</Badge>
      </div>

      {hasPayout ? (
        <dl className="grid gap-3 rounded-md border border-border bg-panel-muted p-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="font-semibold text-muted-foreground">Account name</dt>
            <dd className="break-words">{vendor.payoutAccountName}</dd>
          </div>
          <div>
            <dt className="font-semibold text-muted-foreground">Account number</dt>
            <dd className="print-money break-all">{vendor.payoutAccountNumber}</dd>
          </div>
          {vendor.bankName ? (
            <div>
              <dt className="font-semibold text-muted-foreground">Bank</dt>
              <dd className="break-words">{vendor.bankName}{vendor.bankBranch ? `, ${vendor.bankBranch}` : ""}</dd>
            </div>
          ) : null}
        </dl>
      ) : null}

      {entry.checkNote ? (
        <p className="text-sm leading-6">
          <span className="font-semibold">Finance note{entry.checkedAt ? ` (${formatDateTime(entry.checkedAt)})` : ""}:</span> {entry.checkNote}
        </p>
      ) : null}
      {entry.decisionNote ? (
        <p className="text-sm leading-6">
          <span className="font-semibold">Approver note{entry.decidedAt ? ` (${formatDateTime(entry.decidedAt)})` : ""}:</span> {entry.decisionNote}
        </p>
      ) : null}

      {next === "check" ? <CheckVendorForm eventVendorId={entry.id} /> : null}
      {next === "decide" ? <DecideVendorForm eventVendorId={entry.id} /> : null}
    </div>
  );
}

function ProposeVendorForm({ eventId }: { eventId: string }) {
  const [method, setMethod] = useState<VendorPayoutMethod>("BANK_TRANSFER");
  const { feedback, isPending, clearFeedback, runAction } = useActionState();

  return (
    <Card>
      <CardHeader>
        <CardTitle>Propose a vendor</CardTitle>
        <CardDescription>
          Payout details cannot be edited after you save them. Only the Finance Controller and Approver can see them, and the contact phone, again.
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-0">
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const data = new FormData(form);
            const text = (name: string) => String(data.get(name) ?? "").trim();
            void runAction(async () => {
              await proposeVendor(eventId, {
                legalName: text("legalName"),
                contactPhone: text("contactPhone"),
                payoutMethod: method,
                payoutAccountNumber: text("payoutAccountNumber"),
                payoutAccountName: text("payoutAccountName"),
                ...(method === "BANK_TRANSFER" && text("bankName") ? { bankName: text("bankName") } : {}),
                ...(method === "BANK_TRANSFER" && text("bankBranch") ? { bankBranch: text("bankBranch") } : {}),
              });
              form.reset();
              setMethod("BANK_TRANSFER");
            }, "Vendor proposed. Finance will check it next.");
          }}
        >
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Vendor legal name">
              <Input name="legalName" maxLength={160} onChange={clearFeedback} required />
            </Field>
            <Field label="Contact phone">
              <Input name="contactPhone" type="tel" inputMode="tel" onChange={clearFeedback} required />
            </Field>
          </div>
          <Field label="Payout method">
            <Select
              value={method}
              onChange={(event) => {
                clearFeedback();
                setMethod(event.target.value as VendorPayoutMethod);
              }}
              options={[
                { value: "BANK_TRANSFER", label: paymentMethodLabel("BANK_TRANSFER") },
                { value: "BKASH", label: paymentMethodLabel("BKASH") },
                { value: "NAGAD", label: paymentMethodLabel("NAGAD") },
              ]}
            />
          </Field>
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Account name">
              <Input name="payoutAccountName" maxLength={160} onChange={clearFeedback} required />
            </Field>
            <Field label={method === "BANK_TRANSFER" ? "Account number" : "Wallet number"}>
              <Input name="payoutAccountNumber" className="print-money" onChange={clearFeedback} required />
            </Field>
          </div>
          {method === "BANK_TRANSFER" ? (
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Bank name">
                <Input name="bankName" maxLength={120} onChange={clearFeedback} />
              </Field>
              <Field label="Bank branch">
                <Input name="bankBranch" maxLength={120} onChange={clearFeedback} />
              </Field>
            </div>
          ) : null}
          <FeedbackMessage feedback={feedback} />
          <Button type="submit" disabled={isPending}>
            {isPending ? "Saving vendor..." : "Propose vendor"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function CheckVendorForm({ eventVendorId }: { eventVendorId: string }) {
  const [outcome, setOutcome] = useState<"CONFIRMED" | "REJECTED">("CONFIRMED");
  const [note, setNote] = useState("");
  const { feedback, isPending, clearFeedback, runAction } = useActionState();

  return (
    <form
      className="grid gap-3 rounded-md border border-border p-4"
      onSubmit={(event) => {
        event.preventDefault();
        void runAction(async () => {
          await checkVendor(eventVendorId, { outcome, note: note.trim() });
        }, "Finance check saved.");
      }}
    >
      <p className="text-sm font-semibold">Your finance check</p>
      <Field label="Check result">
        <Select
          value={outcome}
          onChange={(event) => {
            clearFeedback();
            setOutcome(event.target.value as "CONFIRMED" | "REJECTED");
          }}
          options={[
            { value: "CONFIRMED", label: "Payout details match the vendor" },
            { value: "REJECTED", label: "Reject this vendor" },
          ]}
        />
      </Field>
      <Field label="Note for the approver" description="Say what you checked, for example who you called.">
        <Textarea
          rows={3}
          maxLength={1000}
          value={note}
          onChange={(event) => {
            clearFeedback();
            setNote(event.target.value);
          }}
          required
        />
      </Field>
      <FeedbackMessage feedback={feedback} />
      <Button type="submit" disabled={isPending || !note.trim()}>
        {isPending ? "Saving..." : "Save finance check"}
      </Button>
    </form>
  );
}

function DecideVendorForm({ eventVendorId }: { eventVendorId: string }) {
  const [decision, setDecision] = useState<"APPROVED" | "REJECTED">("APPROVED");
  const [note, setNote] = useState("");
  const { feedback, isPending, clearFeedback, runAction } = useActionState();

  return (
    <form
      className="grid gap-3 rounded-md border border-border p-4"
      onSubmit={(event) => {
        event.preventDefault();
        void runAction(async () => {
          await decideVendor(eventVendorId, { decision, ...(note.trim() ? { note: note.trim() } : {}) });
        }, "Vendor decision saved.");
      }}
    >
      <p className="text-sm font-semibold">Your decision</p>
      <Field label="Decision">
        <Select
          value={decision}
          onChange={(event) => {
            clearFeedback();
            setDecision(event.target.value as "APPROVED" | "REJECTED");
          }}
          options={[
            { value: "APPROVED", label: "Approve this vendor" },
            { value: "REJECTED", label: "Reject this vendor" },
          ]}
        />
      </Field>
      <Field label={decision === "REJECTED" ? "Why you reject this vendor" : "Note (optional)"}>
        <Textarea
          rows={3}
          maxLength={1000}
          value={note}
          onChange={(event) => {
            clearFeedback();
            setNote(event.target.value);
          }}
        />
      </Field>
      <FeedbackMessage feedback={feedback} />
      <Button type="submit" disabled={isPending || (decision === "REJECTED" && !note.trim())}>
        {isPending ? "Saving..." : "Save decision"}
      </Button>
    </form>
  );
}
