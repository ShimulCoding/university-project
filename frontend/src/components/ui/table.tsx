import * as React from "react";

import { cn } from "@/lib/utils";

export function Table({ className, ...props }: React.HTMLAttributes<HTMLTableElement>) {
  return (
    <div className="min-w-0 overflow-hidden rounded-lg border border-border bg-panel">
      {/* relative: keeps hidden screen-reader text inside the scroll area instead of widening the page. */}
      <div tabIndex={0} role="region" aria-label="Scrollable data table" className="focus-ring relative overflow-x-auto focus-visible:ring-inset focus-visible:ring-offset-0">
        <table className={cn("w-full caption-bottom text-sm leading-6", className)} {...props} />
      </div>
    </div>
  );
}

export function TableHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLTableSectionElement>) {
  return (
    <thead
      className={cn("border-b-2 border-foreground bg-panel text-left text-sm text-foreground", className)}
      {...props}
    />
  );
}

export function TableBody({
  className,
  ...props
}: React.HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody className={cn(className)} {...props} />;
}

export function TableRow({ className, ...props }: React.HTMLAttributes<HTMLTableRowElement>) {
  return (
    <tr
      className={cn(
        "transition-colors hover:bg-highlight-soft data-[state=selected]:bg-highlight-soft",
        className,
      )}
      {...props}
    />
  );
}

export function TableHead({ className, ...props }: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return <th scope="col" className={cn("whitespace-nowrap px-4 py-3 font-bold", className)} {...props} />;
}

export function TableCell({ className, ...props }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn("px-4 py-3.5 align-top tabular-nums", className)} {...props} />;
}
