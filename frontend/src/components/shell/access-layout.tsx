import { ArrowUpRight, LockKeyhole } from "lucide-react";
import Link from "next/link";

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
      <div className="grid overflow-hidden rounded-lg border-2 border-foreground bg-panel lg:grid-cols-[.85fr_1.15fr]">
        <section className="ledger-scene p-7 sm:p-10 lg:p-12">
          <p className="text-sm font-semibold text-highlight">
            {kind === "system"
              ? "Platform governance"
              : "Your event. Your workspace."}
          </p>
          <h1 className="mt-3 font-display text-5xl leading-[1.02] text-carbon-foreground lg:text-6xl">
            {title}
          </h1>
          <p className="mt-5 max-w-md text-base leading-7 text-carbon-muted">
            {description}
          </p>
          <div className="mt-10 flex items-start gap-3 border-t border-carbon-foreground/20 pt-5">
            <LockKeyhole
              className="mt-1 h-4 w-4 shrink-0 text-highlight"
              aria-hidden="true"
            />
            <p className="text-sm leading-6 text-carbon-muted">
              {kind === "system"
                ? "System Admin accounts manage events, teams, and platform access."
                : "Only active members of this event’s assigned team can enter."}
            </p>
          </div>
          <Link
            href="/events"
            className="focus-ring mt-4 flex min-h-11 w-fit items-center gap-2 rounded-md text-sm font-semibold text-highlight"
          >
            Browse public events
            <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </section>
        <div className="min-w-0 p-5 sm:p-8 lg:p-10">{children}</div>
      </div>
    </main>
  );
}
