import { formatMoney } from "@/lib/format";
import type { ReconciliationBreakdownLine, ReconciliationReport } from "@/types";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { InfoItem } from "@/components/ui/info-item";

export function ReportTotals({ report }: { report: Pick<ReconciliationReport, "totalIncome" | "totalExpense" | "closingBalance"> }) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <InfoItem label="Received"><span className="text-lg font-semibold">{formatMoney(report.totalIncome)}</span></InfoItem>
      <InfoItem label="Spent"><span className="text-lg font-semibold">{formatMoney(report.totalExpense)}</span></InfoItem>
      <InfoItem label="Left"><span className="text-lg font-semibold">{formatMoney(report.closingBalance)}</span></InfoItem>
    </div>
  );
}

function Lines({ title, total, lines, empty }: { title: string; total: string; lines: ReconciliationBreakdownLine[]; empty: string }) {
  return (
    <section>
      <h3 className="text-sm font-semibold">{title}</h3>
      {lines.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">{empty}</p> : (
        <ul className="mt-2 divide-y divide-border border-y border-border">
          {lines.map((line) => (
            <li key={line.key} className="flex items-baseline justify-between gap-4 py-2.5 text-sm">
              <span className="min-w-0 break-words">{line.label}</span>
              <span className="shrink-0 font-mono">{formatMoney(line.amount)}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="flex justify-between gap-4 pt-2.5 text-sm font-semibold"><span>Total</span><span className="font-mono">{formatMoney(total)}</span></p>
    </section>
  );
}

/** Every line the totals are made of. The same lines become public. */
export function ReportLines({ report, title }: { report: ReconciliationReport; title: string }) {
  return (
    <Card>
      <CardHeader><CardTitle className="text-xl">{title}</CardTitle></CardHeader>
      <CardContent className="grid gap-8 lg:grid-cols-2">
        <Lines title="Received" total={report.totalIncome} lines={report.incomeBreakdown ?? []} empty="Nothing was received." />
        <Lines title="Spent" total={report.totalExpense} lines={report.expenseBreakdown ?? []} empty="Nothing was spent." />
      </CardContent>
    </Card>
  );
}
