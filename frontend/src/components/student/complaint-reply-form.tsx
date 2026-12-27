"use client";

import { useState } from "react";

import type { ComplaintState } from "@/types";
import { postFormData } from "@/lib/api/client";
import { checkEvidence, evidenceAccept, evidenceLimitMb } from "@/lib/evidence";
import { FeedbackMessage, useActionState } from "@/components/internal/action-utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

const maxFiles = 5;

export function ComplaintReplyForm({ complaintId, state }: { complaintId: string; state: ComplaintState }) {
  const [sent, setSent] = useState(0);
  const [fileError, setFileError] = useState<string | null>(null);
  const { feedback, isPending, clearFeedback, runAction } = useActionState();

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">{state === "RESOLVED" ? "Not solved for you?" : "Write to the reviewers"}</CardTitle>
        <CardDescription>
          {state === "RESOLVED" ? "Write what is still missing. That opens the complaint again." : "Add something you forgot, or answer their question."}
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-0">
        <form
          key={sent}
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const formData = new FormData(event.currentTarget);
            const files = formData.getAll("evidence").filter((file): file is File => file instanceof File && file.size > 0);
            const problem = checkEvidence(files, maxFiles);
            setFileError(problem);
            if (problem) return;
            const body = new FormData();
            body.set("body", String(formData.get("body") ?? "").trim());
            for (const file of files) body.append("evidence", file);
            void runAction(async () => {
              await postFormData(`/complaints/${complaintId}/messages`, body);
              setSent((count) => count + 1);
            }, "Your message was sent.");
          }}
        >
          <Field label="Your message">
            <Textarea name="body" rows={4} minLength={3} maxLength={3000} onChange={clearFeedback} required />
          </Field>
          <Field label="Add files" description={`Optional. JPG, PNG or PDF, up to ${maxFiles} files of ${evidenceLimitMb} MB each.`} error={fileError}>
            <Input name="evidence" type="file" accept={evidenceAccept} multiple onChange={() => setFileError(null)} />
          </Field>
          <FeedbackMessage feedback={feedback} />
          <div>
            <Button type="submit" disabled={isPending}>{isPending ? "Sending…" : "Send message"}</Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
