import { ArrowDownLeft, ArrowUpRight, Scale, WalletCards } from "lucide-react";

import { formatMoney, sumExactMoney } from "@/lib/format";
import type { EventMoney } from "@/types";
import { MetricCard } from "@/components/ui/metric-card";

/** How far spent, promised and `extra` money goes beyond the approved budget. Null when it does not. */
export function amountAboveBudget(money: EventMoney | null | undefined, extra = "0") {
  if (!money?.budget) return null;
  const above = sumExactMoney([money.spent, money.committed, extra, `-${money.budget}`]);
  return Number(above) > 0 ? above : null;
}

/** Counted like the final accounts, so the numbers agree after the event. */
export function MoneySoFar({ money }: { money: EventMoney }) {
  const left = sumExactMoney([money.income, `-${money.spent}`]);
  const above = amountAboveBudget(money);
  return (
    <section aria-labelledby="money-title">
      <h2 id="money-title" className="text-lg font-semibold">Money so far</h2>
      <div className="mt-4 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <MetricCard
          label="Approved budget"
          value={money.budget === null ? "None yet" : formatMoney(money.budget)}
          detail={
            money.budget === null
              ? "The Approver has not approved a budget."
              : above
                ? `Spent and promised money is ${formatMoney(above)} above it.`
                : "What the event may spend."
          }
          icon={WalletCards}
        />
        <MetricCard label="Received" value={formatMoney(money.income)} detail="Accepted student payments and confirmed other income." icon={ArrowDownLeft} />
        <MetricCard
          label="Spent"
          value={formatMoney(money.spent)}
          detail={Number(money.committed) > 0 ? `Another ${formatMoney(money.committed)} is approved but not paid yet.` : "Paid out so far."}
          icon={ArrowUpRight}
        />
        <MetricCard label="Left right now" value={formatMoney(left)} detail="Received minus spent." icon={Scale} />
      </div>
    </section>
  );
}
