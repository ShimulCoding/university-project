"use client";
import Link from "next/link";
import type { UserProfile } from "@/types";
import { ShieldCheck, ArrowUpRight } from "lucide-react";
import { LogoutButton } from "@/components/student/logout-button";
import { Badge } from "@/components/ui/badge";

export function DashboardHeader({ user }: { user: UserProfile }) {
  return (
    <header className="workspace-context">
      <div className="flex min-w-0 items-center gap-3">
        <ShieldCheck className="h-5 w-5 text-success" aria-hidden="true" />
        <div className="min-w-0">
          <div className="text-sm font-bold">System Admin workspace</div>
          <div className="text-sm text-muted-foreground">
            Global governance, {user.fullName}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Badge variant="info">Global overview</Badge>
        <Link
          className="focus-ring flex min-h-11 items-center gap-1 rounded-lg text-xs font-medium text-muted-foreground hover:text-foreground"
          href="/financial-summaries"
        >
          Public site{" "}
          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
        <LogoutButton redirectTo="/" />
      </div>
    </header>
  );
}
