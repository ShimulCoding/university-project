import Link from "next/link";
import { publicNavigation } from "@/lib/navigation";
import { AppLogo } from "@/components/shell/app-logo";

const groups = [
  {
    title: "Students",
    links: [
      { href: "/my", label: "My page" },
      { href: "/complaints/new", label: "Submit a complaint" },
      { href: "/privacy", label: "How we use your information" },
    ],
  },
  { title: "Everybody", links: publicNavigation },
  {
    title: "Organizers",
    links: [
      { href: "/dashboard/my-events", label: "Event team" },
      { href: "/dashboard", label: "System Admin" },
    ],
  },
];

export function PublicFooter() {
  return (
    <footer className="border-t border-border bg-panel">
      <div className="section-shell grid gap-10 py-12 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div>
          <AppLogo />
          <p className="mt-5 max-w-sm text-sm leading-7 text-muted-foreground">
            Events of the MU CSE Society, and what happened to the money. Everybody can read the approved totals; names, payments and complaints stay private.
          </p>
        </div>
        {groups.map((group) => (
          <nav key={group.title} aria-label={group.title}>
            <div className="text-sm font-semibold">{group.title}</div>
            <div className="mt-3 space-y-1">
              {group.links.map((item) => (
                <Link key={item.href} href={item.href} className="focus-ring flex min-h-11 w-fit items-center rounded-lg text-sm text-muted-foreground hover:text-success">
                  {item.label}
                </Link>
              ))}
            </div>
          </nav>
        ))}
        <div className="border-t border-border pt-6 text-xs text-muted-foreground sm:col-span-2 lg:col-span-4">
          Metropolitan University, CSE Society
        </div>
      </div>
    </footer>
  );
}
