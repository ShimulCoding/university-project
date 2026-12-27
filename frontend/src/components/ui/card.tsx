import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const cardVariants = cva("min-w-0 rounded-2xl border p-5 sm:p-6", {
  variants: {
    tone: {
      default: "border-border/80 bg-panel text-panel-foreground shadow-panel",
      muted: "border-border/70 bg-panel-muted text-panel-foreground shadow-inset",
      contrast:
        "border-primary/15 bg-primary text-primary-foreground shadow-[0_24px_44px_rgba(15,23,42,0.18)]",
      success: "border-success/20 bg-success-muted text-foreground shadow-panel",
    },
  },
  defaultVariants: {
    tone: "default",
  },
});

export interface CardProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof cardVariants> {}

export function Card({ className, tone, ...props }: CardProps) {
  return <div data-ui="card" className={cn(cardVariants({ tone }), className)} {...props} />;
}

export function CardHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("min-w-0 space-y-2", className)} {...props} />;
}

export function CardTitle({
  as: Heading = "h3",
  className,
  ...props
}: React.HTMLAttributes<HTMLHeadingElement> & { as?: "h1" | "h3" }) {
  return (
    <Heading
      className={cn("break-words text-lg font-semibold leading-snug tracking-tight text-inherit", className)}
      {...props}
    />
  );
}

export function CardDescription({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn("text-sm leading-6 text-muted-foreground", className)} {...props} />;
}

export function CardContent({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("mt-6", className)} {...props} />;
}

export function CardFooter({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("mt-6 flex items-center gap-3", className)} {...props} />;
}
