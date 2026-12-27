import { ReceiptText } from "lucide-react";

import type { ComplaintExpenseLine as ExpenseLine } from "@/types";
import { complaintExpenseLineFacts } from "@/lib/direct-payments";
import { formatMoney } from "@/lib/format";

// The published expense line a concern is about. It shows only what the public summary already shows.
export function ComplaintExpenseLine({ line }: { line: ExpenseLine | null }) {
  if (!line) return null;
  return (
    <section aria-label="Expense line this concern is about" className="rounded-xl border border-border bg-panel p-4">
      <h3 className="mb-3 flex items-center gap-2 text-xs font-semibold text-muted-foreground">
        <ReceiptText className="h-3 w-3 shrink-0" /> Expense line this concern is about
      </h3>
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        {complaintExpenseLineFacts(line).map((fact) => (
          <div key={fact.label} className="min-w-0">
            <dt className="text-xs font-semibold text-muted-foreground">{fact.label}</dt>
            <dd className="break-words font-medium text-foreground">{fact.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

// One line for queue tables, so reviewers can see which expense a concern is about before opening it.
export function ComplaintExpenseLineHint({ line }: { line: ExpenseLine | null }) {
  if (!line) return null;
  return (
    <div className="mt-1 flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
      <ReceiptText className="h-3 w-3 shrink-0" />
      <span className="break-words">
        About: {line.description} · <span className="print-money">{formatMoney(line.amount)}</span>
      </span>
    </div>
  );
}
