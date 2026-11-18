import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

type StateTone = "empty" | "loading" | "warning" | "error" | "success";

const toneStyles: Record<StateTone, string> = {
  empty: "border-dashed border-foreground/35 bg-transparent",
  loading: "border-border bg-panel",
  warning: "border-warning/50 bg-warning-muted",
  error: "border-destructive/50 bg-destructive/5",
  success: "border-success/40 bg-success-muted",
};

const toneIcons: Record<StateTone, string> = {
  empty: "text-muted-foreground",
  loading: "text-primary",
  warning: "text-warning-foreground",
  error: "text-destructive",
  success: "text-success",
};

const toneBadges: Record<StateTone, { label: string; variant: "neutral" | "warning" | "danger" | "success" | "info" }> = {
  empty: { label: "Empty", variant: "neutral" },
  loading: { label: "Loading", variant: "info" },
  warning: { label: "Needs review", variant: "warning" },
  error: { label: "Attention", variant: "danger" },
  success: { label: "Healthy", variant: "success" },
};

type StatePanelProps = {
  icon: LucideIcon;
  title: string;
  description: string;
  tone?: StateTone;
  action?: React.ReactNode;
  className?: string;
};

export function StatePanel({
  icon: Icon,
  title,
  description,
  tone = "empty",
  action,
  className,
}: StatePanelProps) {
  return (
    <Card tone="muted" role={tone === "error" ? "alert" : "status"} className={cn(toneStyles[tone], className)}>
      <CardHeader className="flex flex-col items-start justify-between gap-4 space-y-0 sm:flex-row">
        <div className="flex min-w-0 items-start gap-4">
          <Icon className={cn("mt-1 h-6 w-6", toneIcons[tone])} aria-hidden="true" />
          <div className="min-w-0">
            <Badge variant={toneBadges[tone].variant}>{toneBadges[tone].label}</Badge>
            <CardTitle className="mt-2 text-xl">{title}</CardTitle>
            <CardDescription className="mt-1 max-w-[62ch] text-foreground/80">{description}</CardDescription>
          </div>
        </div>
        {action}
      </CardHeader>
    </Card>
  );
}
