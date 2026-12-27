import Link from "next/link";
import { redirect } from "next/navigation";

import { getCurrentUser } from "@/lib/api/student";
import { isSystemAdmin } from "@/lib/access";
import { formatEnumLabel } from "@/lib/format";
import { ChangeEmailForm, ChangePasswordForm, StudentDetailsForm } from "@/components/auth/account-forms";
import { LogoutButton } from "@/components/student/logout-button";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { InfoItem } from "@/components/ui/info-item";
import { PageHeader } from "@/components/ui/page-header";

export const metadata = { title: "My account" };
export const dynamic = "force-dynamic";

/** One page for everybody who can sign in: students, event teams and System Admins. */
export default async function AccountPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/my");
  const isAdmin = isSystemAdmin(user);
  const home = isAdmin
    ? { href: "/dashboard", label: "System Admin workspace" }
    : user.studentId
      ? { href: "/my", label: "My page" }
      : { href: "/dashboard/my-events", label: "My events" };
  const eventRoles = [...new Set(user.eventRoles.map((assignment) => formatEnumLabel(assignment.roleCode)))];

  return (
    <main id="main-content" tabIndex={-1} className="section-shell py-10 sm:py-16">
      <PageHeader
        title="My account"
        description="Your details, your password and your email address."
        action={<Button asChild variant="outline" size="sm"><Link href={home.href}>{home.label}</Link></Button>}
      />
      <div className="mt-8 grid items-start gap-6 xl:grid-cols-[360px_minmax(0,1.1fr)]">
        <Card>
          <CardHeader><CardTitle className="break-words text-xl">{user.fullName}</CardTitle></CardHeader>
          <CardContent className="space-y-3 pt-0">
            <InfoItem label="Email">{user.email}</InfoItem>
            {user.studentId ? <InfoItem label="Student ID">{user.studentId}</InfoItem> : null}
            {isAdmin || eventRoles.length > 0 ? (
              <>
                <InfoItem label="Role">{isAdmin ? "System Admin" : eventRoles.join(", ")}</InfoItem>
                <InfoItem label="Signing in">Two steps: password and authenticator</InfoItem>
                <p className="text-xs leading-6 text-muted-foreground">
                  {isAdmin
                    ? <>New phone? Replace the authenticator on <Link className="focus-ring rounded font-medium text-foreground underline underline-offset-4" href={`/dashboard/users?userId=${user.id}#details-panel`}>your own account</Link>.</>
                    : "New phone, or no recovery codes left? Ask the System Admin to replace your authenticator."}
                </p>
              </>
            ) : null}
            <div className="border-t border-border pt-4"><LogoutButton redirectTo={home.href} /></div>
          </CardContent>
        </Card>
        <div className="space-y-6">
          {user.studentId ? <StudentDetailsForm user={user} /> : null}
          <ChangePasswordForm />
          <ChangeEmailForm user={user} signInPath={home.href} />
        </div>
      </div>
    </main>
  );
}
