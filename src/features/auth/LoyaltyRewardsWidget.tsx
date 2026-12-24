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
 * VIP loyalty tier badge and rewards breakdown widget rendered inside ProfileModal.
 * Fetches authenticated per-user loyalty data via the in-memory Bearer access token.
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
        <div className="h-40 animate-pulse bg-navy-deep/10" />
        <div className="h-24 animate-pulse bg-cream" />
        <span className="sr-only">Loading VIP loyalty rewards…</span>
      </div>
    );
  }

  if (isError || !loyalty) {
    return (
      <div className="border border-line bg-cream px-5 py-6 text-center" role="alert">
        <p className="font-sans font-semibold text-lg text-navy">Loyalty balance unavailable</p>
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
    <div className="space-y-6" data-testid="loyalty-rewards-widget">
      {/* Luxury VIP Tier Badge Card */}
      <div className="relative overflow-hidden bg-navy-deep p-6 text-surface">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full bg-gold/15 blur-2xl"
        />

        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div>
            <p
              className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-gold-soft"
              data-testid="vip-tier-badge"
            >
              <TierIcon tier={loyalty.tier} className="h-3.5 w-3.5 text-gold" />
              ZipGrip Circle · {loyalty.multiplier}× Points
            </p>
            <h3
              className="mt-2 font-sans text-3xl font-semibold leading-tight text-surface"
              data-testid="vip-tier-label"
            >
              {loyalty.tierLabel}
            </h3>
          </div>

          <div className="text-left sm:text-right">
            <p
              className="tabular font-sans text-3xl font-semibold leading-none text-gold"
              data-testid="loyalty-points-balance"
            >
              {loyalty.pointsBalance.toLocaleString()}
              <span className="ml-1 font-sans text-xs font-semibold uppercase tracking-[0.1em] text-gold-soft">
                pts
              </span>
            </p>
            <p className="tabular mt-1.5 text-xs text-surface/80">
              {formatMoney(loyalty.creditValueBdt, tenant.currencySymbol)} reward value
            </p>
          </div>
        </div>

        {/* Tier progress bar */}
        <div className="relative mt-6">
          <div className="h-1.5 w-full overflow-hidden bg-surface/15">
            <div
              className="h-full bg-gold transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
              style={{ width: `${loyalty.progressPercent}%` }}
              role="progressbar"
              aria-valuenow={loyalty.progressPercent}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Progress to next loyalty tier"
            />
          </div>
          <div className="tabular mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-surface/85">
            {loyalty.nextTier ? (
              <>
                <span>
                  {loyalty.nextTier.pointsRemaining.toLocaleString()} pts to{" "}
                  <strong className="font-semibold text-surface">{loyalty.nextTier.label}</strong>
                </span>
                <span>{loyalty.progressPercent}%</span>
              </>
            ) : (
              <span>Highest VIP tier unlocked</span>
            )}
          </div>
        </div>

        {/* Compact 3-tier ladder */}
        <ol
          className="relative mt-5 grid grid-cols-3 gap-2 border-t border-surface/15 pt-4 text-[10px]"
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
                  current ? "text-gold-soft" : unlocked ? "text-surface/90" : "text-surface/45"
                )}
              >
                <span className="font-semibold uppercase tracking-[0.1em]">{tier.short}</span>
                <span className="tabular mt-0.5">{tier.threshold} pts</span>
              </li>
            );
          })}
        </ol>
      </div>

      {/* Rewards breakdown */}
      <div>
        <h4 className="kicker-editorial text-gold-text">Rewards breakdown</h4>
        <dl className="tabular mt-3 divide-y divide-line border-y border-line text-sm">
          {loyalty.breakdown.map((row) => (
            <div key={row.label} className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-secondary">{row.label}</dt>
              <dd className="font-semibold text-navy">
                {row.points > 0 ? `+${row.points.toLocaleString()}` : "0"} pts
              </dd>
            </div>
          ))}
          <div className="flex items-center justify-between gap-3 py-3 font-semibold text-navy">
            <dt>Available balance</dt>
            <dd>{loyalty.pointsBalance.toLocaleString()} pts</dd>
          </div>
        </dl>
      </div>

      {/* Tier privileges */}
      <div>
        <h4 className="kicker-editorial text-gold-text">Your {loyalty.tierLabel} privileges</h4>
        <ul className="mt-3 space-y-2 text-[13px] leading-relaxed text-secondary">
          {loyalty.perks.map((perk) => (
            <li key={perk} className="flex items-start gap-2.5">
              <Check
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gold-text"
                strokeWidth={2}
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
