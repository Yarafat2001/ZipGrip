import type { StockStatus } from "@/lib/api/catalogMeta";
import { cn } from "@/lib/utils";

const STOCK_STATUS_STYLES: Record<
  StockStatus,
  { label: string; dotClass: string; pillClass: string }
> = {
  in_stock: {
    label: "In Stock",
    dotClass: "bg-emerald-600 dark:bg-emerald-400",
    pillClass:
      "border-emerald-700/20 bg-emerald-50/85 text-emerald-900 dark:border-emerald-400/25 dark:bg-emerald-950/50 dark:text-emerald-200",
  },
  low_stock: {
    label: "Low Stock",
    dotClass: "bg-amber-600 dark:bg-amber-400",
    pillClass:
      "border-amber-700/25 bg-amber-50/90 text-amber-950 dark:border-amber-400/30 dark:bg-amber-950/50 dark:text-amber-200",
  },
  out_of_stock: {
    label: "Out of Stock",
    dotClass: "bg-rose-600 dark:bg-rose-400",
    pillClass:
      "border-rose-700/25 bg-rose-50/90 text-rose-900 dark:border-rose-400/30 dark:bg-rose-950/50 dark:text-rose-200",
  },
};

interface StockStatusPillProps {
  status: StockStatus;
  availableQty?: number;
  showCount?: boolean;
  compact?: boolean;
  className?: string;
  testId?: string;
}

export function StockStatusPill({
  status,
  availableQty,
  showCount = false,
  compact = false,
  className,
  testId,
}: StockStatusPillProps) {
  const meta = STOCK_STATUS_STYLES[status] ?? STOCK_STATUS_STYLES.in_stock;
  return (
    <span
      data-testid={testId}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border font-sans font-semibold whitespace-nowrap",
        compact ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-xs",
        meta.pillClass,
        className
      )}
    >
      <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", meta.dotClass)} aria-hidden="true" />
      <span>{meta.label}</span>
      {showCount && typeof availableQty === "number" && (
        <span className="tabular opacity-85">· {availableQty}</span>
      )}
    </span>
  );
}
