import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex max-w-full items-center gap-1 rounded-sm border-[1.5px] px-2 py-0.5 text-xs font-bold leading-5",
  {
    variants: {
      variant: {
        neutral: "border-foreground/45 bg-panel text-foreground",
        info: "border-primary/60 bg-accent text-accent-foreground",
        success: "border-success/60 bg-success-muted text-success",
        warning: "border-warning/60 bg-warning-muted text-warning-foreground",
        danger: "border-destructive/60 bg-destructive/10 text-destructive",
      },
    },
    defaultVariants: {
      variant: "neutral",
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />;
}
