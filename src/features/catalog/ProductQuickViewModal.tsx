import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Minus, Plus } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { CATEGORIES, type Product } from "@/lib/api/catalogMeta";
import { fetchProductReviews } from "@/lib/api/reviews";
import { formatMoney } from "@/lib/utils";
import { useTenant } from "@/features/tenant/TenantContext";
import { useCart } from "@/features/checkout/CartContext";
import { WishlistButton } from "@/features/wishlist/WishlistButton";
import { StarRow } from "./ProductReviews";

const MAX_QTY = 20;

interface ProductQuickViewModalProps {
  product: Product;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Editorial two-column luxury quick-view modal allowing shoppers to inspect
 * imagery, ratings, description, adjust quantity, save to wishlist, or add
 * directly to their bag without leaving the catalog grid.
 */
export function ProductQuickViewModal({
  product,
  open,
  onOpenChange,
}: ProductQuickViewModalProps) {
  const { tenantId, tenant } = useTenant();
  const { addItem, setDrawerOpen } = useCart();
  const [qty, setQty] = useState(1);

  useEffect(() => {
    if (open) setQty(1);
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
    setDrawerOpen(true);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        side="center"
        data-testid="quick-view-modal"
        className="max-h-[90vh] w-[calc(100%-1.5rem)] max-w-4xl overflow-y-auto rounded-none border border-line bg-paper p-0 shadow-[0_28px_80px_rgba(19,33,54,0.28)]"
      >
        <div className="grid md:grid-cols-[1.04fr_0.96fr]">
          {/* Left: Edge-to-edge photography */}
          <div className="relative bg-cream md:min-h-[480px]">
            <img
              src={product.imageUrl}
              alt={product.name}
              width={720}
              height={720}
              decoding="async"
              className="aspect-[4/3] h-full w-full object-cover md:aspect-auto"
            />
            <span className="pointer-events-none absolute left-4 top-4 bg-surface/92 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-navy-deep backdrop-blur-xs">
              {product.tag}
            </span>
          </div>

          {/* Right: Unboxed luxury purchase module */}
          <div className="flex flex-col justify-center p-6 sm:p-8 lg:p-10">
            <p className="kicker-editorial pr-8 text-gold-text">
              {category?.name ?? product.categoryId} · {product.subcategory}
            </p>

            <DialogTitle className="mt-2.5 pr-8 font-sans text-[clamp(1.65rem,3vw,2.15rem)] font-semibold leading-[1.12] tracking-[-0.015em] text-navy">
              {product.name}
            </DialogTitle>

            {reviewSummary && reviewSummary.totalCount > 0 && (
              <Link
                to={`/product/${product.id}#reviews`}
                onClick={() => onOpenChange(false)}
                className="mt-2.5 inline-flex w-fit items-center gap-2 text-xs text-secondary transition-colors hover:text-navy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy"
              >
                <StarRow rating={reviewSummary.averageRating} />
                <span className="tabular font-semibold text-navy">
                  {reviewSummary.averageRating.toFixed(1)}
                </span>
                <span className="tabular underline underline-offset-4">
                  {reviewSummary.totalCount}{" "}
                  {reviewSummary.totalCount === 1 ? "review" : "reviews"}
                </span>
              </Link>
            )}

            <div className="mt-4 flex flex-wrap items-baseline gap-3">
              <span
                className="tabular text-2xl font-semibold text-navy"
                data-testid="quick-view-price"
              >
                {formatMoney(product.price, tenant.currencySymbol)}
              </span>
              <span className="text-xs text-muted">
                {product.inStock ? "In stock" : "Currently unavailable"}
              </span>
            </div>

            <DialogDescription className="mt-4 text-[14px] leading-[1.8] text-secondary">
              {product.description}
            </DialogDescription>

            <div className="mt-6 flex items-center gap-4">
              <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-navy">
                Quantity
              </span>
              <div className="inline-flex items-center rounded-full border border-line-strong bg-surface">
                <button
                  type="button"
                  onClick={() => setQty((q) => Math.max(1, q - 1))}
                  aria-label="Decrease quantity"
                  disabled={qty <= 1}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-l-full text-secondary hover:text-navy focus-visible:outline-2 focus-visible:outline-navy disabled:opacity-40"
                >
                  <Minus className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                </button>
                <span
                  className="tabular min-w-8 text-center text-sm font-semibold text-navy"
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
                  className="inline-flex h-10 w-10 items-center justify-center rounded-r-full text-secondary hover:text-navy focus-visible:outline-2 focus-visible:outline-navy disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="mt-6 flex flex-col gap-3">
              <Button
                type="button"
                variant="gold"
                size="lg"
                disabled={!product.inStock}
                onClick={handleAddToBag}
                data-testid="quick-view-add-btn"
                className="tabular w-full"
              >
                Add to bag · {formatMoney(product.price * qty, tenant.currencySymbol)}
              </Button>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <WishlistButton
                  productId={product.id}
                  productName={product.name}
                  variant="button"
                  className="flex-1 sm:flex-initial"
                />
                <Link
                  to={`/product/${product.id}`}
                  onClick={() => onOpenChange(false)}
                  data-testid="quick-view-details-link"
                  className="inline-flex min-h-10 items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.08em] text-navy underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy"
                >
                  Full details
                  <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                </Link>
              </div>
            </div>

            <p className="tabular mt-5 border-t border-line pt-4 text-xs leading-relaxed text-muted">
              Fulfilled by {tenant.name}. Standard delivery from{" "}
              {formatMoney(tenant.deliveryFees.insideMetro, tenant.currencySymbol)}.
            </p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
