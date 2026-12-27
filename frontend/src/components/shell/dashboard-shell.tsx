"use client";

import type { UserProfile } from "@/types";
import { dashboardNavigation } from "@/lib/navigation";
import { DashboardHeader } from "@/components/shell/dashboard-header";
import { WorkspaceSidebar } from "@/components/shell/workspace-sidebar";

export function DashboardShell({
  children,
  user,
  waiting,
}: {
  children: React.ReactNode;
  user: UserProfile;
  /** Waiting things per page, for the menu. */
  waiting: Record<string, number>;
}) {
  return (
    <div className="workspace-frame">
      <WorkspaceSidebar
        user={user}
        label="System Admin"
        title="Platform administration"
        subtitle="Events, teams and accounts"
        links={dashboardNavigation.map((item) => ({ ...item, waiting: waiting[item.href] }))}
      />
      <div className="workspace-content">
        <DashboardHeader user={user} />
        <main id="main-content" tabIndex={-1} className="space-y-6">
          {children}
        </main>
      </div>
    </div>
  );
}
