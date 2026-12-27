"use client";

import { useState } from "react";

import { postJson } from "@/lib/api/client";
import { formatDateTime } from "@/lib/format";
import { pressedButton } from "@/lib/form-data";
import type { UserProfile } from "@/types";
import { FeedbackMessage, useActionState } from "@/components/internal/action-utils";
import { PasswordLinkNote, type PasswordLink } from "@/components/internal/new-account-links";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CopyField } from "@/components/ui/copy-field";
import { Field } from "@/components/ui/field";
import { PasswordInput } from "@/components/ui/password-input";

type SetupCode = { code: string; expiresAt: string; replaced: boolean };

/** Forgotten password, first setup of the authenticator, and a lost phone. */
export function SignInHelp({ user, isSelf }: { user: UserProfile; isSelf: boolean }) {
  const [confirmed, setConfirmed] = useState(false);
  const [passwordLink, setPasswordLink] = useState<PasswordLink | null>(null);
  const [setupCode, setSetupCode] = useState<SetupCode | null>(null);
  const { feedback, isPending, runAction } = useActionState({ refresh: false });
  const needsTwoSteps = user.roles.includes("SYSTEM_ADMIN") || user.eventRoles.length > 0 || user.mfaEnrolled;
  if (isSelf && !user.mfaEnrolled) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">{isSelf ? "Your authenticator" : "Help this person sign in"}</CardTitle>
        <CardDescription>
          {isSelf
            ? "New phone? Make a setup code, then sign in again and scan the new picture. You are signed out everywhere, so copy the code first."
            : "First make sure that it is really this person: speak to them, or see them. Then give them the link or the code yourself."}
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-0">
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const currentPassword = new FormData(form).get("currentPassword");
            const what = pressedButton(event);
            void runAction(async () => {
              const request = { userId: user.id, currentPassword, identityConfirmed: true };
              if (what === "password") setPasswordLink(await postJson<PasswordLink>("/auth/password-links", request));
              else setSetupCode(await postJson<SetupCode>("/auth/mfa/enrollment-grants", { ...request, replaceExisting: what === "replace" }));
              form.reset();
              setConfirmed(false);
            }, what === "password" ? "The link is ready." : "The setup code is ready.");
          }}
        >
          <Field label="Your current administrator password">
            <PasswordInput name="currentPassword" autoComplete="current-password" minLength={8} required />
          </Field>
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} required />
            {isSelf ? "I want to replace my own authenticator." : "I verified this person’s identity."}
          </label>
          <FeedbackMessage feedback={feedback} />
          <div className="flex flex-wrap gap-3">
            {isSelf ? null : <Button type="submit" value="password" variant="outline" disabled={!confirmed || isPending}>Make a link for a new password</Button>}
            {!needsTwoSteps ? null : user.mfaEnrolled ? (
              <Button type="submit" value="replace" variant="danger" disabled={!confirmed || isPending}>{isSelf ? "Replace my authenticator" : "Replace the lost authenticator"}</Button>
            ) : (
              <Button type="submit" value="setup" disabled={!confirmed || isPending}>Make a setup code</Button>
            )}
          </div>
          {needsTwoSteps && user.mfaEnrolled && !isSelf ? (
            <p className="text-xs leading-5 text-muted-foreground">Replacing signs the person out everywhere. The old authenticator and its recovery codes stop working at once.</p>
          ) : null}
        </form>
        {passwordLink || setupCode ? (
          <div className="mt-5 space-y-4">
            {passwordLink ? <PasswordLinkNote account={{ ...user, ...passwordLink }} /> : null}
            {setupCode ? (
              <div className="rounded-xl border border-border bg-panel-muted p-4">
                <CopyField label="Setup code" description={`${setupCode.replaced ? "The old authenticator no longer works. " : ""}${isSelf ? "Type this after your password when you sign in again." : "The person types this after the password."} It works once, until ${formatDateTime(setupCode.expiresAt)}, and is shown only here.`} value={setupCode.code} />
              </div>
            ) : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
