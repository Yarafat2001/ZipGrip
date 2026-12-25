import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full text-sm font-semibold tracking-[0.015em] transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-[0.5px] active:translate-y-0 active:scale-[0.985] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        primary: "btn-gold-luminous font-semibold text-[#0e172a]",
        navy: "btn-gold-luminous font-semibold text-[#0e172a]",
        gold: "btn-gold-luminous font-bold uppercase tracking-[0.06em] text-[#0e172a]",
        secondary: "btn-ivory-luminous text-navy-deep",
        light: "btn-light-luminous text-[#173b82]",
        outline: "btn-outline-tactile text-ink",
        ghost:
          "bg-transparent text-secondary hover:translate-y-0 hover:bg-cream hover:text-ink",
      },
      size: {
        sm: "h-9 px-3.5 text-[13px]",
        md: "h-10 px-5 text-sm tracking-[0.015em]",
        lg: "h-11 px-7 text-[13.5px] uppercase tracking-[0.06em]",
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
