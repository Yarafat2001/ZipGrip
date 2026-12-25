import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BellRing, Heart, LayoutDashboard, LogOut, ShieldCheck, ShoppingBag, Trash2, Truck } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  PRICE_ALERT_CHANNEL_META,
  deleteProductPriceAlert,
  fetchMyPriceAlerts,
} from "@/lib/api/priceAlerts";
import { formatMoney } from "@/lib/utils";
import { useTenant } from "@/features/tenant/TenantContext";
import { useOrderTracking } from "@/features/orders/OrderTrackingContext";
import { QuickReorderSection } from "@/features/orders/QuickReorderSection";
import { useCart } from "@/features/checkout/CartContext";
import { formatRoleLabel, isStaffRole } from "@/lib/api/admin";
import { useAuth } from "./AuthContext";
import { LoyaltyRewardsWidget } from "./LoyaltyRewardsWidget";

function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

/**
 * Signed-in member profile modal featuring the ZipGrip Circle VIP loyalty
 * badge, rewards breakdown, quick account links, and sign-out control.
 */
export function ProfileModal() {
  const { user, profileModalOpen, setProfileModalOpen, getAccessToken, signOut } = useAuth();
  const { tenantId, tenant } = useTenant();
  const { openTracker } = useOrderTracking();
  const { showToast } = useCart();
  const queryClient = useQueryClient();

  const accessToken = user ? getAccessToken() : null;
  const alertsQuery = useQuery({
    queryKey: ["price-alerts", tenantId, user?.userId],
    queryFn: () => fetchMyPriceAlerts(tenantId, accessToken ?? ""),
    enabled: profileModalOpen && Boolean(user && accessToken),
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

  if (!user) return null;

  const activeAlerts = alertsQuery.data ?? [];

  return (
    <Dialog open={profileModalOpen} onOpenChange={setProfileModalOpen}>
      <DialogContent
        side="center"
        data-testid="profile-modal"
        className="max-h-[90vh] w-[calc(100%-1.5rem)] max-w-lg overflow-y-auto rounded-none border border-line bg-paper p-6 shadow-[0_28px_80px_rgba(19,33,54,0.24)] sm:p-8"
      >
        {/* Member header */}
        <div className="flex items-center gap-4 border-b border-line pb-5 pr-8">
          <div
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-cream font-sans font-semibold text-lg text-navy"
            aria-hidden="true"
          >
            {getInitials(user.fullName) || "Z"}
          </div>
          <div className="min-w-0">
            <DialogTitle className="truncate font-sans text-2xl font-semibold leading-tight text-navy">
              {user.fullName}
            </DialogTitle>
            <DialogDescription className="truncate text-xs text-muted">
              {user.email} · {formatRoleLabel(user.role)} · {tenant.name}
            </DialogDescription>
          </div>
        </div>

        {/* VIP Loyalty Badge & Rewards Breakdown */}
        <div className="mt-6">
          <LoyaltyRewardsWidget />
        </div>

        {/* Quick Reorder for Repeat Purchases */}
        <div className="mt-6">
          <QuickReorderSection
            variant="compact"
            enabled={profileModalOpen}
            onNavigate={() => setProfileModalOpen(false)}
            onReorderComplete={() => setProfileModalOpen(false)}
          />
        </div>

        {/* Active Price-Drop Alerts */}
        <div className="mt-6 border-t border-line pt-5" data-testid="profile-price-alerts">
          <div className="flex items-center justify-between gap-2">
            <h3 className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
              <BellRing className="h-3.5 w-3.5 text-gold-text" strokeWidth={1.6} aria-hidden="true" />
              Price-drop alerts
            </h3>
            <span className="tabular text-[11px] font-semibold text-navy">
              {activeAlerts.length} active
            </span>
          </div>

          {activeAlerts.length === 0 ? (
            <p className="mt-2 text-xs leading-relaxed text-secondary">
              No alerts yet. Open any piece in the collection to watch for a private price drop.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-line border border-line bg-surface">
              {activeAlerts.map((alert) => (
                <li
                  key={alert.id}
                  className="flex items-center gap-3 px-3 py-2.5 text-xs"
                  data-testid={`profile-alert-item-${alert.productId}`}
                >
                  <img
                    src={alert.productImageUrl}
                    alt={alert.productName}
                    width={40}
                    height={40}
                    loading="lazy"
                    decoding="async"
                    className="h-10 w-10 shrink-0 border border-line object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <Link
                      to={`/product/${alert.productId}`}
                      onClick={() => setProfileModalOpen(false)}
                      className="block truncate font-semibold text-navy hover:underline focus-visible:outline-2 focus-visible:outline-navy"
                    >
                      {alert.productName}
                    </Link>
                    <p className="tabular text-[11px] text-secondary">
                      Target {formatMoney(alert.targetPrice, tenant.currencySymbol)} (−{alert.percentOff}%) ·{" "}
                      {PRICE_ALERT_CHANNEL_META[alert.channel].shortLabel}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={removeAlertMutation.isPending}
                    aria-label={`Remove price alert for ${alert.productName}`}
                    onClick={() => removeAlertMutation.mutate(alert.productId)}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-cream hover:text-danger focus-visible:outline-2 focus-visible:outline-navy disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Quick actions & sign out */}
        <div className="mt-7 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
          <div className="flex flex-wrap gap-2">
            <Button
              asChild
              variant="primary"
              size="sm"
              data-testid="profile-open-dashboard-btn"
              onClick={() => setProfileModalOpen(false)}
            >
              <Link to="/account">
                <LayoutDashboard className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
                Dashboard
              </Link>
            </Button>
            {isStaffRole(user.role) && (
              <Button
                asChild
                variant="primary"
                size="sm"
                data-testid="profile-open-admin-btn"
                onClick={() => setProfileModalOpen(false)}
              >
                <Link to="/admin">
                  <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
                  Role console
                </Link>
              </Button>
            )}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              data-testid="profile-track-orders-btn"
              onClick={() => {
                setProfileModalOpen(false);
                openTracker();
              }}
            >
              <Truck className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
              Track orders
            </Button>
            <Button
              asChild
              variant="outline"
              size="sm"
              onClick={() => setProfileModalOpen(false)}
            >
              <Link to="/wishlist">
                <Heart className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                Wishlist
              </Link>
            </Button>
            <Button
              asChild
              variant="outline"
              size="sm"
              onClick={() => setProfileModalOpen(false)}
            >
              <Link to="/shop">
                <ShoppingBag className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                Collection
              </Link>
            </Button>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="profile-signout-btn"
            onClick={() => {
              setProfileModalOpen(false);
              signOut();
            }}
          >
            <LogOut className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
            Sign out
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
