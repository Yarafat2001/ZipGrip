import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  BellRing,
  Check,
  CheckCircle2,
  Clock,
  Heart,
  LogOut,
  MapPin,
  Package,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Truck,
  User,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  PRICE_ALERT_CHANNEL_META,
  deleteProductPriceAlert,
  fetchMyPriceAlerts,
} from "@/lib/api/priceAlerts";
import { fetchProducts } from "@/lib/api/client";
import { fetchMyRecentOrders } from "@/lib/api/tracking";
import {
  fetchAdminOrders,
  fetchAdminOverview,
  formatPermissionLabel,
  formatRoleLabel,
  isStaffRole,
} from "@/lib/api/admin";
import { formatZoneEta, getActiveHubZones, productQueryKey } from "@/lib/api/catalogMeta";
import { cn, formatMoney } from "@/lib/utils";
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
 * Role-aware `/account` page:
 * - Internal staff (`support`, `manager`, `admin`) see a dedicated Operations Workspace
 *   with live RBAC-gated KPIs, fulfillment queue, inventory watchlist, Dhaka zone status,
 *   and permission scope — zero irrelevant consumer loyalty or wishlist clutter.
 * - Customers see their personal Member Dashboard with VIP loyalty, Quick Reorder,
 *   past order history, wishlist count, and price-drop alerts.
 */
