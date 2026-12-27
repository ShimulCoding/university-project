"use client";

import { useRouter } from "next/navigation";

import { patchJson, postJson } from "@/lib/api/client";
import type { UserProfile } from "@/types";
import { FeedbackMessage, useActionState } from "@/components/internal/action-utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";

function AccountForm({ title, description, button, done, goTo, send, children }: {
  title: string;
  description: string;
  button: string;
  done: string;
  goTo?: string;
  send: (values: Record<string, FormDataEntryValue>) => Promise<unknown>;
  children: React.ReactNode;
}) {
  const { feedback, isPending, clearFeedback, runAction } = useActionState();
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="pt-0">
        <form
          className="space-y-4"
          onChange={clearFeedback}
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const values = Object.fromEntries(new FormData(form));
            void runAction(async () => {
              await send(values);
              for (const field of form.querySelectorAll<HTMLInputElement>("input[data-secret]")) field.value = "";
            }, done, goTo);
          }}
        >
          {children}
          <FeedbackMessage feedback={feedback} />
          <Button type="submit" disabled={isPending}>{isPending ? "Saving…" : button}</Button>
        </form>
      </CardContent>
    </Card>
  );
}

export function StudentDetailsForm({ user }: { user: UserProfile }) {
  return (
    <AccountForm
      title="Batch, department and section"
      description="Changes appear on your next registrations. If your name or Student ID is wrong, ask the System Admin."
      button="Save my details"
      done="Your details are saved."
      send={(values) => patchJson("/users/me", values)}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Batch"><Input name="batch" defaultValue={user.batch ?? ""} maxLength={20} required /></Field>
        <Field label="Department"><Input name="department" defaultValue={user.department ?? ""} maxLength={50} required /></Field>
        <Field label="Section"><Input name="section" defaultValue={user.section ?? ""} maxLength={10} required /></Field>
      </div>
    </AccountForm>
  );
}

export function ChangePasswordForm() {
  return (
    <AccountForm
      title="Change password"
      description="You stay signed in here. Every other device is signed out."
      button="Change password"
      done="Your password is changed."
      send={(values) => postJson("/auth/change-password", values)}
    >
      <Field label="Current password">
        <PasswordInput name="currentPassword" autoComplete="current-password" minLength={8} data-secret required />
      </Field>
      <Field label="New password" description="At least 8 characters, and not one you use elsewhere.">
        <PasswordInput name="newPassword" autoComplete="new-password" minLength={8} maxLength={72} data-secret required />
      </Field>
    </AccountForm>
  );
}

export function ChangeEmailForm({ user, signInPath }: { user: UserProfile; signInPath: string }) {
  const router = useRouter();
  return (
    <AccountForm
      title="Change email address"
      description="Links for a new password go to this address. You are signed out everywhere and sign in again."
      button="Change email address"
      done="Your email address is changed. Sign in again."
      goTo={signInPath}
      send={async (values) => {
        await patchJson("/auth/update-email", values);
        router.prefetch(signInPath);
      }}
    >
      <Field label="New email address">
        <Input name="email" type="email" maxLength={255} autoComplete="email" placeholder={user.email} required />
      </Field>
      <Field label="Your password">
        <PasswordInput name="currentPassword" autoComplete="current-password" minLength={8} data-secret required />
      </Field>
    </AccountForm>
  );
}
