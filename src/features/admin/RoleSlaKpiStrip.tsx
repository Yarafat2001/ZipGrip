import type { SlaKpiCardDto, SlaStatus } from "@/lib/api/admin";
import { cn } from "@/lib/utils";

const SLA_STATUS_META: Record<
  SlaStatus,
  { label: string; dotClass: string; badgeClass: string; borderAccentClass: string }
> = {
  on_track: {
    label: "On Track",
    dotClass: "bg-emerald-600 dark:bg-emerald-400",
    badgeClass:
      "border-emerald-700/20 bg-emerald-50/80 text-emerald-900 dark:border-emerald-400/25 dark:bg-emerald-950/50 dark:text-emerald-200",
    borderAccentClass: "border-l-emerald-600/70 dark:border-l-emerald-400/70",
  },
  at_risk: {
    label: "At Risk",
    dotClass: "bg-amber-600 dark:bg-amber-400",
    badgeClass:
      "border-amber-700/25 bg-amber-50/90 text-amber-950 dark:border-amber-400/30 dark:bg-amber-950/50 dark:text-amber-200",
    borderAccentClass: "border-l-amber-600/80 dark:border-l-amber-400/80",
  },
  breached: {
    label: "Breached",
    dotClass: "bg-rose-600 dark:bg-rose-400",
    badgeClass:
      "border-rose-700/25 bg-rose-50/90 text-rose-900 dark:border-rose-400/30 dark:bg-rose-950/50 dark:text-rose-200",
    borderAccentClass: "border-l-rose-600/80 dark:border-l-rose-400/80",
  },
};

interface RoleSlaKpiStripProps {
  metrics?: SlaKpiCardDto[];
  loading?: boolean;
  roleLabel: string;
}

export function RoleSlaKpiStrip({ metrics, loading, roleLabel }: RoleSlaKpiStripProps) {
  if (loading && (!metrics || metrics.length === 0)) {
    return (
      <section aria-label="Service level indicators" className="mt-6">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-[124px] animate-pulse rounded-xl border border-line bg-cream/70"
            />
          ))}
        </div>
      </section>
    );
  }

  if (!metrics || metrics.length === 0) return null;

  return (
    <section
      aria-label={`${roleLabel} service level indicators`}
      data-testid="role-sla-kpi-strip"
      className="mt-6"
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {metrics.map((card) => {
          const meta = SLA_STATUS_META[card.status] ?? SLA_STATUS_META.on_track;
          return (
            <article
              key={card.id}
              data-testid={`sla-card-${card.id}`}
              className={cn(
                "flex flex-col justify-between rounded-xl border border-line border-l-[3px] bg-surface p-4 transition-colors",
                meta.borderAccentClass
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <p className="font-sans text-xs font-semibold text-secondary">{card.label}</p>
                <span
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 font-sans text-[11px] font-semibold",
                    meta.badgeClass
                  )}
                >
                  <span
                    className={cn("h-1.5 w-1.5 rounded-full", meta.dotClass)}
                    aria-hidden="true"
                  />
                  {meta.label}
                </span>
              </div>

              <p className="tabular mt-2.5 font-sans text-[26px] font-bold leading-none tracking-[-0.02em] text-navy-deep sm:text-[28px]">
                {card.value}
              </p>

              <div className="mt-2.5 space-y-0.5 border-t border-line/70 pt-2">
                <p className="tabular font-sans text-xs font-medium text-ink/85">{card.target}</p>
                <p className="tabular font-sans text-xs text-muted">{card.detail}</p>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
