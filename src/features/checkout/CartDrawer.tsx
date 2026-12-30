import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Heart,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Truck,
} from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { CATEGORIES, getActiveHubZones, getMinActiveZoneFee } from "@/lib/api/catalogMeta";
import { formatMoney } from "@/lib/utils";
import { resolveProductImageUrl } from "@/lib/mediaAssets";
import { useTenant } from "@/features/tenant/TenantContext";
import { useWishlist } from "@/features/wishlist/WishlistContext";
import { useCart } from "./CartContext";
import { PromoCodePanel } from "./PromoCodePanel";

const QUICK_WORLDS = ["gourmet", "beauty", "gifting"] as const;

export function CartDrawer() {
  const {
    items,
    subtotal,
    totalCount,
    drawerOpen,
    setDrawerOpen,
    updateQuantity,
    removeItem,
    clearCart,
    showToast,
    isHydrating,
    appliedCoupon,
  } = useCart();
  const { addItem: saveToWishlist, isSaved } = useWishlist();
  const { tenant } = useTenant();
  const navigate = useNavigate();
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    if (!drawerOpen || items.length === 0) {
      setConfirmClear(false);
    }
  }, [drawerOpen, items.length]);

  const handleCheckout = () => {
    setDrawerOpen(false);
    navigate("/checkout");
  };

  const handleSaveForLater = (productId: number) => {
    if (!isSaved(productId)) {
      saveToWishlist(productId);
    }
    removeItem(productId);
    showToast("Saved for later in your wishlist");
  };

  const discountAmount = appliedCoupon?.discountAmount ?? 0;
  const deliveryFee = getMinActiveZoneFee(tenant);
  const activeZoneCount = getActiveHubZones(tenant).length;
  const estimatedTotal = Math.max(0, subtotal + deliveryFee - discountAmount);
  const itemLabel = totalCount === 1 ? "item" : "items";

  return (
    <Dialog open={drawerOpen} onOpenChange={setDrawerOpen}>
      <DialogContent
        side="right"
        overlayClassName="bg-overlay/58 backdrop-blur-md"
        className="flex max-w-[440px] flex-col bg-paper/96 p-0 shadow-[-18px_0_72px_rgba(8,14,28,0.28)] backdrop-blur-xl"
        data-testid="cart-drawer"
      >
        {/* Header */}
        <div className="border-b border-line bg-cream/75 px-5 py-4 pr-14 sm:px-6 sm:py-5">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line-strong bg-surface text-navy shadow-[0_2px_6px_rgba(14,24,40,0.05)]">
              <ShoppingBag className="h-[18px] w-[18px]" strokeWidth={1.8} aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2">
                <DialogTitle className="font-sans text-[18px] font-bold leading-tight tracking-[-0.02em] text-navy-deep">
                  Your bag
                </DialogTitle>
                <span className="tabular font-sans text-[12.5px] font-medium text-muted">
                  {totalCount} {itemLabel}
                </span>
              </div>
              <DialogDescription className="mt-0.5 truncate font-sans text-[12.5px] text-secondary">
                {tenant.name} · {tenant.hub.name}
              </DialogDescription>
            </div>
          </div>

          {items.length > 0 && (
            <div className="mt-3.5 flex items-center justify-between gap-3 border-t border-line/80 pt-3">
              <div className="flex min-w-0 items-center gap-1.5 font-sans text-[12px] text-secondary">
                <Truck className="h-3.5 w-3.5 shrink-0 text-gold-text" strokeWidth={1.8} aria-hidden="true" />
                <span className="truncate">
                  {tenant.hub.name} · {activeZoneCount} {activeZoneCount === 1 ? "zone" : "zones"} from{" "}
                  <span className="tabular font-semibold text-navy-deep">
                    {formatMoney(deliveryFee, tenant.currencySymbol)}
                  </span>
                </span>
              </div>

              {confirmClear ? (
                <div className="flex shrink-0 items-center gap-2 font-sans text-[11.5px]">
                  <button
                    type="button"
                    onClick={() => {
                      clearCart();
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
                  Clear bag
                </button>
              )}
            </div>
          )}
        </div>

        {/* Body */}
        <div className="scrollbar-refined flex-1 overflow-y-auto px-5 py-4 sm:px-6">
          {isHydrating && items.length === 0 ? (
            <div className="space-y-3" role="status" aria-live="polite" aria-label="Loading your bag">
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
                      <div className="h-8 w-24 rounded-lg bg-cream" />
                      <div className="h-4 w-14 rounded bg-cream" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center px-2 py-12 text-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-line bg-cream text-navy">
                <ShoppingBag className="h-6 w-6" strokeWidth={1.6} aria-hidden="true" />
              </span>
              <p className="mt-5 font-sans text-[18px] font-semibold tracking-[-0.02em] text-navy-deep">
                Your bag is empty
              </p>
              <p className="mt-1.5 max-w-[260px] font-sans text-[13.5px] leading-relaxed text-secondary">
                Explore pantry staples, skincare rituals, and thoughtful gifts ready to dispatch.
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
            <ul className="space-y-3" aria-label="Items in your bag">
              {items.map(({ product, quantity }) => {
                const categoryName =
                  CATEGORIES.find((c) => c.id === product.categoryId)?.name ?? product.categoryId;
                const lineTotal = product.price * quantity;
                return (
                  <li
                    key={product.id}
                    className="group rounded-xl border border-line bg-surface p-3.5 transition-colors hover:border-line-strong"
                  >
                    <div className="flex gap-3.5">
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
                          className="h-full w-full object-cover transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-105"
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
                              <span className="tabular">
                                {formatMoney(product.price, tenant.currencySymbol)} ea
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
                            aria-label={`Remove ${product.name} from bag`}
                            className="-mr-1 -mt-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-danger-bg hover:text-danger focus-visible:outline-2 focus-visible:outline-navy"
                          >
                            <Trash2 className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
                          </button>
                        </div>

                        <div className="mt-auto flex items-center justify-between gap-2 pt-3">
                          <div className="inline-flex h-9 items-center rounded-lg border border-line-strong bg-paper">
                            <button
                              type="button"
                              onClick={() => updateQuantity(product.id, -1)}
                              aria-label={`Decrease quantity of ${product.name}`}
                              className="inline-flex h-9 w-9 items-center justify-center rounded-l-lg text-secondary transition-colors hover:bg-cream hover:text-navy-deep focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-navy"
                            >
                              <Minus className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                            </button>
                            <span
                              className="tabular min-w-7 text-center font-sans text-[13px] font-semibold text-navy-deep"
                              aria-live="polite"
                            >
                              {quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateQuantity(product.id, 1)}
                              disabled={quantity >= 20}
                              aria-label={`Increase quantity of ${product.name}`}
                              className="inline-flex h-9 w-9 items-center justify-center rounded-r-lg text-secondary transition-colors hover:bg-cream hover:text-navy-deep focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-navy disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <Plus className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                            </button>
                          </div>

                          <span className="tabular font-sans text-[15px] font-bold tracking-[-0.015em] text-navy-deep">
                            {formatMoney(lineTotal, tenant.currencySymbol)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 flex items-center justify-between border-t border-line/70 pt-2.5">
                      <button
                        type="button"
                        onClick={() => handleSaveForLater(product.id)}
                        className="inline-flex items-center gap-1.5 font-sans text-[12px] font-medium text-secondary transition-colors hover:text-navy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy"
                      >
                        <Heart className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                        Save for later
                      </button>
                      <span className="font-sans text-[11.5px] font-medium text-muted">
                        {product.inStock ? "Ready to dispatch" : "Limited availability"}
                      </span>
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
            <PromoCodePanel compact className="mb-3.5" />

            <dl className="space-y-2 font-sans text-[13px]">
              <div className="flex items-center justify-between">
                <dt className="text-secondary">
                  Subtotal <span className="tabular text-muted">({totalCount} {itemLabel})</span>
                </dt>
                <dd className="tabular font-semibold text-ink">
                  {formatMoney(subtotal, tenant.currencySymbol)}
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-secondary">Zone delivery</dt>
                <dd className="tabular font-medium text-secondary">
                  {appliedCoupon?.deliveryWaived ? (
                    <span className="font-semibold text-emerald-700">Free</span>
                  ) : (
                    <>From {formatMoney(deliveryFee, tenant.currencySymbol)}</>
                  )}
                </dd>
              </div>
              {appliedCoupon && discountAmount > 0 && !appliedCoupon.deliveryWaived && (
                <div
                  className="flex items-center justify-between text-emerald-700"
                  data-testid="drawer-discount-row"
                >
                  <dt className="font-medium">
                    Discount ({appliedCoupon.code})
                  </dt>
                  <dd className="tabular font-semibold">
                    −{formatMoney(discountAmount, tenant.currencySymbol)}
                  </dd>
                </div>
              )}
              <div className="flex items-baseline justify-between border-t border-line pt-2.5">
                <dt className="text-[14px] font-semibold text-navy-deep">Estimated total</dt>
                <dd
                  data-testid="drawer-estimated-total"
                  className="tabular text-[18px] font-bold tracking-[-0.02em] text-navy-deep"
                >
                  {formatMoney(estimatedTotal, tenant.currencySymbol)}
                </dd>
              </div>
            </dl>

            <Button
              variant="primary"
              size="lg"
              className="mt-4 w-full font-sans text-[12.5px] font-semibold tracking-[0.06em]"
              onClick={handleCheckout}
              data-testid="drawer-checkout-btn"
            >
              Continue to checkout
              <ArrowRight className="h-4 w-4" strokeWidth={1.9} aria-hidden="true" />
            </Button>

            <div className="mt-3 flex items-center justify-between gap-2 font-sans text-[11.5px]">
              <span className="inline-flex items-center gap-1.5 text-muted">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-navy" strokeWidth={1.7} aria-hidden="true" />
                Cash on delivery available
              </span>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="font-semibold text-navy transition-colors hover:text-gold-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy"
              >
                Keep shopping
              </button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
