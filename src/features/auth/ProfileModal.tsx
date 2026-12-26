import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BellRing,
  Heart,
  LayoutDashboard,
  LogOut,
  MapPin,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Truck,
} from "lucide-react";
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
import { StaffProfilePanel } from "./StaffProfilePanel";

function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

/**
 * Role-aware signed-in Profile Slide-Over Drawer:
 * - Staff roles (Support, Store Manager, Administrator) get live store telemetry,
 *   RBAC permission scope, and direct Operations Console module deep-links.
 * - Customer accounts get ZipGrip Circle VIP rewards, Quick Reorder, and Price-Drop Alerts.
 */
export function ProfileModal() {
  const { user, profileModalOpen, setProfileModalOpen, getAccessToken, signOut } = useAuth();
  const { tenantId, tenant } = useTenant();
  const { openTracker } = useOrderTracking();
  const { showToast } = useCart();
  const queryClient = useQueryClient();

  const staff = isStaffRole(user?.role);
  const accessToken = user ? getAccessToken() : null;
  const alertsQuery = useQuery({
    queryKey: ["price-alerts", tenantId, user?.userId],
    queryFn: () => fetchMyPriceAlerts(tenantId, accessToken ?? ""),
    enabled: profileModalOpen && !staff && Boolean(user && accessToken),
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
        side="right"
        data-testid="profile-modal"
        className="w-full max-w-[460px] p-0"
      >
        {/* Compact Sticky Identity Header + Role-Valid Quick Actions */}
        <div className="shrink-0 border-b border-line bg-surface px-5 pb-4 pt-5 sm:px-6">
          <div className="flex items-center gap-3.5 pr-11">
            <div
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-navy font-sans text-base font-bold text-[#fdfbf7] ring-2 ring-[#f0c400]/55"
              aria-hidden="true"
            >
              {getInitials(user.fullName) || "Z"}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <DialogTitle className="truncate font-serif text-[22px] font-medium leading-tight tracking-[-0.015em] text-ink">
                  {user.fullName}
                </DialogTitle>
                <span className="inline-flex shrink-0 items-center rounded-full border border-line-strong bg-cream px-2 py-0.5 font-sans text-[11px] font-semibold text-navy">
                  {formatRoleLabel(user.role)}
                </span>
              </div>
              <DialogDescription className="mt-0.5 truncate text-xs text-secondary">
                {user.email} · {tenant.name}
              </DialogDescription>
            </div>
          </div>

          {staff ? (
            <>
              <div className="mt-4 grid grid-cols-2 gap-2">
                <Button
                  asChild
                  variant="primary"
                  size="sm"
                  className="h-9.5 w-full"
                  data-testid="profile-open-admin-btn"
                  onClick={() => setProfileModalOpen(false)}
                >
                  <Link to="/admin">
                    <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.85} aria-hidden="true" />
                    Operations console
                  </Link>
                </Button>

                <Button
                  asChild
                  variant="secondary"
                  size="sm"
                  className="h-9.5 w-full"
                  data-testid="profile-open-dashboard-btn"
                  onClick={() => setProfileModalOpen(false)}
                >
                  <Link to="/account">
                    <LayoutDashboard className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                    Staff workspace
                  </Link>
                </Button>
              </div>

              <div className="mt-3 flex items-center gap-4 text-xs font-medium text-secondary">
                <button
                  type="button"
                  data-testid="profile-track-orders-btn"
                  onClick={() => {
                    setProfileModalOpen(false);
                    openTracker();
                  }}
                  className="inline-flex items-center gap-1.5 transition-colors hover:text-navy"
                >
                  <Truck className="h-3.5 w-3.5 text-navy" strokeWidth={1.75} aria-hidden="true" />
                  Order lookup
                </button>
                <span aria-hidden="true" className="text-line-strong">
                  ·
                </span>
                <Link
                  to="/shop"
                  onClick={() => setProfileModalOpen(false)}
                  className="inline-flex items-center gap-1.5 transition-colors hover:text-navy"
                >
                  <ShoppingBag className="h-3.5 w-3.5 text-navy" strokeWidth={1.75} aria-hidden="true" />
                  Live storefront
                </Link>
              </div>
            </>
          ) : (
            <>
              <div className="mt-4 grid grid-cols-2 gap-2">
                <Button
                  asChild
                  variant="primary"
                  size="sm"
                  className="h-9.5 w-full"
                  data-testid="profile-open-dashboard-btn"
                  onClick={() => setProfileModalOpen(false)}
                >
                  <Link to="/account">
                    <LayoutDashboard className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                    Member dashboard
                  </Link>
                </Button>

                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="h-9.5 w-full"
                  data-testid="profile-track-orders-btn"
                  onClick={() => {
                    setProfileModalOpen(false);
                    openTracker();
                  }}
                >
                  <Truck className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
                  Track orders
                </Button>
              </div>

              <div className="mt-3 flex items-center gap-4 text-xs font-medium text-secondary">
                <Link
                  to="/wishlist"
                  onClick={() => setProfileModalOpen(false)}
                  className="inline-flex items-center gap-1.5 transition-colors hover:text-navy"
                >
                  <Heart className="h-3.5 w-3.5 text-navy" strokeWidth={1.75} aria-hidden="true" />
                  Saved wishlist
                </Link>
                <span aria-hidden="true" className="text-line-strong">
                  ·
                </span>
                <Link
                  to="/shop"
                  onClick={() => setProfileModalOpen(false)}
                  className="inline-flex items-center gap-1.5 transition-colors hover:text-navy"
                >
                  <ShoppingBag className="h-3.5 w-3.5 text-navy" strokeWidth={1.75} aria-hidden="true" />
                  Browse collection
                </Link>
              </div>
            </>
          )}
        </div>

        {/* Smooth Scrollable Role-Matched Body */}
        <div className="scrollbar-refined flex-1 space-y-6 overflow-y-auto px-5 py-5 sm:px-6">
          {staff ? (
            <StaffProfilePanel
              enabled={profileModalOpen}
              onNavigate={() => setProfileModalOpen(false)}
            />
          ) : (
            <>
              <LoyaltyRewardsWidget />

              <QuickReorderSection
                variant="compact"
                enabled={profileModalOpen}
                onNavigate={() => setProfileModalOpen(false)}
                onReorderComplete={() => setProfileModalOpen(false)}
              />

              {/* Active Price-Drop Alerts */}
              <div className="border-t border-line pt-5" data-testid="profile-price-alerts">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-secondary">
                    <BellRing className="h-3.5 w-3.5 text-gold-text" strokeWidth={1.75} aria-hidden="true" />
                    Price-drop alerts
                  </h3>
                  <span className="tabular text-xs font-semibold text-navy">
                    {activeAlerts.length} active
                  </span>
                </div>

                {activeAlerts.length === 0 ? (
                  <p className="mt-2.5 rounded-xl border border-line bg-surface px-3.5 py-3 text-xs leading-relaxed text-secondary">
                    No alerts yet. Open any product to watch for a private price drop.
                  </p>
                ) : (
                  <ul className="mt-3 divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
                    {activeAlerts.map((alert) => (
                      <li
                        key={alert.id}
                        className="flex items-center gap-3 px-3.5 py-2.5 text-xs"
                        data-testid={`profile-alert-item-${alert.productId}`}
                      >
                        <img
                          src={alert.productImageUrl}
                          alt={alert.productName}
                          width={40}
                          height={40}
                          loading="lazy"
                          decoding="async"
                          className="h-10 w-10 shrink-0 rounded-lg border border-line object-cover"
                        />
                        <div className="min-w-0 flex-1">
                          <Link
                            to={`/product/${alert.productId}`}
                            onClick={() => setProfileModalOpen(false)}
                            className="block truncate text-[13px] font-semibold text-navy hover:underline focus-visible:outline-2 focus-visible:outline-navy"
                          >
                            {alert.productName}
                          </Link>
                          <p className="tabular text-xs text-secondary">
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
            </>
          )}
        </div>

        {/* Sticky Footer Bar: Active Delivery Hub & 1-Click Sign Out */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-line bg-surface px-5 py-3.5 sm:px-6">
          <span className="inline-flex min-w-0 items-center gap-1.5 truncate font-sans text-xs text-secondary">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-navy" strokeWidth={1.75} aria-hidden="true" />
            <span className="truncate">
              {tenant.regionLabel} · {staff ? "Operations Active" : "Active"}
            </span>
          </span>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="profile-signout-btn"
            className="shrink-0 text-secondary hover:text-danger"
            onClick={() => {
              setProfileModalOpen(false);
              signOut();
            }}
          >
            <LogOut className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            Sign out
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
