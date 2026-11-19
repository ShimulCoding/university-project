import { OctagonAlert, TriangleAlert } from "lucide-react";

import type { ReconciliationWarning } from "@/types";
import { blockerActionLabel } from "@/lib/direct-payments";

// Blocking warnings stop the report from being finalized. A possible duplicate receipt is only a warning.
export function splitDirectPaymentWarnings(warnings: ReconciliationWarning[]) {
  return {
    blockers: warnings.filter((warning) => warning.severity === "blocking"),
    duplicates: warnings.filter((warning) => warning.code === "POSSIBLE_DUPLICATE_RECEIPT"),
  };
}

// Everything the close blockers panel does not already show.
export function generalWarnings(warnings: ReconciliationWarning[]) {
  const { blockers, duplicates } = splitDirectPaymentWarnings(warnings);
  return warnings.filter((warning) => !blockers.includes(warning) && !duplicates.includes(warning));
}

export function CloseBlockers({ warnings }: { warnings: ReconciliationWarning[] }) {
  const { blockers, duplicates } = splitDirectPaymentWarnings(warnings);
  if (blockers.length === 0 && duplicates.length === 0) return null;

  return (
    <div className="grid gap-4">
      {blockers.length > 0 ? (
        <section role="alert" className="rounded-md border-2 border-destructive bg-destructive/5 p-4 sm:p-5">
          <h3 className="flex items-center gap-2 text-lg font-bold text-destructive">
            <OctagonAlert className="h-5 w-5 shrink-0" />
            This report cannot be finalized yet
          </h3>
          <p className="mt-1 text-sm leading-6 text-destructive">Finalizing is refused until every item below is resolved.</p>
          <ul className="mt-3 grid gap-3">
            {blockers.map((warning) => (
              <li key={warning.code} className="rounded-md border border-destructive/50 bg-panel px-4 py-3">
                <p className="font-semibold text-destructive">{blockerActionLabel(warning.code)}</p>
                <p className="mt-1 break-words text-sm leading-6">
                  {warning.message}
                  {typeof warning.count === "number" ? <> <span className="print-money">({warning.count})</span></> : null}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {duplicates.map((warning) => (
        <section key={warning.code} className="rounded-md border border-warning/60 bg-warning-muted p-4">
          <h3 className="flex items-center gap-2 text-base font-bold text-warning-foreground">
            <TriangleAlert className="h-4 w-4 shrink-0" />
            Check for a duplicate receipt
          </h3>
          <p className="mt-1 break-words text-sm leading-6">
            {warning.message}
            {typeof warning.count === "number" ? <> <span className="print-money">({warning.count})</span></> : null}
          </p>
        </section>
      ))}
    </div>
  );
}
