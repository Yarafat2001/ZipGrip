import { Link } from "react-router-dom";
import { useQueries } from "@tanstack/react-query";
import { ArrowLeftRight, Plus, Star, Trash2, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { CATEGORIES } from "@/lib/api/catalogMeta";
import { fetchProductReviews } from "@/lib/api/reviews";
import { ARTISAN_MATERIALS, GOLD_FINISHES, getProductCraftMeta } from "@/lib/catalogFilters";
import { cn, formatMoney } from "@/lib/utils";
import { resolveProductImageUrl } from "@/lib/mediaAssets";
import { useTenant } from "@/features/tenant/TenantContext";
import { useCart } from "@/features/checkout/CartContext";
import { WishlistButton } from "@/features/wishlist/WishlistButton";
import { useCompare } from "./CompareContext";

export function ProductCompareTray() {
  const { items, maxItems, setModalOpen, removeItem, clearCompare } = useCompare();

  if (items.length === 0) return null;

  return (
    <div
      data-testid="compare-tray"
      className="fixed bottom-3.5 left-3 z-40 flex max-w-[calc(100vw-5.25rem)] items-center gap-2 rounded-2xl border border-[#c9ad63]/65 bg-surface/96 px-2.5 py-2 shadow-[0_14px_40px_rgba(14,24,40,0.2)] backdrop-blur-md sm:bottom-5 sm:left-5 sm:max-w-[calc(100vw-11rem)] sm:gap-3 sm:px-3.5 sm:py-2.5"
    >
      <div className="flex items-center gap-1.5">
        {items.map((product) => (
          <div key={product.id} className="group relative shrink-0">
            <img
              src={resolveProductImageUrl(product)}
              alt={product.name}
              width={36}
              height={36}
              referrerPolicy="no-referrer"
              className="h-9 w-9 rounded-lg border border-line bg-cream object-cover"
            />
            <button
              type="button"
              onClick={() => removeItem(product.id)}
              aria-label={`Remove ${product.name} from comparison`}
              className="absolute -right-1.5 -top-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full bg-charcoal text-surface opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
            >
              <X className="h-2.5 w-2.5" strokeWidth={2.5} aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>

      <div className="hidden min-w-0 sm:block">
        <p className="tabular font-sans text-[12px] font-semibold leading-tight text-navy-deep">
          Compare ({items.length}/{maxItems})
        </p>
        <p className="font-sans text-[11px] text-muted">
          {items.length < 2 ? "Pick 1 more item" : "Ready side by side"}
        </p>
      </div>

      <div className="flex items-center gap-1.5">
        <Button
          type="button"
          variant="primary"
          size="sm"
          data-testid="compare-open-modal-btn"
          onClick={() => setModalOpen(true)}
          className="h-8 px-3 font-sans text-[11.5px]"
        >
          <ArrowLeftRight className="h-3.5 w-3.5" strokeWidth={1.85} aria-hidden="true" />
          <span>Compare</span>
        </Button>
        <button
          type="button"
          onClick={clearCompare}
          aria-label="Clear comparison list"
          className="inline-flex h-8 w-8 items-center justify-center rounded-full text-muted transition-colors hover:bg-cream hover:text-danger focus-visible:outline-2 focus-visible:outline-navy"
        >
          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

export function ProductCompareModal() {
  const { items, maxItems, modalOpen, setModalOpen, removeItem, clearCompare } = useCompare();
  const { tenantId, tenant } = useTenant();
  const { addItem, setDrawerOpen } = useCart();

  const reviewQueries = useQueries({
    queries: items.map((product) => ({
      queryKey: ["product-reviews", tenantId, product.id],
      queryFn: () => fetchProductReviews(tenantId, product.id),
      enabled: modalOpen && items.length > 0,
      staleTime: 60_000,
    })),
  });

  const lowestPrice =
    items.length >= 2 ? Math.min(...items.map((p) => p.price)) : null;

  const ratingById = new Map<number, { average: number; count: number; loading: boolean }>();
  items.forEach((product, idx) => {
    const query = reviewQueries[idx];
    ratingById.set(product.id, {
      average: query?.data?.summary.averageRating ?? 0,
      count: query?.data?.summary.totalCount ?? 0,
      loading: Boolean(query?.isLoading),
    });
  });

  const highestRating =
    items.length >= 2
      ? Math.max(
          ...items
            .map((p) => ratingById.get(p.id))
            .filter((r): r is { average: number; count: number; loading: boolean } => Boolean(r && r.count > 0))
            .map((r) => r.average),
          0
        )
      : 0;

  return (
    <Dialog open={modalOpen} onOpenChange={setModalOpen}>
      <DialogContent
        side="center"
        data-testid="product-compare-modal"
        className="flex max-h-[90vh] w-[calc(100%-1.5rem)] max-w-[1040px] flex-col overflow-hidden rounded-2xl border border-line bg-paper p-0 shadow-[0_28px_80px_rgba(14,24,40,0.28)]"
      >
        <div className="border-b border-line bg-cream/75 px-5 py-4 pr-14 sm:px-6 sm:py-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line-strong bg-surface text-navy">
                <ArrowLeftRight className="h-[18px] w-[18px]" strokeWidth={1.85} aria-hidden="true" />
              </span>
              <div>
                <DialogTitle className="font-sans text-[19px] font-bold tracking-[-0.02em] text-navy-deep">
                  Compare products{" "}
                  <span className="tabular text-[14px] font-medium text-muted">
                    ({items.length}/{maxItems})
                  </span>
                </DialogTitle>
                <DialogDescription className="mt-0.5 font-sans text-[12.5px] text-secondary">
                  Specifications, live customer ratings, and pricing for {tenant.name}
                </DialogDescription>
              </div>
            </div>

            {items.length > 0 && (
              <button
                type="button"
                onClick={clearCompare}
                className="font-sans text-[12px] font-medium text-muted transition-colors hover:text-danger focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy"
              >
                Clear all
              </button>
            )}
          </div>
        </div>

        <div className="scrollbar-refined flex-1 overflow-auto p-5 sm:p-6">
          {items.length === 0 ? (
            <div className="py-16 text-center">
              <ArrowLeftRight className="mx-auto h-10 w-10 text-muted" strokeWidth={1.5} aria-hidden="true" />
              <p className="mt-4 font-sans text-lg font-semibold text-navy-deep">
                No products selected yet
              </p>
              <p className="mt-1 font-sans text-sm text-secondary">
                Select Compare on any catalog card to inspect specs, ratings, and pricing side by side.
              </p>
              <Button variant="primary" className="mt-6" onClick={() => setModalOpen(false)}>
                Browse collection
              </Button>
            </div>
          ) : (
            <div className="scrollbar-refined overflow-x-auto rounded-xl border border-line bg-surface">
              <table className="w-full min-w-[640px] border-collapse text-left font-sans">
                <thead>
                  <tr className="border-b border-line bg-cream/40 align-top">
                    <th className="sticky left-0 z-10 w-36 border-r border-line/70 bg-surface px-4 py-4 font-sans text-[11px] font-semibold uppercase tracking-[0.09em] text-muted sm:w-44">
                      Item
                    </th>
                    {items.map((product) => (
                      <th key={product.id} className="w-56 px-3.5 py-4 align-top font-normal">
                        <div className="relative overflow-hidden rounded-xl border border-line bg-cream">
                          <Link
                            to={`/product/${product.id}`}
                            onClick={() => setModalOpen(false)}
                            className="block aspect-[4/3] w-full overflow-hidden"
                          >
                            <img
                              src={resolveProductImageUrl(product)}
                              alt={product.name}
                              width={240}
                              height={180}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover transition-transform duration-300 hover:scale-105"
                            />
                          </Link>
                          <button
                            type="button"
                            onClick={() => removeItem(product.id)}
                            aria-label={`Remove ${product.name} from comparison`}
                            className="absolute right-2 top-2 inline-flex h-7 w-7 items-center justify-center rounded-full bg-surface/92 text-muted shadow-sm transition-colors hover:bg-danger-bg hover:text-danger focus-visible:outline-2 focus-visible:outline-navy"
                          >
                            <X className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                          </button>
                        </div>
                        <Link
                          to={`/product/${product.id}`}
                          onClick={() => setModalOpen(false)}
                          className="mt-3 block font-sans text-[14.5px] font-semibold leading-snug tracking-[-0.012em] text-navy-deep hover:text-navy hover:underline"
                        >
                          {product.name}
                        </Link>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line text-[13px]">
                  {/* Pricing */}
                  <tr className="transition-colors hover:bg-cream/35">
                    <th className="sticky left-0 z-10 border-r border-line/70 bg-surface px-4 py-3.5 font-sans text-[11.5px] font-semibold uppercase tracking-[0.06em] text-secondary">
                      Price
                    </th>
                    {items.map((product) => {
                      const isBestPrice = lowestPrice !== null && product.price === lowestPrice;
                      return (
                        <td key={product.id} className="px-3 py-3.5 align-middle">
                          <div className="flex flex-wrap items-baseline gap-2">
                            <span className="tabular font-sans text-[16px] font-bold tracking-[-0.015em] text-navy-deep">
                              {formatMoney(product.price, tenant.currencySymbol)}
                            </span>
                            {isBestPrice && (
                              <span className="font-sans text-[11px] font-semibold text-emerald-700">
                                Best price
                              </span>
                            )}
                          </div>
                        </td>
                      );
                    })}
                  </tr>

                  {/* Ratings */}
                  <tr className="transition-colors hover:bg-cream/35">
                    <th className="sticky left-0 z-10 border-r border-line/70 bg-surface px-4 py-3.5 font-sans text-[11.5px] font-semibold uppercase tracking-[0.06em] text-secondary">
                      Customer rating
                    </th>
                    {items.map((product) => {
                      const rating = ratingById.get(product.id);
                      const isTopRated =
                        highestRating > 0 && rating && rating.count > 0 && rating.average === highestRating;
                      return (
                        <td key={product.id} className="px-3 py-3.5 align-middle">
                          {rating?.loading ? (
                            <span className="inline-block h-4 w-24 animate-pulse rounded bg-cream" />
                          ) : rating && rating.count > 0 ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Star className="h-3.5 w-3.5 fill-gold text-gold-text" aria-hidden="true" />
                              <span className="tabular font-semibold text-navy-deep">
                                {rating.average.toFixed(1)}
                              </span>
                              <span className="tabular text-[12px] text-muted">
                                ({rating.count})
                              </span>
                              {isTopRated && (
                                <span className="font-sans text-[11px] font-semibold text-gold-text">
                                  · Top rated
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-[12px] text-muted">No reviews yet</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>

                  {/* Availability */}
                  <tr className="transition-colors hover:bg-cream/35">
                    <th className="sticky left-0 z-10 border-r border-line/70 bg-surface px-4 py-3.5 font-sans text-[11.5px] font-semibold uppercase tracking-[0.06em] text-secondary">
                      Availability
                    </th>
                    {items.map((product) => (
                      <td key={product.id} className="px-3 py-3.5 align-middle">
                        <span
                          className={cn(
                            "font-sans text-[12.5px] font-semibold",
                            product.inStock ? "text-emerald-700" : "text-danger"
                          )}
                        >
                          {product.inStock ? "In stock" : "Sold out"}
                        </span>
                      </td>
                    ))}
                  </tr>

                  {/* World & Subcategory */}
                  <tr className="transition-colors hover:bg-cream/35">
                    <th className="sticky left-0 z-10 border-r border-line/70 bg-surface px-4 py-3.5 font-sans text-[11.5px] font-semibold uppercase tracking-[0.06em] text-secondary">
                      Collection
                    </th>
                    {items.map((product) => {
                      const cat = CATEGORIES.find((c) => c.id === product.categoryId);
                      return (
                        <td key={product.id} className="px-3 py-3.5 align-middle text-ink">
                          <span className="font-medium">{cat?.name ?? product.categoryId}</span>
                          <span className="mx-1.5 text-line-strong" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-secondary">{product.subcategory}</span>
                        </td>
                      );
                    })}
                  </tr>

                  {/* Material */}
                  <tr className="transition-colors hover:bg-cream/35">
                    <th className="sticky left-0 z-10 border-r border-line/70 bg-surface px-4 py-3.5 font-sans text-[11.5px] font-semibold uppercase tracking-[0.06em] text-secondary">
                      Material
                    </th>
                    {items.map((product) => {
                      const craft = getProductCraftMeta(product.slug);
                      const mat = ARTISAN_MATERIALS.find((m) => m.id === craft.material);
                      return (
                        <td key={product.id} className="px-3 py-3.5 align-middle text-ink">
                          {mat?.label ?? "Curated craft"}
                        </td>
                      );
                    })}
                  </tr>

                  {/* Finish */}
                  <tr className="transition-colors hover:bg-cream/35">
                    <th className="sticky left-0 z-10 border-r border-line/70 bg-surface px-4 py-3.5 font-sans text-[11.5px] font-semibold uppercase tracking-[0.06em] text-secondary">
                      Finish &amp; accent
                    </th>
                    {items.map((product) => {
                      const craft = getProductCraftMeta(product.slug);
                      const finish = GOLD_FINISHES.find((f) => f.id === craft.finish);
                      return (
                        <td key={product.id} className="px-3 py-3.5 align-middle">
                          <span className="inline-flex items-center gap-2 text-ink">
                            <span
                              aria-hidden="true"
                              className={cn(
                                "h-3.5 w-3.5 shrink-0 rounded-full border border-line-strong",
                                finish?.swatchClass
                              )}
                            />
                            <span>{finish?.label ?? "Natural"}</span>
                          </span>
                        </td>
                      );
                    })}
                  </tr>

                  {/* Highlights */}
                  <tr className="transition-colors hover:bg-cream/35">
                    <th className="sticky left-0 z-10 border-r border-line/70 bg-surface px-4 py-3.5 font-sans text-[11.5px] font-semibold uppercase tracking-[0.06em] text-secondary">
                      Edit note
                    </th>
                    {items.map((product) => (
                      <td key={product.id} className="px-3.5 py-3.5 align-top">
                        <p className="font-sans text-[12px] font-semibold text-gold-text">
                          {product.tag}
                        </p>
                        <p className="mt-1 line-clamp-3 text-[12.5px] leading-relaxed text-secondary">
                          {product.description}
                        </p>
                      </td>
                    ))}
                  </tr>

                  {/* Actions */}
                  <tr>
                    <th className="sticky left-0 z-10 border-r border-line/70 bg-surface px-4 py-4 font-sans text-[11.5px] font-semibold uppercase tracking-[0.06em] text-secondary">
                      Action
                    </th>
                    {items.map((product) => (
                      <td key={product.id} className="px-3.5 py-4 align-middle">
                        <div className="flex items-center gap-2">
                          <Button
                            type="button"
                            variant={product.inStock ? "gold" : "outline"}
                            size="sm"
                            disabled={!product.inStock}
                            className="flex-1"
                            onClick={() => {
                              addItem(product.id, 1);
                              setModalOpen(false);
                              setDrawerOpen(true);
                            }}
                          >
                            {product.inStock && (
                              <Plus className="h-3.5 w-3.5" strokeWidth={2.2} aria-hidden="true" />
                            )}
                            {product.inStock ? "Add" : "Sold out"}
                          </Button>
                          <WishlistButton
                            productId={product.id}
                            productName={product.name}
                            variant="icon"
                          />
                        </div>
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
