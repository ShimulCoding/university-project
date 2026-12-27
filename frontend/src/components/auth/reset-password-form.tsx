"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import { CheckCircle, KeyRound, ShieldAlert } from "lucide-react";

import { getApiErrorMessage } from "@/lib/api/shared";
import { postJson } from "@/lib/api/client";
import { resolveResetToken } from "@/lib/reset-token";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { PasswordInput } from "@/components/ui/password-input";

// The secret stands behind the # of the link, which browsers never send to a server.
function subscribeFragment(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  window.addEventListener("popstate", onChange);
  return () => {
    window.removeEventListener("hashchange", onChange);
    window.removeEventListener("popstate", onChange);
  };
}
const browserFragment = () => window.location.hash;
const serverFragment = () => undefined;

const looks = {
  neutral: "border-primary/10 bg-primary/5 text-primary",
  success: "border-success/10 bg-success-muted text-success",
  danger: "border-destructive/10 bg-destructive/5 text-destructive",
};

function ResetCard({ title, description, icon: Icon, look = "neutral", role, children }: {
  title: string;
  description: string;
  icon: LucideIcon;
  look?: keyof typeof looks;
  role?: "status" | "alert";
  children?: React.ReactNode;
}) {
  return (
    <main id="main-content" tabIndex={-1} className="flex min-h-[65vh] items-center justify-center px-4 py-12">
      <Card className="w-full max-w-md">
        <CardHeader>
          <div className={cn("flex h-11 w-11 items-center justify-center rounded-2xl border", looks[look])}>
            <Icon className="h-5 w-5" aria-hidden="true" />
          </div>
          <h1 className="pt-1 font-display text-3xl font-normal">{title}</h1>
          <CardDescription role={role}>{description}</CardDescription>
        </CardHeader>
        {children ? <CardContent>{children}</CardContent> : null}
      </Card>
    </main>
  );
}

const SignInButton = ({ href = "/my" }: { href?: string }) => <Button asChild className="w-full"><Link href={href}>Go to sign in</Link></Button>;

export function ResetPassword() {
  const searchParams = useSearchParams();
  const fragment = useSyncExternalStore(subscribeFragment, browserFragment, serverFragment);
  const token = resolveResetToken(fragment, searchParams.get("token"));

  if (token === undefined) return <ResetCard icon={KeyRound} title="Checking reset link" description="One moment…" role="status" />;
  if (!token) {
    return (
      <ResetCard icon={ShieldAlert} look="danger" role="alert" title="Invalid reset link" description="Part of the link is missing. Open it again from the email, or ask for a new one with “Forgot password?” on the sign-in page.">
        <SignInButton />
      </ResetCard>
    );
  }
  return <ResetPasswordForm key={token} token={token} />;
}

function ResetPasswordForm({ token }: { token: string }) {
  const [newPassword, setNewPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ message: string; signInPath: string } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const tooShort = newPassword.length < 8;

  if (saved) {
    return (
      <ResetCard icon={CheckCircle} look="success" role="status" title="Password reset successfully" description={saved.message}>
        <SignInButton href={saved.signInPath} />
      </ResetCard>
    );
  }

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (tooShort) {
      setErrorMessage("Use at least 8 characters.");
      return;
    }
    try {
      setIsSubmitting(true);
      setErrorMessage(null);
      setSaved(await postJson<{ message: string; signInPath: string }>("/auth/reset-password", { token, newPassword }));
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, "The password could not be saved. The link may have expired or already been used."));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <ResetCard icon={KeyRound} title="Set new password" description="You then sign in with it. Every device that is signed in now is signed out.">
      <form onSubmit={handleSubmit} className="space-y-4">
        <Field label="New password" description="Use at least 8 characters." error={tooShort ? errorMessage : undefined}>
          <PasswordInput
            value={newPassword}
            onChange={(event) => {
              setErrorMessage(null);
              setNewPassword(event.target.value);
            }}
            minLength={8}
            required
            autoComplete="new-password"
          />
        </Field>
        {errorMessage && !tooShort ? (
          <div role="alert" className="rounded-[1rem] border border-destructive/15 bg-destructive/5 px-4 py-3 text-sm text-destructive">{errorMessage}</div>
        ) : null}
        <Button type="submit" disabled={isSubmitting} className="w-full">{isSubmitting ? "Saving…" : "Save new password"}</Button>
      </form>
    </ResetCard>
  );
}
