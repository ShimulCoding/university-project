"use client";

import * as React from "react";

import { cn } from "@/lib/utils";

export type InputProps = React.InputHTMLAttributes<HTMLInputElement>;

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type = "text", "aria-invalid": ariaInvalid, ...props }, ref) => {
    const isInvalid = ariaInvalid === true || ariaInvalid === "true";

    return (
      <input
        type={type}
        className={cn(
          "focus-ring flex h-12 w-full min-w-0 rounded-md border bg-panel px-3.5 text-base text-foreground transition-[border-color,box-shadow,background-color] duration-150 placeholder:text-muted-foreground focus-visible:bg-highlight-soft/60 disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground file:mr-3 file:rounded-sm file:border-0 file:bg-secondary file:px-3 file:py-1.5 file:text-sm file:font-semibold",
          isInvalid
            ? "border-destructive bg-destructive/5 hover:border-destructive focus-visible:border-destructive"
            : "border-input hover:border-foreground focus-visible:border-primary",
          className,
        )}
        ref={ref}
        aria-invalid={ariaInvalid}
        onWheel={(e) => {
          if (type === "number") {
            (e.target as HTMLInputElement).blur();
          }
          if (props.onWheel) {
            props.onWheel(e);
          }
        }}
        {...props}
      />
    );
  },
);

Input.displayName = "Input";
