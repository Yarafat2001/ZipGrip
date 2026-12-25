import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BellRing,
  Heart,
  LogOut,
  MapPin,
  Package,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Truck,
  User,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  PRICE_ALERT_CHANNEL_META,
  deleteProductPriceAlert,
  fetchMyPriceAlerts,
} from "@/lib/api/priceAlerts";
import { fetchMyRecentOrders } from "@/lib/api/tracking";
import { formatRoleLabel, isStaffRole } from "@/lib/api/admin";
import { formatMoney } from "@/lib/utils";
import { useTenant } from "@/features/tenant/TenantContext";
import { useAuth } from "@/features/auth/AuthContext";
import { LoyaltyRewardsWidget } from "@/features/auth/LoyaltyRewardsWidget";
import { QuickReorderSection } from "@/features/orders/QuickReorderSection";
import { useOrderTracking } from "@/features/orders/OrderTrackingContext";
import { useCart } from "@/features/checkout/CartContext";
import { useWishlist } from "@/features/wishlist/WishlistContext";

function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

/**
 * Full member account dashboard (`/account`) showcasing member overview KPIs,
 * Quick Reorder, past order history, active price-drop alerts, and ZipGrip Circle VIP rewards.
 */
export function AccountDashboardPage() {
  const { user, getAccessToken, signOut } = useAuth();
  const { tenantId, tenant } = useTenant();
  const { openTracker } = useOrderTracking();
  const { showToast } = useCart();
  const { totalCount: wishlistCount } = useWishlist();
  const queryClient = useQueryClient();

  const accessToken = user ? getAccessToken() : null;
  const alertsQuery = useQuery({
    queryKey: ["price-alerts", tenantId, user?.userId],
    queryFn: () => fetchMyPriceAlerts(tenantId, accessToken ?? ""),
    enabled: Boolean(user && accessToken),
    staleTime: 20_000,
  });

  const ordersQuery = useQuery({
    queryKey: ["my-orders", tenantId, user?.userId],
    queryFn: () => fetchMyRecentOrders(tenantId, accessToken ?? ""),
    enabled: Boolean(user && accessToken),
    staleTime: 30_000,
    retry: false,
  });

  const removeAlertMutation = useMutation({
    mutationFn: (productId: number) =>
      deleteProductPriceAlert(tenantId, productId, getAccessToken() ?? ""),
    onSuccess: (_data, productId) => {
      if (!user) return;
      void queryClient.invalidateQueries({
        queryKey: ["price-alerts", tenantId, user.userId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["price-alert", tenantId, user.userId, productId],
      });
      showToast("Price-drop alert removed.");
    },
  });

  if (!user) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-20 text-center sm:px-6 lg:py-28">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-line-strong bg-cream text-navy">
          <User className="h-6 w-6" strokeWidth={1.5} aria-hidden="true" />
        </div>
        <p className="kicker-editorial mt-5 text-gold-text">Member dashboard</p>
        <h1 className="mt-2 font-serif text-4xl font-medium tracking-[-0.02em] text-ink">
          Your personal ZipGrip atelier
        </h1>
        <p className="mx-auto mt-3 max-w-md text-base leading-relaxed text-secondary">
          Sign in to reorder favorite pieces in one tap, track recent parcels, manage price-drop alerts, and view your ZipGrip Circle rewards.
        </p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <Button asChild variant="primary" data-testid="dashboard-signin-btn">
            <Link to="/login" state={{ from: "/account" }}>
              Sign in to dashboard
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link to="/shop">
              <ShoppingBag className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
              Explore collection
            </Link>
          </Button>
        </div>
      </div>
    );
  }

  const activeAlerts = alertsQuery.data ?? [];
  const orderCount = ordersQuery.data?.length ?? 0;

  return (
    <div className="mx-auto max-w-[1280px] px-4 py-8 sm:px-6 lg:py-12" data-testid="account-dashboard-page">
      {/* Member Identity Banner Card */}
      <div className="rounded-2xl border border-line bg-surface p-5 shadow-[0_10px_32px_rgba(14,24,40,0.05)] sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-6">
          <div className="flex min-w-0 items-center gap-4">
            <div
              className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-navy font-sans text-lg font-bold text-[#fdfbf7] ring-2 ring-[#f0c400]/60 sm:h-16 sm:w-16 sm:text-xl"
              aria-hidden="true"
            >
              {getInitials(user.fullName) || "Z"}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="kicker-editorial text-gold-text">Member dashboard</p>
                <span className="inline-flex items-center rounded-full border border-line-strong bg-cream px-2.5 py-0.5 font-sans text-xs font-semibold text-navy">
                  {formatRoleLabel(user.role)}
                </span>
              </div>
              <h1 className="mt-1 truncate font-serif text-[clamp(1.75rem,3vw,2.4rem)] font-medium leading-tight tracking-[-0.02em] text-ink">
                Welcome back, {user.fullName}
              </h1>
              <p className="mt-0.5 truncate text-sm text-secondary">
                {user.email} · {tenant.name}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isStaffRole(user.role) && (
              <Button asChild variant="primary" size="sm">
                <Link to="/admin">
                  <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                  Role console
                </Link>
              </Button>
            )}
            <Button type="button" variant="secondary" size="sm" onClick={() => openTracker()}>
              <Truck className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
              Track orders
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link to="/wishlist">
                <Heart className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
                Wishlist ({wishlistCount})
              </Link>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-secondary hover:text-danger"
              onClick={() => signOut()}
            >
              <LogOut className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
              Sign out
            </Button>
          </div>
        </div>

        {/* Compact Member Overview Strip */}
        <dl className="mt-6 grid grid-cols-2 gap-3 border-t border-line pt-5 sm:grid-cols-4">
          <div className="rounded-xl border border-line bg-cream/55 px-4 py-3">
            <dt className="flex items-center gap-1.5 text-xs font-medium text-secondary">
              <Package className="h-3.5 w-3.5 text-navy" strokeWidth={1.75} aria-hidden="true" />
              Recent orders
            </dt>
            <dd className="tabular mt-1 font-serif text-2xl font-medium text-ink">{orderCount}</dd>
          </div>
          <div className="rounded-xl border border-line bg-cream/55 px-4 py-3">
            <dt className="flex items-center gap-1.5 text-xs font-medium text-secondary">
              <Heart className="h-3.5 w-3.5 text-navy" strokeWidth={1.75} aria-hidden="true" />
              Saved wishlist
            </dt>
            <dd className="tabular mt-1 font-serif text-2xl font-medium text-ink">{wishlistCount}</dd>
          </div>
          <div className="rounded-xl border border-line bg-cream/55 px-4 py-3">
            <dt className="flex items-center gap-1.5 text-xs font-medium text-secondary">
              <BellRing className="h-3.5 w-3.5 text-navy" strokeWidth={1.75} aria-hidden="true" />
              Price alerts
            </dt>
            <dd className="tabular mt-1 font-serif text-2xl font-medium text-ink">
              {activeAlerts.length}
            </dd>
          </div>
          <div className="rounded-xl border border-line bg-cream/55 px-4 py-3">
            <dt className="flex items-center gap-1.5 text-xs font-medium text-secondary">
              <MapPin className="h-3.5 w-3.5 text-navy" strokeWidth={1.75} aria-hidden="true" />
              Delivery hub
            </dt>
            <dd className="mt-1 truncate font-sans text-sm font-semibold text-ink">
              {tenant.regionLabel}
            </dd>
          </div>
        </dl>
      </div>

      {/* Main 2-Column Dashboard Grid */}
      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_370px]">
        <div className="space-y-10">
          {/* Quick Reorder + Full Past Orders */}
          <QuickReorderSection variant="full" />

          {/* Active Price-Drop Alerts */}
          <section
            aria-labelledby="dashboard-price-alerts-heading"
            className="rounded-2xl border border-line bg-surface p-5 sm:p-6"
          >
            <div className="flex items-center justify-between gap-2">
              <h2
                id="dashboard-price-alerts-heading"
                className="inline-flex items-center gap-2 font-serif text-2xl font-medium text-ink"
              >
                <BellRing className="h-5 w-5 text-gold-text" strokeWidth={1.7} aria-hidden="true" />
                Price-drop alerts
              </h2>
              <span className="tabular rounded-full border border-line bg-cream px-2.5 py-0.5 text-xs font-semibold text-navy">
                {activeAlerts.length} active
              </span>
            </div>

            {activeAlerts.length === 0 ? (
              <p className="mt-3 text-sm leading-relaxed text-secondary">
                No alerts yet. Open any product detail page to set a private price-drop notification.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-line overflow-hidden rounded-xl border border-line bg-paper/50">
                {activeAlerts.map((alert) => (
                  <li key={alert.id} className="flex items-center gap-4 px-4 py-3.5">
                    <img
                      src={alert.productImageUrl}
                      alt={alert.productName}
                      width={52}
                      height={52}
                      loading="lazy"
                      decoding="async"
                      className="h-13 w-13 shrink-0 rounded-lg border border-line object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <Link
                        to={`/product/${alert.productId}`}
                        className="block truncate font-serif text-[17px] font-medium text-ink hover:text-navy hover:underline"
                      >
                        {alert.productName}
                      </Link>
                      <p className="tabular mt-0.5 text-xs text-secondary">
                        Target {formatMoney(alert.targetPrice, tenant.currencySymbol)} (−{alert.percentOff}%) ·{" "}
                        {PRICE_ALERT_CHANNEL_META[alert.channel].shortLabel}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={removeAlertMutation.isPending}
                      aria-label={`Remove price alert for ${alert.productName}`}
                      onClick={() => removeAlertMutation.mutate(alert.productId)}
                      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-cream hover:text-danger disabled:opacity-40"
                    >
                      <Trash2 className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* Side Column: Sticky VIP Loyalty Card */}
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <LoyaltyRewardsWidget />
        </aside>
      </div>
    </div>
  );
}
