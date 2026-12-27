import { redirect } from "next/navigation";

import { countMyComplaints } from "@/lib/api/internal";
import { getCurrentUser } from "@/lib/api/student";
import { isEventScopedOnlyUser, isSystemAdmin } from "@/lib/access";
import { StaffSignIn } from "@/components/auth/staff-sign-in";
import { DashboardShell } from "@/components/shell/dashboard-shell";
import { PublicPageShell } from "@/components/shell/public-page-shell";
import { AccessLayout } from "@/components/shell/access-layout";

export default async function SystemDashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();

  if (isEventScopedOnlyUser(user)) redirect("/dashboard/my-events");

  if (!isSystemAdmin(user) || !user) {
    return (
      <PublicPageShell>
        <AccessLayout kind="system" title="System Admin sign in" description="Create events, choose their teams and look after everybody's accounts."><StaffSignIn kind="system" /></AccessLayout>
      </PublicPageShell>
    );
  }

  return (
    // The menu works without the number.
    <DashboardShell user={user} waiting={{ "/dashboard/complaints": await countMyComplaints().catch(() => 0) }}>
      {children}
    </DashboardShell>
  );
}
