"use client";

import { useState } from "react";
import { ExternalLink, Trash2 } from "lucide-react";

import type { CashAdvanceLineRecord, CashAdvanceRecord, CashAdvanceState, ReceiptCheckOutcome } from "@/types";
import {
  addCashLine,
  checkCashLine,
  issueCashAdvance,
  recordCashReturn,
  removeCashLine,
  sendBackCashAdvance,
  settleCashAdvance,
  submitCashAdvance,
} from "@/lib/api/direct-payments";
import { buildApiUrl } from "@/lib/api/shared";
import { advanceBalance } from "@/lib/direct-payments";
import { formatDate, formatMoney } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { FeedbackMessage, useActionState } from "@/components/internal/action-utils";

export type AdvanceRequestOption = { id: string; purpose: string; amount: string };
export type CustodianOption = { id: string; fullName: string };

const stateLabels: Record<CashAdvanceState, string> = {
  ISSUED: "Cash issued, receipts not sent",
  SUBMITTED: "Waiting for review",
  RETURNED_FOR_CORRECTION: "Sent back for correction",
  SETTLED: "Settled",
};

const stateVariant: Record<CashAdvanceState, "neutral" | "info" | "warning" | "success"> = {
  ISSUED: "neutral",
  SUBMITTED: "info",
  RETURNED_FOR_CORRECTION: "warning",
  SETTLED: "success",
};

const outcomeLabels: Record<ReceiptCheckOutcome, string> = {
  PENDING: "Not checked yet",
  CONFIRMED: "Merchant confirmed",
  NOT_CONFIRMED: "Merchant did not confirm",
  UNREACHABLE: "Merchant unreachable",
};

type Viewer = "custodian" | "finance" | "approver" | "reader";

