import Link from "next/link";
import { publicNavigation } from "@/lib/navigation";
import { AppLogo } from "@/components/shell/app-logo";

export function PublicFooter() {
  return (
    <footer className="carbon-band mt-12">
      <div className="section-shell grid gap-10 py-12 md:grid-cols-[1.4fr_1fr_1.2fr]">
        <div>
          <AppLogo inverse />
          <p className="mt-5 max-w-sm text-sm leading-6 text-carbon-muted">
            A clearer view of society events and their finances. Built for the
            MU CSE community.
          </p>
        </div>
        <nav aria-label="Footer navigation">
          <h2 className="text-base text-carbon-foreground">Explore the platform</h2>
          <div className="mt-3">
            {publicNavigation.map((item) => (
              <Link
                key={item.href}
                className="focus-ring flex min-h-11 w-fit items-center rounded-md text-sm font-medium text-carbon-muted hover:text-highlight"
                href={item.href}
              >
                {item.label}
              </Link>
            ))}
            <Link
              href="/complaints"
              className="focus-ring flex min-h-11 w-fit items-center rounded-md text-sm font-medium text-carbon-muted hover:text-highlight"
            >
              Student area
            </Link>
            <Link
              href="/privacy"
              className="focus-ring flex min-h-11 w-fit items-center rounded-md text-sm font-medium text-carbon-muted hover:text-highlight"
            >
              How we use your information
            </Link>
          </div>
        </nav>
        <div>
          <h2 className="text-base text-carbon-foreground">Open reporting. Private records.</h2>
          <p className="mt-3 max-w-sm text-sm leading-6 text-carbon-muted">
            Published summaries share approved financial totals. Personal
            information, payment evidence, and complaint details stay protected.
          </p>
        </div>
        <div className="border-t border-carbon-foreground/20 pt-5 text-sm text-carbon-muted md:col-span-3">
          Metropolitan University CSE Society
        </div>
      </div>
    </footer>
  );
}
