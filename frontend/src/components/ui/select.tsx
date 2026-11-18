"use client";

import * as React from "react";
import { ChevronDown } from "lucide-react";

import { cn } from "@/lib/utils";

type SelectOption = {
  label: string;
  value: string;
};

interface SelectProps
  extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "children"> {
  options: SelectOption[];
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ className, options, "aria-invalid": ariaInvalid, ...props }, ref) => {
    const isInvalid = ariaInvalid === true || ariaInvalid === "true";

    return (
      <div className="relative min-w-0">
        <select
          ref={ref}
          className={cn(
            "focus-ring h-12 w-full min-w-0 appearance-none rounded-md border bg-panel px-3.5 pr-10 text-base text-foreground transition-[border-color,box-shadow,background-color] duration-150 focus-visible:bg-highlight-soft/60 disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground",
            isInvalid
              ? "border-destructive bg-destructive/5 hover:border-destructive focus-visible:border-destructive"
              : "border-input hover:border-foreground focus-visible:border-primary",
            className,
          )}
          aria-invalid={ariaInvalid}
          {...props}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      </div>
    );
  },
);

Select.displayName = "Select";
