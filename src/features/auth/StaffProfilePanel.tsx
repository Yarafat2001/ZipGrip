import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowUpRight,
  BarChart3,
  Check,
  MapPin,
  Megaphone,
  MessageSquare,
  Package,
  Receipt,
  ShieldCheck,
  ShoppingBag,
  Users,
} from "lucide-react";
import {
  fetchAdminOverview,
  formatPermissionLabel,
  formatRoleLabel,
} from "@/lib/api/admin";
import { getActiveHubZones } from "@/lib/api/catalogMeta";
import { formatMoney } from "@/lib/utils";
import { useTenant } from "@/features/tenant/TenantContext";
import { useAuth } from "./AuthContext";

interface StaffProfilePanelProps {
  enabled: boolean;
  onNavigate: () => void;
}

/**
 * Operations-focused profile drawer body for internal staff roles
 * (Support Staff, Store Manager, Administrator). Replaces consumer loyalty /
 * personal wishlist widgets with live RBAC-scoped store telemetry and direct
 * deep-links into the Role & Operations Console.
 */
export function StaffProfilePanel({ enabled, onNavigate }: StaffProfilePanelProps) {
  const { user, getAccessToken, hasPermission } = useAuth();
  const { tenantId, tenant } = useTenant();
  const token = user ? getAccessToken() : null;

  const canOverview = Boolean(
    user && token && (hasPermission("staff.view") || hasPermission("orders.read"))
  );
  const canExecutive = hasPermission("analytics.executive.view");
  const canCatalog = hasPermission("catalog.write") || hasPermission("inventory.write");
  const canCampaigns = hasPermission("bundles.manage");
  const canInbox = hasPermission("tickets.manage");
  const canOrders = hasPermission("orders.read");
  const canZones = hasPermission("bundles.manage");
  const canCod = hasPermission("cod.collection.record") || hasPermission("finance.reconcile");
  const canFinance = hasPermission("finance.transactions.view");
  const canUsers = hasPermission("users.manage");

  const overviewQuery = useQuery({
    queryKey: ["admin-overview", tenantId, user?.userId, user?.role],
    queryFn: () => fetchAdminOverview(tenantId, getAccessToken() ?? ""),
    enabled: enabled && canOverview,
    staleTime: 20_000,
    retry: false,
  });

  if (!user) return null;

  const overview = overviewQuery.data;
  const activeZones = getActiveHubZones(tenant);
  const totalZones = tenant.hub.zones.length;

  const quickLinks: Array<{
    to: string;
    label: string;
    meta: string;
    icon: typeof BarChart3;
    testId: string;
  }> = [];

  if (canExecutive) {
    quickLinks.push({
      to: "/admin?tab=executive",
      label: "Executive Intelligence",
      meta: "Cross-department KPIs & approvals",
      icon: BarChart3,
      testId: "staff-shortcut-executive",
    });
  }
  if (canCatalog) {
    quickLinks.push({
      to: "/admin?tab=catalog",
      label: hasPermission("catalog.write") ? "Commercial & Catalog" : "Stock & Warehouse",
      meta: overview
        ? overview.outOfStockCount > 0
          ? `${overview.outOfStockCount} out of stock · ${overview.totalProducts} SKUs`
          : `${overview.inStockCount}/${overview.totalProducts} SKUs in stock`
        : "Edit pricing & availability",
      icon: Package,
      testId: "staff-shortcut-catalog",
    });
  }
  if (canCampaigns) {
    quickLinks.push({
      to: "/admin?tab=campaigns",
      label: "Marketing Campaigns",
      meta: "Commercial-gated demand generation",
      icon: Megaphone,
      testId: "staff-shortcut-campaigns",
    });
  }
  if (canInbox) {
    quickLinks.push({
      to: "/admin?tab=inbox",
      label: "Unified Inbox",
      meta: "Customer replies & draft orders",
      icon: MessageSquare,
      testId: "staff-shortcut-inbox",
    });
  }
  if (canOrders) {
    quickLinks.push({
      to: "/admin?tab=orders",
      label: "Order Fulfillment Queue",
      meta: overview
        ? overview.pendingOrders > 0
          ? `${overview.pendingOrders} active pending`
          : "All orders fulfilled"
        : "Update dispatch stages",
      icon: ShoppingBag,
      testId: "staff-shortcut-orders",
    });
  }
  if (canZones) {
    quickLinks.push({
      to: "/admin?tab=zones",
      label: "Dhaka Delivery Zones",
      meta: `${activeZones.length} of ${totalZones} special zones active`,
      icon: MapPin,
      testId: "staff-shortcut-zones",
    });
  }
  if (canCod) {
    quickLinks.push({
      to: "/admin?tab=cod",
      label: "COD Settlement",
      meta: "Courier collection & bank remittance",
      icon: Receipt,
      testId: "staff-shortcut-cod",
    });
  }
  if (canFinance) {
    quickLinks.push({
      to: "/admin?tab=finance",
      label: "Finance & P&L",
      meta: "Revenue, COGS & operating expenses",
      icon: Receipt,
      testId: "staff-shortcut-finance",
    });
  }
  if (canUsers) {
    quickLinks.push({
      to: "/admin?tab=users",
      label: "Users & Role Governance",
      meta: overview?.userCount != null ? `${overview.userCount} accounts` : "Manage team access",
      icon: Users,
      testId: "staff-shortcut-users",
    });
  }

  return (
    <div className="space-y-5" data-testid="staff-profile-panel">
      {/* Executive Role & Role-Scoped Telemetry Card */}
      <div className="relative overflow-hidden rounded-2xl border border-[#f0c400]/28 bg-gradient-to-br from-[#0c1d3e] via-[#102a5e] to-[#0a1630] p-5 text-[#fdfbf7] shadow-[0_14px_36px_rgba(10,22,48,0.24)]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full bg-[#f0c400]/16 blur-2xl"
        />

        <div className="relative flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#f8de73]">
              <ShieldCheck className="h-3.5 w-3.5 text-[#f0c400]" strokeWidth={1.85} aria-hidden="true" />
              Operations Access · {tenant.regionLabel}
            </p>
            <h3 className="mt-1.5 font-serif text-[24px] font-medium leading-tight tracking-[-0.015em] text-[#fdfbf7]">
              {formatRoleLabel(user.role)}
            </h3>
          </div>

          {(canExecutive || canFinance) && overview?.totalRevenue != null ? (
            <div className="text-left sm:text-right">
              <p className="tabular font-sans text-2xl font-bold leading-none text-[#f0c400]">
                {formatMoney(overview.totalRevenue, tenant.currencySymbol)}
              </p>
              <p className="mt-1 text-[11px] text-[#e6e0d4]/85">Store revenue</p>
            </div>
          ) : (
            <div className="text-left sm:text-right">
              <p className="tabular font-sans text-2xl font-bold leading-none text-[#f0c400]">
                {quickLinks.length}
              </p>
              <p className="mt-1 text-[11px] text-[#e6e0d4]/85">Active modules</p>
            </div>
          )}
        </div>

        {/* Role-Scoped 2-col Operational Telemetry */}
        <dl className="relative mt-4 grid grid-cols-2 gap-2.5 border-t border-white/15 pt-4">
          {canCatalog && (
            <div className="rounded-xl bg-white/8 px-3 py-2">
              <dt className="text-[11px] text-[#e6e0d4]/80">Catalog stock</dt>
              <dd className="tabular mt-0.5 text-sm font-semibold text-[#fdfbf7]">
                {overview ? `${overview.inStockCount} / ${overview.totalProducts} live` : "Loading…"}
              </dd>
            </div>
          )}
          {canOrders && (
            <div className="rounded-xl bg-white/8 px-3 py-2">
              <dt className="text-[11px] text-[#e6e0d4]/80">Active orders</dt>
              <dd className="tabular mt-0.5 text-sm font-semibold text-[#fdfbf7]">
                {overview ? `${overview.pendingOrders} pending / ${overview.totalOrders}` : "Loading…"}
              </dd>
            </div>
          )}
          {canZones && (
            <div className="rounded-xl bg-white/8 px-3 py-2">
              <dt className="text-[11px] text-[#e6e0d4]/80">Dhaka zones</dt>
              <dd className="tabular mt-0.5 text-sm font-semibold text-[#f8de73]">
                {activeZones.length} / {totalZones} active
              </dd>
            </div>
          )}
          <div className="rounded-xl bg-white/8 px-3 py-2">
            <dt className="text-[11px] text-[#e6e0d4]/80">Authorised scope</dt>
            <dd className="tabular mt-0.5 text-sm font-semibold text-[#fdfbf7]">
              {user.permissions.filter((p) => p.includes(".")).length} capabilities
            </dd>
          </div>
        </dl>
      </div>

      {/* Role-Gated Quick Operations Shortcuts */}
      <div>
        <h4 className="kicker-editorial text-gold-text">Operational modules</h4>
        <ul className="mt-2.5 space-y-2">
          {quickLinks.map((item) => {
            const Icon = item.icon;
            return (
              <li key={item.to}>
                <Link
                  to={item.to}
                  data-testid={item.testId}
                  onClick={onNavigate}
                  className="group flex items-center justify-between gap-3 rounded-xl border border-line bg-surface px-3.5 py-3 transition-all hover:border-[#c9a43b]/70 hover:bg-cream/55 focus-visible:outline-2 focus-visible:outline-navy"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line bg-cream text-navy">
                      <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate font-sans text-[13.5px] font-semibold text-ink group-hover:text-navy">
                        {item.label}
                      </span>
                      <span className="block truncate font-sans text-xs text-secondary">
                        {item.meta}
                      </span>
                    </span>
                  </span>
                  <ArrowUpRight
                    className="h-4 w-4 shrink-0 text-muted transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-navy"
                    strokeWidth={1.8}
                    aria-hidden="true"
                  />
                </Link>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Authorized Capabilities (canonical dot-capabilities, clean human labels) */}
      {(() => {
        const displayPerms = user.permissions.filter((p) => p.includes("."));
        const list = displayPerms.length > 0 ? displayPerms : user.permissions;
        return (
          <div className="rounded-xl border border-line bg-surface p-4">
            <div className="flex items-center justify-between gap-2">
              <h4 className="kicker-editorial text-gold-text">Included access</h4>
              <span className="tabular text-xs font-semibold text-navy">
                {list.length} active
              </span>
            </div>
            <ul className="mt-3 space-y-2 text-[13px] leading-snug text-secondary">
              {list.map((perm) => (
                <li key={perm} className="flex items-start gap-2">
                  <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gold-text" strokeWidth={2.2} aria-hidden="true" />
                  <span>{formatPermissionLabel(perm)}</span>
                </li>
              ))}
            </ul>
          </div>
        );
      })()}
    </div>
  );
}
