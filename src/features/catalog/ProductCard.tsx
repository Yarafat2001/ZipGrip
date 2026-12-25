import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeftRight, Bell, Eye, Package, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CATEGORIES, type Product } from "@/lib/api/catalogMeta";
import { resolveProductImageUrl } from "@/lib/mediaAssets";
import { cn, formatMoney } from "@/lib/utils";
import { useTenant } from "@/features/tenant/TenantContext";
import { useCart } from "@/features/checkout/CartContext";
import { useCompare } from "@/features/compare/CompareContext";
import { WishlistButton } from "@/features/wishlist/WishlistButton";
import { ProductQuickViewModal } from "./ProductQuickViewModal";
import { RestockNotifyModal } from "./RestockNotifyModal";

/**
 * Responsive Dhaka Morning Parcel product card:
 * - Strict 4:3 object-cover image with resilient styled CSS fallback on load failure
 * - Zero pill-badge clutter: quiet unboxed category · tag metadata line
 * - Equal-height flex layout aligning Price, Compare toggle, and tactile + ADD pill
 * - Tabular numerals on all prices
 */
export function ProductCard({
  product,
  eager = false,
}: {
  product: Product;
  eager?: boolean;
}) {
  const { tenant } = useTenant();
  const { addItem } = useCart();
  const { isComparing, toggleItem: toggleCompare } = useCompare();
  const [quickViewOpen, setQuickViewOpen] = useState(false);
  const [restockOpen, setRestockOpen] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const comparing = isComparing(product.id);

  const categoryName = CATEGORIES.find((c) => c.id === product.categoryId)?.name ?? product.categoryId;
  const resolvedImageUrl = resolveProductImageUrl(product);

  return (
    <>
      <article
        data-testid={`product-card-${product.slug}`}
        className="product-card-hover group flex h-full min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-surface p-2.5 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-1 hover:border-line-strong sm:p-3"
      >
        <div className="relative aspect-[4/3] w-full overflow-hidden rounded-lg bg-cream dark:ring-1 dark:ring-inset dark:ring-white/10">
          <Link
            to={`/product/${product.id}`}
            className="block h-full w-full focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-navy"
            aria-label={`View ${product.name}`}
          >
            {imgFailed ? (
              <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-cream via-surface to-cream-gold p-4 text-center">
                <Package className="h-6 w-6 text-navy/60" strokeWidth={1.6} aria-hidden="true" />
                <span className="line-clamp-2 font-serif text-sm text-navy-deep">{product.name}</span>
              </div>
            ) : (
              <img
                src={resolvedImageUrl}
                alt={product.name}
                width={720}
                height={540}
                loading={eager ? "eager" : "lazy"}
                decoding="async"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="h-full w-full object-cover transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform group-hover:scale-[1.06]"
              />
            )}
          </Link>

          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#0b1322]/25 via-[#0b1322]/8 to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100"
          />

          {!product.inStock && (
            <span className="pointer-events-none absolute left-2.5 top-2.5 rounded-md bg-surface/94 px-2 py-0.5 font-sans text-[10px] font-semibold uppercase tracking-[0.06em] text-danger backdrop-blur-xs">
              Out of stock
            </span>
          )}

          <div className="absolute right-1.5 top-1.5 z-10 flex flex-col gap-1.5 sm:right-2.5 sm:top-2.5">
            <WishlistButton
              productId={product.id}
              productName={product.name}
              variant="icon"
              className="!h-9 !w-9 transition-all duration-200 sm:group-hover:-translate-y-0.5"
            />
          </div>

          <button
            type="button"
            onClick={() => setQuickViewOpen(true)}
            aria-label={`Quick view ${product.name}`}
            data-testid={`quick-view-trigger-mobile-${product.id}`}
            className="absolute bottom-1.5 right-1.5 z-10 inline-flex h-8 w-8 items-center justify-center rounded-full border border-line-strong/80 bg-surface/92 text-navy-deep shadow-[0_4px_14px_rgba(14,24,40,0.14)] backdrop-blur-md transition-all duration-200 hover:border-[#d4ab00] hover:bg-[#f0c400] hover:text-[#0e172a] focus-visible:outline-2 focus-visible:outline-navy sm:hidden"
          >
            <Eye className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setQuickViewOpen(true)}
            aria-label={`Quick view ${product.name}`}
            data-testid={`quick-view-trigger-${product.id}`}
            className="hidden sm:flex sm:absolute sm:inset-x-2.5 sm:bottom-2.5 sm:z-10 sm:h-9 sm:translate-y-2 sm:items-center sm:justify-center sm:gap-1.5 sm:rounded-full sm:border sm:border-line-strong/80 sm:bg-surface/95 sm:font-sans sm:text-xs sm:font-semibold sm:tracking-[0.04em] sm:text-navy-deep sm:opacity-0 sm:shadow-[0_8px_22px_rgba(14,24,40,0.16)] sm:backdrop-blur-md sm:transition-all sm:duration-200 sm:ease-[cubic-bezier(0.22,1,0.36,1)] sm:hover:border-[#d4ab00] sm:hover:bg-[#f0c400] sm:hover:text-[#0e172a] sm:group-hover:translate-y-0 sm:group-hover:opacity-100 sm:group-focus-within:translate-y-0 sm:group-focus-within:opacity-100 sm:focus-visible:translate-y-0 sm:focus-visible:opacity-100 sm:focus-visible:outline-2 sm:focus-visible:outline-navy"
          >
            <Eye className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
            Quick view
          </button>
        </div>

        <div className="flex min-w-0 flex-1 flex-col pt-3 pb-0.5 sm:pt-3.5">
          <p className="flex items-center gap-1.5 truncate font-sans text-xs font-medium text-muted">
            <span className="truncate text-navy/85">{categoryName}</span>
            <span aria-hidden="true">·</span>
            <span className="truncate">{product.tag}</span>
          </p>

          <h3 className="mt-1.5 line-clamp-2 min-h-[2.6em] font-serif text-[16px] font-medium leading-[1.3] tracking-[-0.012em] text-ink sm:text-[19px]">
            <Link to={`/product/${product.id}`} className="transition-colors hover:text-navy hover:underline">
              {product.name}
            </Link>
          </h3>

          <p className="mt-1 line-clamp-2 min-h-[2.95em] font-sans text-[13px] leading-[1.55] text-secondary sm:text-sm sm:leading-[1.55]">
            {product.description}
          </p>

          <div className="mt-auto flex flex-wrap items-center justify-between gap-x-1.5 gap-y-2 border-t border-line/70 pt-3 sm:flex-nowrap sm:gap-2">
            <span className="tabular order-1 font-sans text-[15px] font-semibold tracking-[-0.01em] text-ink sm:text-[16px]">
              {formatMoney(product.price, tenant.currencySymbol)}
            </span>

            <button
              type="button"
              onClick={() => toggleCompare(product.id)}
              aria-pressed={comparing}
              aria-label={comparing ? `Remove ${product.name} from comparison` : `Compare ${product.name}`}
              title={comparing ? "Remove from comparison" : "Compare product"}
              data-testid={`compare-toggle-${product.id}`}
              className={cn(
                "order-2 ml-auto inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-[0.5px] active:translate-y-0 active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-navy sm:h-9 sm:w-9",
                comparing
                  ? "btn-gold-luminous text-[#0e172a]"
                  : "btn-ivory-luminous text-secondary hover:text-navy"
              )}
            >
              <ArrowLeftRight className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
            </button>

            {product.inStock ? (
              <Button
                type="button"
                variant="gold"
                size="sm"
                className="order-3 h-9 w-full shrink-0 px-3.5 font-sans text-xs tracking-[0.05em] sm:w-auto"
                onClick={() => addItem(product.id, 1)}
                aria-label={`Add ${product.name} to bag`}
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={2.2} aria-hidden="true" />
                Add
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid={`notify-restock-card-${product.id}`}
                className="order-3 h-9 w-full shrink-0 px-3 font-sans text-xs font-semibold sm:w-auto sm:px-3.5"
                onClick={() => setRestockOpen(true)}
                aria-label={`Notify me when ${product.name} is back in stock`}
              >
                <Bell className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                Notify me
              </Button>
            )}
          </div>
        </div>
      </article>

      <ProductQuickViewModal
        product={product}
        open={quickViewOpen}
        onOpenChange={setQuickViewOpen}
      />

      {restockOpen && (
        <RestockNotifyModal
          product={product}
          open={restockOpen}
          onOpenChange={setRestockOpen}
        />
      )}
    </>
  );
}
