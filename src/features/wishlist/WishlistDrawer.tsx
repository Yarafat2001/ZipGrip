import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Heart, ShoppingBag, Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { CATEGORIES } from "@/lib/api/catalogMeta";
import { cn, formatMoney } from "@/lib/utils";
import { resolveProductImageUrl } from "@/lib/mediaAssets";
import { useTenant } from "@/features/tenant/TenantContext";
import { useWishlist } from "./WishlistContext";

const QUICK_WORLDS = ["gourmet", "beauty", "gifting"] as const;

export function WishlistDrawer() {
  const {
    items,
    totalCount,
    totalValue,
    drawerOpen,
    setDrawerOpen,
    removeItem,
    clearWishlist,
    moveToBag,
    moveAllToBag,
    isHydrating,
  } = useWishlist();
  const { tenant } = useTenant();
  const navigate = useNavigate();
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    if (!drawerOpen || items.length === 0) {
      setConfirmClear(false);
    }
  }, [drawerOpen, items.length]);

  const inStockCount = items.filter((p) => p.inStock !== false).length;
  const itemLabel = totalCount === 1 ? "item" : "items";

  return (
    <Dialog open={drawerOpen} onOpenChange={setDrawerOpen}>
      <DialogContent
        side="right"
        className="flex max-w-[440px] flex-col bg-paper p-0 shadow-[0_24px_80px_rgba(14,24,40,0.22)]"
        data-testid="wishlist-drawer"
      >
        {/* Header */}
        <div className="border-b border-line bg-cream/75 px-5 py-4 pr-14 sm:px-6 sm:py-5">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line-strong bg-surface text-navy shadow-[0_2px_6px_rgba(14,24,40,0.05)]">
              <Heart
                className={cn("h-[18px] w-[18px]", totalCount > 0 && "fill-navy")}
                strokeWidth={1.8}
                aria-hidden="true"
              />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2">
                <DialogTitle className="font-sans text-[18px] font-bold leading-tight tracking-[-0.02em] text-navy-deep">
                  Saved wishlist
                </DialogTitle>
                <span className="tabular font-sans text-[12.5px] font-medium text-muted">
                  {totalCount} {itemLabel}
                </span>
              </div>
              <DialogDescription className="mt-0.5 truncate font-sans text-[12.5px] text-secondary">
                {tenant.name} · {tenant.regionLabel}
              </DialogDescription>
            </div>
          </div>

          {items.length > 0 && (
            <div className="mt-3.5 flex items-center justify-between gap-3 border-t border-line/80 pt-3">
              <p className="tabular truncate font-sans text-[12px] text-secondary">
                <span className="font-semibold text-navy-deep">{inStockCount}</span> of{" "}
                <span className="font-semibold text-navy-deep">{totalCount}</span> ready to add to bag
              </p>

              {confirmClear ? (
                <div className="flex shrink-0 items-center gap-2 font-sans text-[11.5px]">
                  <button
                    type="button"
                    onClick={() => {
                      clearWishlist();
                      setConfirmClear(false);
                    }}
                    className="font-semibold text-danger hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger"
                  >
                    Confirm
                  </button>
                  <span className="text-line-strong" aria-hidden="true">
                    ·
                  </span>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="font-medium text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="shrink-0 font-sans text-[11.5px] font-medium text-muted transition-colors hover:text-danger focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy"
                >
                  Clear all
                </button>
              )}
            </div>
          )}
        </div>

        {/* Body */}
        <div className="scrollbar-refined flex-1 overflow-y-auto px-5 py-4 sm:px-6">
          {isHydrating && items.length === 0 ? (
            <div className="space-y-3" role="status" aria-live="polite" aria-label="Loading your wishlist">
              {[0, 1].map((idx) => (
                <div
                  key={idx}
                  className="flex animate-pulse gap-3.5 rounded-xl border border-line bg-surface p-3.5"
                >
                  <div className="h-[84px] w-[84px] shrink-0 rounded-lg bg-cream" />
                  <div className="flex flex-1 flex-col justify-between py-0.5">
                    <div>
                      <div className="h-2.5 w-20 rounded bg-cream" />
                      <div className="mt-2 h-4 w-3/4 rounded bg-cream" />
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="h-4 w-14 rounded bg-cream" />
                      <div className="h-9 w-28 rounded-full bg-cream" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center px-2 py-12 text-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-line bg-cream text-navy">
                <Heart className="h-6 w-6" strokeWidth={1.6} aria-hidden="true" />
              </span>
              <p className="mt-5 font-sans text-[18px] font-semibold tracking-[-0.02em] text-navy-deep">
                Nothing saved yet
              </p>
              <p className="mt-1.5 max-w-[260px] font-sans text-[13.5px] leading-relaxed text-secondary">
                Tap the heart on any pantry staple, skincare find, or gift to keep it ready for later.
              </p>
              <Button
                variant="primary"
                className="mt-6"
                onClick={() => {
                  setDrawerOpen(false);
                  navigate("/shop");
                }}
              >
                Explore collection
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
              </Button>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-x-3 gap-y-2 border-t border-line pt-5">
                {QUICK_WORLDS.map((id, index) => {
                  const cat = CATEGORIES.find((c) => c.id === id);
                  if (!cat) return null;
                  return (
                    <span key={id} className="inline-flex items-center gap-3">
                      {index > 0 && (
                        <span className="text-line-strong" aria-hidden="true">
                          ·
                        </span>
                      )}
                      <Link
                        to={`/shop/${cat.id}`}
                        onClick={() => setDrawerOpen(false)}
                        className="font-sans text-[12.5px] font-medium text-navy transition-colors hover:text-gold-text hover:underline"
                      >
                        {cat.shortName}
                      </Link>
                    </span>
                  );
                })}
              </div>
            </div>
          ) : (
            <ul className="space-y-3" aria-label="Saved wishlist items">
              {items.map((product) => {
                const categoryName =
                  CATEGORIES.find((c) => c.id === product.categoryId)?.name ?? product.categoryId;
                const available = product.inStock !== false;
                return (
                  <li
                    key={product.id}
                    className="group flex gap-3.5 rounded-xl border border-line bg-surface p-3.5 transition-colors hover:border-line-strong"
                  >
                    <Link
                      to={`/product/${product.id}`}
                      onClick={() => setDrawerOpen(false)}
                      className="relative h-[84px] w-[84px] shrink-0 overflow-hidden rounded-lg border border-line bg-cream focus-visible:outline-2 focus-visible:outline-navy"
                    >
                      <img
                        src={resolveProductImageUrl(product)}
                        alt={product.name}
                        width={84}
                        height={84}
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className={cn(
                          "h-full w-full object-cover transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-105",
                          !available && "opacity-70 grayscale-[25%]"
                        )}
                      />
                    </Link>

                    <div className="flex min-w-0 flex-1 flex-col">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate font-sans text-[11px] font-medium text-muted">
                            {categoryName}
                            <span className="mx-1.5 text-line-strong" aria-hidden="true">
                              ·
                            </span>
                            <span className={available ? "text-emerald-700" : "text-danger"}>
                              {available ? "In stock" : "Sold out"}
                            </span>
                          </p>
                          <Link
                            to={`/product/${product.id}`}
                            onClick={() => setDrawerOpen(false)}
                            className="mt-0.5 line-clamp-2 font-sans text-[14.5px] font-semibold leading-snug tracking-[-0.012em] text-navy-deep transition-colors hover:text-navy hover:underline"
                          >
                            {product.name}
                          </Link>
                        </div>

                        <button
                          type="button"
                          onClick={() => removeItem(product.id)}
                          aria-label={`Remove ${product.name} from wishlist`}
                          className="-mr-1 -mt-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-danger-bg hover:text-danger focus-visible:outline-2 focus-visible:outline-navy"
                        >
                          <Trash2 className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
                        </button>
                      </div>

                      <div className="mt-auto flex items-center justify-between gap-2 pt-3">
                        <span className="tabular font-sans text-[15px] font-bold tracking-[-0.015em] text-navy-deep">
                          {formatMoney(product.price, tenant.currencySymbol)}
                        </span>
                        <Button
                          type="button"
                          variant={available ? "gold" : "outline"}
                          size="sm"
                          disabled={!available}
                          className="h-9 px-3.5 font-sans text-[11.5px] font-semibold tracking-[0.02em]"
                          onClick={() => moveToBag(product.id)}
                          aria-label={
                            available ? `Move ${product.name} to bag` : `${product.name} is sold out`
                          }
                        >
                          <ShoppingBag className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
                          {available ? "Move to bag" : "Sold out"}
                        </Button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Summary footer */}
        {items.length > 0 && (
          <div className="border-t border-line bg-cream/85 px-5 py-4 sm:px-6 sm:py-5">
            <div className="flex items-baseline justify-between font-sans">
              <span className="text-[13.5px] font-medium text-secondary">
                Saved total <span className="tabular text-muted">({totalCount} {itemLabel})</span>
              </span>
              <strong className="tabular text-[18px] font-bold tracking-[-0.02em] text-navy-deep">
                {formatMoney(totalValue, tenant.currencySymbol)}
              </strong>
            </div>

            <Button
              variant="primary"
              size="lg"
              disabled={inStockCount === 0}
              className="mt-4 w-full font-sans text-[12.5px] font-semibold tracking-[0.06em]"
              onClick={moveAllToBag}
              data-testid="wishlist-move-all-btn"
            >
              <ShoppingBag className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
              {inStockCount === 0
                ? "All saved items sold out"
                : inStockCount === totalCount
                  ? totalCount === 1
                    ? "Move item to bag"
                    : `Move all ${totalCount} to bag`
                  : `Move ${inStockCount} in-stock to bag`}
            </Button>

            <div className="mt-3 flex items-center justify-between gap-3 font-sans text-[12px]">
              <Link
                to="/wishlist"
                onClick={() => setDrawerOpen(false)}
                className="inline-flex min-h-8 items-center gap-1.5 font-semibold text-navy transition-colors hover:text-gold-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy"
              >
                View full wishlist
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
              </Link>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="inline-flex min-h-8 items-center font-medium text-muted transition-colors hover:text-navy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy"
              >
                Keep browsing
              </button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
