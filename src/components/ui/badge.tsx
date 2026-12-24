import type * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center text-[10px] font-semibold uppercase tracking-[0.09em] leading-none px-2.5 py-1.5",
  {
    variants: {
      variant: {
        paper:
          "border border-[#dfd0a8]/70 bg-surface/94 text-navy-deep shadow-[inset_0_1px_0_rgba(255,255,255,0.92)] backdrop-blur-xs",
        gold: "badge-gold-luminous text-navy-deep",
        navy:
          "btn-navy-luminous text-surface",
        outline:
          "border border-[#cbb26b]/55 bg-cream text-navy-deep shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]",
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
