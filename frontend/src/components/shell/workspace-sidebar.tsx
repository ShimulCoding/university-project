"use client";

import { Fragment } from "react";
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
  group?: string | undefined;
  /** How many things wait on this page. */
  waiting?: number | undefined;
};

function WaitingCount({ count }: { count: number }) {
  return (
    <span className="ml-auto rounded-full bg-[#91d1ba] px-2 py-0.5 text-xs font-semibold tabular-nums text-[#13262c]">
      {count}
      <span className="sr-only"> waiting</span>
    </span>
  );
}

export function WorkspaceSidebar({
  user,
  label,
  title,
  subtitle,
  links,
  backHref,
  backLabel,
}: {
  user: UserProfile;
  label: string;
  title: string;
  subtitle: string;
  links: WorkspaceLink[];
  backHref?: string;
  backLabel?: string;
}) {
  const pathname = usePathname();
  const waiting = links.reduce((sum, link) => sum + (link.waiting ?? 0), 0);
  const navigation = (
    <nav aria-label={`${label} navigation`} className="space-y-0.5">
      {links.map(({ href, label: name, description, icon: Icon, group, waiting: count }, index) => (
        <Fragment key={href}>
          {group && group !== links[index - 1]?.group ? (
            <div className="px-3 pb-1 pt-3 text-[11px] font-semibold text-white/60">{group}</div>
          ) : null}
          <Link
            href={href}
            title={description}
            aria-current={pathname === href ? "page" : undefined}
            className="focus-ring workspace-link"
          >
            <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
            <span>{name}</span>
            {count ? <WaitingCount count={count} /> : null}
          </Link>
        </Fragment>
      ))}
    </nav>
  );
  return (
    <aside className="workspace-nav">
      <div className="hidden lg:block">
        <AppLogo inverse />
        <div className="my-4 border-y border-white/10 py-4">
          <div className="text-[10px] font-semibold uppercase tracking-[.16em] text-white/60">
            {label}
          </div>
          <div className="mt-2 break-words text-base font-semibold leading-snug text-white">
            {title}
          </div>
          <div className="mt-2 text-xs leading-5 text-white/60">{subtitle}</div>
        </div>
        {navigation}
      </div>
      <details key={pathname} className="group lg:hidden">
        <summary className="focus-ring flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 rounded-lg [&::-webkit-details-marker]:hidden">
          <div>
            <span className="text-[10px] uppercase tracking-widest text-white/60">
              {label}
            </span>
            <div className="mt-1 text-sm font-semibold text-white">{title}</div>
          </div>
          {waiting ? <WaitingCount count={waiting} /> : null}
          <ChevronDown
            className="h-5 w-5 shrink-0 transition-transform group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>
        <div className="mt-4 border-t border-white/10 pt-3">{navigation}</div>
      </details>
      <div className="mt-4 hidden space-y-0.5 border-t border-white/10 pt-3 lg:block">
        {backHref ? (
          <Link className="focus-ring workspace-link" href={backHref}>
            {backLabel}
            <ArrowUpRight className="ml-auto h-4 w-4" aria-hidden="true" />
          </Link>
        ) : null}
        <Link className="focus-ring workspace-link" href="/">
          Public site
          <ArrowUpRight className="ml-auto h-4 w-4" aria-hidden="true" />
        </Link>
        <Link href="/account" title="My account" className="focus-ring mt-3 flex min-w-0 items-center gap-3 rounded-lg px-3 py-1 hover:bg-white/10">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-xs font-semibold">
            {user.fullName
              .split(/\s+/)
              .slice(0, 2)
              .map((name) => name[0])
              .join("")}
          </div>
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-white">
              {user.fullName}
            </div>
            <div
              className="mt-1 truncate text-[11px] text-white/60"
              title={user.email}
            >
              {user.email}
            </div>
          </div>
        </Link>
      </div>
    </aside>
  );
}
