import { cn } from "@/lib/utils";

interface BrandLogoProps {
  tone?: "light" | "dark";
  compactMobile?: boolean;
  className?: string;
}

export function BrandLogo({ tone = "light", compactMobile = false, className }: BrandLogoProps) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 leading-none select-none sm:gap-2", className)}>
      <svg
        viewBox="0 0 64 64"
        className={cn(
          "shrink-0",
          compactMobile ? "h-5 w-5 sm:h-7 sm:w-7" : "h-6 w-6 sm:h-7 sm:w-7"
        )}
        aria-hidden="true"
        focusable="false"
      >
        <polygon points="10,16 44,16 32,36 22,36 30,22 10,22" fill="var(--zg-highlight, #f0c400)" />
        <polygon
          points="39,4 20,44 52,44 52,37 31,37 42,14"
          fill={tone === "dark" ? "#fdfbf7" : "var(--zg-logo-bolt, var(--zg-accent, #173b82))"}
        />
        <polygon points="27,44 22,60 33,44" fill="var(--zg-highlight, #f0c400)" />
      </svg>
      <span
        className={cn(
          "font-bold tracking-[0.055em] whitespace-nowrap",
          compactMobile ? "text-[13.5px] min-[410px]:text-[14.5px] sm:text-[16px]" : "text-[14.5px] sm:text-[16px]",
          tone === "dark" ? "text-surface" : "text-ink"
        )}
      >
        ZIPGRIP
        <span
          className={cn(
            "font-semibold tracking-[0.05em]",
            compactMobile && "hidden min-[410px]:inline",
            tone === "dark" ? "text-gold-soft" : "text-navy"
          )}
        >
          .DELIVERY
        </span>
      </span>
    </span>
  );
}
