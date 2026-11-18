"use client";

import { AlertTriangle } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";

export default function PageError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main id="main-content" tabIndex={-1} className="section-shell flex min-h-screen items-center py-16">
      <div className="max-w-3xl">
        <AlertTriangle className="h-10 w-10 text-destructive" aria-hidden="true" />
        <h1 className="mt-5 font-display text-5xl leading-none sm:text-6xl">
          The interface hit an unexpected error
        </h1>
        <p className="mt-5 max-w-[60ch] text-lg leading-8 text-muted-foreground">
          Please retry this page. If the problem continues, return home and
          try again later.
        </p>
        {error.digest ? (
          <div className="mt-5 w-fit max-w-full break-all rounded-sm border border-border bg-panel-muted px-3 py-2 font-mono text-xs text-foreground">
            Digest: {error.digest}
          </div>
        ) : null}
        <div className="mt-8 flex flex-wrap gap-3">
          <Button onClick={reset}>Retry page</Button>
          <Button asChild variant="outline">
            <Link href="/">Return home</Link>
          </Button>
        </div>
      </div>
    </main>
  );
}
