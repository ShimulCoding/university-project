import { ArrowUpRight, LockKeyhole, ShieldCheck } from "lucide-react";
import Link from "next/link";

import { OpenAtTop } from "@/components/shell/open-at-top";

type AccessLayoutProps = {
  title: string;
  description: string;
  kind: "system" | "event";
  children: React.ReactNode;
};

export function AccessLayout({
  title,
  description,
  kind,
  children,
}: AccessLayoutProps) {
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="section-shell py-8 sm:py-12"
    >
      <OpenAtTop />
      <div className="grid overflow-hidden rounded-[2rem] border border-border bg-panel shadow-panel lg:grid-cols-[.9fr_1.1fr]">
        <section className="ledger-scene relative overflow-hidden p-5 text-white sm:p-8 lg:p-12">
          <div className="ledger-grid pointer-events-none absolute inset-0" />
          <div className="relative">
            <ShieldCheck
              className="hidden h-8 w-8 text-[#bde7d6] lg:block"
              aria-hidden="true"
            />
            <div className="text-xs uppercase lg:mt-10 tracking-[.18em] text-white/65">
              {kind === "system"
                ? "For System Admins"
                : "Your event. Your workspace."}
            </div>
            <h1 className="mt-2 text-balance font-display text-2xl font-normal leading-tight text-white sm:text-3xl lg:mt-5 lg:text-5xl">
              {title}
            </h1>
            <p className="mt-6 hidden max-w-md text-sm leading-7 text-white/70 lg:block">
              {description}
            </p>
            <div className="mt-10 hidden items-start gap-3 border-t border-white/15 pt-6 lg:flex">
              <LockKeyhole
                className="mt-1 h-4 w-4 shrink-0 text-[#bde7d6]"
                aria-hidden="true"
              />
              <p className="text-xs leading-6 text-white/70">
                {kind === "system"
                  ? "Signing in takes two steps: your password and a code from your phone."
                  : "Only people on the event's team can enter. The System Admin adds them."}
              </p>
            </div>
            <Link
              href="/events"
              className="focus-ring mt-6 hidden min-h-11 w-fit items-center gap-2 rounded-lg text-sm font-medium text-[#bde7d6] lg:flex"
            >
              Browse public events
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </section>
        <div className="min-w-0 p-5 sm:p-8 lg:p-10">{children}</div>
      </div>
    </main>
  );
}
