import { LoaderCircle } from "lucide-react";

import { LedgerMark } from "@/components/shell/app-logo";

export function LoadingState({
  label = "Loading your workspace…",
}: {
  label?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-screen items-center justify-center bg-canvas px-6"
    >
      <div className="text-center">
        <LedgerMark className="mx-auto h-12 w-12" />
        <div className="mt-5 flex items-center justify-center gap-2 text-sm font-medium text-muted-foreground">
          <LoaderCircle
            className="h-4 w-4 motion-safe:animate-spin"
            aria-hidden="true"
          />
          {label}
        </div>
      </div>
    </div>
  );
}
