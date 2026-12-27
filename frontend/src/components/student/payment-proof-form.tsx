"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { getApiErrorMessage } from "@/lib/api/shared";
import { postFormData } from "@/lib/api/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

type PaymentProofFieldErrors = Partial<
  Record<"externalChannel" | "transactionReference" | "amount" | "referenceText" | "proofFile", string>
>;

const paymentMethods = ["bKash", "Nagad", "Rocket", "Bank transfer", "Cash", "Other"];
const maxFileBytes = 5 * 1024 * 1024;

export function PaymentProofForm({ registrationId, fee }: { registrationId: string; fee: string | null }) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement | null>(null);
  const [fieldErrors, setFieldErrors] = useState<PaymentProofFieldErrors>({});
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRoutingPending, startTransition] = useTransition();
  const isBusy = isSubmitting || isRoutingPending;

  const clearFieldError = (field: keyof PaymentProofFieldErrors) => {
    setErrorMessage(null);
    setSuccessMessage(null);
    setFieldErrors((current) => ({
      ...current,
      [field]: undefined,
    }));
  };

  const handleSubmit = async (submitEvent: React.FormEvent<HTMLFormElement>) => {
    submitEvent.preventDefault();

    const formData = new FormData(submitEvent.currentTarget);
    const externalChannel = formData.get("externalChannel")?.toString().trim() ?? "";
    const transactionReference = formData.get("transactionReference")?.toString().trim() ?? "";
    const referenceText = formData.get("referenceText")?.toString().trim() ?? "";
    const amount = formData.get("amount")?.toString().trim() ?? "";
    const proofFile = formData.get("proofFile");
    const hasProofFile = proofFile instanceof File && proofFile.size > 0;
    const tooLarge = formData.getAll("proofFile").some((file) => file instanceof File && file.size > maxFileBytes);
    const nextFieldErrors: PaymentProofFieldErrors = {};

    if (externalChannel.length < 2) {
      nextFieldErrors.externalChannel = "Choose how you paid.";
    }

    if (amount && !/^\d+(\.\d{1,2})?$/.test(amount)) {
      nextFieldErrors.amount = "Write the amount in numbers, for example 500.";
    } else if (!amount && fee !== null) {
      nextFieldErrors.amount = "Write the amount you paid.";
    }

    if (!transactionReference && !referenceText && !hasProofFile) {
      nextFieldErrors.transactionReference = "Give the transaction number or attach a receipt.";
      nextFieldErrors.proofFile = "Give the transaction number or attach a receipt.";
    } else if (tooLarge) {
      nextFieldErrors.proofFile = "Each file can be up to 5 MB. Choose a smaller file.";
    }

    if (Object.keys(nextFieldErrors).length > 0) {
      setFieldErrors(nextFieldErrors);
      setErrorMessage("Please correct the marked fields.");
      return;
    }

    try {
      setIsSubmitting(true);
      setErrorMessage(null);
      setSuccessMessage(null);
      setFieldErrors({});
      formData.set("externalChannel", externalChannel);

      if (transactionReference) {
        formData.set("transactionReference", transactionReference);
      } else {
        formData.delete("transactionReference");
      }

      if (referenceText) {
        formData.set("referenceText", referenceText);
      } else {
        formData.delete("referenceText");
      }

      if (amount) {
        formData.set("amount", amount);
      } else {
        formData.delete("amount");
      }

      await postFormData(`/payments/registrations/${registrationId}/proofs`, formData);

      formRef.current?.reset();
      setSuccessMessage("Payment proof sent. Opening your registration…");
      setIsSubmitting(false);
      startTransition(() => {
        router.push(`/registrations/${registrationId}`);
        router.refresh();
      });
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, "Unable to submit the payment proof."));
      setIsSubmitting(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-2xl">Submit payment proof</CardTitle>
        <CardDescription>
          After you have paid, tell us how. The event&apos;s Finance Controller compares it with the money received.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form ref={formRef} className="grid gap-5" onSubmit={handleSubmit}>
          <Field
            label="How did you pay?"
            error={fieldErrors.externalChannel}
          >
            <Select
              name="externalChannel"
              defaultValue=""
              options={[{ value: "", label: "Choose one" }, ...paymentMethods.map((method) => ({ value: method, label: method }))]}
              onChange={() => clearFieldError("externalChannel")}
              aria-invalid={Boolean(fieldErrors.externalChannel)}
              required
            />
          </Field>
          <Field
            label="Transaction number"
            description="The code in the confirmation message, for example 9AB3C7D2EF. Leave it empty for cash."
            error={fieldErrors.transactionReference}
          >
            <Input
              name="transactionReference"
              maxLength={120}
              onChange={() => clearFieldError("transactionReference")}
              aria-invalid={Boolean(fieldErrors.transactionReference)}
            />
          </Field>
          <Field
            label="Amount paid (BDT)"
            description={fee === null ? "Exactly what you sent." : "Exactly what you sent, without the sending charge."}
            error={fieldErrors.amount}
          >
            <Input
              name="amount"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              defaultValue={fee ?? ""}
              onChange={() => clearFieldError("amount")}
              aria-invalid={Boolean(fieldErrors.amount)}
              required={fee !== null}
            />
          </Field>
          <Field
            label="Note"
            description="Optional. For example, whose number you paid from."
            error={fieldErrors.referenceText}
          >
            <Textarea
              name="referenceText"
              rows={3}
              maxLength={2000}
              onChange={() => clearFieldError("referenceText")}
              aria-invalid={Boolean(fieldErrors.referenceText)}
            />
          </Field>
          <Field
            label="Receipt or screenshot"
            description="Photo (JPEG or PNG) or PDF, up to 5 MB each."
            error={fieldErrors.proofFile}
          >
            <Input
              name="proofFile"
              type="file"
              accept="image/jpeg,image/png,application/pdf"
              multiple
              onChange={() => clearFieldError("proofFile")}
              aria-invalid={Boolean(fieldErrors.proofFile)}
            />
          </Field>
          {errorMessage ? (
            <div role="alert" className="rounded-[1rem] border border-destructive/15 bg-destructive/5 px-4 py-3 text-sm text-destructive">
              {errorMessage}
            </div>
          ) : null}
          {successMessage ? (
            <div role="status" className="rounded-[1rem] border border-success/15 bg-success-muted px-4 py-3 text-sm text-success">
              {successMessage}
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={isBusy}>
              {isBusy ? "Sending…" : "Submit for verification"}
            </Button>
            <span className="text-sm text-muted-foreground">
              The result will appear on your registration page.
            </span>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
