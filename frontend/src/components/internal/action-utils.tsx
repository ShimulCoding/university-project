"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { getApiErrorMessage } from "@/lib/api/shared";
import { announce } from "@/lib/notice";

type ActionState = {
  message: string | null;
  tone: "success" | "error" | null;
};

/** `refresh: false` for forms that change nothing on the page around them. */
export function useActionState({ refresh = true }: { refresh?: boolean } = {}) {
  const [feedback, setFeedback] = useState<ActionState>({
    message: null,
    tone: null,
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRoutingPending, startTransition] = useTransition();
  const router = useRouter();
  const isPending = isSubmitting || isRoutingPending;
  const submitting = useRef(false);
  const finished = useRef<{ message: string; at: number } | null>(null);

  // A decided item often leaves the page together with this form, and its message with it.
  useEffect(() => () => {
    if (finished.current && Date.now() - finished.current.at < 8000) announce(finished.current.message);
  }, []);

  const clearFeedback = () => setFeedback({ message: null, tone: null });

  /** `goTo` opens another page afterwards, for example the item that was just made. */
  const runAction = async (action: () => Promise<void>, successMessage: string, goTo?: string) => {
    if (submitting.current || isRoutingPending) return;
    submitting.current = true;
    try {
      setIsSubmitting(true);
      clearFeedback();
      await action();
      setFeedback({ message: successMessage, tone: "success" });
      if (!refresh && !goTo) return;
      finished.current = { message: successMessage, at: Date.now() };
      startTransition(() => {
        if (goTo) router.push(goTo);
        router.refresh();
      });
    } catch (error) {
      setFeedback({
        message: getApiErrorMessage(error, "The action could not be completed."),
        tone: "error",
      });
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  };

  return {
    feedback,
    isPending,
    isRefreshing: isRoutingPending,
    clearFeedback,
    runAction,
  };
}

/** After a lost answer the same entry is sent again, never a second one. */
export function UnconfirmedNote() {
  return (
    <p role="status" className="text-sm leading-6 text-muted-foreground">
      This submission is unconfirmed: the answer did not arrive. Send the same entry again; it is never written down twice.
    </p>
  );
}

export function FeedbackMessage({
  feedback,
}: {
  feedback: ActionState;
}) {
  if (!feedback.message || !feedback.tone) {
    return null;
  }

  return (
    <div
      role={feedback.tone === "error" ? "alert" : "status"}
      className={
        feedback.tone === "success"
          ? "rounded-[1rem] border border-success/15 bg-success-muted px-4 py-3 text-sm text-success"
          : "rounded-[1rem] border border-destructive/15 bg-destructive/5 px-4 py-3 text-sm text-destructive"
      }
    >
      {feedback.message}
    </div>
  );
}
