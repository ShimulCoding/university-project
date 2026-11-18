"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu } from "lucide-react";
import { publicNavigation } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { AppLogo } from "@/components/shell/app-logo";
import { Button } from "@/components/ui/button";

export function PublicHeader() {
  const pathname = usePathname();
  const links = publicNavigation.map((item) => {
    const active =
      pathname === item.href ||
      (item.href !== "/" && pathname.startsWith(`${item.href}/`));
    return (
      <Link
        key={item.href}
        href={item.href}
        aria-current={active ? "page" : undefined}
        className={cn(
          "focus-ring flex min-h-11 items-center rounded-md px-3 text-sm font-semibold",
          active
            ? "bg-highlight text-foreground"
            : "text-muted-foreground hover:bg-panel-muted hover:text-foreground",
        )}
      >
        {item.label}
      </Link>
    );
  });
  return (
    <header className="sticky top-0 z-40 border-b-2 border-foreground bg-canvas">
      <div className="section-shell flex min-h-[68px] items-center justify-between gap-3 py-2">
        <AppLogo compact />
        <nav
          aria-label="Main navigation"
          className="hidden items-center gap-1 lg:flex"
        >
          {links}
        </nav>
        <div className="flex items-center gap-2">
          <Link
            href="/complaints"
            className="focus-ring hidden min-h-11 items-center rounded-md px-3 text-sm font-semibold text-muted-foreground hover:bg-panel-muted hover:text-foreground xl:flex"
          >
            Student area
          </Link>
          <Button
            asChild
            size="sm"
            variant="outline"
            className="hidden sm:inline-flex"
          >
            <Link href="/dashboard">System Admin</Link>
          </Button>
          <details key={pathname} className="group relative lg:hidden">
            <summary
              aria-label="Open navigation"
              className="focus-ring flex h-11 w-11 cursor-pointer list-none items-center justify-center rounded-md border border-foreground/70 bg-panel [&::-webkit-details-marker]:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </summary>
            <nav
              aria-label="Mobile navigation"
              className="absolute right-0 top-14 z-50 max-h-[calc(100dvh-7rem)] w-[min(320px,calc(100vw-2rem))] space-y-1 overflow-y-auto rounded-lg border-2 border-foreground bg-panel p-2 shadow-lift"
            >
              {links}
              <div className="my-2 h-px bg-border" />
              <Link
                className="focus-ring flex min-h-11 items-center rounded-md px-3 text-sm font-semibold hover:bg-panel-muted"
                href="/complaints"
              >
                Student area
              </Link>
              <Link
                className="focus-ring flex min-h-11 items-center rounded-md px-3 text-sm font-semibold hover:bg-panel-muted"
                href="/dashboard/my-events"
              >
                My event workspaces
              </Link>
              <Link
                className="focus-ring flex min-h-11 items-center rounded-md px-3 text-sm font-semibold hover:bg-panel-muted"
                href="/dashboard"
              >
                System Admin
              </Link>
            </nav>
          </details>
        </div>
      </div>
    </header>
  );
}
