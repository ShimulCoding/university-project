"use client";

import { useState } from "react";

import { checkEvidence, evidenceAccept, evidenceLimitMb } from "@/lib/evidence";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

const maxFiles = 15;

/** Files for a money entry. Says at once what the server would refuse after a long upload. */
export function DocumentField({ name, label, hint, required = false }: { name: string; label: string; hint?: string; required?: boolean }) {
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <Field label={label} description={`${hint ? `${hint} ` : ""}JPG, PNG or PDF, up to ${evidenceLimitMb} MB each.`} error={problem}>
      <Input
        name={name}
        type="file"
        accept={evidenceAccept}
        multiple
        required={required}
        onChange={(event) => {
          const found = checkEvidence([...(event.target.files ?? [])], maxFiles);
          event.target.setCustomValidity(found ?? "");
          setProblem(found);
        }}
      />
    </Field>
  );
}
