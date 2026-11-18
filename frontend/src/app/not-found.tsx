import Link from "next/link";

import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main id="main-content" tabIndex={-1} className="section-shell flex min-h-screen items-center py-16">
      <div className="max-w-3xl">
        <p className="print-figure text-8xl text-primary sm:text-9xl">404</p>
        <h1 className="mt-6 font-display text-5xl leading-none sm:text-6xl">
          This page or record could not be found
        </h1>
        <p className="mt-5 max-w-[60ch] text-lg leading-8 text-muted-foreground">
          The address may be outdated, unpublished, outside your current access
          boundary, or no longer available in the live transparency platform.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button asChild>
            <Link href="/events">Browse events</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/financial-summaries">View published summaries</Link>
          </Button>
        </div>
      </div>
    </main>
  );
}
