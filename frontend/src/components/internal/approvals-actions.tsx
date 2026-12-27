"use client";

import { useState } from "react";

import type { ApprovalDecisionType, ApprovalQueueItem } from "@/types";
import { patchJson, postJson } from "@/lib/api/client";
import { approvalKinds } from "@/lib/approvals";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { FeedbackMessage, useActionState } from "@/components/internal/action-utils";

export function ApprovalDecisionForm({ item }: { item: Pick<ApprovalQueueItem, "entityType" | "entityId"> }) {
  const [comment, setComment] = useState("");
  const [missingReason, setMissingReason] = useState(false);
  const { feedback, isPending, clearFeedback, runAction } = useActionState();

  const decide = (decision: ApprovalDecisionType) => {
    const message = comment.trim();
    if (decision !== "APPROVED" && message.length < 3) {
      setMissingReason(true);
      return;
    }
    void runAction(
      () =>
        item.entityType === "BUDGET"
          ? patchJson(`/budgets/${item.entityId}/state`, { state: decision === "APPROVED" ? "APPROVED" : "REVISED", comment: message || undefined })
          : postJson(`/approvals/${item.entityType}/${item.entityId}/decisions`, { decision, comment: message }),
      decision === "APPROVED"
        ? approvalKinds[item.entityType].approved
        : decision === "RETURNED"
          ? "Sent back. The event team reads your message and can correct it."
          : "Rejected. The event team can read why.",
    );
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Your decision</CardTitle>
        <CardDescription>
          {item.entityType === "BUDGET"
            ? "Send it back when something has to change. The event team then makes a new version."
            : "Send it back when it can be corrected. Reject it when the answer is no."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 pt-0">
        <Field
          label="Message to the event team"
          description="They read this. Needed unless you approve."
          error={missingReason ? "Tell them why, so they know what to do next." : undefined}
        >
          <Textarea
            rows={3}
            maxLength={1000}
            value={comment}
            onChange={(event) => {
              setComment(event.target.value);
              setMissingReason(false);
              clearFeedback();
            }}
            placeholder="The hall costs more than last year. Please add the new price list."
          />
        </Field>
        <FeedbackMessage feedback={feedback} />
        <div className="flex flex-wrap gap-3">
          <Button type="button" disabled={isPending} onClick={() => decide("APPROVED")}>
            {isPending ? "Saving…" : "Approve"}
          </Button>
          <Button type="button" variant="outline" disabled={isPending} onClick={() => decide("RETURNED")}>
            Send back
          </Button>
          {item.entityType === "BUDGET" ? null : (
            <Button type="button" variant="danger" disabled={isPending} onClick={() => decide("REJECTED")}>
              Reject
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
