"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, UserRound } from "lucide-react";
import { publicNavigation } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { AppLogo } from "@/components/shell/app-logo";
import { Button } from "@/components/ui/button";

const staffLinks = [
  { href: "/dashboard/my-events", label: "Event team" },
  { href: "/dashboard", label: "System Admin" },
];

export function PublicHeader({ signedIn }: { signedIn: boolean }) {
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
          "focus-ring flex min-h-11 items-center rounded-lg px-3 text-sm font-medium",
          active
            ? "bg-accent text-accent-foreground"
            : "text-muted-foreground hover:bg-muted hover:text-foreground",
        )}
      >
        {item.label}
      </Link>
    );
  });
  return (
    <header className="sticky top-0 z-40 border-b border-border/80 bg-canvas/95 backdrop-blur-xl">
      <div className="section-shell flex min-h-[80px] items-center justify-between gap-3 py-3">
        <AppLogo compact />
        <nav
          aria-label="Main navigation"
          className="hidden items-center gap-1 lg:flex"
        >
          {links}
        </nav>
        <div className="flex items-center gap-2">
          <Button asChild size="sm" variant={signedIn ? "outline" : "default"} className="shrink-0 whitespace-nowrap">
            <Link href="/my" aria-current={pathname === "/my" ? "page" : undefined}>
              <UserRound className="h-4 w-4" aria-hidden="true" />
              {signedIn ? "My page" : "Sign in"}
            </Link>
          </Button>
          <details key={pathname} className="group relative lg:hidden">
            <summary
              aria-label="Open navigation"
              className="focus-ring flex h-11 w-11 cursor-pointer list-none items-center justify-center rounded-xl border border-border bg-panel [&::-webkit-details-marker]:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </summary>
            <nav
              aria-label="Mobile navigation"
              className="absolute right-0 top-14 z-50 max-h-[calc(100dvh-7rem)] w-[min(320px,calc(100vw-2rem))] space-y-1 overflow-y-auto rounded-2xl border border-border bg-panel p-3 shadow-lift"
            >
              {links}
              <div className="my-2 h-px bg-border" />
              <div className="px-3 pt-1 text-xs text-muted-foreground">For organizers</div>
              {staffLinks.map((item) => (
                <Link key={item.href} href={item.href} className="focus-ring flex min-h-11 items-center rounded-lg px-3 text-sm font-medium hover:bg-muted">
                  {item.label}
                </Link>
              ))}
            </nav>
          </details>
        </div>
      </div>
    </header>
  );
}
