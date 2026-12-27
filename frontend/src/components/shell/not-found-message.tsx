import Link from "next/link";
import { SearchSlash } from "lucide-react";

import { Button } from "@/components/ui/button";

export function NotFoundMessage() {
  return (
    <main id="main-content" tabIndex={-1} className="section-shell flex min-h-[70vh] items-center justify-center py-16">
      <div className="surface-panel w-full max-w-xl p-6 sm:p-10">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-border/70 bg-panel-muted text-primary">
          <SearchSlash className="h-5 w-5" aria-hidden="true" />
        </div>
        <h1 className="mt-6 text-balance font-display text-3xl font-normal leading-tight tracking-tight sm:text-4xl">
          This page could not be found
        </h1>
        <p className="mt-4 text-sm leading-7 text-muted-foreground">
          Check the address. The page may have been removed, or it belongs to another account.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Button asChild>
            <Link href="/events">See the events</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/my">My page</Link>
          </Button>
        </div>
      </div>
    </main>
  );
}
