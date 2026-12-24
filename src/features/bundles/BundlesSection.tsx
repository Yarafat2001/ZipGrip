import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, PackagePlus } from "lucide-react";
import { fetchBundles } from "@/lib/api/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/utils";
import { useFeatureFlag, useTenant } from "@/features/tenant/TenantContext";
import { useCart } from "@/features/checkout/CartContext";

/**
 * Multi-tenant feature-flagged Bundles module with CLS-safe loading skeleton,
 * luminous savings pill, luxury card hover elevation, and inline Added feedback.
 */
export function BundlesSection() {
  const bundlesEnabled = useFeatureFlag("bundles_enabled");
  const { tenantId, tenant } = useTenant();
  const { addMultiple } = useCart();
  const [addedIds, setAddedIds] = useState<Record<string, boolean>>({});

  const { data: bundles, isLoading, isError, refetch } = useQuery({
    queryKey: ["bundles", tenantId],
    queryFn: () => fetchBundles(tenantId),
    enabled: bundlesEnabled,
    staleTime: 60_000,
  });

  if (!bundlesEnabled) {
    return null;
  }

  if (isLoading) {
    return (
      <section
        className="border-y border-line bg-cream py-16 sm:py-20"
        aria-label="Loading curated bundles"
        aria-busy="true"
      >
        <div className="mx-auto max-w-[1260px] px-4 sm:px-6">
          <div className="mx-auto mb-10 flex max-w-2xl flex-col items-center gap-3">
            <div className="h-3 w-48 animate-pulse rounded bg-line" />
            <div className="h-9 w-80 max-w-full animate-pulse rounded bg-line" />
          </div>
          <div className="grid gap-6 md:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="overflow-hidden border border-line bg-surface">
                <div className="aspect-[16/10] w-full animate-pulse bg-line/60" />
                <div className="space-y-3 p-6">
                  <div className="h-6 w-2/3 animate-pulse rounded bg-line/70" />
                  <div className="h-3 w-1/2 animate-pulse rounded bg-line/60" />
                  <div className="h-12 w-full animate-pulse rounded bg-line/50" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    );
  }

  if (isError) {
    return (
      <section className="border-y border-line bg-cream py-10" aria-label="Curated bundles">
        <div className="mx-auto flex max-w-[1280px] flex-col items-center gap-3 px-4 text-center sm:px-6">
          <p className="text-sm text-secondary">Curated bundles couldn&apos;t be loaded right now.</p>
          <Button variant="secondary" size="sm" onClick={() => void refetch()}>
            Retry bundles
          </Button>
        </div>
      </section>
    );
  }

  if (!bundles || bundles.length === 0) {
    return null;
  }

  const handleAddBundle = (bundleId: string, productIds: number[]) => {
    addMultiple(productIds);
    setAddedIds((prev) => ({ ...prev, [bundleId]: true }));
    window.setTimeout(() => {
      setAddedIds((prev) => {
        const next = { ...prev };
        delete next[bundleId];
        return next;
      });
    }, 1800);
  };

  return (
    <section
      className="border-y border-line bg-cream py-16 sm:py-20"
      aria-labelledby="bundles-heading"
      data-testid="bundles-section"
    >
      <div className="mx-auto max-w-[1260px] px-4 sm:px-6">
        <div className="mx-auto mb-10 max-w-2xl text-center">
          <p className="kicker-editorial text-gold-text">
            Curated sets · Available in {tenant.regionLabel}
          </p>
          <h2
            id="bundles-heading"
            className="mt-3 font-sans text-[clamp(2.1rem,4vw,3rem)] font-medium leading-[1.08] tracking-[-0.02em] text-navy"
          >
            Bundle and save on everyday rituals.
          </h2>
          <p className="mt-3 text-[15px] leading-[1.75] text-secondary">
            Thoughtful pairings packed together in one parcel.
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-3">
          {bundles.map((bundle) => {
            const savings = Math.max(0, bundle.compareAtPrice - bundle.bundlePrice);
            const isAdded = Boolean(addedIds[bundle.id]);
            return (
              <article
                key={bundle.id}
                className="group flex flex-col overflow-hidden border border-line bg-surface transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-0.5 hover:border-[#c9a43b]/60 hover:shadow-[0_16px_38px_rgba(14,24,40,0.09)]"
              >
                <div className="relative aspect-[16/10] w-full overflow-hidden bg-cream">
                  <img
                    src={bundle.imageUrl}
                    alt={bundle.name}
                    width={900}
                    height={600}
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-cover transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.04]"
                  />
                  <div className="absolute left-3 right-3 top-3 flex items-center justify-between gap-2">
                    <Badge variant="paper">{bundle.badge}</Badge>
                    {savings > 0 && (
                      <Badge variant="gold" className="tabular">
                        Save {formatMoney(savings, tenant.currencySymbol)}
                      </Badge>
                    )}
                  </div>
                </div>
                <div className="flex flex-1 flex-col p-6">
                  <h3 className="font-sans text-[23px] font-medium leading-[1.2] text-navy">
                    {bundle.name}
                  </h3>
                  <p className="mt-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-gold-text">
                    {bundle.subtitle}
                  </p>
                  <p className="mt-3 text-[14px] leading-[1.68] text-secondary">
                    {bundle.description}
                  </p>
                  <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
                    <div className="tabular">
                      <span className="text-[17px] font-bold text-navy-deep">
                        {formatMoney(bundle.bundlePrice, tenant.currencySymbol)}
                      </span>
                      <span className="ml-2 text-xs text-muted line-through">
                        {formatMoney(bundle.compareAtPrice, tenant.currencySymbol)}
                      </span>
                    </div>
                    <Button
                      type="button"
                      variant={isAdded ? "secondary" : "gold"}
                      size="sm"
                      className="h-10 px-4 text-[11px] uppercase tracking-[0.08em] sm:h-9"
                      onClick={() => handleAddBundle(bundle.id, bundle.productIds)}
                      aria-label={`Add set to bag: ${bundle.name}`}
                    >
                      {isAdded ? (
                        <>
                          <Check className="h-3.5 w-3.5" strokeWidth={2.2} aria-hidden="true" />
                          Added set
                        </>
                      ) : (
                        <>
                          <PackagePlus className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
                          Add set
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
