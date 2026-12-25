import { Globe } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTenant } from "./TenantContext";

export function TenantSwitcher({
  compact = false,
  bar = false,
  className,
}: {
  compact?: boolean;
  /** Slim variant that sits in the desktop announcement bar. */
  bar?: boolean;
  className?: string;
}) {
  const { tenantId, availableTenants, setTenantId } = useTenant();
  const selectedLabel =
    availableTenants.find((t) => t.id === tenantId)?.regionLabel ?? tenantId;

  return (
    <div className={cn("inline-flex items-center gap-2", bar && "gap-1.5", className)}>
      <Globe
        className={cn("h-4 w-4 shrink-0 text-muted", bar && "h-3.5 w-3.5 text-navy/70")}
        strokeWidth={1.5}
        aria-hidden="true"
      />
      <select
        id={compact ? "tenant-select-mobile" : "tenant-select"}
        data-testid={compact ? "tenant-switcher-mobile" : "tenant-switcher"}
        aria-label={`Delivery region: ${selectedLabel}`}
        value={tenantId}
        onChange={(e) => setTenantId(e.target.value)}
        className={cn(
          bar
            ? "h-7 rounded-full border border-navy/20 bg-paper/75 px-2.5 text-[11px] font-semibold text-navy transition-colors hover:border-navy/40 focus-visible:outline-2 focus-visible:outline-navy"
            : "h-11 rounded-lg border border-line-strong bg-surface px-2.5 text-xs font-medium text-ink focus-visible:outline-2 focus-visible:outline-navy sm:h-10"
        )}
      >
        {availableTenants.map((t) => (
          <option key={t.id} value={t.id}>
            {t.regionLabel}
          </option>
        ))}
      </select>
    </div>
  );
}
