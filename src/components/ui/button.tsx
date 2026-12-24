import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-sm font-semibold tracking-[0.02em] transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        primary: "btn-navy-luminous text-[#f6f4ee]",
        navy: "btn-navy-luminous text-[#f6f4ee]",
        gold: "btn-gold-luminous text-[#0e2350]",
        secondary: "btn-ivory-luminous text-navy-deep",
        light:
          "bg-[linear-gradient(180deg,#ffffff_0%,#fcf6e6_100%)] border border-[#e6cb72]/55 text-[#0e2350] shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_12px_30px_rgba(8,14,26,0.22)] hover:border-[#cfa42b]/80 hover:bg-[linear-gradient(180deg,#ffffff_0%,#f8edd0_100%)]",
        outline:
          "border border-line-strong bg-surface text-ink hover:border-[#c8a33a]/65 hover:bg-cream",
        ghost:
          "bg-transparent text-secondary hover:bg-cream hover:text-ink",
      },
      size: {
        sm: "h-9 px-4 text-xs",
        md: "h-10 px-5 text-xs tracking-[0.04em]",
        lg: "h-12 px-7 text-xs uppercase tracking-[0.09em]",
        icon: "h-9 w-9 p-0",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "md",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />;
  }
);
Button.displayName = "Button";
