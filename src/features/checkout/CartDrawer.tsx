import { Link, useNavigate } from "react-router-dom";
import { Minus, Plus, ShoppingBag, Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/utils";
import { useTenant } from "@/features/tenant/TenantContext";
import { useCart } from "./CartContext";

export function CartDrawer() {
  const {
    items,
    subtotal,
    totalCount,
    drawerOpen,
    setDrawerOpen,
    updateQuantity,
    removeItem,
    isHydrating,
  } = useCart();
  const { tenant } = useTenant();
  const navigate = useNavigate();

  const handleCheckout = () => {
    setDrawerOpen(false);
    navigate("/checkout");
  };

  return (
    <Dialog open={drawerOpen} onOpenChange={setDrawerOpen}>
      <DialogContent side="right" className="p-0" data-testid="cart-drawer">
        <div className="border-b border-line px-6 py-5">
          <DialogTitle className="font-normal text-ink">
            Your bag <span className="tabular text-muted">({totalCount})</span>
          </DialogTitle>
          <DialogDescription className="mt-1">
            Dispatching from {tenant.name} ({tenant.regionLabel})
          </DialogDescription>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-4">
          {isHydrating && items.length === 0 ? (
            <div
              className="flex h-full flex-col items-center justify-center py-12 text-center"
              role="status"
              aria-live="polite"
            >
              <div className="h-9 w-9 animate-pulse rounded-full bg-cream" aria-hidden="true" />
              <p className="mt-4 font-serif text-xl text-ink">Loading your bag…</p>
            </div>
          ) : items.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center py-12 text-center">
              <ShoppingBag className="h-9 w-9 text-muted" strokeWidth={1.5} aria-hidden="true" />
              <p className="mt-4 font-serif text-xl text-ink">Your bag is empty</p>
              <p className="mt-1 max-w-xs text-sm text-secondary">
                Explore our six curated worlds to add pantry staples, skincare, or gifts.
              </p>
              <Button
                variant="primary"
                className="mt-6"
                onClick={() => {
                  setDrawerOpen(false);
                  navigate("/shop");
                }}
              >
                Explore the collection
              </Button>
            </div>
          ) : (
            <ul className="divide-y divide-line">
              {items.map(({ product, quantity }) => (
                <li key={product.id} className="flex gap-4 py-4">
                  <img
                    src={product.imageUrl}
                    alt={product.name}
                    width={80}
                    height={80}
                    decoding="async"
                    className="h-20 w-20 shrink-0 rounded-lg border border-line bg-cream object-cover"
                  />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <div className="flex items-start justify-between gap-2">
                      <Link
                        to={`/product/${product.id}`}
                        onClick={() => setDrawerOpen(false)}
                        className="font-serif text-base leading-snug text-ink hover:text-navy hover:underline"
                      >
                        {product.name}
                      </Link>
                      <button
                        type="button"
                        onClick={() => removeItem(product.id)}
                        aria-label={`Remove ${product.name} from bag`}
                        className="-mr-2 -mt-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-cream hover:text-danger focus-visible:outline-2 focus-visible:outline-navy"
                      >
                        <Trash2 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                      </button>
                    </div>
                    <p className="tabular mt-0.5 text-xs text-muted">
                      {formatMoney(product.price, tenant.currencySymbol)} each
                    </p>
                    <div className="mt-auto flex items-center justify-between pt-2">
                      <div className="inline-flex items-center rounded-lg border border-line-strong bg-surface">
                        <button
                          type="button"
                          onClick={() => updateQuantity(product.id, -1)}
                          aria-label={`Decrease quantity of ${product.name}`}
                          className="inline-flex h-11 w-11 items-center justify-center rounded-l-lg text-secondary hover:text-ink focus-visible:outline-2 focus-visible:outline-navy"
                        >
                          <Minus className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                        </button>
                        <span className="tabular min-w-7 text-center text-xs font-medium" aria-live="polite">
                          {quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateQuantity(product.id, 1)}
                          disabled={quantity >= 20}
                          aria-label={`Increase quantity of ${product.name}`}
                          className="inline-flex h-11 w-11 items-center justify-center rounded-r-lg text-secondary hover:text-ink focus-visible:outline-2 focus-visible:outline-navy disabled:opacity-40"
                        >
                          <Plus className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                        </button>
                      </div>
                      <span className="tabular text-sm font-medium text-ink">
                        {formatMoney(product.price * quantity, tenant.currencySymbol)}
                      </span>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {items.length > 0 && (
          <div className="border-t border-line bg-cream px-6 py-5">
            <div className="flex items-center justify-between text-sm">
              <span className="text-secondary">Subtotal</span>
              <strong className="tabular text-base font-medium text-ink">
                {formatMoney(subtotal, tenant.currencySymbol)}
              </strong>
            </div>
            <p className="tabular mt-1 text-xs text-muted">
              Standard delivery from {formatMoney(tenant.deliveryFees.insideMetro, tenant.currencySymbol)} calculated at checkout.
            </p>
            <Button
              variant="primary"
              size="lg"
              className="mt-4 w-full"
              onClick={handleCheckout}
              data-testid="drawer-checkout-btn"
            >
              Continue to checkout
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
