"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, ArrowUpRight } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { UserProfile } from "@/types";
import { AppLogo } from "@/components/shell/app-logo";

type WorkspaceLink = {
  href: string;
  label: string;
  description: string;
  icon: LucideIcon;
};
export function WorkspaceSidebar({
  user,
  label,
  title,
  subtitle,
  links,
  backHref,
  backLabel,
  publicHref,
}: {
  user: UserProfile;
  label: string;
  title: string;
  subtitle: string;
  links: WorkspaceLink[];
  backHref?: string;
  backLabel?: string;
  publicHref: string;
}) {
  const pathname = usePathname();
  const navigation = (
    <nav aria-label={`${label} navigation`} className="space-y-0.5">
      {links.map(({ href, label: name, description, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          title={description}
          aria-current={pathname === href ? "page" : undefined}
          className="focus-ring workspace-link"
        >
          <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
          <span>{name}</span>
        </Link>
      ))}
    </nav>
  );
  return (
    <aside className="workspace-nav">
      <div className="hidden lg:block">
        <AppLogo inverse />
        <div className="my-5 border-y border-carbon-foreground/20 py-4">
          <div className="text-xs font-semibold text-carbon-muted">{label}</div>
          <div className="mt-1 break-words font-display text-xl leading-tight text-carbon-foreground">
            {title}
          </div>
          <div className="mt-1.5 text-xs leading-5 text-carbon-muted">{subtitle}</div>
        </div>
        {navigation}
      </div>
      <details key={pathname} className="group lg:hidden">
        <summary className="focus-ring flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 rounded-md [&::-webkit-details-marker]:hidden">
          <div className="min-w-0">
            <span className="text-xs font-semibold text-carbon-muted">{label}</span>
            <div className="mt-0.5 break-words font-display text-lg leading-tight text-carbon-foreground">{title}</div>
          </div>
          <ChevronDown
            className="h-5 w-5 transition-transform group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>
        <div className="mt-4 border-t border-carbon-foreground/20 pt-3">{navigation}</div>
      </details>
      <div className="mt-5 hidden space-y-0.5 border-t border-carbon-foreground/20 pt-4 lg:block">
        {backHref ? (
          <Link className="focus-ring workspace-link" href={backHref}>
            {backLabel}
            <ArrowUpRight className="ml-auto h-4 w-4" aria-hidden="true" />
          </Link>
        ) : null}
        <Link className="focus-ring workspace-link" href={publicHref}>
          View public site
          <ArrowUpRight className="ml-auto h-4 w-4" aria-hidden="true" />
        </Link>
        <div className="mt-4 flex min-w-0 items-center gap-3 px-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-highlight text-xs font-bold text-foreground">
            {user.fullName
              .split(/\s+/)
              .slice(0, 2)
              .map((name) => name[0])
              .join("")}
          </div>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-carbon-foreground">
              {user.fullName}
            </div>
            <div
              className="truncate text-xs text-carbon-muted"
              title={user.email}
            >
              {user.email}
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}
