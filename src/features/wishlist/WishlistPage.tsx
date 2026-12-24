import { Link } from "react-router-dom";
import { ArrowLeft, Heart, ShoppingBag, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ProductCard } from "@/features/catalog/ProductCard";
import { ProductGridSkeleton } from "@/features/catalog/ProductGridSkeleton";
import { formatMoney } from "@/lib/utils";
import { useTenant } from "@/features/tenant/TenantContext";
import { useWishlist } from "./WishlistContext";

export function WishlistPage() {
  const { items, totalCount, totalValue, isHydrating, clearWishlist, moveToBag, moveAllToBag } =
    useWishlist();
  const { tenant } = useTenant();
  const inStockCount = items.filter((p) => p.inStock !== false).length;

  return (
    <div className="mx-auto max-w-[1280px] px-4 py-8 sm:px-6 sm:py-12">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Link
          to="/shop"
          className="inline-flex min-h-10 items-center gap-2 rounded-full border border-line-strong bg-surface px-4 py-2 font-sans text-xs font-semibold text-secondary transition-colors hover:bg-cream hover:text-navy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy"
        >
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
          Back to collection
        </Link>
      </div>

      <header className="mt-6 flex flex-col justify-between gap-5 border-b border-line pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="font-sans text-[11.5px] font-bold uppercase tracking-[0.14em] text-gold-text">
            {tenant.name} · {tenant.regionLabel}
          </p>
          <h1 className="mt-1.5 font-sans text-3xl font-bold tracking-[-0.025em] text-navy-deep sm:text-4xl">
            Saved wishlist{" "}
            <span className="tabular text-2xl font-medium text-muted sm:text-3xl">
              ({totalCount})
            </span>
          </h1>
          <p className="mt-2 max-w-xl font-sans text-sm leading-relaxed text-secondary">
            Keep favorite finds side by side and move them straight to your bag whenever you are ready.
          </p>
        </div>

        {items.length > 0 && (
          <div className="flex flex-wrap items-center gap-3">
            <div className="mr-1 rounded-xl border border-line bg-cream/70 px-4 py-2 text-left sm:text-right">
              <p className="font-sans text-[11px] font-medium text-muted">Saved total</p>
              <p className="tabular font-sans text-[17px] font-bold tracking-[-0.02em] text-navy-deep">
                {formatMoney(totalValue, tenant.currencySymbol)}
              </p>
            </div>
            <Button
              type="button"
              variant="primary"
              disabled={inStockCount === 0}
              onClick={moveAllToBag}
            >
              <ShoppingBag className="h-4 w-4" strokeWidth={1.7} aria-hidden="true" />
              {inStockCount === 0 ? "Sold out" : "Move all to bag"}
            </Button>
            <Button type="button" variant="outline" onClick={clearWishlist}>
              <Trash2 className="h-4 w-4" strokeWidth={1.7} aria-hidden="true" />
              Clear all
            </Button>
          </div>
        )}
      </header>

      {isHydrating && items.length === 0 ? (
        <div className="mt-8">
          <ProductGridSkeleton count={4} />
        </div>
      ) : items.length === 0 ? (
        <div className="mx-auto my-16 flex max-w-md flex-col items-center rounded-2xl border border-line bg-surface px-6 py-14 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-line bg-cream text-navy">
            <Heart className="h-6 w-6" strokeWidth={1.6} aria-hidden="true" />
          </span>
          <h2 className="mt-5 font-sans text-xl font-semibold tracking-[-0.02em] text-navy-deep">
            Your wishlist is empty
          </h2>
          <p className="mt-2 font-sans text-sm text-secondary">
            Save pantry favorites, skincare essentials, or gift ideas to revisit them anytime.
          </p>
          <Button asChild variant="primary" className="mt-6">
            <Link to="/shop">Explore collection</Link>
          </Button>
        </div>
      ) : (
        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {items.map((product) => {
            const available = product.inStock !== false;
            return (
              <div
                key={product.id}
                className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-3"
              >
                <div className="flex-1">
                  <ProductCard product={product} />
                </div>
                <Button
                  type="button"
                  variant={available ? "gold" : "outline"}
                  size="sm"
                  disabled={!available}
                  className="w-full"
                  onClick={() => moveToBag(product.id)}
                >
                  <ShoppingBag className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
                  {available ? "Move to bag" : "Sold out"}
                </Button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
