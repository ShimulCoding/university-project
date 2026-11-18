import type { PublicFinancialSummaryBreakdownLine } from "@/types";
import { financialChartPalette } from "@/lib/charts";
import { formatMoney } from "@/lib/format";

const chartColors = financialChartPalette.income;

export function SummaryBreakdownChart({
  title,
  description,
  total,
  items,
}: {
  title: string;
  description: string;
  total: string;
  items: PublicFinancialSummaryBreakdownLine[];
}) {
  const numericTotal = Number(total);

  return (
    <div className="min-w-0 rounded-lg border border-border bg-panel p-5">
      <div>
        <h3 className="text-2xl leading-tight text-foreground">{title}</h3>
        <p className="mt-1 text-sm leading-6 text-muted-foreground">{description}</p>
      </div>

      {items.length === 0 || numericTotal <= 0 ? (
        <div className="mt-5 rounded-md border border-dashed border-foreground/35 px-4 py-4 text-sm text-muted-foreground">
          No public-safe breakdown lines are available for this side of the report yet.
        </div>
      ) : (
        <div className="mt-5 space-y-4">
          {items.map((item, index) => {
            const percentage = Math.max(
              0,
              Math.min(100, (Number(item.amount) / numericTotal) * 100),
            );
            const color = chartColors[index % chartColors.length];

            return (
              <div key={item.key} className="space-y-1.5">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-sm">
                  <div className="min-w-0 break-words font-bold text-foreground">{item.label}</div>
                  <div className="tabular-nums text-muted-foreground">
                    <span className="font-semibold text-foreground">{formatMoney(item.amount)}</span>{" "}
                    ({percentage.toFixed(1)}%)
                  </div>
                </div>
                <div aria-hidden="true" className="h-2.5 overflow-hidden rounded-sm bg-panel-muted">
                  <div
                    className="h-full"
                    style={{ width: `${percentage}%`, backgroundColor: color }}
                  />
                </div>
                <div className="text-xs text-muted-foreground">
                  {item.segment}
                  {item.recordCount > 0 ? `, ${item.recordCount} record(s)` : ""}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
