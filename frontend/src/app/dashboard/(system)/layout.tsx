import { redirect } from "next/navigation";

import { countMyComplaints } from "@/lib/api/internal";
import { getCurrentUser } from "@/lib/api/student";
import { isEventScopedOnlyUser, isSystemAdmin } from "@/lib/access";
import { InternalAccessPanel } from "@/components/internal/internal-access-panel";
import { DashboardShell } from "@/components/shell/dashboard-shell";
import { PublicPageShell } from "@/components/shell/public-page-shell";
import { AccessLayout } from "@/components/shell/access-layout";

export default async function SystemDashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();

  if (isEventScopedOnlyUser(user)) redirect("/dashboard/my-events");

  if (!isSystemAdmin(user) || !user) {
    return (
      <PublicPageShell>
        <AccessLayout kind="system" title="System Admin sign in" description="Bring your events to life. Build their teams, manage platform access, and keep every handoff clear."><InternalAccessPanel /></AccessLayout>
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
