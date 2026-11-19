"use client";

import { useState } from "react";
import { ExternalLink, Trash2 } from "lucide-react";

import type { EventVendorRecord, ExpenseRequestRecord, ExpenseRoute } from "@/types";
import { addQuotation, deleteQuotation, setExpenseRoute } from "@/lib/api/direct-payments";
import { buildApiUrl } from "@/lib/api/shared";
import { needsLowestQuoteJustification, quotationsRequired } from "@/lib/direct-payments";
import { formatMoney } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { FeedbackMessage, useActionState } from "@/components/internal/action-utils";

type Quotations = ExpenseRequestRecord["quotations"];

function QuotationList({ quotations, onRemove, disabled }: {
  quotations: Quotations;
  onRemove?: (quotationId: string) => void;
  disabled?: boolean;
}) {
  if (quotations.length === 0) {
    return <p className="text-sm text-muted-foreground">No quotations added yet.</p>;
  }
  return (
    <ul className="grid gap-3">
      {quotations.map((quotation) => (
        <li
          key={quotation.id}
          className={`flex flex-wrap items-center justify-between gap-3 rounded-md border px-4 py-3 ${quotation.selected ? "border-foreground bg-highlight-soft" : "border-border bg-panel-muted"}`}
        >
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="break-words font-semibold">{quotation.supplierName}</span>
              {quotation.selected ? <Badge variant="info">Chosen quotation</Badge> : null}
            </div>
            <div className="print-money mt-1 text-lg">{formatMoney(quotation.amount)}</div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {quotation.document ? (
              <Button asChild variant="outline" size="sm">
                <a href={buildApiUrl(quotation.document.viewPath)} target="_blank" rel="noreferrer">
                  Open file
                  <ExternalLink />
                </a>
              </Button>
            ) : null}
            {onRemove ? (
              <Button type="button" variant="subtle" size="sm" disabled={disabled} onClick={() => onRemove(quotation.id)}>
                <Trash2 />
                Remove quotation
              </Button>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

// Read-only summary for requests that can no longer be edited.
export function RouteSummary({ request }: { request: ExpenseRequestRecord }) {
  if (!request.route) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Payment route</CardTitle>
        <CardDescription>
          {request.route === "VENDOR"
            ? `Finance pays ${request.eventVendor?.vendor.legalName ?? "the vendor"} directly.`
            : "An organizer receives a cash advance and settles it with receipts."}
        </CardDescription>
      </CardHeader>
      {request.route === "VENDOR" ? (
        <CardContent className="grid gap-4 pt-0">
          <QuotationList quotations={request.quotations} />
          {request.lowestQuoteJustification ? (
            <p className="text-sm leading-6">
              <span className="font-semibold">Why not the lowest quotation:</span> {request.lowestQuoteJustification}
            </p>
          ) : null}
        </CardContent>
      ) : null}
    </Card>
  );
}

export function QuotationPanel({
  request,
  approvedVendors,
  priorTotal,
}: {
  request: ExpenseRequestRecord;
  approvedVendors: EventVendorRecord[];
  // What finance already counts for this vendor and category, from the requests on this page.
  priorTotal: string;
}) {
  const [route, setRoute] = useState<ExpenseRoute>(request.route ?? "VENDOR");
  const [eventVendorId, setEventVendorId] = useState(request.eventVendor?.id ?? "");
  const [justification, setJustification] = useState(request.lowestQuoteJustification ?? "");
  const routeAction = useActionState();
  const quotationAction = useActionState();
  const removeAction = useActionState();

  const needed = quotationsRequired(request.amount, priorTotal);
  const justificationNeeded = needsLowestQuoteJustification(request.quotations);
  const routeSaved = request.route === route && (route === "CASH_ADVANCE" || request.eventVendor?.id === eventVendorId);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Payment route and quotations</CardTitle>
        <CardDescription>
          This event pays vendors through finance. Choose how this request is paid, then add what the vendor quoted.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6 pt-0">
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void routeAction.runAction(async () => {
              await setExpenseRoute(request.id, route === "VENDOR"
                ? {
                    route,
                    eventVendorId,
                    ...(justificationNeeded && justification.trim() ? { lowestQuoteJustification: justification.trim() } : {}),
                  }
                : { route });
            }, "Payment route saved.");
          }}
        >
          <Field label="How should this be paid?">
            <Select
              value={route}
              onChange={(event) => {
                routeAction.clearFeedback();
                setRoute(event.target.value as ExpenseRoute);
              }}
              options={[
                { value: "VENDOR", label: "Finance pays a vendor directly" },
                { value: "CASH_ADVANCE", label: "Cash advance for small purchases" },
              ]}
            />
          </Field>

          {route === "VENDOR" ? (
            <>
              <Field
                label="Vendor"
                description={approvedVendors.length === 0 ? "No vendor is approved yet. Propose one on the Vendors page and wait for approval." : "Only approved vendors can be chosen."}
              >
                <Select
                  value={eventVendorId}
                  onChange={(event) => {
                    routeAction.clearFeedback();
                    setEventVendorId(event.target.value);
                  }}
                  options={[
                    { value: "", label: "Choose an approved vendor" },
                    ...approvedVendors.map((entry) => ({ value: entry.id, label: entry.vendor.legalName })),
                  ]}
                />
              </Field>
              {justificationNeeded ? (
                <Field label="Why not the lowest quotation?" description="You chose a quotation that costs more than another one. Explain the reason in writing.">
                  <Textarea
                    rows={3}
                    maxLength={2000}
                    value={justification}
                    onChange={(event) => {
                      routeAction.clearFeedback();
                      setJustification(event.target.value);
                    }}
                  />
                </Field>
              ) : null}
            </>
          ) : (
            <p className="rounded-md border border-border bg-panel-muted px-4 py-3 text-sm leading-6">
              Cash requests are capped at <span className="print-money">{formatMoney("5000.00")}</span> each and{" "}
              <span className="print-money">{formatMoney("20000.00")}</span> per event. Attach at least one supporting document before you submit.
            </p>
          )}
          <FeedbackMessage feedback={routeAction.feedback} />
          <Button type="submit" disabled={routeAction.isPending || (route === "VENDOR" && !eventVendorId)}>
            {routeAction.isPending ? "Saving route..." : "Save payment route"}
          </Button>
        </form>

        {route === "VENDOR" ? (
          <div className="grid gap-4 border-t border-border pt-6">
            <div>
              <h4 className="text-base font-bold">Quotations</h4>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                {needed === 3
                  ? `This amount needs 3 quotations from different suppliers, each with its own file. You have ${request.quotations.length}.`
                  : `This amount needs 1 quotation. You have ${request.quotations.length}. Three are needed once purchases from this vendor in this category reach ${formatMoney("10000.00")}.`}
                {" "}The chosen quotation must come from the vendor above and match the request amount of{" "}
                <span className="print-money">{formatMoney(request.amount)}</span>.
              </p>
              {!routeSaved ? (
                <p className="mt-2 text-sm font-semibold text-destructive">Save the payment route before you submit.</p>
              ) : null}
            </div>
            <QuotationList
              quotations={request.quotations}
              disabled={removeAction.isPending}
              onRemove={(quotationId) => void removeAction.runAction(async () => {
                await deleteQuotation(quotationId);
              }, "Quotation removed.")}
            />
            <FeedbackMessage feedback={removeAction.feedback} />

            <form
              className="grid gap-4 rounded-md border border-border p-4"
              onSubmit={(event) => {
                event.preventDefault();
                const form = event.currentTarget;
                const data = new FormData(form);
                const body = new FormData();
                body.set("supplierName", String(data.get("supplierName") ?? "").trim());
                body.set("amount", String(data.get("amount") ?? "").trim());
                body.set("selected", data.get("selected") === "on" ? "true" : "false");
                const file = data.get("document");
                if (file instanceof File && file.size > 0) body.set("document", file);
                void quotationAction.runAction(async () => {
                  await addQuotation(request.id, body);
                  form.reset();
                }, "Quotation added.");
              }}
            >
              <p className="text-sm font-semibold">Add a quotation</p>
              <div className="grid gap-4 md:grid-cols-2">
                <Field label="Supplier name">
                  <Input name="supplierName" maxLength={160} onChange={quotationAction.clearFeedback} required />
                </Field>
                <Field label="Quoted amount (BDT)">
                  <Input name="amount" type="number" min="0.01" step="0.01" inputMode="decimal" className="print-money" onChange={quotationAction.clearFeedback} required />
                </Field>
              </div>
              <Field label="Quotation file">
                <Input name="document" type="file" onChange={quotationAction.clearFeedback} required />
              </Field>
              <label className="flex items-center gap-3 rounded-md border border-border bg-panel-muted px-4 py-3 text-sm">
                <input type="checkbox" name="selected" onChange={quotationAction.clearFeedback} />
                This is the quotation we are choosing
              </label>
              <FeedbackMessage feedback={quotationAction.feedback} />
              <Button type="submit" disabled={quotationAction.isPending}>
                {quotationAction.isPending ? "Uploading..." : "Add quotation"}
              </Button>
            </form>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
