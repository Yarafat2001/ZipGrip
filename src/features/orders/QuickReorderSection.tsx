import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Check, Package, Plus, RotateCcw, ShoppingBag, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fetchProducts } from "@/lib/api/client";
import { fetchMyRecentOrders, type OrderTrackingDto } from "@/lib/api/tracking";
import { useTenant } from "@/features/tenant/TenantContext";
import { useAuth } from "@/features/auth/AuthContext";
import { useCart } from "@/features/checkout/CartContext";
import { useOrderTracking } from "@/features/orders/OrderTrackingContext";
import { cn, formatMoney } from "@/lib/utils";
import { resolveProductImageUrl } from "@/lib/mediaAssets";

interface QuickReorderItem {
  productId: number;
  name: string;
  imageUrl: string;
  unitPrice: number;
  orderCount: number;
  totalUnits: number;
  lastOrderedAtUtc: string;
  lastOrderNumber: string;
  isAvailable: boolean;
}

interface QuickReorderSectionProps {
  variant?: "compact" | "full";
  enabled?: boolean;
  onNavigate?: () => void;
  onReorderComplete?: () => void;
}

function formatShortDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    }).format(new Date(iso));
  } catch {
    return "";
  }
}

/**
 * Displays a signed-in member's repeat purchase shortcuts and past orders,
 * powered by live order history (`GET /api/v1/orders`) and current catalog availability.
 */