export function CashAdvancePanel({
  advances,
  requests,
  issuable,
  custodians,
  userId,
  roles,
}: {
  advances: CashAdvanceRecord[];
  requests: AdvanceRequestOption[];
  issuable: AdvanceRequestOption[];
  custodians: CustodianOption[];
  userId: string;
  roles: string[];
}) {
  const isFinance = roles.includes("FINANCIAL_CONTROLLER");

  return (
    <div className="grid gap-6">
      <Card className="p-0 sm:p-0">
        <CardHeader className="border-b border-border p-5 sm:p-6">
          <CardTitle>Cash advances</CardTitle>
          <CardDescription>
            Finance hands out cash only for approved cash requests. The custodian brings back receipts and any unspent cash, and the Approver settles the advance.
          </CardDescription>
        </CardHeader>
        {advances.length === 0 ? (
          <p className="p-5 text-sm text-muted-foreground sm:p-6">No cash advances have been issued for this event yet.</p>
        ) : (
          <ul className="divide-y divide-border">
            {advances.map((advance) => {
              const viewer: Viewer =
                advance.custodianId === userId
                  ? "custodian"
                  : isFinance
                    ? "finance"
                    : roles.includes("ORGANIZATIONAL_APPROVER")
                      ? "approver"
                      : "reader";
              return (
                <li key={advance.id}>
                  <AdvanceCard
                    advance={advance}
                    purpose={requests.find((request) => request.id === advance.expenseRequestId)?.purpose ?? "Cash request"}
                    viewer={viewer}
                    custodianName={custodians.find((custodian) => custodian.id === advance.custodianId)?.fullName}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      {isFinance ? <IssueAdvanceForm issuable={issuable} custodians={custodians} /> : null}
    </div>
  );
}

function AdvanceCard({
  advance,
  purpose,
  viewer,
  custodianName,
}: {
  advance: CashAdvanceRecord;
  purpose: string;
  viewer: Viewer;
  custodianName: string | undefined;
}) {
  const settled = advance.state === "SETTLED";
  // Finance and the approver weigh accepted receipts. The custodian sees what they have claimed so far.
  const counted = (settled ? advance.lines.filter((line) => line.state === "ACCEPTED") : advance.lines).map((line) => line.amount);
  const balance = advanceBalance(advance.amount, counted, advance.returnedAmount);

  return (
    <div className="grid gap-4 p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h4 className="break-words text-lg font-bold leading-snug">{purpose}</h4>
          <p className="mt-1 text-sm text-muted-foreground">
            {custodianName ? `Held by ${custodianName} · ` : ""}Issued {formatDate(advance.issuedAt)} · Ref <span className="print-money break-all">{advance.issueReference}</span>
          </p>
        </div>
        <Badge variant={stateVariant[advance.state]}>{stateLabels[advance.state]}</Badge>
      </div>

      <dl className="grid gap-3 rounded-md border border-border bg-panel-muted p-4 text-sm sm:grid-cols-3">
        <div>
          <dt className="font-semibold text-muted-foreground">Cash issued</dt>
          <dd className="print-money">{formatMoney(advance.amount)}</dd>
        </div>
        <div>
          <dt className="font-semibold text-muted-foreground">Cash returned</dt>
          <dd className="print-money">{formatMoney(advance.returnedAmount)}</dd>
        </div>
        <div>
          <dt className="font-semibold text-muted-foreground">{settled ? "Left unexplained" : "Still to explain"}</dt>
          <dd className={`print-money ${balance.balanced ? "text-success" : "text-destructive"}`}>{formatMoney(balance.remaining)}</dd>
        </div>
      </dl>

      {advance.state === "RETURNED_FOR_CORRECTION" && advance.sendBackNote ? (
        <p className="rounded-md border border-destructive/50 bg-destructive/5 px-4 py-3 text-sm leading-6 text-destructive">
          <span className="font-semibold">The Approver sent this back:</span> {advance.sendBackNote}
        </p>
      ) : null}

      {viewer === "approver" && advance.state === "SUBMITTED" ? (
        <ApproverReview advance={advance} />
      ) : (
        <>
          <LineList advance={advance} viewer={viewer} />
          {viewer === "finance" && advance.state === "SUBMITTED" ? <ReturnForm advance={advance} /> : null}
        </>
      )}
      {viewer === "custodian" && (advance.state === "ISSUED" || advance.state === "RETURNED_FOR_CORRECTION") ? (
        <CustodianActions advance={advance} />
      ) : null}
    </div>
  );
}

function ReceiptLink({ receipt }: { receipt: CashAdvanceLineRecord["receipt"] }) {
  if (!receipt) return null;
  return (
    <a
      className="inline-flex min-h-11 items-center gap-2 break-all text-sm font-semibold text-primary underline underline-offset-2"
      href={buildApiUrl(receipt.viewPath)}
      target="_blank"
      rel="noreferrer"
    >
      {receipt.originalName}
      <ExternalLink className="h-4 w-4 shrink-0" />
    </a>
  );
}

function LineSummary({ line }: { line: CashAdvanceLineRecord }) {
  return (
    <div className="min-w-0">
      <p className="break-words font-semibold">{line.description}</p>
      <p className="mt-1 break-words text-sm text-muted-foreground">
        {line.merchantName} · <span className="print-money">{line.merchantPhone}</span>
        {line.receiptNumber ? <> · Receipt <span className="print-money">{line.receiptNumber}</span></> : null} · {formatDate(line.receiptDate)}
      </p>
      <ReceiptLink receipt={line.receipt} />
    </div>
  );
}

// The custodian's response never carries check fields, so nothing here can reveal which receipts were picked.
function LineList({ advance, viewer }: { advance: CashAdvanceRecord; viewer: Viewer }) {
  const canRemove = viewer === "custodian" && (advance.state === "ISSUED" || advance.state === "RETURNED_FOR_CORRECTION");
  if (advance.lines.length === 0) return <p className="text-sm text-muted-foreground">No receipts have been added yet.</p>;
  return (
    <ul className="grid gap-3">
      {advance.lines.map((line) => (
        <li key={line.id} className="grid gap-3 rounded-md border border-border px-4 py-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <LineSummary line={line} />
            <div className="flex flex-wrap items-center gap-2">
              <span className="print-money font-semibold">{formatMoney(line.amount)}</span>
              {line.state !== "SUBMITTED" ? (
                <Badge variant={line.state === "ACCEPTED" ? "success" : "danger"}>{line.state === "ACCEPTED" ? "Accepted" : "Rejected"}</Badge>
              ) : null}
              {canRemove && !line.drawnAt ? <RemoveLineButton lineId={line.id} /> : null}
            </div>
          </div>
          {line.decisionNote ? <p className="text-sm leading-6"><span className="font-semibold">Approver note:</span> {line.decisionNote}</p> : null}
          {viewer === "finance" || viewer === "approver" || advance.state === "SETTLED" ? (
            <CheckResult line={line} advance={advance} viewer={viewer} />
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function CheckResult({ line, advance, viewer }: { line: CashAdvanceLineRecord; advance: CashAdvanceRecord; viewer: Viewer }) {
  if (!line.checkSelected) return null;
  const outcome = line.checkOutcome ?? "PENDING";
  return (
    <div className="grid gap-3 rounded-md border border-border bg-highlight-soft px-4 py-3 text-sm">
      <p>
        <span className="font-semibold">Picked for a merchant check.</span> {outcomeLabels[outcome]}
        {line.checkNote ? `: ${line.checkNote}` : ""}
      </p>
      {viewer === "finance" && advance.state === "SUBMITTED" ? <CheckForm lineId={line.id} /> : null}
    </div>
  );
}

function RemoveLineButton({ lineId }: { lineId: string }) {
  const { feedback, isPending, runAction } = useActionState();
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={isPending}
        onClick={() => void runAction(() => removeCashLine(lineId).then(() => undefined), "Receipt removed.")}
      >
        <Trash2 className="h-4 w-4" />
        {isPending ? "Removing..." : "Remove receipt"}
      </Button>
      <FeedbackMessage feedback={feedback} />
    </>
  );
}

function CustodianActions({ advance }: { advance: CashAdvanceRecord }) {
  return (
    <div className="grid gap-4">
      <AddReceiptForm cashAdvanceId={advance.id} />
      <SubmitButton advance={advance} />
    </div>
  );
}

function AddReceiptForm({ cashAdvanceId }: { cashAdvanceId: string }) {
  const { feedback, isPending, clearFeedback, runAction } = useActionState();
  return (
    <form
      className="grid gap-4 rounded-md border border-border p-4"
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        void runAction(async () => {
          await addCashLine(cashAdvanceId, data);
          form.reset();
        }, "Receipt added.");
      }}
    >
      <p className="text-sm font-semibold">Add a receipt</p>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="What was bought">
          <Input name="description" maxLength={2000} onChange={clearFeedback} required />
        </Field>
        <Field label="Merchant name">
          <Input name="merchantName" maxLength={160} onChange={clearFeedback} required />
        </Field>
        <Field label="Merchant phone" description="Finance may call this number to check the receipt.">
          <Input name="merchantPhone" type="tel" inputMode="tel" onChange={clearFeedback} required />
        </Field>
        <Field label="Receipt number (if printed)">
          <Input name="receiptNumber" className="print-money" maxLength={80} onChange={clearFeedback} />
        </Field>
        <Field label="Receipt date">
          <Input name="receiptDate" type="date" onChange={clearFeedback} required />
        </Field>
        <Field label="Amount (BDT)">
          <Input name="amount" className="print-money" type="number" min="0.01" step="0.01" inputMode="decimal" onChange={clearFeedback} required />
        </Field>
      </div>
      <Field label="Photo or scan of the receipt">
        <Input name="receipt" type="file" onChange={clearFeedback} required />
      </Field>
      <FeedbackMessage feedback={feedback} />
      <Button type="submit" variant="outline" disabled={isPending}>
        {isPending ? "Adding receipt..." : "Add receipt"}
      </Button>
    </form>
  );
}

function SubmitButton({ advance }: { advance: CashAdvanceRecord }) {
  const { feedback, isPending, runAction } = useActionState();
  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted-foreground">
        Send the receipts for review once every receipt is added. You cannot change them after that unless the Approver sends the advance back.
      </p>
      <FeedbackMessage feedback={feedback} />
      <Button
        disabled={isPending}
        onClick={() => void runAction(() => submitCashAdvance(advance.id).then(() => undefined), "Receipts sent for review.")}
      >
        {isPending ? "Sending..." : "Send receipts for review"}
      </Button>
    </div>
  );
}

function CheckForm({ lineId }: { lineId: string }) {
  const [outcome, setOutcome] = useState<"CONFIRMED" | "NOT_CONFIRMED" | "UNREACHABLE">("CONFIRMED");
  const [note, setNote] = useState("");
  const { feedback, isPending, clearFeedback, runAction } = useActionState();
  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void runAction(async () => {
          await checkCashLine(lineId, { outcome, ...(note.trim() ? { note: note.trim() } : {}) });
        }, "Merchant check saved.");
      }}
    >
      <Field label="Result of calling the merchant">
        <Select
          value={outcome}
          onChange={(event) => {
            clearFeedback();
            setOutcome(event.target.value as typeof outcome);
          }}
          options={[
            { value: "CONFIRMED", label: "Merchant confirmed the sale" },
            { value: "NOT_CONFIRMED", label: "Merchant did not confirm" },
            { value: "UNREACHABLE", label: "Could not reach the merchant" },
          ]}
        />
      </Field>
      <Field label="Note (optional)">
        <Textarea
          rows={2}
          maxLength={1000}
          value={note}
          onChange={(event) => {
            clearFeedback();
            setNote(event.target.value);
          }}
        />
      </Field>
      <FeedbackMessage feedback={feedback} />
      <Button type="submit" variant="outline" disabled={isPending}>
        {isPending ? "Saving..." : "Save merchant check"}
      </Button>
    </form>
  );
}

function ReturnForm({ advance }: { advance: CashAdvanceRecord }) {
  const { feedback, isPending, clearFeedback, runAction } = useActionState();
  return (
    <form
      className="grid gap-3 rounded-md border border-border p-4"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        void runAction(async () => {
          await recordCashReturn(advance.id, {
            returnedAmount: String(data.get("returnedAmount") ?? "").trim(),
            returnReference: String(data.get("returnReference") ?? "").trim(),
          });
        }, "Returned cash recorded.");
      }}
    >
      <p className="text-sm font-semibold">Cash handed back to finance</p>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Amount returned (BDT)" description="Enter 0 to correct a return recorded by mistake.">
          <Input
            name="returnedAmount"
            className="print-money"
            type="number"
            min="0"
            step="0.01"
            inputMode="decimal"
            defaultValue={advance.returnedAmount}
            onChange={clearFeedback}
            required
          />
        </Field>
        <Field label="Deposit reference">
          <Input name="returnReference" className="print-money" maxLength={120} defaultValue={advance.returnReference ?? ""} onChange={clearFeedback} required />
        </Field>
      </div>
      <FeedbackMessage feedback={feedback} />
      <Button type="submit" variant="outline" disabled={isPending}>
        {isPending ? "Saving..." : "Save returned cash"}
      </Button>
    </form>
  );
}

type Decision = { accepted: boolean; note: string };

function ApproverReview({ advance }: { advance: CashAdvanceRecord }) {
  const [decisions, setDecisions] = useState<Record<string, Decision>>(() =>
    Object.fromEntries(advance.lines.map((line) => [line.id, { accepted: line.checkOutcome !== "NOT_CONFIRMED", note: "" }])),
  );
  const [sendBackNote, setSendBackNote] = useState("");
  const settle = useActionState();
  const sendBack = useActionState();
  const busy = settle.isPending || sendBack.isPending;

  const acceptedAmounts = advance.lines.filter((line) => decisions[line.id]?.accepted).map((line) => line.amount);
  const balance = advanceBalance(advance.amount, acceptedAmounts, advance.returnedAmount);
  // These mirror the backend, so the approver sees the problem before pressing the button.
  const missingNote = advance.lines.some((line) => decisions[line.id]?.accepted && line.checkOutcome === "UNREACHABLE" && !decisions[line.id]?.note.trim());
  const unchecked = advance.lines.some((line) => line.checkSelected && (line.checkOutcome ?? "PENDING") === "PENDING");
  const canSettle = balance.balanced && !missingNote && !unchecked;

  const update = (lineId: string, change: Partial<Decision>) => {
    settle.clearFeedback();
    setDecisions((current) => ({ ...current, [lineId]: { ...current[lineId]!, ...change } }));
  };

  return (
    <div className="grid gap-4">
      <ul className="grid gap-3">
        {advance.lines.map((line) => {
          const decision = decisions[line.id]!;
          const mustReject = line.checkOutcome === "NOT_CONFIRMED";
          return (
            <li key={line.id} className="grid gap-3 rounded-md border border-border px-4 py-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <LineSummary line={line} />
                <span className="print-money font-semibold">{formatMoney(line.amount)}</span>
              </div>
              {line.checkSelected ? (
                <p className="rounded-md border border-border bg-highlight-soft px-4 py-3 text-sm">
                  <span className="font-semibold">Merchant check:</span> {outcomeLabels[line.checkOutcome ?? "PENDING"]}
                  {line.checkNote ? `: ${line.checkNote}` : ""}
                </p>
              ) : null}
              <div className="grid gap-3 md:grid-cols-2">
                <Field label="Your decision" {...(mustReject ? { description: "The merchant did not confirm, so this receipt must be rejected." } : {})}>
                  <Select
                    value={decision.accepted ? "accept" : "reject"}
                    onChange={(event) => update(line.id, { accepted: event.target.value === "accept" })}
                    options={[
                      ...(mustReject ? [] : [{ value: "accept", label: "Accept this receipt" }]),
                      { value: "reject", label: "Reject this receipt" },
                    ]}
                  />
                </Field>
                <Field
                  label="Note"
                  {...(line.checkOutcome === "UNREACHABLE" && decision.accepted ? { description: "Required: say why you accept a receipt from an unreachable merchant." } : {})}
                >
                  <Input maxLength={1000} value={decision.note} onChange={(event) => update(line.id, { note: event.target.value })} />
                </Field>
              </div>
            </li>
          );
        })}
      </ul>

      <p className={`text-sm font-semibold ${balance.balanced ? "text-success" : "text-destructive"}`}>
        Still to explain with your choices: <span className="print-money">{formatMoney(balance.remaining)}</span>
        {balance.balanced ? "" : ". Accepted receipts plus returned cash must equal the cash issued."}
      </p>
      {unchecked ? <p className="text-sm text-destructive">Finance still has to check every picked receipt.</p> : null}
      <FeedbackMessage feedback={settle.feedback} />
      <Button
        disabled={busy || !canSettle}
        onClick={() =>
          void settle.runAction(async () => {
            await settleCashAdvance(
              advance.id,
              advance.lines.map((line) => {
                const decision = decisions[line.id]!;
                return { lineId: line.id, accepted: decision.accepted, ...(decision.note.trim() ? { note: decision.note.trim() } : {}) };
              }),
            );
          }, "Cash advance settled.")
        }
      >
        {settle.isPending ? "Settling..." : "Settle cash advance"}
      </Button>

      <form
        className="grid gap-3 border-t border-border pt-4"
        onSubmit={(event) => {
          event.preventDefault();
          void sendBack.runAction(async () => {
            await sendBackCashAdvance(advance.id, sendBackNote.trim());
            setSendBackNote("");
          }, "Sent back to the custodian.");
        }}
      >
        <Field label="Or send it back to the custodian" description="Say what needs fixing. They can then change their receipts and send them again.">
          <Textarea
            rows={3}
            maxLength={1000}
            value={sendBackNote}
            onChange={(event) => {
              sendBack.clearFeedback();
              setSendBackNote(event.target.value);
            }}
            required
          />
        </Field>
        <FeedbackMessage feedback={sendBack.feedback} />
        <Button type="submit" variant="danger" disabled={busy || !sendBackNote.trim()}>
          {sendBack.isPending ? "Sending back..." : "Send back for correction"}
        </Button>
      </form>
    </div>
  );
}

function IssueAdvanceForm({ issuable, custodians }: { issuable: AdvanceRequestOption[]; custodians: CustodianOption[] }) {
  const { feedback, isPending, clearFeedback, runAction } = useActionState();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Issue a cash advance</CardTitle>
        <CardDescription>
          Hand out the cash for an approved cash request, then record it here. The custodian must be an Event Admin or Event Manager with no finance or approver role, and can hold one open advance at a time.
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-0">
        {issuable.length === 0 || custodians.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {issuable.length === 0
              ? "No approved cash requests are waiting for an advance."
              : "No team member on this event can hold a cash advance."}
          </p>
        ) : (
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              const form = event.currentTarget;
              const data = new FormData(form);
              void runAction(async () => {
                await issueCashAdvance({
                  expenseRequestId: String(data.get("expenseRequestId")),
                  custodianId: String(data.get("custodianId")),
                  issueReference: String(data.get("issueReference") ?? "").trim(),
                });
                form.reset();
              }, "Cash advance issued.");
            }}
          >
            <Field label="Approved cash request">
              <Select
                name="expenseRequestId"
                onChange={clearFeedback}
                options={issuable.map((request) => ({ value: request.id, label: `${request.purpose} - ${formatMoney(request.amount)}` }))}
              />
            </Field>
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Custodian">
                <Select
                  name="custodianId"
                  onChange={clearFeedback}
                  options={custodians.map((custodian) => ({ value: custodian.id, label: custodian.fullName }))}
                />
              </Field>
              <Field label="Cash issue reference" description="For example the voucher or cheque number.">
                <Input name="issueReference" className="print-money" maxLength={120} onChange={clearFeedback} required />
              </Field>
            </div>
            <FeedbackMessage feedback={feedback} />
            <Button type="submit" disabled={isPending}>
              {isPending ? "Issuing advance..." : "Issue cash advance"}
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
