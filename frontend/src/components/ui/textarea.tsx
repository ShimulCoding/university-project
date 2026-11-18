import * as React from "react";

import { cn } from "@/lib/utils";

export type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement>;

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, "aria-invalid": ariaInvalid, ...props }, ref) => {
    const isInvalid = ariaInvalid === true || ariaInvalid === "true";

    return (
      <textarea
        className={cn(
          "focus-ring min-h-[120px] w-full min-w-0 rounded-md border bg-panel px-3.5 py-3 text-base leading-6 text-foreground transition-[border-color,box-shadow,background-color] duration-150 placeholder:text-muted-foreground focus-visible:bg-highlight-soft/60 disabled:cursor-not-allowed disabled:bg-muted",
          isInvalid
            ? "border-destructive bg-destructive/5 hover:border-destructive focus-visible:border-destructive"
            : "border-input hover:border-foreground focus-visible:border-primary",
          className,
        )}
        ref={ref}
        aria-invalid={ariaInvalid}
        {...props}
      />
    );
  },
);

Textarea.displayName = "Textarea";
