import { Globe } from "lucide-react";
import { useTenant } from "./TenantContext";

export function TenantSwitcher({ compact = false }: { compact?: boolean }) {
  const { tenantId, availableTenants, setTenantId } = useTenant();

  return (
    <div className="inline-flex items-center gap-2">
      <Globe className="h-4 w-4 shrink-0 text-muted" strokeWidth={1.5} aria-hidden="true" />
      <label htmlFor={compact ? "tenant-select-mobile" : "tenant-select"} className="sr-only">
        Select storefront region
      </label>
      <select
        id={compact ? "tenant-select-mobile" : "tenant-select"}
        data-testid={compact ? "tenant-switcher-mobile" : "tenant-switcher"}
        value={tenantId}
        onChange={(e) => setTenantId(e.target.value)}
        className="h-11 rounded-lg border border-line-strong bg-surface px-2.5 text-xs font-medium text-ink focus-visible:outline-2 focus-visible:outline-navy sm:h-10"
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
