"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

/** A long text that is passed on, such as a link or a code, with a button to copy it. */
export function CopyField({ label, description, value }: { label: string; description?: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-2">
      <Field label={label} description={description}>
        <Input className="font-mono text-xs" value={value} autoComplete="off" readOnly onFocus={(event) => event.target.select()} />
      </Field>
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => {
          // Where the browser refuses, the text can still be selected and copied by hand.
          navigator.clipboard?.writeText(value).then(() => setCopied(true), () => setCopied(false));
        }}
      >
        {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
        <span role="status">{copied ? "Copied" : "Copy"}</span>
        <span className="sr-only"> {label}</span>
      </Button>
    </div>
  );
}