export function QuickReorderSection({
  variant = "compact",
  enabled = true,
  onNavigate,
  onReorderComplete,
}: QuickReorderSectionProps) {
  const { tenantId, tenant } = useTenant();
  const { user, getAccessToken } = useAuth();
  const { addItem, addLines } = useCart();
  const { openTracker } = useOrderTracking();

  const [addedItemIds, setAddedItemIds] = useState<Record<number, boolean>>({});
  const [reorderedOrders, setReorderedOrders] = useState<Record<string, boolean>>({});

  const accessToken = user ? getAccessToken() : null;

  const ordersQuery = useQuery({
    queryKey: ["my-orders", tenantId, user?.userId],
    queryFn: () => fetchMyRecentOrders(tenantId, getAccessToken() ?? ""),
    enabled: enabled && Boolean(user && accessToken),
    staleTime: 30_000,
    retry: false,
  });

  const productsQuery = useQuery({
    queryKey: ["products", tenantId, "all"],
    queryFn: () => fetchProducts(tenantId),
    enabled: enabled && Boolean(user),
    staleTime: 60_000,
  });

  const productsById = useMemo(
    () => new Map((productsQuery.data ?? []).map((p) => [p.id, p])),
    [productsQuery.data]
  );

  const orders = ordersQuery.data ?? [];

  const repeatItems = useMemo<QuickReorderItem[]>(() => {
    const map = new Map<number, QuickReorderItem>();
    for (const order of orders) {
      for (const item of order.items) {
        const catalogProduct = productsById.get(item.productId);
        const existing = map.get(item.productId);
        const unitPrice = catalogProduct ? catalogProduct.price : item.unitPrice;
        const isAvailable = productsQuery.data ? Boolean(catalogProduct) : true;
        if (!existing) {
          map.set(item.productId, {
            productId: item.productId,
            name: catalogProduct?.name ?? item.name,
            imageUrl: resolveProductImageUrl({
              slug: catalogProduct?.slug,
              imageUrl: catalogProduct?.imageUrl ?? item.imageUrl,
            }),
            unitPrice,
            orderCount: 1,
            totalUnits: item.quantity,
            lastOrderedAtUtc: order.createdAtUtc,
            lastOrderNumber: order.orderNumber,
            isAvailable,
          });
        } else {
          existing.orderCount += 1;
          existing.totalUnits += item.quantity;
          if (order.createdAtUtc > existing.lastOrderedAtUtc) {
            existing.lastOrderedAtUtc = order.createdAtUtc;
            existing.lastOrderNumber = order.orderNumber;
          }
        }
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      if (b.orderCount !== a.orderCount) return b.orderCount - a.orderCount;
      return b.lastOrderedAtUtc.localeCompare(a.lastOrderedAtUtc);
    });
  }, [orders, productsById, productsQuery.data]);

  const markItemAdded = (productId: number) => {
    setAddedItemIds((prev) => ({ ...prev, [productId]: true }));
    window.setTimeout(() => {
      setAddedItemIds((prev) => {
        const next = { ...prev };
        delete next[productId];
        return next;
      });
    }, 1600);
  };

  const handleReorderSingle = (item: QuickReorderItem) => {
    if (!item.isAvailable) return;
    addItem(item.productId, 1);
    markItemAdded(item.productId);
  };

  const handleReorderOrder = (order: OrderTrackingDto) => {
    const lines = order.items
      .filter((item) => !productsQuery.data || productsById.has(item.productId))
      .map((item) => ({ productId: item.productId, quantity: item.quantity }));
    if (lines.length === 0) return;

    const totalUnits = lines.reduce((sum, l) => sum + l.quantity, 0);
    addLines(lines, {
      toast: `${totalUnits} ${totalUnits === 1 ? "item" : "items"} from ${order.orderNumber} added to your bag`,
      openDrawer: true,
    });
    setReorderedOrders((prev) => ({ ...prev, [order.orderNumber]: true }));
    window.setTimeout(() => {
      setReorderedOrders((prev) => {
        const next = { ...prev };
        delete next[order.orderNumber];
        return next;
      });
    }, 2000);
    onReorderComplete?.();
  };

  const handleTrackOrder = (orderNumber: string) => {
    onNavigate?.();
    openTracker(orderNumber);
  };

  const isCompact = variant === "compact";

  return (
    <section
      aria-labelledby={isCompact ? "profile-quick-reorder-heading" : "dashboard-quick-reorder-heading"}
      data-testid={isCompact ? "profile-quick-reorder" : "dashboard-quick-reorder"}
      className={cn(isCompact ? "border-t border-line pt-5" : "space-y-8")}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3
            id={isCompact ? "profile-quick-reorder-heading" : "dashboard-quick-reorder-heading"}
            className={cn(
              isCompact
                ? "inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-secondary"
                : "font-serif text-2xl font-medium tracking-[-0.015em] text-ink sm:text-[28px]"
            )}
          >
            {isCompact && (
              <RotateCcw className="h-3.5 w-3.5 text-gold-text" strokeWidth={1.7} aria-hidden="true" />
            )}
            Quick reorder
          </h3>
          {!isCompact && (
            <p className="mt-1 text-sm text-secondary">
              Add past favorites or repeat a complete previous order in a single tap.
            </p>
          )}
        </div>

        {isCompact ? (
          orders.length > 0 && (
            <Link
              to="/account"
              onClick={onNavigate}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-navy transition-colors hover:text-gold-text focus-visible:outline-2 focus-visible:outline-navy"
            >
              Full history
              <ArrowRight className="h-3 w-3" strokeWidth={1.8} aria-hidden="true" />
            </Link>
          )
        ) : (
          <span className="tabular text-xs font-semibold uppercase tracking-[0.1em] text-muted">
            {orders.length} {orders.length === 1 ? "order" : "orders"} · {repeatItems.length}{" "}
            {repeatItems.length === 1 ? "piece" : "pieces"}
          </span>
        )}
      </div>

      {/* Loading skeleton */}
      {ordersQuery.isLoading ? (
        <div
          className={cn(isCompact ? "mt-3 space-y-2" : "grid gap-4 sm:grid-cols-2 lg:grid-cols-3")}
          role="status"
          aria-live="polite"
        >
          <div className={cn("animate-pulse bg-cream", isCompact ? "h-16" : "h-32")} />
          <div className={cn("animate-pulse bg-cream", isCompact ? "h-16" : "h-32")} />
          {!isCompact && <div className="h-32 animate-pulse bg-cream" />}
          <span className="sr-only">Loading your past orders…</span>
        </div>
      ) : ordersQuery.isError ? (
        <div
          className={cn("border border-line bg-cream px-4 py-4 text-center", isCompact && "mt-3")}
          role="alert"
        >
          <p className="text-xs text-secondary">Unable to load your previous orders right now.</p>
          <button
            type="button"
            onClick={() => void ordersQuery.refetch()}
            className="mt-2 text-xs font-semibold uppercase tracking-[0.08em] text-navy underline underline-offset-4 hover:text-gold-text"
          >
            Try again
          </button>
        </div>
      ) : orders.length === 0 ? (
        <div
          className={cn(
            "rounded-2xl border border-line bg-surface px-4 py-5 text-center",
            isCompact ? "mt-3" : "py-10"
          )}
        >
          <Package
            className={cn("mx-auto text-gold-text", isCompact ? "h-5 w-5" : "h-7 w-7")}
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <p className={cn("mt-2 font-serif text-ink", isCompact ? "text-lg" : "text-2xl")}>
            No repeat orders yet
          </p>
          <p className="mx-auto mt-1 max-w-sm text-sm leading-relaxed text-secondary">
            Once you place an order in {tenant.name}, your favorites will appear here for effortless reordering.
          </p>
          <Button asChild variant="outline" size="sm" className="mt-4" onClick={onNavigate}>
            <Link to="/shop">
              <ShoppingBag className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
              Explore collection
            </Link>
          </Button>
        </div>
      ) : isCompact ? (
        /* COMPACT VIEW (inside ProfileModal) */
        <div className="mt-3 space-y-3">
          {/* Top frequently / recently bought items */}
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
            {repeatItems.slice(0, 4).map((item) => {
              const isAdded = Boolean(addedItemIds[item.productId]);
              return (
                <li
                  key={item.productId}
                  data-testid={`profile-reorder-item-${item.productId}`}
                  className="flex items-center gap-3 px-3.5 py-2.5"
                >
                  <Link
                    to={`/product/${item.productId}`}
                    onClick={onNavigate}
                    className="h-11 w-11 shrink-0 overflow-hidden rounded-lg border border-line bg-cream"
                  >
                    <img
                      src={item.imageUrl}
                      alt={item.name}
                      width={44}
                      height={44}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  </Link>
                  <div className="min-w-0 flex-1">
                    <Link
                      to={`/product/${item.productId}`}
                      onClick={onNavigate}
                      className="block truncate font-sans text-[14px] font-medium leading-tight text-navy hover:underline"
                    >
                      {item.name}
                    </Link>
                    <p className="tabular mt-0.5 text-[11px] text-secondary">
                      {formatMoney(item.unitPrice, tenant.currencySymbol)}
                      <span className="mx-1.5 text-line-strong">·</span>
                      {item.orderCount > 1
                        ? `Ordered ${item.orderCount}×`
                        : formatShortDate(item.lastOrderedAtUtc)}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant={isAdded ? "secondary" : "gold"}
                    size="sm"
                    disabled={!item.isAvailable}
                    onClick={() => handleReorderSingle(item)}
                    aria-label={`Reorder ${item.name}`}
                    className="h-8 shrink-0 px-2.5 text-[10.5px] uppercase tracking-[0.06em]"
                  >
                    {!item.isAvailable ? (
                      "Unavailable"
                    ) : isAdded ? (
                      <>
                        <Check className="h-3 w-3" strokeWidth={2.4} aria-hidden="true" />
                        Added
                      </>
                    ) : (
                      <>
                        <Plus className="h-3 w-3" strokeWidth={2.2} aria-hidden="true" />
                        Reorder
                      </>
                    )}
                  </Button>
                </li>
              );
            })}
          </ul>

          {/* Most recent full order one-click repeat */}
          {orders[0] && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-cream/70 px-3.5 py-3">
              <div className="min-w-0">
                <p className="tabular text-[11.5px] font-semibold text-navy">
                  Last order {orders[0].orderNumber}
                </p>
                <p className="tabular text-[11px] text-secondary">
                  {orders[0].items.reduce((sum, i) => sum + i.quantity, 0)} items ·{" "}
                  {formatMoney(orders[0].subtotal, tenant.currencySymbol)} · {orders[0].status}
                </p>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                data-testid={`profile-reorder-order-${orders[0].orderNumber}`}
                onClick={() => handleReorderOrder(orders[0]!)}
                className="h-8 px-3 text-[10.5px] uppercase tracking-[0.06em]"
              >
                {reorderedOrders[orders[0].orderNumber] ? (
                  <>
                    <Check className="h-3 w-3" strokeWidth={2.2} aria-hidden="true" />
                    Added
                  </>
                ) : (
                  <>
                    <RotateCcw className="h-3 w-3" strokeWidth={1.8} aria-hidden="true" />
                    Reorder all
                  </>
                )}
              </Button>
            </div>
          )}
        </div>
      ) : (
        /* FULL DASHBOARD VIEW (inside AccountDashboardPage) */
        <>
          {/* Buy Again Grid */}
          <div>
            <h4 className="kicker-editorial mb-3 text-gold-text">Buy again</h4>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {repeatItems.map((item) => {
                const isAdded = Boolean(addedItemIds[item.productId]);
                return (
                  <article
                    key={item.productId}
                    data-testid={`dashboard-reorder-item-${item.productId}`}
                    className="group flex flex-col rounded-2xl border border-line bg-surface p-3.5 transition-all hover:border-[#c9a43b]/65 hover:shadow-[0_10px_28px_rgba(14,24,40,0.06)]"
                  >
                    <Link
                      to={`/product/${item.productId}`}
                      className="relative aspect-[4/3] w-full overflow-hidden rounded-xl bg-cream"
                    >
                      <img
                        src={item.imageUrl}
                        alt={item.name}
                        width={360}
                        height={270}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]"
                      />
                      {item.orderCount > 1 && (
                        <span className="absolute left-2.5 top-2.5 bg-navy px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#fdfbf7]">
                          Ordered {item.orderCount}×
                        </span>
                      )}
                    </Link>

                    <div className="mt-3 flex flex-1 flex-col">
                      <Link
                        to={`/product/${item.productId}`}
                        className="font-sans text-lg font-medium leading-snug text-navy hover:underline"
                      >
                        {item.name}
                      </Link>
                      <p className="tabular mt-1 text-xs text-muted">
                        Last ordered {formatShortDate(item.lastOrderedAtUtc)}
                      </p>

                      <div className="mt-auto flex items-center justify-between gap-2 pt-3.5">
                        <span className="tabular text-sm font-bold text-ink">
                          {formatMoney(item.unitPrice, tenant.currencySymbol)}
                        </span>
                        <Button
                          type="button"
                          variant={isAdded ? "secondary" : "gold"}
                          size="sm"
                          disabled={!item.isAvailable}
                          onClick={() => handleReorderSingle(item)}
                          className="h-8.5 px-3 text-[11px] uppercase tracking-[0.07em]"
                        >
                          {!item.isAvailable ? (
                            "Unavailable"
                          ) : isAdded ? (
                            <>
                              <Check className="h-3.5 w-3.5" strokeWidth={2.2} aria-hidden="true" />
                              Added
                            </>
                          ) : (
                            <>
                              <Plus className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                              Add again
                            </>
                          )}
                        </Button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>

          {/* Complete Past Orders with One-Click Repeat */}
          <div>
            <h4 className="kicker-editorial mb-3 text-gold-text">Past orders</h4>
            <div className="space-y-4">
              {orders.map((order) => {
                const availableLines = order.items.filter(
                  (item) => !productsQuery.data || productsById.has(item.productId)
                );
                const isReordered = Boolean(reorderedOrders[order.orderNumber]);
                const totalUnits = order.items.reduce((sum, i) => sum + i.quantity, 0);

                return (
                  <article
                    key={order.orderNumber}
                    data-testid={`dashboard-order-card-${order.orderNumber}`}
                    className="overflow-hidden rounded-2xl border border-line bg-surface"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-cream/65 px-4 py-3 sm:px-5">
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                        <span className="tabular font-sans text-lg font-medium text-navy">
                          {order.orderNumber}
                        </span>
                        <span className="text-xs text-secondary">
                          {formatShortDate(order.createdAtUtc)}
                        </span>
                        <span
                          className={cn(
                            "inline-flex items-center border px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em]",
                            order.stageIndex >= 3
                              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                              : "border-[#c9ad63]/60 bg-cream-gold text-navy"
                          )}
                        >
                          {order.status}
                        </span>
                      </div>

                      <div className="tabular text-xs font-semibold text-ink">
                        {totalUnits} {totalUnits === 1 ? "item" : "items"} ·{" "}
                        {formatMoney(order.total, tenant.currencySymbol)}
                      </div>
                    </div>

                    <ul className="divide-y divide-line px-4 sm:px-5">
                      {order.items.map((item) => {
                        const catalogProduct = productsById.get(item.productId);
                        const isAvailable = !productsQuery.data || Boolean(catalogProduct);
                        const isItemAdded = Boolean(addedItemIds[item.productId]);
                        return (
                          <li
                            key={`${order.orderNumber}-${item.productId}`}
                            className="flex items-center gap-3.5 py-3"
                          >
                            <Link
                              to={`/product/${item.productId}`}
                              className="h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-line bg-cream"
                            >
                              <img
                                src={resolveProductImageUrl({
                                  slug: catalogProduct?.slug,
                                  imageUrl: catalogProduct?.imageUrl ?? item.imageUrl,
                                })}
                                alt={item.name}
                                width={56}
                                height={56}
                                loading="lazy"
                                decoding="async"
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-cover"
                              />
                            </Link>
                            <div className="min-w-0 flex-1">
                              <Link
                                to={`/product/${item.productId}`}
                                className="block truncate font-sans text-[15.5px] font-medium text-navy hover:underline"
                              >
                                {catalogProduct?.name ?? item.name}
                              </Link>
                              <p className="tabular mt-0.5 text-xs text-secondary">
                                Qty {item.quantity} ·{" "}
                                {formatMoney(
                                  catalogProduct?.price ?? item.unitPrice,
                                  tenant.currencySymbol
                                )}{" "}
                                each
                              </p>
                            </div>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={!isAvailable}
                              onClick={() => {
                                addItem(item.productId, item.quantity);
                                markItemAdded(item.productId);
                              }}
                              className="h-8 shrink-0 px-2.5 text-[10.5px] uppercase tracking-[0.06em]"
                            >
                              {!isAvailable ? (
                                "Unavailable"
                              ) : isItemAdded ? (
                                <>
                                  <Check className="h-3 w-3" strokeWidth={2.2} aria-hidden="true" />
                                  Added
                                </>
                              ) : (
                                <>
                                  <Plus className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
                                  Add
                                </>
                              )}
                            </Button>
                          </li>
                        );
                      })}
                    </ul>

                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-paper px-4 py-3 sm:px-5">
                      <p className="truncate text-xs text-muted">
                        Delivered to <span className="font-medium text-secondary">{order.deliveryArea}</span>
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleTrackOrder(order.orderNumber)}
                          className="h-8.5 text-[11px] uppercase tracking-[0.06em]"
                        >
                          <Truck className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                          Track
                        </Button>
                        <Button
                          type="button"
                          variant={isReordered ? "secondary" : "gold"}
                          size="sm"
                          disabled={availableLines.length === 0}
                          onClick={() => handleReorderOrder(order)}
                          data-testid={`dashboard-reorder-order-${order.orderNumber}`}
                          className="h-8.5 px-3.5 text-[11px] uppercase tracking-[0.07em]"
                        >
                          {isReordered ? (
                            <>
                              <Check className="h-3.5 w-3.5" strokeWidth={2.2} aria-hidden="true" />
                              Added to bag
                            </>
                          ) : (
                            <>
                              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                              Reorder order
                            </>
                          )}
                        </Button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
