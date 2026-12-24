import { useQuery } from "@tanstack/react-query";
import { PackagePlus } from "lucide-react";
import { fetchBundles } from "@/lib/api/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/utils";
import { useFeatureFlag, useTenant } from "@/features/tenant/TenantContext";
import { useCart } from "@/features/checkout/CartContext";

/**
 * Multi-tenant feature-flagged Bundles module.
 * Automatically mounts/unmounts based on tenant capability flag `bundles_enabled`;
 * the API independently enforces the flag and returns 403 when disabled.
 */
export function BundlesSection() {
  const bundlesEnabled = useFeatureFlag("bundles_enabled");
  const { tenantId, tenant } = useTenant();
  const { addMultiple } = useCart();

  const { data: bundles, isError, refetch } = useQuery({
    queryKey: ["bundles", tenantId],
    queryFn: () => fetchBundles(tenantId),
    enabled: bundlesEnabled,
    staleTime: 60_000,
  });

  if (!bundlesEnabled) {
    return null;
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

  return (
    <section
      className="border-y border-line bg-cream py-14 sm:py-16"
      aria-labelledby="bundles-heading"
      data-testid="bundles-section"
    >
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6">
        <div className="mb-8 flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-medium text-gold-text">
              Curated sets · Available in {tenant.regionLabel}
            </p>
            <h2
              id="bundles-heading"
              className="mt-2 font-serif text-3xl font-normal tracking-[-0.015em] text-ink sm:text-4xl"
            >
              Bundle and save on everyday rituals
            </h2>
          </div>
          <p className="text-xs font-medium text-muted">Packed together in one parcel</p>
        </div>

        <div className="grid gap-6 md:grid-cols-3">
          {bundles.map((bundle) => (
            <article
              key={bundle.id}
              className="flex flex-col overflow-hidden rounded-xl border border-line bg-surface"
            >
              <div className="relative aspect-[16/10] w-full overflow-hidden bg-cream">
                <img
                  src={bundle.imageUrl}
                  alt={bundle.name}
                  width={900}
                  height={600}
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover"
                />
                <Badge variant="paper" className="absolute left-3 top-3">
                  {bundle.badge}
                </Badge>
              </div>
              <div className="flex flex-1 flex-col p-5">
                <h3 className="font-serif text-xl font-normal text-ink">{bundle.name}</h3>
                <p className="mt-1 text-xs font-medium text-gold-text">{bundle.subtitle}</p>
                <p className="mt-2 text-sm leading-relaxed text-secondary">{bundle.description}</p>
                <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
                  <div className="tabular">
                    <span className="text-base font-medium text-ink">
                      {formatMoney(bundle.bundlePrice, tenant.currencySymbol)}
                    </span>
                    <span className="ml-2 text-xs text-muted line-through">
                      {formatMoney(bundle.compareAtPrice, tenant.currencySymbol)}
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    className="h-11 sm:h-9"
                    onClick={() => addMultiple(bundle.productIds)}
                    aria-label={`Add set to bag: ${bundle.name}`}
                  >
                    <PackagePlus className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                    Add set
                  </Button>
                </div>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
