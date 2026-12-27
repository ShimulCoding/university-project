import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

type StateTone = "empty" | "loading" | "warning" | "error" | "success";

const toneStyles: Record<StateTone, string> = {
  empty: "border-border/70 bg-panel-muted",
  loading: "border-border/70 bg-panel",
  warning: "border-warning/20 bg-warning-muted",
  error: "border-destructive/20 bg-destructive/5",
  success: "border-success/20 bg-success-muted",
};

type StatePanelProps = {
  icon: LucideIcon;
  title: string;
  description: React.ReactNode;
  tone?: StateTone;
  action?: React.ReactNode;
  /** The panel is all there is on the page, so its title is the page's heading. */
  isWholePage?: boolean;
  className?: string;
};

export function StatePanel({
  icon: Icon,
  title,
  description,
  tone = "empty",
  action,
  isWholePage = false,
  className,
}: StatePanelProps) {
  return (
    <Card tone="muted" role={tone === "error" ? "alert" : "status"} className={cn("shadow-none", toneStyles[tone], className)}>
      <CardHeader className="flex flex-col items-start justify-between gap-4 sm:flex-row">
        <div className="flex items-start gap-4">
          <div className="rounded-2xl border border-border/70 bg-panel p-3 text-primary shadow-sm">
            <Icon className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <CardTitle as={isWholePage ? "h1" : "h3"} className="pt-1 text-base">{title}</CardTitle>
            <CardDescription className="mt-1 max-w-xl">{description}</CardDescription>
          </div>
        </div>
        {action}
      </CardHeader>
    </Card>
  );
}
