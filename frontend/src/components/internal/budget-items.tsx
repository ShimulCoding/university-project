import { formatMoney } from "@/lib/format";
import type { BudgetRecord } from "@/types";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export function BudgetItemsCard({ budget }: { budget: Pick<BudgetRecord, "items" | "totalAmount"> }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">What the money is for</CardTitle>
      </CardHeader>
      <CardContent className="mt-4">
        <ul className="divide-y divide-border border-y border-border">
          {budget.items.map((item) => (
            <li key={item.id} className="flex items-baseline justify-between gap-4 py-3 text-sm">
              <span className="min-w-0 break-words">
                <span className="font-semibold">{item.label}</span>
                <span className="block text-xs leading-5 text-muted-foreground">
                  {item.category}
                  {item.notes ? `. ${item.notes}` : ""}
                </span>
              </span>
              <span className="shrink-0 font-mono">{formatMoney(item.amount)}</span>
            </li>
          ))}
        </ul>
        <p className="flex justify-between gap-4 pt-3 text-sm font-semibold">
          <span>Total</span>
          <span className="font-mono">{budget.totalAmount === null ? "Not calculated" : formatMoney(budget.totalAmount)}</span>
        </p>
      </CardContent>
    </Card>
  );
}
