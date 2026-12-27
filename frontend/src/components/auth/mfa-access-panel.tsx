"use client";

import { useState } from "react";
import type { UserProfile } from "@/types";
import { postEmpty, postJson } from "@/lib/api/client";
import { getApiErrorMessage } from "@/lib/api/shared";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { CopyField } from "@/components/ui/copy-field";
import { QrCode } from "@/components/ui/qr-code";

export type PasswordLoginResponse = { user: UserProfile } | { mfaRequired: true; mode: "ENROLL" | "VERIFY" };

export function MfaAccessPanel({ mode, onComplete, onCancel }: { mode: "ENROLL" | "VERIFY"; onComplete: () => void; onCancel: () => void }) {
  const [enrollmentCode, setEnrollmentCode] = useState("");
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [code, setCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const needsSetup = mode === "ENROLL" && !setup;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(null);
    try {
      if (needsSetup) {
        setSetup(await postJson<{ secret: string; uri: string }>("/auth/mfa/start-enrollment", { enrollmentCode: enrollmentCode.trim() }));
        setEnrollmentCode("");
      } else {
        const result = await postJson<{ recoveryCodes?: string[] }>("/auth/mfa/verify", { code: code.trim() });
        setSetup(null); setCode("");
        if (result.recoveryCodes) setRecoveryCodes(result.recoveryCodes); else onComplete();
      }
    } catch (cause) { setError(getApiErrorMessage(cause, "Unable to verify this sign-in.")); }
    finally { setBusy(false); }
  }

  if (recoveryCodes) return <div className="space-y-4">
    <h3 className="font-display text-xl">Save your recovery codes</h3>
    <p className="text-sm text-muted-foreground">If you lose your phone, sign in with one of these instead. Each works once. Write them down or print them and keep them private: they are not shown again.</p>
    <ul className="grid gap-2 rounded-xl border border-border bg-panel-muted p-4 text-xs sm:grid-cols-2" aria-label="One-use recovery codes">
      {recoveryCodes.map((value) => <li key={value}><code className="break-all font-mono">{value}</code></li>)}
    </ul>
    <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={saved} onChange={(event) => setSaved(event.target.checked)} />I stored these codes safely.</label>
    <Button disabled={!saved} onClick={onComplete}>Continue to workspace</Button>
  </div>;

  return <form onSubmit={submit} className="space-y-4" aria-label="Multifactor sign-in">
    <div><h3 className="font-display text-xl">{mode === "ENROLL" ? "Set up your authenticator" : "Verify your sign-in"}</h3>
      <p className="mt-2 text-sm text-muted-foreground">{needsSetup ? "People who handle money or accounts sign in with two steps. The System Admin gives you a one-use setup code after making sure that it is you." : setup ? "Scan the picture with an authenticator app on your phone, for example Google Authenticator. Then type the six digits it shows." : "Open the authenticator app on your phone and type the six digits it shows. You have five minutes."}</p>
    </div>
    {needsSetup ? <Field label="Setup code"><Input autoComplete="off" value={enrollmentCode} onChange={(event) => setEnrollmentCode(event.target.value)} maxLength={64} minLength={64} required /></Field> : <>
      {setup ? <>
        <QrCode value={setup.uri} label="Picture to scan with your authenticator app" />
        <CopyField label="Authenticator setup key" description="No camera at hand? Type this key into the app instead. Show it to nobody." value={setup.secret} />
      </> : null}
      <Field label={mode === "ENROLL" ? "Authenticator code" : "Authenticator or recovery code"}><Input value={code} onChange={(event) => setCode(event.target.value)} autoComplete="one-time-code" maxLength={80} minLength={6} required /></Field>
    </>}
    {error ? <p role="alert" className="rounded-xl border border-destructive/20 bg-destructive/5 p-3 text-sm text-destructive">{error}</p> : null}
    <div className="flex flex-wrap gap-3"><Button type="submit" disabled={busy}>{busy ? "Verifying..." : needsSetup ? "Continue" : "Verify sign-in"}</Button>
      <Button type="button" variant="outline" disabled={busy} onClick={async () => { setBusy(true); try { await postEmpty("/auth/logout"); onCancel(); } catch (cause) { setError(getApiErrorMessage(cause, "Unable to cancel sign-in.")); } finally { setBusy(false); } }}>Start again</Button></div>
  </form>;
}