export function AccountDashboardPage() {
  const { user, getAccessToken, hasPermission, signOut } = useAuth();
  const { tenantId, tenant } = useTenant();
  const { openTracker } = useOrderTracking();
  const { showToast } = useCart();
  const { totalCount: wishlistCount } = useWishlist();
  const queryClient = useQueryClient();

  const staff = isStaffRole(user?.role);
  const accessToken = user ? getAccessToken() : null;

  // Customer queries (strictly disabled for staff)
  const alertsQuery = useQuery({
    queryKey: ["price-alerts", tenantId, user?.userId],
    queryFn: () => fetchMyPriceAlerts(tenantId, accessToken ?? ""),
    enabled: !staff && Boolean(user && accessToken),
    staleTime: 20_000,
  });

  const customerOrdersQuery = useQuery({
    queryKey: ["my-orders", tenantId, user?.userId],
    queryFn: () => fetchMyRecentOrders(tenantId, accessToken ?? ""),
    enabled: !staff && Boolean(user && accessToken),
    staleTime: 30_000,
    retry: false,
  });

  // Staff operational queries (strictly gated by canonical RBAC permissions)
  const canOverview = Boolean(
    staff && user && accessToken && (hasPermission("staff.view") || hasPermission("orders.read"))
  );
  const canExecutive = Boolean(
    staff && user && accessToken && hasPermission("analytics.executive.view")
  );
  const canOrders = Boolean(staff && user && accessToken && hasPermission("orders.read"));
  const canCatalog = Boolean(
    staff &&
      user &&
      accessToken &&
      (hasPermission("catalog.write") || hasPermission("inventory.write"))
  );
  const canZones = Boolean(staff && user && accessToken && hasPermission("bundles.manage"));
  const canAnalytics =
    hasPermission("analytics.executive.view") || hasPermission("finance.transactions.view");
  const canUsers = hasPermission("users.manage");

  const staffOverviewQuery = useQuery({
    queryKey: ["admin-overview", tenantId, user?.userId, user?.role],
    queryFn: () => fetchAdminOverview(tenantId, accessToken ?? ""),
    enabled: canOverview,
    staleTime: 20_000,
    retry: false,
  });

  const staffOrdersQuery = useQuery({
    queryKey: ["admin-orders", tenantId, user?.userId, user?.role],
    queryFn: () => fetchAdminOrders(tenantId, accessToken ?? ""),
    enabled: canOrders,
    staleTime: 20_000,
    retry: false,
  });

  const staffProductsQuery = useQuery({
    queryKey: productQueryKey(tenantId),
    queryFn: () => fetchProducts(tenantId),
    enabled: canCatalog,
    staleTime: 60_000,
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

  // -------------------------------------------------------------------------
  // STAFF OPERATIONS WORKSPACE (Support Staff / Store Manager / Administrator)
  // -------------------------------------------------------------------------
  if (staff) {
    const overview = staffOverviewQuery.data;
    const recentStoreOrders = (staffOrdersQuery.data?.orders ?? []).slice(0, 5);
    const allProducts = staffProductsQuery.data ?? [];
    const outOfStockProducts = allProducts.filter((p) => !p.inStock);
    const activeZones = getActiveHubZones(tenant);
    const totalZones = tenant.hub.zones.length;

    const consoleShortcuts: Array<{
      to: string;
      label: string;
      description: string;
      icon: typeof BarChart3;
    }> = [];
    if (canExecutive) {
      consoleShortcuts.push({
        to: "/admin?tab=executive",
        label: "Executive BI",
        description: "Cross-department performance & approvals",
        icon: BarChart3,
      });
    } else if (canOverview) {
      consoleShortcuts.push({
        to: "/admin?tab=overview",
        label: "Department Overview",
        description: "Live SLA metrics & quick jumps",
        icon: BarChart3,
      });
    }
    if (canOrders) {
      consoleShortcuts.push({
        to: "/admin?tab=orders",
        label: "Order Fulfillment",
        description: "Advance parcel dispatch milestones",
        icon: ShoppingBag,
      });
    }
    if (canCatalog) {
      consoleShortcuts.push({
        to: "/admin?tab=catalog",
        label: hasPermission("catalog.write") ? "Commercial & Catalog" : "Stock & Warehouse",
        description: "Edit SKU prices, tags, barcodes & stock",
        icon: Package,
      });
    }
    if (canZones) {
      consoleShortcuts.push({
        to: "/admin?tab=zones",
        label: "Dhaka Delivery Zones",
        description: "Configure special-zone fees & status",
        icon: MapPin,
      });
    }
    if (canUsers) {
      consoleShortcuts.push({
        to: "/admin?tab=users",
        label: "Users & RBAC Roles",
        description: "Govern team roles & member directory",
        icon: Users,
      });
    }

    return (
      <div
        className="mx-auto max-w-[1280px] px-4 py-8 sm:px-6 lg:py-12"
        data-testid="account-dashboard-page"
      >
        {/* Staff Operations Identity Banner */}
        <div
          className="rounded-2xl border border-line bg-surface p-5 shadow-[0_10px_32px_rgba(14,24,40,0.05)] sm:p-7"
          data-testid="staff-workspace-banner"
        >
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
                  <p className="kicker-editorial text-gold-text">Operations workspace</p>
                  <span className="inline-flex items-center rounded-full border border-line-strong bg-cream px-2.5 py-0.5 font-sans text-xs font-semibold text-navy">
                    {formatRoleLabel(user.role)}
                  </span>
                </div>
                <h1 className="mt-1 truncate font-serif text-[clamp(1.75rem,3vw,2.4rem)] font-medium leading-tight tracking-[-0.02em] text-ink">
                  Welcome back, {user.fullName}
                </h1>
                <p className="mt-0.5 truncate text-sm text-secondary">
                  {user.email} · {tenant.name} ({tenant.regionLabel})
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button asChild variant="primary" size="sm" data-testid="staff-open-console-btn">
                <Link to="/admin">
                  <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.85} aria-hidden="true" />
                  Operations console
                </Link>
              </Button>
              <Button type="button" variant="secondary" size="sm" onClick={() => openTracker()}>
                <Truck className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
                Order lookup
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link to="/shop">
                  <ShoppingBag className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
                  Storefront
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

          {/* Role-Scoped Operational KPI Cards */}
          <dl className="mt-6 grid grid-cols-1 gap-3 border-t border-line pt-5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-line bg-cream/55 px-4 py-3">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-secondary">
                <BarChart3 className="h-3.5 w-3.5 text-navy" strokeWidth={1.75} aria-hidden="true" />
                {canAnalytics ? "Store revenue" : "Authorised modules"}
              </dt>
              <dd className="tabular mt-1 font-serif text-2xl font-medium text-ink">
                {canAnalytics
                  ? overview?.totalRevenue != null
                    ? formatMoney(overview.totalRevenue, tenant.currencySymbol)
                    : "…"
                  : consoleShortcuts.length}
              </dd>
            </div>

            {canOrders && (
              <div className="rounded-xl border border-line bg-cream/55 px-4 py-3">
                <dt className="flex items-center gap-1.5 text-xs font-medium text-secondary">
                  <ShoppingBag className="h-3.5 w-3.5 text-navy" strokeWidth={1.75} aria-hidden="true" />
                  Storefront orders
                </dt>
                <dd className="tabular mt-1 flex items-baseline gap-2">
                  <span className="font-serif text-2xl font-medium text-ink">
                    {overview ? overview.totalOrders : "…"}
                  </span>
                  {overview && (
                    <span className="text-xs font-medium text-secondary">
                      {overview.pendingOrders} active
                    </span>
                  )}
                </dd>
              </div>
            )}

            {canCatalog && (
              <div className="rounded-xl border border-line bg-cream/55 px-4 py-3">
                <dt className="flex items-center gap-1.5 text-xs font-medium text-secondary">
                  <Package className="h-3.5 w-3.5 text-navy" strokeWidth={1.75} aria-hidden="true" />
                  Catalog stock
                </dt>
                <dd className="tabular mt-1 flex items-baseline gap-2">
                  <span className="font-serif text-2xl font-medium text-ink">
                    {overview ? `${overview.inStockCount}/${overview.totalProducts}` : "…"}
                  </span>
                  {overview && overview.outOfStockCount > 0 ? (
                    <span className="text-xs font-semibold text-danger">
                      {overview.outOfStockCount} out
                    </span>
                  ) : (
                    <span className="text-xs font-medium text-secondary">in stock</span>
                  )}
                </dd>
              </div>
            )}

            {canZones && (
              <div className="rounded-xl border border-line bg-cream/55 px-4 py-3">
                <dt className="flex items-center gap-1.5 text-xs font-medium text-secondary">
                  <MapPin className="h-3.5 w-3.5 text-navy" strokeWidth={1.75} aria-hidden="true" />
                  Dhaka special zones
                </dt>
                <dd className="tabular mt-1 flex items-baseline gap-2">
                  <span className="font-serif text-2xl font-medium text-ink">
                    {activeZones.length}/{totalZones}
                  </span>
                  <span className="text-xs font-medium text-secondary">active</span>
                </dd>
              </div>
            )}

            <div className="rounded-xl border border-line bg-cream/55 px-4 py-3">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-secondary">
                <ShieldCheck className="h-3.5 w-3.5 text-navy" strokeWidth={1.75} aria-hidden="true" />
                Active capabilities
              </dt>
              <dd className="tabular mt-1 flex items-baseline gap-2">
                <span className="font-serif text-2xl font-medium text-ink">
                  {user.permissions.filter((p) => p.includes(".")).length}
                </span>
                <span className="text-xs font-medium text-secondary">scoped</span>
              </dd>
            </div>
          </dl>
        </div>

        {/* Main 2-Column Staff Operations Grid */}
        <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_370px]">
          <div className="space-y-8">
            {/* Live Order Fulfillment Queue */}
            {canOrders && (
              <section
                aria-labelledby="staff-fulfillment-heading"
                data-testid="staff-fulfillment-queue"
                className="rounded-2xl border border-line bg-surface p-5 sm:p-6"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
                  <div>
                    <h2
                      id="staff-fulfillment-heading"
                      className="font-serif text-2xl font-medium text-ink"
                    >
                      Live fulfillment queue
                    </h2>
                    <p className="mt-0.5 text-sm text-secondary">
                      Recent Dhaka parcels across active dispatch stages.
                    </p>
                  </div>
                  <Button asChild variant="secondary" size="sm">
                    <Link to="/admin?tab=orders">
                      Manage all orders
                      <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                    </Link>
                  </Button>
                </div>

                {staffOrdersQuery.isLoading ? (
                  <div className="mt-4 space-y-2.5" role="status" aria-live="polite">
                    <div className="h-16 animate-pulse rounded-xl bg-cream" />
                    <div className="h-16 animate-pulse rounded-xl bg-cream" />
                  </div>
                ) : recentStoreOrders.length === 0 ? (
                  <p className="mt-4 text-sm text-secondary">No orders placed yet.</p>
                ) : (
                  <ul className="mt-4 divide-y divide-line overflow-hidden rounded-xl border border-line bg-paper/45">
                    {recentStoreOrders.map((order) => {
                      const units = order.items.reduce((sum, i) => sum + i.quantity, 0);
                      return (
                        <li
                          key={order.orderNumber}
                          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="tabular font-sans text-sm font-semibold text-navy">
                                {order.orderNumber}
                              </span>
                              <span
                                className={cn(
                                  "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
                                  order.stageIndex >= 3
                                    ? "border-emerald-700/25 bg-emerald-50 text-emerald-800"
                                    : "border-[#c9ad63]/60 bg-cream-gold text-ink"
                                )}
                              >
                                {order.status}
                              </span>
                            </div>
                            <p className="mt-0.5 truncate text-xs text-secondary">
                              {order.deliveryZoneName ?? order.deliveryArea} · {units}{" "}
                              {units === 1 ? "item" : "items"} ·{" "}
                              <span className="tabular font-semibold text-ink">
                                {formatMoney(order.total, tenant.currencySymbol)}
                              </span>
                            </p>
                          </div>

                          <div className="flex items-center gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => openTracker(order.orderNumber)}
                            >
                              Track
                            </Button>
                            <Button asChild variant="secondary" size="sm">
                              <Link to="/admin?tab=orders">Update</Link>
                            </Button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            )}

            {/* Catalog & Inventory Health Watchlist (Manager / Admin) */}
            {canCatalog && (
              <section
                aria-labelledby="staff-inventory-heading"
                data-testid="staff-inventory-health"
                className="rounded-2xl border border-line bg-surface p-5 sm:p-6"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
                  <div>
                    <h2
                      id="staff-inventory-heading"
                      className="font-serif text-2xl font-medium text-ink"
                    >
                      Catalog &amp; inventory health
                    </h2>
                    <p className="mt-0.5 text-sm text-secondary">
                      Monitor stock availability, restock triggers, and SKU merchandising.
                    </p>
                  </div>
                  <Button asChild variant="secondary" size="sm">
                    <Link to="/admin?tab=catalog">
                      Edit catalog &amp; pricing
                      <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                    </Link>
                  </Button>
                </div>

                {staffProductsQuery.isLoading ? (
                  <div className="mt-4 h-20 animate-pulse rounded-xl bg-cream" />
                ) : outOfStockProducts.length === 0 ? (
                  <div className="mt-4 flex items-center gap-3 rounded-xl border border-emerald-700/25 bg-emerald-50 px-4 py-3.5 text-sm text-emerald-800">
                    <CheckCircle2 className="h-5 w-5 shrink-0" strokeWidth={1.85} aria-hidden="true" />
                    <span>
                      All <strong>{allProducts.length}</strong> catalog SKUs are currently in stock and
                      available for same-day Dhaka dispatch.
                    </span>
                  </div>
                ) : (
                  <div className="mt-4 space-y-3">
                    <div className="flex items-center gap-2 text-xs font-semibold text-danger">
                      <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.85} aria-hidden="true" />
                      {outOfStockProducts.length}{" "}
                      {outOfStockProducts.length === 1 ? "item requires" : "items require"} restock
                    </div>
                    <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-paper/45">
                      {outOfStockProducts.slice(0, 5).map((item) => (
                        <li
                          key={item.id}
                          className="flex items-center justify-between gap-3 px-4 py-3 text-sm"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium text-ink">{item.name}</p>
                            <p className="tabular text-xs text-secondary">
                              {item.subcategory} · {formatMoney(item.price, tenant.currencySymbol)}
                            </p>
                          </div>
                          <Link
                            to="/admin?tab=catalog"
                            className="shrink-0 text-xs font-semibold text-navy hover:underline"
                          >
                            Restock →
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>
            )}

            {/* Dhaka Special-Zone Dispatch Overview (Logistics / Owner) */}
            {canZones && (
              <section
                aria-labelledby="staff-zones-heading"
                data-testid="staff-dhaka-zones"
                className="rounded-2xl border border-line bg-surface p-5 sm:p-6"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
                  <div>
                    <h2
                      id="staff-zones-heading"
                      className="font-serif text-2xl font-medium text-ink"
                    >
                      Dhaka City special-zone dispatch
                    </h2>
                    <p className="mt-0.5 text-sm text-secondary">
                      Live fee schedules, SLA delivery windows, and same-day cutoffs.
                    </p>
                  </div>
                  <Button asChild variant="secondary" size="sm">
                    <Link to="/admin?tab=zones">
                      Configure zones
                      <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                    </Link>
                  </Button>
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  {tenant.hub.zones.map((zone) => (
                    <div
                      key={zone.id}
                      className="rounded-xl border border-line bg-paper/45 px-4 py-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-sans text-sm font-semibold text-ink">{zone.name}</p>
                        <span className="tabular shrink-0 font-sans text-sm font-bold text-navy">
                          {formatMoney(zone.deliveryFee, tenant.currencySymbol)}
                        </span>
                      </div>
                      <p className="mt-1 truncate text-xs text-secondary">
                        {zone.areas.join(" · ")}
                      </p>
                      <div className="mt-2 flex items-center justify-between text-xs text-muted">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3" strokeWidth={1.7} aria-hidden="true" />
                          {formatZoneEta(zone)} · Cutoff {zone.sameDayCutoff}
                        </span>
                        <span
                          className={cn(
                            "font-semibold",
                            zone.active ? "text-emerald-700" : "text-danger"
                          )}
                        >
                          {zone.active ? "Active" : "Paused"}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>

          {/* Right Sticky Column: Role Credential Card + Direct Console Navigation */}
          <aside className="space-y-6 lg:sticky lg:top-24 lg:self-start">
            <div className="relative overflow-hidden rounded-2xl border border-[#f0c400]/28 bg-gradient-to-br from-[#0c1d3e] via-[#102a5e] to-[#0a1630] p-6 text-[#fdfbf7] shadow-[0_14px_36px_rgba(10,22,48,0.24)]">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full bg-[#f0c400]/16 blur-2xl"
              />
              <p className="relative inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#f8de73]">
                <ShieldCheck className="h-3.5 w-3.5 text-[#f0c400]" strokeWidth={1.85} aria-hidden="true" />
                Operations Access
              </p>
              <h2 className="relative mt-2 font-serif text-[28px] font-medium leading-tight text-[#fdfbf7]">
                {formatRoleLabel(user.role)}
              </h2>
              {(() => {
                const displayPerms = user.permissions.filter((p) => p.includes("."));
                const list = displayPerms.length > 0 ? displayPerms : user.permissions;
                return (
                  <>
                    <p className="relative mt-1.5 text-xs leading-relaxed text-[#e6e0d4]/85">
                      {list.length} active capabilities on {tenant.name}.
                    </p>
                    <ul className="relative mt-5 space-y-2 border-t border-white/15 pt-4 text-[13px] text-[#f4f0e8]">
                      {list.map((perm) => (
                        <li key={perm} className="flex items-start gap-2">
                          <Check
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#f0c400]"
                            strokeWidth={2.2}
                            aria-hidden="true"
                          />
                          <span>{formatPermissionLabel(perm)}</span>
                        </li>
                      ))}
                    </ul>
                  </>
                );
              })()}
            </div>

            <div className="rounded-2xl border border-line bg-surface p-5">
              <h3 className="kicker-editorial text-gold-text">Quick console jump</h3>
              <ul className="mt-3 space-y-2">
                {consoleShortcuts.map((item) => {
                  const Icon = item.icon;
                  return (
                    <li key={item.to}>
                      <Link
                        to={item.to}
                        className="group flex items-center justify-between gap-3 rounded-xl border border-line bg-paper/45 px-3.5 py-2.5 transition-all hover:border-[#c9a43b]/70 hover:bg-cream/65"
                      >
                        <span className="flex min-w-0 items-center gap-3">
                          <Icon className="h-4 w-4 shrink-0 text-navy" strokeWidth={1.75} aria-hidden="true" />
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-semibold text-ink group-hover:text-navy">
                              {item.label}
                            </span>
                            <span className="block truncate text-xs text-secondary">
                              {item.description}
                            </span>
                          </span>
                        </span>
                        <ArrowUpRight
                          className="h-4 w-4 shrink-0 text-muted group-hover:text-navy"
                          strokeWidth={1.8}
                          aria-hidden="true"
                        />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          </aside>
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // CUSTOMER MEMBER DASHBOARD (VIP Loyalty, Quick Reorder, Wishlist & Alerts)
  // -------------------------------------------------------------------------
  const activeAlerts = alertsQuery.data ?? [];
  const orderCount = customerOrdersQuery.data?.length ?? 0;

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
