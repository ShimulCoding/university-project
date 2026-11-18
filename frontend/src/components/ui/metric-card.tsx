import type { LucideIcon } from "lucide-react";
import { Card } from "@/components/ui/card";

export function MetricCard({
  label,
  value,
  detail,
  icon: Icon,
}: {
  label: string;
  value: React.ReactNode;
  detail: string;
  icon: LucideIcon;
}) {
  return (
    <Card className="flex min-w-0 flex-col p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <span className="text-sm font-semibold leading-5 text-foreground">
          {label}
        </span>
        <Icon className="mt-0.5 h-4 w-4 text-muted-foreground" aria-hidden="true" />
      </div>
      <div className={`${typeof value === "string" && value.startsWith("৳") ? "print-money text-2xl sm:text-3xl" : "print-figure text-3xl sm:text-4xl"} mt-4 text-foreground`}>
        {value}
      </div>
      <p className="mt-3 text-sm leading-5 text-muted-foreground">{detail}</p>
    </Card>
  );
}
