import { useQuery } from "@tanstack/react-query";
import { Award, Check, Crown, Sparkles } from "lucide-react";
import { fetchLoyaltyProfile, type LoyaltyTierId } from "@/lib/api/loyalty";
import { formatMoney, cn } from "@/lib/utils";
import { useTenant } from "@/features/tenant/TenantContext";
import { useAuth } from "./AuthContext";

const TIER_LADDER: ReadonlyArray<{ id: LoyaltyTierId; short: string; threshold: string }> = [
  { id: "circle_member", short: "Circle", threshold: "0+" },
  { id: "atelier_gold", short: "Atelier Gold", threshold: "1,000+" },
  { id: "maison_prive", short: "Maison Privé", threshold: "4,000+" },
];

function TierIcon({ tier, className }: { tier: LoyaltyTierId; className?: string }) {
  if (tier === "maison_prive") {
    return <Crown className={className} strokeWidth={1.6} aria-hidden="true" />;
  }
  if (tier === "atelier_gold") {
    return <Sparkles className={className} strokeWidth={1.6} aria-hidden="true" />;
  }
  return <Award className={className} strokeWidth={1.6} aria-hidden="true" />;
}

/**
 * VIP loyalty tier badge and rewards breakdown widget rendered inside ProfileModal
 * and AccountDashboardPage. Fetches authenticated per-user loyalty data via Bearer token.
 */
