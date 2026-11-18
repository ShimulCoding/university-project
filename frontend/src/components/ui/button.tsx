import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "focus-ring inline-flex min-w-0 items-center justify-center gap-2 rounded-md text-center text-sm font-semibold leading-snug transition-[background-color,border-color,color,box-shadow,transform] duration-100 active:translate-y-[2px] active:shadow-none disabled:cursor-not-allowed disabled:opacity-50 disabled:active:translate-y-0 [&_svg]:size-4",
  {
    variants: {
      variant: {
        default:
          "border border-foreground bg-primary text-primary-foreground shadow-key hover:bg-primary-hover",
        secondary:
          "border border-border bg-secondary text-secondary-foreground hover:border-foreground/50",
        outline:
          "border border-foreground/70 bg-panel text-foreground shadow-key-soft hover:border-foreground hover:bg-highlight-soft",
        ghost: "text-muted-foreground hover:bg-secondary hover:text-foreground",
        subtle:
          "border border-border bg-panel-muted text-foreground hover:border-foreground/50",
        danger:
          "border border-foreground bg-destructive text-destructive-foreground shadow-key hover:bg-destructive/90",
      },
      size: {
        default: "min-h-11 px-5 py-2.5",
        sm: "min-h-11 px-3.5 py-2 text-sm",
        lg: "min-h-12 px-6 py-3 text-base",
        icon: "h-11 w-11",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";

    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  },
);

Button.displayName = "Button";

export { Button, buttonVariants };
