"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, LockKeyhole } from "lucide-react";

import { postJson } from "@/lib/api/client";
import { announce } from "@/lib/notice";
import { FeedbackMessage, useActionState } from "@/components/internal/action-utils";
import { ForgotPassword } from "@/components/auth/forgot-password";
import { MfaAccessPanel, type PasswordLoginResponse } from "@/components/auth/mfa-access-panel";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";

const kinds = {
  system: {
    icon: LockKeyhole,
    title: "System Administrator Sign In",
    description: "Use your administrator account to manage the platform.",
    path: "/auth/internal-login",
    emailLabel: "Administrator email",
    button: "Sign in as System Admin",
    helper: "Ask another System Admin for a link. Without one, the person who runs the server can make it.",
  },
  event: {
    icon: KeyRound,
    title: "Event Team Sign In",
    description: "Use the email address with which the System Admin put you on the team.",
    path: "/auth/event-team-login",
    emailLabel: "Email",
    button: "Open event workspace",
    helper: "Ask the System Admin for a link.",
  },
};

/** For event teams, with or without a chosen event, and for System Admins. */
export function StaffSignIn({ kind, eventLookupKey }: { kind: keyof typeof kinds; eventLookupKey?: string }) {
  const { icon: Icon, ...texts } = kinds[kind];
  const router = useRouter();
  const [step, setStep] = useState<"PASSWORD" | "FORGOT" | "ENROLL" | "VERIFY">("PASSWORD");
  const { feedback, isPending, clearFeedback, runAction } = useActionState({ refresh: false });

  return (
    <Card className="border-0 p-0 shadow-none sm:p-0">
      <CardHeader>
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-primary/10 bg-primary/5 text-primary">
          <Icon className="h-5 w-5" aria-hidden="true" />
        </div>
        <CardTitle className="mt-4 text-2xl">{texts.title}</CardTitle>
        <CardDescription>{texts.description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {step === "FORGOT" ? <ForgotPassword helper={texts.helper} onBack={() => setStep("PASSWORD")} /> : null}
        {step === "ENROLL" || step === "VERIFY" ? <MfaAccessPanel mode={step} onComplete={() => { announce("You are signed in."); router.refresh(); }} onCancel={() => setStep("PASSWORD")} /> : null}
        {step === "PASSWORD" ? (
          <form
            className="space-y-4"
            onChange={clearFeedback}
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              void runAction(async () => {
                // Always answers with the second step; nobody is signed in yet.
                const result = await postJson<PasswordLoginResponse>(texts.path, {
                  email: data.get("email")?.toString().trim(),
                  password: data.get("password"),
                  eventLookupKey,
                });
                if ("mfaRequired" in result) setStep(result.mode);
              }, "");
            }}
          >
            <Field label={texts.emailLabel}>
              <Input name="email" type="email" autoComplete="username" required />
            </Field>
            <Field label="Password">
              <PasswordInput name="password" autoComplete="current-password" minLength={8} required />
            </Field>
            <FeedbackMessage feedback={feedback} />
            <Button type="submit" className="w-full" disabled={isPending}>{isPending ? "One moment…" : kind === "event" && !eventLookupKey ? "Sign in" : texts.button}</Button>
            <button type="button" onClick={() => setStep("FORGOT")} className="focus-ring inline-flex min-h-11 items-center rounded-lg text-sm font-medium text-success hover:underline">
              Forgot password?
            </button>
          </form>
        ) : null}
        <p className="border-t border-border pt-5 text-xs leading-6 text-muted-foreground">
          {kind === "system" ? "Part of an event team? " : "Student? "}
          <Link href={kind === "system" ? "/dashboard/my-events" : "/my"} className="focus-ring rounded font-semibold text-success">
            {kind === "system" ? "Sign in here" : "Go to your own page"}
          </Link>
          .
        </p>
      </CardContent>
    </Card>
  );
}