export function LoyaltyRewardsWidget() {
  const { tenantId, tenant } = useTenant();
  const { user, getAccessToken } = useAuth();
  const token = getAccessToken();

  const { data: loyalty, isLoading, isError, refetch } = useQuery({
    queryKey: ["loyalty", tenantId, user?.userId],
    queryFn: async () => {
      const activeToken = getAccessToken();
      if (!activeToken) {
        throw new Error("Missing session token");
      }
      return fetchLoyaltyProfile(tenantId, activeToken);
    },
    enabled: Boolean(user && token),
    staleTime: 30_000,
    retry: false,
  });

  if (!token || isLoading) {
    return (
      <div className="space-y-4" role="status" aria-live="polite">
        <div className="h-44 animate-pulse rounded-2xl bg-navy-deep/10" />
        <div className="h-28 animate-pulse rounded-xl bg-cream" />
        <span className="sr-only">Loading VIP loyalty rewards…</span>
      </div>
    );
  }

  if (isError || !loyalty) {
    return (
      <div className="rounded-2xl border border-line bg-cream px-5 py-6 text-center" role="alert">
        <p className="font-serif text-lg font-medium text-ink">Loyalty balance unavailable</p>
        <p className="mt-1 text-xs text-secondary">
          Please try again in a moment to view your tier and rewards.
        </p>
        <button
          type="button"
          onClick={() => void refetch()}
          className="mt-3 text-xs font-semibold uppercase tracking-[0.08em] text-navy underline underline-offset-4 hover:text-gold-text focus-visible:outline-2 focus-visible:outline-navy"
        >
          Retry
        </button>
      </div>
    );
  }

  const activeTierIndex = TIER_LADDER.findIndex((t) => t.id === loyalty.tier);

  return (
    <div className="space-y-5" data-testid="loyalty-rewards-widget">
      {/* Luxury VIP Tier Card */}
      <div className="relative overflow-hidden rounded-2xl border border-[#f0c400]/28 bg-gradient-to-br from-[#0c1d3e] via-[#102a5e] to-[#0a1630] p-5 text-[#fdfbf7] shadow-[0_14px_36px_rgba(10,22,48,0.24)] sm:p-6">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-[#f0c400]/16 blur-2xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-12 left-4 h-32 w-32 rounded-full bg-[#3b72e6]/20 blur-2xl"
        />

        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div>
            <p
              className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#f8de73]"
              data-testid="vip-tier-badge"
            >
              <TierIcon tier={loyalty.tier} className="h-3.5 w-3.5 text-[#f0c400]" />
              ZipGrip Circle · {loyalty.multiplier}× Points
            </p>
            <h3
              className="mt-1.5 font-serif text-[28px] font-medium leading-tight tracking-[-0.015em] text-[#fdfbf7]"
              data-testid="vip-tier-label"
            >
              {loyalty.tierLabel}
            </h3>
          </div>

          <div className="text-left sm:text-right">
            <p
              className="tabular font-sans text-[28px] font-bold leading-none tracking-[-0.02em] text-[#f0c400]"
              data-testid="loyalty-points-balance"
            >
              {loyalty.pointsBalance.toLocaleString()}
              <span className="ml-1 font-sans text-xs font-semibold uppercase tracking-[0.1em] text-[#f8de73]">
                pts
              </span>
            </p>
            <p className="tabular mt-1.5 text-xs text-[#e6e0d4]/85">
              {formatMoney(loyalty.creditValueBdt, tenant.currencySymbol)} reward value
            </p>
          </div>
        </div>

        {/* Tier progress bar */}
        <div className="relative mt-5">
          <div className="h-2 w-full overflow-hidden rounded-full bg-white/15">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#f0c400] to-[#f8de73] transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
              style={{ width: `${loyalty.progressPercent}%` }}
              role="progressbar"
              aria-valuenow={loyalty.progressPercent}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Progress to next loyalty tier"
            />
          </div>
          <div className="tabular mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#e6e0d4]/90">
            {loyalty.nextTier ? (
              <>
                <span>
                  {loyalty.nextTier.pointsRemaining.toLocaleString()} pts to{" "}
                  <strong className="font-semibold text-[#fdfbf7]">{loyalty.nextTier.label}</strong>
                </span>
                <span className="font-semibold text-[#f8de73]">{loyalty.progressPercent}%</span>
              </>
            ) : (
              <span>Highest VIP tier unlocked</span>
            )}
          </div>
        </div>

        {/* Compact 3-tier ladder */}
        <ol
          className="relative mt-4 grid grid-cols-3 gap-2 border-t border-white/15 pt-3.5 text-[11px]"
          aria-label="Loyalty tier levels"
        >
          {TIER_LADDER.map((tier, idx) => {
            const unlocked = idx <= activeTierIndex;
            const current = idx === activeTierIndex;
            return (
              <li
                key={tier.id}
                className={cn(
                  "flex flex-col",
                  current ? "text-[#f8de73]" : unlocked ? "text-[#fdfbf7]/90" : "text-[#fdfbf7]/50"
                )}
              >
                <span className="font-semibold uppercase tracking-[0.08em]">{tier.short}</span>
                <span className="tabular mt-0.5 text-[11px]">{tier.threshold} pts</span>
              </li>
            );
          })}
        </ol>
      </div>

      {/* Rewards breakdown */}
      <div className="rounded-xl border border-line bg-surface p-4">
        <h4 className="kicker-editorial text-gold-text">Rewards breakdown</h4>
        <dl className="tabular mt-3 divide-y divide-line text-sm">
          {loyalty.breakdown.map((row) => (
            <div key={row.label} className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-secondary">{row.label}</dt>
              <dd className="font-semibold text-navy">
                {row.points > 0 ? `+${row.points.toLocaleString()}` : "0"} pts
              </dd>
            </div>
          ))}
          <div className="flex items-center justify-between gap-3 pt-3 font-semibold text-ink">
            <dt>Available balance</dt>
            <dd className="text-navy">{loyalty.pointsBalance.toLocaleString()} pts</dd>
          </div>
        </dl>
      </div>

      {/* Tier privileges */}
      <div className="rounded-xl border border-line bg-surface p-4">
        <h4 className="kicker-editorial text-gold-text">Your {loyalty.tierLabel} privileges</h4>
        <ul className="mt-3 space-y-2 text-[13.5px] leading-relaxed text-secondary">
          {loyalty.perks.map((perk) => (
            <li key={perk} className="flex items-start gap-2.5">
              <Check
                className="mt-1 h-3.5 w-3.5 shrink-0 text-gold-text"
                strokeWidth={2.2}
                aria-hidden="true"
              />
              <span>{perk}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
