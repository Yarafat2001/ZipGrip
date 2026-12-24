import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BellRing, Heart, LogOut, ShoppingBag, Trash2, Truck, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  PRICE_ALERT_CHANNEL_META,
  deleteProductPriceAlert,
  fetchMyPriceAlerts,
} from "@/lib/api/priceAlerts";
import { formatMoney } from "@/lib/utils";
import { useTenant } from "@/features/tenant/TenantContext";
import { useAuth } from "@/features/auth/AuthContext";
import { LoyaltyRewardsWidget } from "@/features/auth/LoyaltyRewardsWidget";
import { QuickReorderSection } from "@/features/orders/QuickReorderSection";
import { useOrderTracking } from "@/features/orders/OrderTrackingContext";
import { useCart } from "@/features/checkout/CartContext";

function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

/**
 * Full member account dashboard (`/account`) showcasing Quick Reorder,
 * past order history, active price-drop alerts, and ZipGrip Circle VIP rewards.
 */
export function AccountDashboardPage() {
  const { user, setAuthModalOpen, getAccessToken, signOut } = useAuth();
  const { tenantId, tenant } = useTenant();
  const { openTracker } = useOrderTracking();
  const { showToast } = useCart();
  const queryClient = useQueryClient();

  const accessToken = user ? getAccessToken() : null;
  const alertsQuery = useQuery({
    queryKey: ["price-alerts", tenantId, user?.userId],
    queryFn: () => fetchMyPriceAlerts(tenantId, accessToken ?? ""),
    enabled: Boolean(user && accessToken),
    staleTime: 20_000,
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
        <h1 className="mt-2 font-sans text-4xl font-medium tracking-[-0.015em] text-navy">
          Your personal ZipGrip atelier
        </h1>
        <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-secondary">
          Sign in to reorder favorite pieces in one tap, track recent parcels, manage price-drop alerts, and view your ZipGrip Circle rewards.
        </p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <Button
            type="button"
            variant="gold"
            onClick={() => setAuthModalOpen(true)}
            data-testid="dashboard-signin-btn"
          >
            Sign in to dashboard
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

  return (
    <div className="mx-auto max-w-[1280px] px-4 py-10 sm:px-6 lg:py-14" data-testid="account-dashboard-page">
      {/* Header Banner */}
      <div className="flex flex-wrap items-end justify-between gap-6 border-b border-line pb-8">
        <div className="flex items-center gap-4">
          <div
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-[#c9ad63]/65 bg-cream font-sans font-semibold text-xl text-navy"
            aria-hidden="true"
          >
            {getInitials(user.fullName) || "Z"}
          </div>
          <div className="min-w-0">
            <p className="kicker-editorial text-gold-text">Member dashboard · {tenant.name}</p>
            <h1 className="mt-1 truncate font-sans text-3xl font-medium leading-tight tracking-[-0.015em] text-navy sm:text-4xl">
              Welcome back, {user.fullName}
            </h1>
            <p className="mt-1 truncate text-xs text-muted">{user.email}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={() => openTracker()}>
            <Truck className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
            Track orders
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to="/wishlist">
              <Heart className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
              Wishlist
            </Link>
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => signOut()}>
            <LogOut className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
            Sign out
          </Button>
        </div>
      </div>

      {/* Main 2-Column Dashboard Grid */}
      <div className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-12">
          {/* Quick Reorder + Full Past Orders */}
          <QuickReorderSection variant="full" />

          {/* Active Price-Drop Alerts */}
          <section aria-labelledby="dashboard-price-alerts-heading" className="border-t border-line pt-8">
            <div className="flex items-center justify-between gap-2">
              <h2
                id="dashboard-price-alerts-heading"
                className="inline-flex items-center gap-2 font-sans text-2xl font-medium text-navy"
              >
                <BellRing className="h-5 w-5 text-gold-text" strokeWidth={1.6} aria-hidden="true" />
                Price-drop alerts
              </h2>
              <span className="tabular text-xs font-semibold text-navy">
                {activeAlerts.length} active
              </span>
            </div>

            {activeAlerts.length === 0 ? (
              <p className="mt-3 text-sm leading-relaxed text-secondary">
                No alerts yet. Open any product detail page to set a private price-drop notification.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-line border border-line bg-surface">
                {activeAlerts.map((alert) => (
                  <li key={alert.id} className="flex items-center gap-4 px-4 py-3.5">
                    <img
                      src={alert.productImageUrl}
                      alt={alert.productName}
                      width={52}
                      height={52}
                      loading="lazy"
                      decoding="async"
                      className="h-13 w-13 shrink-0 border border-line object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <Link
                        to={`/product/${alert.productId}`}
                        className="block truncate font-sans text-base font-medium text-navy hover:underline"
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

        {/* Side Column: VIP Loyalty Card */}
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <LoyaltyRewardsWidget />
        </aside>
      </div>
    </div>
  );
}
