import { cn } from "@/lib/utils";

interface BrandLogoProps {
  tone?: "light" | "dark";
  className?: string;
}

export function BrandLogo({ tone = "light", className }: BrandLogoProps) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 leading-none select-none sm:gap-2", className)}>
      <svg
        viewBox="0 0 64 64"
        className="h-6 w-6 shrink-0 sm:h-7 sm:w-7"
        aria-hidden="true"
        focusable="false"
      >
        <polygon points="10,16 44,16 32,36 22,36 30,22 10,22" fill="var(--zg-highlight, #f0c400)" />
        <polygon
          points="39,4 20,44 52,44 52,37 31,37 42,14"
          fill={tone === "dark" ? "#fdfbf7" : "var(--zg-accent, #173b82)"}
        />
        <polygon points="27,44 22,60 33,44" fill="var(--zg-highlight, #f0c400)" />
      </svg>
      <span
        className={cn(
          "text-[14px] font-bold tracking-[0.06em] whitespace-nowrap sm:text-[15.5px]",
          tone === "dark" ? "text-surface" : "text-ink"
        )}
      >
        ZIPGRIP
        <span className={cn("font-semibold tracking-[0.05em]", tone === "dark" ? "text-gold-soft" : "text-navy")}>
          .DELIVERY
        </span>
      </span>
    </span>
  );
}
