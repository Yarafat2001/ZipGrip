import type * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded text-xs font-medium leading-none px-2 py-1",
  {
    variants: {
      variant: {
        paper: "bg-surface/95 text-ink border border-line shadow-[0_1px_2px_rgba(31,27,22,0.06)]",
        gold: "bg-gold text-ink",
        navy: "bg-navy text-surface",
        outline: "border border-line-strong bg-cream text-secondary",
      },
    },
    defaultVariants: {
      variant: "paper",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
