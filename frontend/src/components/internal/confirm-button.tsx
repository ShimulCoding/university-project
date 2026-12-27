"use client";

import { useState } from "react";

import { Button, type ButtonProps } from "@/components/ui/button";

/** Asks once more before doing something that is hard or impossible to undo. */
export function ConfirmButton({
  children,
  question,
  confirmLabel,
  pendingLabel = "Saving…",
  isPending,
  disabled,
  onConfirm,
  ...buttonProps
}: Omit<ButtonProps, "onClick" | "type"> & {
  question: string;
  confirmLabel: string;
  pendingLabel?: string;
  isPending: boolean;
  onConfirm: () => void;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking && !isPending) {
    return (
      <Button type="button" disabled={disabled} onClick={() => setAsking(true)} {...buttonProps}>
        {children}
      </Button>
    );
  }
  return (
    <div className="space-y-3 rounded-[1rem] border border-warning/30 bg-warning-muted p-4">
      <p className="text-sm leading-6 text-foreground">{question}</p>
      <div className="flex flex-wrap gap-3">
        <Button
          type="button"
          {...buttonProps}
          disabled={disabled || isPending}
          onClick={() => {
            setAsking(false);
            onConfirm();
          }}
        >
          {isPending ? pendingLabel : confirmLabel}
        </Button>
        <Button type="button" variant="outline" size={buttonProps.size} disabled={isPending} onClick={() => setAsking(false)}>
          Go back
        </Button>
      </div>
    </div>
  );
}
