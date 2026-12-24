import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeftRight, Eye, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CATEGORIES, type Product } from "@/lib/api/catalogMeta";
import { cn, formatMoney } from "@/lib/utils";
import { useTenant } from "@/features/tenant/TenantContext";
import { useCart } from "@/features/checkout/CartContext";
import { useCompare } from "@/features/compare/CompareContext";
import { WishlistButton } from "@/features/wishlist/WishlistButton";
import { ProductQuickViewModal } from "./ProductQuickViewModal";

/**
 * Editorial luxury product card aligned with the ZipGrip prototype:
 * Lead-with-imagery canvas, quiet single corner text label (no badge clusters),
 * hover-revealed Quick View bar (compact Eye icon on mobile), navy serif title,
 * tabular pricing, and marigold Add action with smooth image hover.
 */
export function ProductCard({ product }: { product: Product }) {
  const { tenant } = useTenant();
  const { addItem } = useCart();
  const { isComparing, toggleItem: toggleCompare } = useCompare();
  const [quickViewOpen, setQuickViewOpen] = useState(false);
  const comparing = isComparing(product.id);

  const categoryName = CATEGORIES.find((c) => c.id === product.categoryId)?.name ?? product.categoryId;

  return (
    <>
      <article className="group flex h-full flex-col bg-surface transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-0.5">
        <div className="relative aspect-[4/3] w-full overflow-hidden bg-cream">
          <Link
            to={`/product/${product.id}`}
            className="block h-full w-full focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-navy"
            aria-label={`View ${product.name}`}
          >
            <img
              src={product.imageUrl}
              alt={product.name}
              width={720}
              height={540}
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.04]"
            />
          </Link>

          <span className="pointer-events-none absolute left-3 top-3 max-w-[calc(100%-4.5rem)] truncate border border-[#d8c181]/65 bg-surface/94 px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-[0.1em] text-navy-deep shadow-[inset_0_1px_0_rgba(255,255,255,0.92),0_2px_8px_rgba(14,24,40,0.08)] backdrop-blur-xs">
            {product.tag}
          </span>

          <WishlistButton
            productId={product.id}
            productName={product.name}
            variant="icon"
            className="absolute right-2 top-2 sm:right-3 sm:top-3"
          />

          {/* Compact quick-view trigger on touch/mobile */}
          <button
            type="button"
            onClick={() => setQuickViewOpen(true)}
            aria-label={`Quick view ${product.name}`}
            data-testid={`quick-view-trigger-mobile-${product.id}`}
            className="absolute bottom-2 right-2 inline-flex h-9 w-9 items-center justify-center rounded-full bg-surface/92 text-navy-deep shadow-[0_4px_12px_rgba(19,33,54,0.12)] backdrop-blur-xs transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-navy sm:hidden"
          >
            <Eye className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
          </button>

          {/* Editorial slide-up Quick View bar on tablet & desktop hover/focus */}
          <button
            type="button"
            onClick={() => setQuickViewOpen(true)}
            aria-label={`Quick view ${product.name}`}
            data-testid={`quick-view-trigger-${product.id}`}
            className="hidden sm:flex sm:absolute sm:inset-x-3 sm:bottom-3 sm:h-10 sm:translate-y-2 sm:items-center sm:justify-center sm:gap-2 sm:bg-surface/95 sm:text-[11px] sm:font-semibold sm:uppercase sm:tracking-[0.12em] sm:text-navy-deep sm:opacity-0 sm:shadow-[0_6px_20px_rgba(19,33,54,0.14)] sm:backdrop-blur-xs sm:transition-all sm:duration-200 sm:ease-[cubic-bezier(0.22,1,0.36,1)] sm:hover:bg-cream sm:group-hover:translate-y-0 sm:group-hover:opacity-100 sm:group-focus-within:translate-y-0 sm:group-focus-within:opacity-100 sm:focus-visible:translate-y-0 sm:focus-visible:opacity-100 sm:focus-visible:outline-2 sm:focus-visible:outline-navy"
          >
            <Eye className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
            Quick view
          </button>
        </div>

        <div className="flex flex-1 flex-col pt-4 pb-1">
          <p className="text-[10.5px] font-bold uppercase tracking-[0.13em] text-gold-text">
            {categoryName}
          </p>
          <h3 className="mt-1.5 font-sans text-[17px] font-semibold leading-[1.3] tracking-[-0.015em] text-navy-deep sm:text-[18px]">
            <Link to={`/product/${product.id}`} className="transition-colors hover:text-navy hover:underline">
              {product.name}
            </Link>
          </h3>
          <p className="mt-1.5 line-clamp-2 text-[13.5px] leading-[1.6] text-secondary">
            {product.description}
          </p>

          <div className="mt-auto flex items-center justify-between gap-2 pt-4">
            <span className="tabular text-[16px] font-bold tracking-[-0.01em] text-ink sm:text-[17px]">
              {formatMoney(product.price, tenant.currencySymbol)}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => toggleCompare(product.id)}
                aria-pressed={comparing}
                aria-label={comparing ? `Remove ${product.name} from comparison` : `Compare ${product.name}`}
                title={comparing ? "Remove from comparison" : "Compare product"}
                data-testid={`compare-toggle-${product.id}`}
                className={cn(
                  "inline-flex h-10 w-10 items-center justify-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-navy sm:h-9 sm:w-9",
                  comparing
                    ? "border-navy bg-navy text-surface"
                    : "border-line-strong bg-surface text-secondary hover:border-navy/40 hover:bg-cream hover:text-navy"
                )}
              >
                <ArrowLeftRight className="h-3.5 w-3.5" strokeWidth={1.85} aria-hidden="true" />
              </button>
              <Button
                type="button"
                variant="gold"
                size="sm"
                className="h-10 px-4 text-[11px] font-bold uppercase tracking-[0.09em] sm:h-9"
                onClick={() => addItem(product.id, 1)}
                aria-label={`Add ${product.name} to bag`}
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                Add
              </Button>
            </div>
          </div>
        </div>
      </article>

      {quickViewOpen && (
        <ProductQuickViewModal
          product={product}
          open={quickViewOpen}
          onOpenChange={setQuickViewOpen}
        />
      )}
    </>
  );
}
