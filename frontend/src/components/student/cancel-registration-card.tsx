"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { postEmpty } from "@/lib/api/client";
import { getApiErrorMessage } from "@/lib/api/shared";

export function CancelRegistrationCard({ registrationId, eventSlug }: { registrationId: string; eventSlug: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cancel = async () => {
    setPending(true);
    setError(null);
    try {
      await postEmpty(`/registrations/${registrationId}/cancel`);
      // This page no longer exists for the student, so go back to the event.
      router.replace(`/events/${eventSlug}`);
      router.refresh();
    } catch (reason) {
      setError(getApiErrorMessage(reason, "The registration could not be cancelled."));
      setPending(false);
    }
  };

  return (
    <Card tone="muted">
      <CardHeader>
        <CardTitle className="text-xl">Not able to attend?</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 pt-0">
        <p className="text-sm leading-6 text-muted-foreground">
          You can cancel until you send a payment proof. Your seat goes to someone else, and you can register again only if seats are left.
        </p>
        {confirming ? (
          <div className="flex flex-wrap gap-3">
            <Button type="button" variant="danger" disabled={pending} onClick={() => void cancel()}>
              {pending ? "Cancelling" : "Yes, cancel my registration"}
            </Button>
            <Button type="button" variant="outline" disabled={pending} onClick={() => setConfirming(false)}>
              Keep it
            </Button>
          </div>
        ) : (
          <Button type="button" variant="outline" onClick={() => setConfirming(true)}>
            Cancel registration
          </Button>
        )}
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      </CardContent>
    </Card>
  );
}
