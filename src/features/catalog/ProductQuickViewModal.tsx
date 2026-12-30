import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowLeftRight,
  ArrowRight,
  Bell,
  Check,
  Minus,
  Package,
  Plus,
  ShieldCheck,
  Truck,
} from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  CATEGORIES,
  getActiveHubZones,
  getMinActiveZoneFee,
  type Product,
} from "@/lib/api/catalogMeta";
import { fetchProductReviews } from "@/lib/api/reviews";
import { cn, formatMoney } from "@/lib/utils";
import { resolveProductImageUrl } from "@/lib/mediaAssets";
import { useTenant } from "@/features/tenant/TenantContext";
import { useCart } from "@/features/checkout/CartContext";
import { useCompare } from "@/features/compare/CompareContext";
import { WishlistButton } from "@/features/wishlist/WishlistButton";
import { StarRow } from "./ProductReviews";
import { RestockNotifyModal } from "./RestockNotifyModal";

const MAX_QTY = 20;

interface ProductQuickViewModalProps {
  product: Product;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Two-column catalog quick-view modal allowing shoppers to inspect imagery,
 * ratings, availability, dispatch terms, adjust quantity, compare/save, or add
 * directly to their bag without leaving the catalog page.
 */
export function ProductQuickViewModal({
  product,
  open,
  onOpenChange,
}: ProductQuickViewModalProps) {
  const { tenantId, tenant } = useTenant();
  const { items, addItem } = useCart();
  const { isComparing, toggleItem: toggleCompare } = useCompare();
  const [qty, setQty] = useState(1);
  const [imgFailed, setImgFailed] = useState(false);
  const [restockOpen, setRestockOpen] = useState(false);

  const comparing = isComparing(product.id);
  const inBagQty = items.find((item) => item.productId === product.id)?.quantity ?? 0;

  useEffect(() => {
    if (open) {
      setQty(1);
      setImgFailed(false);
    }
  }, [open, product.id]);

  const { data: reviewsData } = useQuery({
    queryKey: ["reviews", tenantId, product.id],
    queryFn: () => fetchProductReviews(tenantId, product.id),
    enabled: open,
    staleTime: 30_000,
  });

  const category = CATEGORIES.find((c) => c.id === product.categoryId);
  const reviewSummary = reviewsData?.summary;

  const handleAddToBag = () => {
    addItem(product.id, qty);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        side="center"
        data-testid="quick-view-modal"
        overlayClassName="bg-overlay/60 backdrop-blur-md"
        className="scrollbar-refined max-h-[92vh] w-[calc(100%-1.5rem)] max-w-4xl overflow-y-auto rounded-2xl border border-line-strong bg-surface p-0 shadow-[0_28px_80px_rgba(14,24,40,0.32)]"
      >
        <div className="grid md:grid-cols-[1.02fr_0.98fr] md:items-stretch">
          {/* Left: Full-bleed photography with resilient CSS fallback */}
          <div className="relative overflow-hidden bg-cream md:min-h-[480px]">
            {imgFailed ? (
              <div className="flex aspect-[16/10] h-full w-full flex-col items-center justify-center gap-2.5 bg-gradient-to-br from-cream via-surface to-cream-gold p-6 text-center md:aspect-auto md:p-8">
                <Package className="h-8 w-8 text-navy/65" strokeWidth={1.6} aria-hidden="true" />
                <span className="max-w-xs font-serif text-lg text-ink">{product.name}</span>
              </div>
            ) : (
              <img
                src={resolveProductImageUrl(product)}
                alt={product.name}
                width={720}
                height={720}
                decoding="async"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="aspect-[16/10] h-full w-full object-cover md:aspect-auto"
              />
            )}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#0b1322]/28 via-[#0b1322]/8 to-transparent"
            />
          </div>

          {/* Right: Editorial purchase & inspection panel */}
          <div className="flex flex-col justify-between p-5 sm:p-8 lg:p-9">
            <div>
              <p className="pr-10 font-sans text-[11px] font-semibold uppercase tracking-[0.12em] text-gold-text">
                {category?.name ?? product.categoryId} · {product.subcategory} · {product.tag}
              </p>

              <DialogTitle className="mt-2.5 pr-8 font-serif text-[clamp(1.6rem,2.8vw,2.15rem)] font-medium leading-[1.12] tracking-[-0.02em] text-ink">
                {product.name}
              </DialogTitle>

              {reviewSummary && reviewSummary.totalCount > 0 && (
                <Link
                  to={`/product/${product.id}#reviews`}
                  onClick={() => onOpenChange(false)}
                  className="mt-2.5 inline-flex w-fit items-center gap-2 text-xs text-secondary transition-colors hover:text-navy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy"
                >
                  <StarRow rating={reviewSummary.averageRating} />
                  <span className="tabular font-semibold text-ink">
                    {reviewSummary.averageRating.toFixed(1)}
                  </span>
                  <span className="tabular underline decoration-line-strong underline-offset-4">
                    {reviewSummary.totalCount}{" "}
                    {reviewSummary.totalCount === 1 ? "review" : "reviews"}
                  </span>
                </Link>
              )}

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
                <span
                  className="tabular font-sans text-2xl font-semibold tracking-[-0.015em] text-ink"
                  data-testid="quick-view-price"
                >
                  {formatMoney(product.price, tenant.currencySymbol)}
                </span>

                {product.inStock ? (
                  <span className="inline-flex items-center gap-1.5 font-sans text-xs font-medium text-emerald-700">
                    <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} aria-hidden="true" />
                    In stock · Ready to dispatch
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 font-sans text-xs font-semibold text-danger">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
                    Currently out of stock
                  </span>
                )}
              </div>

              <DialogDescription className="mt-4 text-[14px] leading-[1.75] text-secondary">
                {product.description}
              </DialogDescription>

              <div className="mt-4 space-y-1.5 text-xs text-muted">
                <p className="tabular flex items-center gap-2">
                  <Truck className="h-3.5 w-3.5 shrink-0 text-navy" strokeWidth={1.7} aria-hidden="true" />
                  <span>
                    Dispatched from {tenant.hub.name} · {getActiveHubZones(tenant).length} special{" "}
                    {getActiveHubZones(tenant).length === 1 ? "zone" : "zones"} from{" "}
                    {formatMoney(getMinActiveZoneFee(tenant), tenant.currencySymbol)} · Cutoff{" "}
                    {tenant.hub.sameDayCutoff}
                  </span>
                </p>
                <p className="flex items-center gap-2">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-navy" strokeWidth={1.7} aria-hidden="true" />
                  <span>Curated authentic products · 7-day return protection</span>
                </p>
              </div>
            </div>

            <div className="mt-6 border-t border-line pt-5">
              {product.inStock && (
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-secondary">
                      Quantity
                    </span>
                    <div className="inline-flex items-center rounded-full border border-line-strong bg-cream/70 p-0.5">
                      <button
                        type="button"
                        onClick={() => setQty((q) => Math.max(1, q - 1))}
                        aria-label="Decrease quantity"
                        disabled={qty <= 1}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-full text-secondary transition-colors hover:bg-surface hover:text-ink focus-visible:outline-2 focus-visible:outline-navy disabled:opacity-40"
                      >
                        <Minus className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                      </button>
                      <span
                        className="tabular min-w-9 text-center text-sm font-semibold text-ink"
                        aria-live="polite"
                        data-testid="quick-view-qty"
                      >
                        {qty}
                      </span>
                      <button
                        type="button"
                        onClick={() => setQty((q) => Math.min(MAX_QTY, q + 1))}
                        aria-label="Increase quantity"
                        disabled={qty >= MAX_QTY}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-full text-secondary transition-colors hover:bg-surface hover:text-ink focus-visible:outline-2 focus-visible:outline-navy disabled:opacity-40"
                      >
                        <Plus className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {inBagQty > 0 && (
                    <span className="tabular text-xs font-medium text-muted">
                      {inBagQty} already in bag
                    </span>
                  )}
                </div>
              )}

              <div className="flex flex-col gap-3">
                {product.inStock ? (
                  <Button
                    type="button"
                    variant="gold"
                    size="lg"
                    onClick={handleAddToBag}
                    data-testid="quick-view-add-btn"
                    className="tabular h-11 w-full"
                  >
                    <Plus className="h-4 w-4" strokeWidth={2.2} aria-hidden="true" />
                    Add to bag · {formatMoney(product.price * qty, tenant.currencySymbol)}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="primary"
                    size="lg"
                    onClick={() => setRestockOpen(true)}
                    data-testid="quick-view-notify-btn"
                    className="h-11 w-full"
                  >
                    <Bell className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
                    Notify me when back in stock
                  </Button>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <WishlistButton
                      productId={product.id}
                      productName={product.name}
                      variant="button"
                      className="h-10 px-4 text-xs normal-case tracking-[0.02em]"
                    />

                    <Button
                      type="button"
                      variant={comparing ? "gold" : "secondary"}
                      size="md"
                      onClick={() => toggleCompare(product.id)}
                      aria-pressed={comparing}
                      data-testid="quick-view-compare-btn"
                      className={cn("h-10 px-4 text-xs font-semibold", comparing && "normal-case tracking-[0.02em]")}
                    >
                      <ArrowLeftRight className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
                      {comparing ? "Comparing" : "Compare"}
                    </Button>
                  </div>

                  <Link
                    to={`/product/${product.id}`}
                    onClick={() => onOpenChange(false)}
                    data-testid="quick-view-details-link"
                    className="inline-flex min-h-10 items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.08em] text-navy underline-offset-4 transition-colors hover:text-navy-dark hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy"
                  >
                    Full details
                    <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </div>
      </DialogContent>

      <RestockNotifyModal
        product={product}
        open={restockOpen}
        onOpenChange={setRestockOpen}
      />
    </Dialog>
  );
}
