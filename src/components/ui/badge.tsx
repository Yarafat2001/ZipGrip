import type * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-full text-[10px] font-semibold uppercase tracking-[0.09em] leading-none px-2.5 py-1",
  {
    variants: {
      variant: {
        paper:
          "border border-line-strong bg-surface/94 text-navy-deep backdrop-blur-xs",
        gold: "badge-gold-luminous text-[#0e172a]",
        navy:
          "btn-navy-luminous text-[#fdfbf7]",
        outline:
          "border border-line-strong bg-cream text-navy-deep",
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
