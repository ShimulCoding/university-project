import Link from "next/link";

import { formatDateTime } from "@/lib/format";
import { CopyField } from "@/components/ui/copy-field";

export type PasswordLink = { link: string; expiresAt: string; emailed: boolean };
export type NewAccount = PasswordLink & { fullName: string; email: string };

/** Shown once. The person chooses the password, so nobody else ever knows it. */
export function PasswordLinkNote({ account }: { account: NewAccount }) {
  return (
    <div className="space-y-3 rounded-xl border border-border bg-panel-muted p-4">
      <CopyField
        label={`Link for ${account.fullName}`}
        description={`${account.emailed ? `Also sent to ${account.email}.` : `Send it to ${account.email} yourself, privately.`} It works once, until ${formatDateTime(account.expiresAt)}, and is shown only here.`}
        value={account.link}
      />
    </div>
  );
}

export function NewAccountLinks({ accounts, needSetupCode }: { accounts: NewAccount[]; needSetupCode: boolean }) {
  if (accounts.length === 0) return null;
  return (
    <section className="space-y-3" aria-label="Links for new accounts">
      <h3 className="text-sm font-semibold">{accounts.length === 1 ? "This account is new" : "These accounts are new"}</h3>
      <p className="text-sm leading-6 text-muted-foreground">
        With the link the person chooses a password.
        {needSetupCode ? <> They also need a setup code for the second step of signing in: open the person under <Link href="/dashboard/users?kind=TEAM" className="focus-ring rounded font-medium text-foreground underline underline-offset-4">Accounts</Link> and give it to them yourself.</> : null}
      </p>
      {accounts.map((account) => <PasswordLinkNote key={account.email} account={account} />)}
    </section>
  );
}
