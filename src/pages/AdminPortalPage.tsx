import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  BarChart3,
  Barcode,
  Bell,
  Check,
  Lock,
  LogOut,
  MapPin,
  Megaphone,
  MessageSquare,
  Minus,
  Package,
  Plus,
  Receipt,
  RefreshCw,
  ScanBarcode,
  Search,
  ShoppingBag,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { fetchProducts } from "@/lib/api/client";
import {
  formatZoneEta,
  getProductAvailableQty,
  getProductStockStatus,
  productQueryKey,
  type Product,
} from "@/lib/api/catalogMeta";
import { resolveProductImageUrl } from "@/lib/mediaAssets";
import {
  STOCK_ADJUST_REASONS,
  adjustAdminProductStock,
  fetchAdminOrders,
  fetchAdminOverview,
  fetchBootstrapStatus,
  formatRoleLabel,
  updateAdminHubZone,
  updateAdminOrderStatus,
  updateAdminProduct,
  verifyAdminOrder,
  type StockAdjustReason,
} from "@/lib/api/admin";
import { BrandLogo } from "@/components/BrandLogo";
import { findProductByScan, getProductSku } from "@/lib/barcode";
import { BarcodeLabel } from "@/components/BarcodeLabel";
import { BarcodeScannerModal } from "@/components/BarcodeScannerModal";
import { cn, formatMoney } from "@/lib/utils";
import { useTenant } from "@/features/tenant/TenantContext";
import { useAuth } from "@/features/auth/AuthContext";
import { Can, useAnyPermission, usePermission } from "@/features/auth/Can";
import { useCart } from "@/features/checkout/CartContext";
import { RoleSlaKpiStrip } from "@/features/admin/RoleSlaKpiStrip";
import { StockStatusPill } from "@/features/admin/StockStatusPill";
import { TeamManagementPanel } from "@/features/admin/TeamManagementPanel";
import {
  AddCommercialProductPanel,
  CodReconciliationPanel,
  FinanceWorkspacePanel,
  MarketingCampaignsPanel,
  OwnerExecutivePanel,
  UnifiedInboxPanel,
  WarehouseFulfilmentPanel,
} from "@/features/admin/DepartmentStagePanels";
import { WorkCentrePanel } from "@/features/admin/WorkCentrePanel";
import { ProductMasterStudioPanel } from "@/features/admin/ProductMasterStudioPanel";

type ConsoleTab =
  | "work_centre"
  | "overview"
  | "executive"
  | "orders"
  | "catalog"
  | "zones"
  | "campaigns"
  | "inbox"
  | "cod"
  | "finance"
  | "users";

function isConsoleTab(value: string | null): value is ConsoleTab {
  return (
    value === "work_centre" ||
    value === "overview" ||
    value === "executive" ||
    value === "orders" ||
    value === "catalog" ||
    value === "zones" ||
    value === "campaigns" ||
    value === "inbox" ||
    value === "cod" ||
    value === "finance" ||
    value === "users"
  );
}

export function AdminPortalPage() {
  const { tenantId, tenant } = useTenant();
  const { user, getAccessToken, signOut } = useAuth();
  const { showToast } = useCart();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialTab = searchParams.get("tab");
  const [tab, setTabState] = useState<ConsoleTab>(isConsoleTab(initialTab) ? initialTab : "overview");

  const setTab = (next: ConsoleTab) => {
    setTabState(next);
    setSearchParams(
      (prev) => {
        const updated = new URLSearchParams(prev);
        updated.set("tab", next);
        return updated;
      },
      { replace: true }
    );
  };

  useEffect(() => {
    const param = searchParams.get("tab");
    if (isConsoleTab(param) && param !== tab) {
      setTabState(param);
    }
  }, [searchParams, tab]);

  const [editingPrice, setEditingPrice] = useState<Record<number, string>>({});
  const [editingTag, setEditingTag] = useState<Record<number, string>>({});
  const [editingZoneFee, setEditingZoneFee] = useState<Record<string, string>>({});
  const [stockReason, setStockReason] = useState<StockAdjustReason>("Restock");
  const [exactStockProduct, setExactStockProduct] = useState<Product | null>(null);
  const [exactStockQty, setExactStockQty] = useState("");
  const [exactStockThreshold, setExactStockThreshold] = useState("");
  const [exactStockReason, setExactStockReason] = useState<StockAdjustReason>("Correction");
  const [exactStockNote, setExactStockNote] = useState("");
  const [scannerOpen, setScannerOpen] = useState(false);
  const [auditedProductId, setAuditedProductId] = useState<number | null>(null);
  const [barcodeProduct, setBarcodeProduct] = useState<Product | null>(null);
  const [orderSearch, setOrderSearch] = useState("");
  const [orderStageFilter, setOrderStageFilter] = useState<string>("all");
  const [catalogSearch, setCatalogSearch] = useState("");
  const [catalogFilter, setCatalogFilter] = useState<"all" | "in_stock" | "low_stock" | "out_of_stock">("all");
  const [catalogView, setCatalogView] = useState<"table" | "studio" | "warehouse">("table");

  const accessToken = user ? getAccessToken() : null;

  // Dynamic capability checks (zero hardcoded role-name page switches)
  const hasAnyOpsAccess = useAnyPermission([
    "orders.read",
    "catalog.write",
    "inventory.write",
    "bundles.manage",
    "tickets.manage",
    "refunds.request",
    "cod.collection.record",
    "finance.reconcile",
    "finance.transactions.view",
    "analytics.executive.view",
    "staff.view",
    "users.manage",
  ]);
  const canOverview = Boolean(
    user && accessToken && useAnyPermission(["staff.view", "orders.read"])
  );
  const canExecutive = Boolean(user && accessToken && usePermission("analytics.executive.view"));
  const canOrders = Boolean(user && accessToken && usePermission("orders.read"));
  const canEditCatalog = Boolean(user && accessToken && usePermission("catalog.write"));
  const canAdjustStock = Boolean(user && accessToken && usePermission("inventory.write"));
  const canCatalog = canEditCatalog || canAdjustStock;
  const canZones = Boolean(
    user && accessToken && useAnyPermission(["bundles.manage", "shipments.update"])
  );
  const canCampaigns = Boolean(user && accessToken && usePermission("bundles.manage"));
  const canInbox = Boolean(user && accessToken && usePermission("tickets.manage"));
  const canCod = Boolean(
    user &&
      accessToken &&
      useAnyPermission(["cod.collection.record", "finance.reconcile"])
  );
  const canFinance = Boolean(user && accessToken && usePermission("finance.transactions.view"));
  const canUsers = Boolean(user && accessToken && usePermission("users.manage"));

  const bootstrapQuery = useQuery({
    queryKey: ["admin-bootstrap-status", tenantId],
    queryFn: () => fetchBootstrapStatus(tenantId),
    staleTime: 15_000,
  });

  const availableTabs = useMemo(() => {
    const list: Array<{
      id: ConsoleTab;
      label: string;
      group: "Workspace" | "Demand & Care" | "Fulfilment & Finance" | "Governance";
      icon: typeof BarChart3;
    }> = [];
    if (hasAnyOpsAccess) {
      list.push({ id: "work_centre", label: "Work Centre", group: "Workspace", icon: BarChart3 });
    }
    if (canOverview) list.push({ id: "overview", label: "Overview", group: "Workspace", icon: BarChart3 });
    if (canExecutive) list.push({ id: "executive", label: "Executive BI", group: "Workspace", icon: BarChart3 });
    if (canEditCatalog || canCatalog) {
      list.push({
        id: "catalog",
        label: canEditCatalog ? "Commercial & Catalog" : "Stock & Warehouse",
        group: "Demand & Care",
        icon: Package,
      });
    }
    if (canCampaigns) list.push({ id: "campaigns", label: "Campaigns", group: "Demand & Care", icon: Megaphone });
    if (canInbox) list.push({ id: "inbox", label: "Unified Inbox", group: "Demand & Care", icon: MessageSquare });
    if (canOrders) list.push({ id: "orders", label: "Orders", group: "Fulfilment & Finance", icon: ShoppingBag });
    if (canZones) list.push({ id: "zones", label: "Delivery Zones", group: "Fulfilment & Finance", icon: MapPin });
    if (canCod) list.push({ id: "cod", label: "COD Settlement", group: "Fulfilment & Finance", icon: Receipt });
    if (canFinance) list.push({ id: "finance", label: "Finance & P&L", group: "Fulfilment & Finance", icon: Receipt });
    if (canUsers) list.push({ id: "users", label: "Team & Access", group: "Governance", icon: Users });
    return list;
  }, [canOverview, canExecutive, canEditCatalog, canCatalog, canCampaigns, canInbox, canOrders, canZones, canCod, canFinance, canUsers]);

  useEffect(() => {
    if (availableTabs.length > 0 && !availableTabs.some((t) => t.id === tab)) {
      setTab(availableTabs[0]!.id);
    }
  }, [availableTabs, tab]);

  const overviewQuery = useQuery({
    queryKey: ["admin-overview", tenantId, user?.userId, user?.role],
    queryFn: () => fetchAdminOverview(tenantId, accessToken ?? ""),
    enabled: canOverview,
  });

  const ordersQuery = useQuery({
    queryKey: ["admin-orders", tenantId, user?.userId, user?.role],
    queryFn: () => fetchAdminOrders(tenantId, accessToken ?? ""),
    enabled: canOrders && tab === "orders",
  });

  const productsQuery = useQuery({
    queryKey: productQueryKey(tenantId),
    queryFn: () => fetchProducts(tenantId),
    staleTime: 60_000,
    enabled: (canCatalog || canOrders || canCampaigns) && (tab === "catalog" || tab === "orders" || tab === "campaigns"),
  });

  const statusMutation = useMutation({
    mutationFn: ({ orderNumber, stageIndex }: { orderNumber: string; stageIndex: number }) =>
      updateAdminOrderStatus(tenantId, getAccessToken() ?? "", orderNumber, stageIndex),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ["admin-orders", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["admin-overview", tenantId] });
      showToast(`Order ${updated.orderNumber} updated to ${updated.status}`);
    },
    onError: (err) => {
      showToast(err instanceof Error ? err.message : "Could not update order status");
    },
  });

  const verifyOrderMutation = useMutation({
    mutationFn: ({ orderNumber, decision }: { orderNumber: string; decision: "confirmed" | "on_hold" }) =>
      verifyAdminOrder(tenantId, getAccessToken() ?? "", orderNumber, decision),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ["admin-orders", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["admin-overview", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["wc-tasks", tenantId] });
      showToast(`Order ${updated.orderNumber} → ${updated.status}`);
    },
    onError: (err) => {
      showToast(err instanceof Error ? err.message : "Could not verify order");
    },
  });

  const productMutation = useMutation({
    mutationFn: ({
      productId,
      patch,
    }: {
      productId: number;
      patch: { inStock?: boolean; price?: number; tag?: string };
    }) => updateAdminProduct(tenantId, getAccessToken() ?? "", productId, patch),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: productQueryKey(tenantId) });
      void queryClient.invalidateQueries({ queryKey: ["admin-overview", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["admin-audit-logs", tenantId] });
      setEditingPrice((prev) => {
        const next = { ...prev };
        delete next[updated.id];
        return next;
      });
      setEditingTag((prev) => {
        const next = { ...prev };
        delete next[updated.id];
        return next;
      });
      const notified = updated.notifiedCount ?? 0;
      showToast(
        notified > 0
          ? `Updated ${updated.name} · Notified ${notified} waiting shopper${notified === 1 ? "" : "s"}`
          : `Updated ${updated.name}`
      );
    },
    onError: (err) => {
      showToast(err instanceof Error ? err.message : "Could not update product");
    },
  });

  // Optimistic TanStack Query stock quantity mutation
  const stockAdjustMutation = useMutation({
    mutationFn: ({
      productId,
      mode,
      quantity,
      reason,
      note,
      lowStockThreshold,
    }: {
      productId: number;
      mode: "delta" | "set";
      quantity: number;
      reason: StockAdjustReason;
      note?: string;
      lowStockThreshold?: number;
    }) =>
      adjustAdminProductStock(tenantId, getAccessToken() ?? "", productId, {
        mode,
        quantity,
        reason,
        note,
        lowStockThreshold,
      }),
    onMutate: async (vars) => {
      await queryClient.cancelQueries({ queryKey: productQueryKey(tenantId) });
      const previous = queryClient.getQueryData<Product[]>(productQueryKey(tenantId));
      if (previous) {
        queryClient.setQueryData<Product[]>(
          productQueryKey(tenantId),
          previous.map((item) => {
            if (item.id !== vars.productId) return item;
            const currentOnHand = item.onHandQty ?? getProductAvailableQty(item);
            const reserved = item.reservedQty ?? 0;
            const nextOnHand = Math.max(
              reserved,
              vars.mode === "set" ? vars.quantity : currentOnHand + vars.quantity
            );
            const nextThreshold = vars.lowStockThreshold ?? item.lowStockThreshold ?? 6;
            const nextAvailable = Math.max(0, nextOnHand - reserved);
            const nextStatus =
              nextAvailable <= 0
                ? "out_of_stock"
                : nextAvailable <= nextThreshold
                  ? "low_stock"
                  : "in_stock";
            return {
              ...item,
              onHandQty: nextOnHand,
              lowStockThreshold: nextThreshold,
              availableQty: nextAvailable,
              stockStatus: nextStatus,
              inStock: nextAvailable > 0,
            };
          })
        );
      }
      return { previous };
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.previous) {
        queryClient.setQueryData(productQueryKey(tenantId), ctx.previous);
      }
      showToast(err instanceof Error ? err.message : "Could not adjust stock quantity");
    },
    onSuccess: (updated, vars) => {
      queryClient.setQueryData<Product[]>(productQueryKey(tenantId), (curr) =>
        curr ? curr.map((item) => (item.id === updated.id ? { ...item, ...updated } : item)) : curr
      );
      setExactStockProduct(null);
      const avail = getProductAvailableQty(updated);
      showToast(`${updated.name}: ${avail} available (${vars.reason})`);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: productQueryKey(tenantId) });
      void queryClient.invalidateQueries({ queryKey: ["admin-overview", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["admin-audit-logs", tenantId] });
    },
  });

  const zoneMutation = useMutation({
    mutationFn: ({
      zoneId,
      patch,
    }: {
      zoneId: string;
      patch: { active?: boolean; deliveryFee?: number };
    }) => updateAdminHubZone(tenantId, getAccessToken() ?? "", zoneId, patch),
    onSuccess: (_hub, vars) => {
      void queryClient.invalidateQueries({ queryKey: ["tenant-config", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["tenants"] });
      setEditingZoneFee((prev) => {
        const next = { ...prev };
        delete next[vars.zoneId];
        return next;
      });
      showToast("Updated Dhaka special delivery zone");
    },
    onError: (err) => {
      showToast(err instanceof Error ? err.message : "Could not update delivery zone");
    },
  });

  const rolesList = bootstrapQuery.data?.roles ?? [];
  const catalogProducts = productsQuery.data ?? [];
  const productById = useMemo(
    () => new Map(catalogProducts.map((p) => [p.id, p])),
    [catalogProducts]
  );
  const auditedProduct =
    auditedProductId !== null
      ? catalogProducts.find((p) => p.id === auditedProductId) ?? null
      : null;

  const handleInventoryScan = (code: string) => {
    const match = findProductByScan(code, catalogProducts, tenantId);
    if (!match) {
      showToast(`No catalog item matched "${code}"`);
      return;
    }
    setAuditedProductId(match.id);
    showToast(`Loaded ${match.name} (${getProductSku(tenantId, match.id)}) for audit`);
  };

  const openExactStockModal = (prod: Product) => {
    setExactStockProduct(prod);
    setExactStockQty(String(prod.onHandQty ?? getProductAvailableQty(prod)));
    setExactStockThreshold(String(prod.lowStockThreshold ?? 6));
    setExactStockReason("Correction");
    setExactStockNote("");
  };

  const handleExactStockSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!exactStockProduct) return;
    const parsedQty = Number.parseInt(exactStockQty, 10);
    const parsedThreshold = Number.parseInt(exactStockThreshold, 10);
    if (!Number.isFinite(parsedQty) || parsedQty < 0) return;
    stockAdjustMutation.mutate({
      productId: exactStockProduct.id,
      mode: "set",
      quantity: parsedQty,
      reason: exactStockReason,
      note: exactStockNote.trim() || undefined,
      lowStockThreshold: Number.isFinite(parsedThreshold) ? parsedThreshold : undefined,
    });
  };

  const userInitials = (user?.fullName ?? "ZG")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <div className="min-h-screen bg-paper">
      {/* Independent Operations Hub Header (separate from storefront navigation) */}
      <header className="sticky top-0 z-30 border-b border-line bg-surface/95 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-[1760px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <Link to="/admin" className="flex items-center gap-2.5">
              <BrandLogo />
            </Link>
            <span aria-hidden="true" className="h-5 w-px bg-line-strong" />
            <span className="rounded-full border border-gold/45 bg-cream-gold px-2.5 py-0.5 font-sans text-xs font-semibold text-navy-deep">
              Operations Hub
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              to="/"
              className="btn-ivory-luminous inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 font-sans text-xs font-semibold text-navy-deep"
            >
              <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
              Storefront
            </Link>

            {user && (
              <>
                <span
                  aria-label="Notifications"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-line bg-cream text-navy-deep"
                >
                  <Bell className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="flex items-center gap-2 rounded-full border border-line-strong bg-cream/65 py-1 pl-1.5 pr-3">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-navy font-sans text-[11px] font-bold text-white">
                    {userInitials}
                  </span>
                  <div className="text-left leading-tight">
                    <div className="font-sans text-xs font-semibold text-navy-deep">
                      {user.fullName}
                    </div>
                    <div
                      data-testid="ops-role-badge"
                      className="font-sans text-[11px] text-secondary"
                    >
                      {formatRoleLabel(user.role)}
                    </div>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => signOut()}
                  className="rounded-full"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  Sign out
                </Button>
              </>
            )}
          </div>
        </div>
      </header>

      <div className="mx-auto w-full max-w-[1760px] px-4 py-5 sm:px-6 lg:px-8">
        {user && hasAnyOpsAccess && (
          <section className="mb-5 rounded-2xl border border-line bg-surface px-5 py-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="kicker-editorial text-gold-text">{tenant.name} · {formatRoleLabel(user.role)}</p>
                <h1 className="mt-0.5 font-serif text-[clamp(1.45rem,2.4vw,1.95rem)] font-medium leading-tight tracking-[-0.02em] text-navy-deep">
                  Welcome, {user.fullName}
                </h1>
              </div>
              <div className="flex items-center gap-3">
                <div className="rounded-xl border border-line bg-cream/65 px-3.5 py-2 text-right">
                  <p className="font-sans text-[10px] font-semibold uppercase tracking-wider text-muted">
                    Authorised Capabilities
                  </p>
                  <p className="tabular font-sans text-xs font-bold text-navy-deep">
                    {user.permissions?.length ?? 0} active permissions · {availableTabs.length} modules
                  </p>
                </div>
              </div>
            </div>
          </section>
        )}

      {/* Signed out state */}
      {!user && (
        <section className="mx-auto mt-10 max-w-md rounded-2xl border border-line bg-surface p-8 text-center">
          <Lock className="mx-auto h-9 w-9 text-navy" strokeWidth={1.6} aria-hidden="true" />
          <h2 className="mt-4 font-sans text-xl font-semibold text-navy-deep">
            Sign in to continue
          </h2>
          <p className="mt-2 font-sans text-sm text-secondary">
            Sign in with your team account to access your authorised Operations Hub workspace.
          </p>
          <Button asChild variant="primary" className="mt-6">
            <Link to="/login" state={{ from: "/admin" }}>
              Sign in
            </Link>
          </Button>
        </section>
      )}

      {/* Customer / non-operations account notice */}
      {user && !hasAnyOpsAccess && (
        <section className="mx-auto mt-8 max-w-2xl rounded-2xl border border-line bg-surface p-7">
          <div className="flex items-start gap-3.5">
            <Lock className="mt-0.5 h-5 w-5 shrink-0 text-navy" strokeWidth={1.8} aria-hidden="true" />
            <div>
              <h2 className="font-sans text-lg font-semibold text-navy-deep">
                Team access required
              </h2>
              <p className="mt-1 font-sans text-sm text-secondary">
                You&apos;re signed in as <strong className="text-ink">{formatRoleLabel(user.role)}</strong>.
                Ask your store administrator if you need access to the Operations Hub.
              </p>
            </div>
          </div>

          {rolesList.length > 0 && (
            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              {rolesList.map((role) => (
                <div key={role.id} className="rounded-xl border border-line bg-cream/55 p-4">
                  <p className="font-sans text-sm font-semibold text-navy-deep">{role.label}</p>
                  <p className="mt-1 font-sans text-xs leading-relaxed text-secondary">
                    {role.description}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Authorized Operations Workspace */}
      {user && hasAnyOpsAccess && availableTabs.length > 0 && (
        <div className="space-y-5">
          {/* Role-Scoped SLA KPI Strip */}
          <RoleSlaKpiStrip
            metrics={overviewQuery.data?.slaMetrics}
            loading={overviewQuery.isLoading}
            roleLabel={formatRoleLabel(user.role)}
          />

          <div className="grid gap-6 lg:grid-cols-[248px_minmax(0,1fr)] lg:items-start">
            {/* Desktop Sticky Operations Sidebar + Mobile Horizontal Pills */}
            <aside className="lg:sticky lg:top-[76px]">
              <nav
                aria-label="Operations Hub sections"
                className="flex flex-wrap gap-2 rounded-2xl border border-line bg-surface p-3 lg:flex-col lg:gap-1"
              >
                {(["Workspace", "Demand & Care", "Fulfilment & Finance", "Governance"] as const).map((groupName) => {
                  const groupItems = availableTabs.filter((item) => item.group === groupName);
                  if (groupItems.length === 0) return null;
                  return (
                    <div key={groupName} className="contents lg:block lg:pb-2 lg:last:pb-0">
                      <p className="hidden px-2.5 pb-1 pt-2 font-sans text-[10px] font-semibold uppercase tracking-[0.12em] text-muted first:pt-0.5 lg:block">
                        {groupName}
                      </p>
                      <div className="contents lg:flex lg:flex-col lg:gap-0.5">
                        {groupItems.map((item) => {
                          const Icon = item.icon;
                          const active = tab === item.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => setTab(item.id)}
                              data-testid={`admin-tab-${item.id}`}
                              className={cn(
                                "inline-flex min-h-9 items-center gap-2.5 rounded-xl px-3 font-sans text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-navy lg:w-full lg:justify-start",
                                active
                                  ? "bg-navy text-[#fdfbf7] shadow-sm"
                                  : "text-secondary hover:bg-cream hover:text-navy-deep"
                              )}
                            >
                              <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
                              <span className="truncate">{item.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </nav>
            </aside>

            <div className="min-w-0 space-y-5">
              {/* Role-Based Job Performance & Workflow Handoff Channel */}
              {(() => {
                const channels: Record<string, { stage: string; flow: string; target: string }> = {
                  commercial_sourcing: {
                    stage: "Stage 1 · Commercial & Sourcing",
                    flow: "Supplier Quotes → Costing, Margin & Offer Readiness → Stage 2 Marketing",
                    target: "Job KPI: ≥ 25% gross margin & offer-ready SKUs",
                  },
                  bd_marketing: {
                    stage: "Stage 2 · Business Development & Marketing",
                    flow: "Stage 1 Approved Offers → Live Campaigns → Stage 3 Unified Inbox Leads",
                    target: "Job KPI: Commercial-gated active campaigns & lead conversion",
                  },
                  marketing: {
                    stage: "Stage 2 · Marketing",
                    flow: "Stage 1 Approved Offers → Live Campaigns → Stage 3 Unified Inbox Leads",
                    target: "Job KPI: Commercial-gated active campaigns & ROAS",
                  },
                  customer_service: {
                    stage: "Stage 3 · Customer Service & Social Commerce",
                    flow: "Stage 2 Enquiries → Unified Inbox & Draft Order → Stage 4 Order Verification",
                    target: "Job KPI: ≤ 15 min first response & qualified draft orders",
                  },
                  order_management: {
                    stage: "Stage 4 · Sales & Order Management",
                    flow: "Stage 3 Drafts / Web Checkout → Identity & COD Verification → Stage 5 Warehouse",
                    target: "Job KPI: 100% verified orders before warehouse release",
                  },
                  operations_inventory: {
                    stage: "Stage 5 · Operations, Inventory & Packaging",
                    flow: "Stage 4 Confirmed Orders → Stock Reserve, Pick, QC & Pack → Stage 6 Courier Handover",
                    target: "Job KPI: Zero stockout oversells & same-day 18:00 cutoff dispatch",
                  },
                  logistics: {
                    stage: "Stage 6A · Logistics & COD Collection",
                    flow: "Stage 5 Dispatched Parcels → Dhaka Zone Delivery & COD Cash → Stage 6B Finance",
                    target: "Job KPI: ≥ 94% on-time delivery & timely COD handover",
                  },
                  finance: {
                    stage: "Stage 6B · Finance & Bank Reconciliation",
                    flow: "Stage 6A Collected COD → Bank Remittance Match & Expenses → Stage 7 Executive P&L",
                    target: "Job KPI: 100% bank-reconciled settlements & accurate net margin",
                  },
                  owner: {
                    stage: "Stage 7 · Executive Intelligence & Governance",
                    flow: "Stages 1–6 Live Telemetry → Approvals & Cross-Department Optimization",
                    target: "Job KPI: Net profitability, SLA adherence & separation of duties",
                  },
                };
                const ch = channels[user.role] ?? {
                  stage: formatRoleLabel(user.role),
                  flow: "Authorised Departmental Operations Queue",
                  target: "Job KPI: On-time SLA completion",
                };
                return (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-cream/65 px-4 py-3 text-xs">
                    <div className="min-w-0">
                      <span className="font-semibold text-navy-deep">{ch.stage}</span>
                      <span className="mx-2 text-line-strong">·</span>
                      <span className="text-secondary">{ch.flow}</span>
                    </div>
                    <span className="shrink-0 rounded-full border border-gold/45 bg-cream-gold px-2.5 py-0.5 font-semibold text-navy-deep">
                      {ch.target}
                    </span>
                  </div>
                );
              })()}

          {/* Central Work Centre (Tasks, Handovers, Discussions, Notifications, Exceptions, Scorecards) */}
          {tab === "work_centre" && accessToken && user && (
            <WorkCentrePanel
              tenantId={tenantId}
              accessToken={accessToken}
              userRole={user.role}
              onToast={showToast}
            />
          )}

          {/* Overview Tab */}
          {tab === "overview" && (
            <section className="space-y-5">
              <div className="rounded-2xl border border-line bg-surface p-5">
                <h2 className="font-sans text-base font-semibold text-navy-deep">
                  Authorised Workspaces
                </h2>
                <p className="mt-0.5 font-sans text-xs text-secondary">
                  Jump directly to your department queues. Only modules matching your role permissions are enabled.
                </p>
                <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {availableTabs
                    .filter((t) => t.id !== "overview")
                    .map((item) => {
                      const Icon = item.icon;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setTab(item.id)}
                          className="flex items-center justify-between rounded-xl border border-line bg-paper px-4 py-3 text-left transition-colors hover:border-navy/40 hover:bg-cream"
                        >
                          <div className="flex items-center gap-3">
                            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-cream text-navy">
                              <Icon className="h-4 w-4" />
                            </span>
                            <div>
                              <div className="font-sans text-xs font-semibold text-navy-deep">
                                {item.label}
                              </div>
                              <div className="font-sans text-[11px] text-muted">{item.group}</div>
                            </div>
                          </div>
                          <span className="font-sans text-xs font-semibold text-navy">Open →</span>
                        </button>
                      );
                    })}
                </div>
              </div>

              {overviewQuery.isLoading ? (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {[0, 1, 2, 3].map((i) => (
                    <div key={i} className="h-28 animate-pulse rounded-xl border border-line bg-cream" />
                  ))}
                </div>
              ) : overviewQuery.data ? (
                <>
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-xl border border-line bg-surface p-5">
                      <p className="kicker-editorial text-muted">Total orders</p>
                      <p className="tabular mt-2 font-sans text-3xl font-bold tracking-[-0.02em] text-navy-deep">
                        {overviewQuery.data.totalOrders}
                      </p>
                      <p className="tabular mt-1 font-sans text-xs text-secondary">
                        {overviewQuery.data.pendingOrders} awaiting delivery
                      </p>
                    </div>
                    {overviewQuery.data.totalRevenue !== null && (
                      <div className="rounded-xl border border-line bg-surface p-5">
                        <p className="kicker-editorial text-muted">Store revenue</p>
                        <p className="tabular mt-2 font-sans text-3xl font-bold tracking-[-0.02em] text-navy-deep">
                          {formatMoney(overviewQuery.data.totalRevenue, tenant.currencySymbol)}
                        </p>
                        <p className="mt-1 font-sans text-xs text-secondary">{tenant.regionLabel}</p>
                      </div>
                    )}
                    <div className="rounded-xl border border-line bg-surface p-5">
                      <p className="kicker-editorial text-muted">Catalog inventory</p>
                      <p className="tabular mt-2 font-sans text-3xl font-bold tracking-[-0.02em] text-navy-deep">
                        {overviewQuery.data.inStockCount}/{overviewQuery.data.totalProducts}
                      </p>
                      <p className="tabular mt-1 font-sans text-xs text-secondary">
                        {overviewQuery.data.lowStockCount ?? 0} low stock · {overviewQuery.data.outOfStockCount} out of stock
                      </p>
                    </div>
                    {overviewQuery.data.userCount !== null && (
                      <div className="rounded-xl border border-line bg-surface p-5">
                        <p className="kicker-editorial text-muted">Registered accounts</p>
                        <p className="tabular mt-2 font-sans text-3xl font-bold tracking-[-0.02em] text-navy-deep">
                          {overviewQuery.data.userCount}
                        </p>
                        <p className="tabular mt-1 font-sans text-xs text-secondary">
                          {overviewQuery.data.subscriberCount ?? 0} Circle subscribers
                        </p>
                      </div>
                    )}
                  </div>

                  {overviewQuery.data.roleCounts && (
                    <div className="rounded-xl border border-line bg-surface p-6">
                      <h2 className="font-sans text-base font-semibold text-navy-deep">
                        Active accounts by role
                      </h2>
                      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        {([
                          "customer",
                          "commercial_sourcing",
                          "bd_marketing",
                          "customer_service",
                          "order_management",
                          "operations_inventory",
                          "logistics",
                          "finance",
                          "owner",
                        ] as const).map((r) => (
                          <div key={r} className="rounded-lg border border-line bg-cream/45 px-4 py-3">
                            <p className="font-sans text-xs font-medium text-muted">
                              {formatRoleLabel(r)}
                            </p>
                            <p className="tabular mt-1 font-sans text-xl font-bold text-navy-deep">
                              {overviewQuery.data?.roleCounts?.[r] ?? 0}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              ) : null}
            </section>
          )}

          {/* Orders Tab */}
          {tab === "orders" && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-sans text-lg font-semibold text-navy-deep">
                    Storefront orders ({ordersQuery.data?.orders.length ?? 0})
                  </h2>
                  <p className="font-sans text-xs text-secondary">
                    Review customer orders, verify item stock availability, and advance fulfilment stages.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative w-56">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
                    <Input
                      value={orderSearch}
                      onChange={(e) => setOrderSearch(e.target.value)}
                      placeholder="Search order # or area..."
                      className="h-9 pl-8 text-xs"
                    />
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void ordersQuery.refetch()}
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    Refresh
                  </Button>
                </div>
              </div>

              {(ordersQuery.data?.orders ?? []).length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setOrderStageFilter("all")}
                    className={cn(
                      "rounded-full border px-3 py-1 font-sans text-xs font-semibold transition-colors",
                      orderStageFilter === "all"
                        ? "border-navy bg-navy text-white"
                        : "border-line bg-surface text-navy-deep hover:bg-cream"
                    )}
                  >
                    All ({ordersQuery.data?.orders.length ?? 0})
                  </button>
                  {(ordersQuery.data?.stages ?? []).map((st) => {
                    const count = (ordersQuery.data?.orders ?? []).filter((o) => o.status === st.status).length;
                    if (count === 0) return null;
                    return (
                      <button
                        key={st.stageIndex}
                        type="button"
                        onClick={() => setOrderStageFilter(st.status)}
                        className={cn(
                          "rounded-full border px-3 py-1 font-sans text-xs font-semibold transition-colors",
                          orderStageFilter === st.status
                            ? "border-navy bg-navy text-white"
                            : "border-line bg-surface text-navy-deep hover:bg-cream"
                        )}
                      >
                        {st.status} ({count})
                      </button>
                    );
                  })}
                </div>
              )}

              {ordersQuery.data && ordersQuery.data.orders.length === 0 ? (
                <div className="rounded-xl border border-line bg-surface p-10 text-center font-sans text-sm text-secondary">
                  No orders have been placed in {tenant.name} yet.
                </div>
              ) : (
                <Table className="min-w-[760px]">
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead>Order</TableHead>
                      <TableHead>Delivery area</TableHead>
                      <TableHead>Items &amp; stock</TableHead>
                      <TableHead className="text-right">Total</TableHead>
                      <TableHead>Fulfillment stage</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(ordersQuery.data?.orders ?? [])
                      .filter((order) => {
                        if (orderStageFilter !== "all" && order.status !== orderStageFilter) return false;
                        const q = orderSearch.trim().toLowerCase();
                        if (!q) return true;
                        return (
                          order.orderNumber.toLowerCase().includes(q) ||
                          order.deliveryArea.toLowerCase().includes(q) ||
                          order.status.toLowerCase().includes(q)
                        );
                      })
                      .map((order) => (
                      <TableRow key={order.orderNumber}>
                        <TableCell className="tabular font-semibold text-navy-deep">
                          {order.orderNumber}
                        </TableCell>
                        <TableCell className="text-secondary">{order.deliveryArea}</TableCell>
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {order.items.slice(0, 2).map((line) => {
                              const liveProd = productById.get(line.productId);
                              return (
                                <span
                                  key={`${order.orderNumber}-${line.productId}`}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-cream/60 px-2 py-1 text-xs text-ink"
                                >
                                  <span className="tabular font-semibold">{line.quantity}×</span>
                                  <span className="max-w-[140px] truncate">{line.name}</span>
                                  {liveProd && (
                                    <StockStatusPill
                                      status={getProductStockStatus(liveProd)}
                                      availableQty={getProductAvailableQty(liveProd)}
                                      showCount
                                      compact
                                    />
                                  )}
                                </span>
                              );
                            })}
                            {order.items.length > 2 && (
                              <span className="tabular text-xs text-muted">
                                +{order.items.length - 2} more
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="tabular text-right font-semibold text-navy-deep">
                          {formatMoney(order.total, tenant.currencySymbol)}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-2">
                            {(order.status === "New / Pending Review" || order.status === "On Hold (Order Mgmt)") && (
                              <Can anyOf={["orders.verify", "orders.note"]}>
                                <div className="flex gap-1.5">
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="primary"
                                    disabled={verifyOrderMutation.isPending}
                                    onClick={() =>
                                      verifyOrderMutation.mutate({ orderNumber: order.orderNumber, decision: "confirmed" })
                                    }
                                  >
                                    Verify &amp; Confirm
                                  </Button>
                                  {order.status !== "On Hold (Order Mgmt)" && (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      disabled={verifyOrderMutation.isPending}
                                      onClick={() =>
                                        verifyOrderMutation.mutate({ orderNumber: order.orderNumber, decision: "on_hold" })
                                      }
                                    >
                                      Hold
                                    </Button>
                                  )}
                                </div>
                              </Can>
                            )}
                            <Can
                              anyOf={["orders.fulfill", "orders.note"]}
                              fallback={<span className="font-semibold text-navy">{order.status}</span>}
                            >
                              <select
                                aria-label={`Fulfillment status for ${order.orderNumber}`}
                                value={order.stageIndex}
                                disabled={statusMutation.isPending}
                                onChange={(e) =>
                                  statusMutation.mutate({
                                    orderNumber: order.orderNumber,
                                    stageIndex: Number(e.target.value),
                                  })
                                }
                                className="h-9 rounded-lg border border-line-strong bg-paper px-3 font-sans text-xs font-semibold text-navy-deep focus:outline-2 focus:outline-navy"
                              >
                                {(ordersQuery.data?.stages ?? []).map((st) => (
                                  <option key={st.stageIndex} value={st.stageIndex}>
                                    {st.status}
                                  </option>
                                ))}
                              </select>
                            </Can>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </section>
          )}

          {/* Catalog & Stock Tab (Role-Optimized Sub-Views + Search & Status Filters) */}
          {tab === "catalog" && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-sans text-lg font-semibold text-navy-deep">
                    {canEditCatalog && !canAdjustStock
                      ? `Commercial Product Catalog (${catalogProducts.length})`
                      : canAdjustStock && !canEditCatalog
                        ? `Warehouse Stock & Fulfilment (${catalogProducts.length})`
                        : `Catalog, Media Studio & Warehouse (${catalogProducts.length})`}
                  </h2>
                  <p className="font-sans text-xs text-secondary">
                    {canEditCatalog && !canAdjustStock
                      ? "Manage selling prices, tags, new SKU listings, Media Studio & product version control."
                      : canAdjustStock && !canEditCatalog
                        ? "Adjust physical stock counts with audit reasons, scan barcodes, and run Pick/QC/Pack/Handover."
                        : "Manage commercial pricing, media versions, physical stock counts, and warehouse fulfilment."}
                  </p>
                </div>

                {canAdjustStock && (
                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-1.5">
                      <label
                        htmlFor="quick-stock-reason"
                        className="font-sans text-xs font-medium text-secondary"
                      >
                        Quick-adjust reason
                      </label>
                      <select
                        id="quick-stock-reason"
                        data-testid="quick-stock-reason-select"
                        value={stockReason}
                        onChange={(e) => setStockReason(e.target.value as StockAdjustReason)}
                        className="h-7 rounded border border-line-strong bg-paper px-2 font-sans text-xs font-semibold text-navy-deep focus:outline-2 focus:outline-navy"
                      >
                        {STOCK_ADJUST_REASONS.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    </div>

                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      data-testid="admin-scan-audit-btn"
                      onClick={() => setScannerOpen(true)}
                    >
                      <ScanBarcode className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
                      Scan to audit stock
                    </Button>
                  </div>
                )}
              </div>

              {/* Clean Sub-View Switcher so the workspace stays focused */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setCatalogView("table")}
                    className={cn(
                      "rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors",
                      catalogView === "table"
                        ? "border-navy bg-navy text-white"
                        : "border-line bg-surface text-navy-deep hover:bg-cream"
                    )}
                  >
                    {canEditCatalog ? "Product Master List" : "Live Stock List"} ({catalogProducts.length})
                  </button>
                  {canEditCatalog && (
                    <button
                      type="button"
                      onClick={() => setCatalogView("studio")}
                      className={cn(
                        "rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors",
                        catalogView === "studio"
                          ? "border-navy bg-navy text-white"
                          : "border-line bg-surface text-navy-deep hover:bg-cream"
                      )}
                    >
                      Media Studio, Versions &amp; Requests
                    </button>
                  )}
                  {canAdjustStock && (
                    <button
                      type="button"
                      onClick={() => setCatalogView("warehouse")}
                      className={cn(
                        "rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors",
                        catalogView === "warehouse"
                          ? "border-navy bg-navy text-white"
                          : "border-line bg-surface text-navy-deep hover:bg-cream"
                      )}
                    >
                      Warehouse Queue, Ledger &amp; Returns
                    </button>
                  )}
                </div>

                {catalogView === "table" && (
                  <div className="relative w-full sm:w-64">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
                    <Input
                      value={catalogSearch}
                      onChange={(e) => setCatalogSearch(e.target.value)}
                      placeholder="Search SKU, name or tag..."
                      className="h-9 pl-8 text-xs"
                    />
                  </div>
                )}
              </div>

              {catalogView === "warehouse" && canAdjustStock && accessToken && (
                <WarehouseFulfilmentPanel
                  tenantId={tenantId}
                  accessToken={accessToken}
                  products={catalogProducts}
                  onToast={showToast}
                />
              )}

              {catalogView === "studio" && canEditCatalog && accessToken && (
                <div className="space-y-4">
                  <AddCommercialProductPanel
                    tenantId={tenantId}
                    accessToken={accessToken}
                    onToast={showToast}
                  />
                  <ProductMasterStudioPanel
                    tenantId={tenantId}
                    accessToken={accessToken}
                    products={catalogProducts}
                    onToast={showToast}
                  />
                </div>
              )}

              {catalogView === "table" && (
                <>
                  {canEditCatalog && accessToken && (
                    <AddCommercialProductPanel
                      tenantId={tenantId}
                      accessToken={accessToken}
                      onToast={showToast}
                    />
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    {(
                      [
                        { id: "all", label: `All (${catalogProducts.length})` },
                        {
                          id: "in_stock",
                          label: `In Stock (${catalogProducts.filter((p) => getProductStockStatus(p) === "in_stock").length})`,
                        },
                        {
                          id: "low_stock",
                          label: `Low Stock (${catalogProducts.filter((p) => getProductStockStatus(p) === "low_stock").length})`,
                        },
                        {
                          id: "out_of_stock",
                          label: `Out of Stock (${catalogProducts.filter((p) => getProductStockStatus(p) === "out_of_stock").length})`,
                        },
                      ] as const
                    ).map((pill) => (
                      <button
                        key={pill.id}
                        type="button"
                        onClick={() => setCatalogFilter(pill.id)}
                        className={cn(
                          "rounded-full border px-3 py-1 font-sans text-xs font-semibold transition-colors",
                          catalogFilter === pill.id
                            ? "border-navy bg-navy text-white"
                            : "border-line bg-surface text-navy-deep hover:bg-cream"
                        )}
                      >
                        {pill.label}
                      </button>
                    ))}
                  </div>

              {auditedProduct && (() => {
                const auditSku = getProductSku(tenantId, auditedProduct.id);
                const auditPrice = editingPrice[auditedProduct.id] ?? String(auditedProduct.price);
                const auditTag = editingTag[auditedProduct.id] ?? auditedProduct.tag;
                const auditDirty =
                  auditPrice !== String(auditedProduct.price) || auditTag !== auditedProduct.tag;

                return (
                  <div
                    data-testid="admin-audit-card"
                    className="rounded-xl border border-gold/55 bg-cream-gold/65 p-4 sm:p-5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="flex items-center gap-3.5">
                        <img
                          src={resolveProductImageUrl(auditedProduct)}
                          alt={auditedProduct.name}
                          width={56}
                          height={56}
                          referrerPolicy="no-referrer"
                          className="h-14 w-14 rounded-lg border border-line bg-cream object-cover"
                        />
                        <div>
                          <p className="kicker-editorial text-gold-text">Active stock audit</p>
                          <h3 className="font-serif text-[18px] font-medium text-navy-deep">
                            {auditedProduct.name}
                          </h3>
                          <p className="tabular font-sans text-xs font-semibold tracking-[0.06em] text-secondary">
                            {auditSku} · {getProductAvailableQty(auditedProduct)} available
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => openExactStockModal(auditedProduct)}
                        >
                          Set stock count
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setBarcodeProduct(auditedProduct)}
                        >
                          <Barcode className="h-3.5 w-3.5" aria-hidden="true" />
                          Barcode
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label="Dismiss stock audit card"
                          onClick={() => setAuditedProductId(null)}
                        >
                          <X className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-line pt-4">
                      <div>
                        <label
                          htmlFor="audit-price-input"
                          className="mb-1 block font-sans text-xs font-semibold text-muted"
                        >
                          Price ({tenant.currencySymbol})
                        </label>
                        <Input
                          id="audit-price-input"
                          type="number"
                          min={1}
                          max={1000000}
                          value={auditPrice}
                          onChange={(e) =>
                            setEditingPrice((prev) => ({
                              ...prev,
                              [auditedProduct.id]: e.target.value,
                            }))
                          }
                          className="tabular h-9 w-28 bg-surface"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="audit-tag-input"
                          className="mb-1 block font-sans text-xs font-semibold text-muted"
                        >
                          Label tag
                        </label>
                        <Input
                          id="audit-tag-input"
                          type="text"
                          maxLength={40}
                          value={auditTag}
                          onChange={(e) =>
                            setEditingTag((prev) => ({
                              ...prev,
                              [auditedProduct.id]: e.target.value,
                            }))
                          }
                          className="h-9 w-44 bg-surface"
                        />
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant={auditDirty ? "gold" : "primary"}
                        disabled={!auditDirty || productMutation.isPending}
                        onClick={() =>
                          productMutation.mutate({
                            productId: auditedProduct.id,
                            patch: {
                              price: Number(auditPrice),
                              tag: auditTag.trim(),
                            },
                          })
                        }
                        className="h-9"
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        Save changes
                      </Button>
                    </div>
                  </div>
                );
              })()}

              <Table className="min-w-[980px]">
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Product</TableHead>
                    <TableHead>SKU</TableHead>
                    <TableHead>Price ({tenant.currencySymbol})</TableHead>
                    <TableHead>Label tag</TableHead>
                    <TableHead>Available stock</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {catalogProducts
                    .filter((prod) => {
                      if (catalogFilter !== "all" && getProductStockStatus(prod) !== catalogFilter) return false;
                      const q = catalogSearch.trim().toLowerCase();
                      if (!q) return true;
                      const prodSku = getProductSku(tenantId, prod.id).toLowerCase();
                      return (
                        prod.name.toLowerCase().includes(q) ||
                        prodSku.includes(q) ||
                        prod.tag.toLowerCase().includes(q) ||
                        prod.subcategory.toLowerCase().includes(q)
                      );
                    })
                    .map((prod) => {
                    const prodSku = getProductSku(tenantId, prod.id);
                    const draftPrice = editingPrice[prod.id] ?? String(prod.price);
                    const draftTag = editingTag[prod.id] ?? prod.tag;
                    const dirty =
                      draftPrice !== String(prod.price) || draftTag !== prod.tag;
                    const isAudited = auditedProductId === prod.id;
                    const availableQty = getProductAvailableQty(prod);
                    const reservedQty = prod.reservedQty ?? 0;
                    const stockStatus = getProductStockStatus(prod);

                    return (
                      <TableRow
                        key={prod.id}
                        data-testid={`catalog-row-${prod.id}`}
                        className={cn(isAudited && "bg-cream-gold/65 hover:bg-cream-gold/80")}
                      >
                        <TableCell>
                          <div className="flex items-center gap-3">
                            <img
                              src={resolveProductImageUrl(prod)}
                              alt={prod.name}
                              width={40}
                              height={40}
                              referrerPolicy="no-referrer"
                              className="h-10 w-10 shrink-0 rounded-lg border border-line bg-cream object-cover"
                            />
                            <div className="min-w-0">
                              <p className="truncate font-serif text-[14.5px] font-medium text-navy-deep">
                                {prod.name}
                              </p>
                              <p className="text-xs text-muted">{prod.subcategory}</p>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="tabular font-sans text-xs font-semibold tracking-[0.04em] text-secondary">
                          {prodSku}
                        </TableCell>
                        <TableCell>
                          {canEditCatalog ? (
                            <Input
                              type="number"
                              min={1}
                              max={1000000}
                              value={draftPrice}
                              aria-label={`Price for ${prod.name}`}
                              onChange={(e) =>
                                setEditingPrice((prev) => ({
                                  ...prev,
                                  [prod.id]: e.target.value,
                                }))
                              }
                              className="tabular h-9 w-24"
                            />
                          ) : (
                            <span className="tabular font-sans text-sm font-semibold text-navy-deep">
                              {formatMoney(prod.price, tenant.currencySymbol)}
                            </span>
                          )}
                        </TableCell>
                        <TableCell>
                          {canEditCatalog ? (
                            <Input
                              type="text"
                              maxLength={40}
                              value={draftTag}
                              aria-label={`Tag for ${prod.name}`}
                              onChange={(e) =>
                                setEditingTag((prev) => ({
                                  ...prev,
                                  [prod.id]: e.target.value,
                                }))
                              }
                              className="h-9 w-36"
                            />
                          ) : (
                            <span className="rounded-full border border-line bg-cream px-2.5 py-0.5 text-xs font-medium text-navy-deep">
                              {prod.tag}
                            </span>
                          )}
                        </TableCell>
                        <TableCell>
                          <Can
                            permission="inventory.write"
                            fallback={
                              <span className="tabular font-sans text-sm font-semibold text-navy-deep">
                                {availableQty}
                              </span>
                            }
                          >
                            <div className="flex items-center gap-1.5">
                              <div className="inline-flex items-center rounded-lg border border-line-strong bg-paper">
                                <button
                                  type="button"
                                  aria-label={`Decrease stock for ${prod.name}`}
                                  data-testid={`stock-dec-${prod.id}`}
                                  disabled={availableQty <= 0 || stockAdjustMutation.isPending}
                                  onClick={() =>
                                    stockAdjustMutation.mutate({
                                      productId: prod.id,
                                      mode: "delta",
                                      quantity: -1,
                                      reason: stockReason,
                                    })
                                  }
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-l-lg text-secondary transition-colors hover:bg-cream hover:text-navy-deep disabled:opacity-35"
                                >
                                  <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Set exact stock for ${prod.name}`}
                                  data-testid={`stock-qty-${prod.id}`}
                                  onClick={() => openExactStockModal(prod)}
                                  title="Click to set exact on-hand count and threshold"
                                  className="tabular min-w-[40px] px-2 text-center font-sans text-sm font-bold text-navy-deep hover:underline"
                                >
                                  {availableQty}
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Increase stock for ${prod.name}`}
                                  data-testid={`stock-inc-${prod.id}`}
                                  disabled={stockAdjustMutation.isPending}
                                  onClick={() =>
                                    stockAdjustMutation.mutate({
                                      productId: prod.id,
                                      mode: "delta",
                                      quantity: 1,
                                      reason: stockReason,
                                    })
                                  }
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-r-lg text-secondary transition-colors hover:bg-cream hover:text-navy-deep disabled:opacity-35"
                                >
                                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </div>
                              {reservedQty > 0 && (
                                <span className="tabular text-[11px] text-muted whitespace-nowrap">
                                  {reservedQty} rsv
                                </span>
                              )}
                            </div>
                          </Can>
                        </TableCell>
                        <TableCell>
                          <StockStatusPill
                            status={stockStatus}
                            testId={`stock-pill-${prod.id}`}
                          />
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="inline-flex items-center justify-end gap-2">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              aria-label={`Show barcode label for ${prod.name}`}
                              onClick={() => setBarcodeProduct(prod)}
                            >
                              <Barcode className="h-3.5 w-3.5" aria-hidden="true" />
                              Label
                            </Button>
                            {canEditCatalog && (
                              <Button
                                type="button"
                                size="sm"
                                variant={dirty ? "gold" : "outline"}
                                disabled={!dirty || productMutation.isPending}
                                onClick={() =>
                                  productMutation.mutate({
                                    productId: prod.id,
                                    patch: {
                                      price: Number(draftPrice),
                                      tag: draftTag.trim(),
                                    },
                                  })
                                }
                              >
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                Save
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
                </>
              )}
            </section>
          )}

          {/* Delivery Zones Tab */}
          {tab === "zones" && (
            <section className="mt-6 space-y-5" data-testid="admin-zones-panel">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-sans text-lg font-semibold text-navy-deep">
                    {tenant.regionLabel} Special Delivery Zones ({(tenant.hub?.zones ?? []).length})
                  </h2>
                  <p className="mt-0.5 font-sans text-xs text-secondary">
                    Pause or activate delivery zones and update fees immediately for Dhaka checkout.
                  </p>
                </div>
                <span className="rounded-full border border-line bg-cream px-3 py-1 font-sans text-xs font-medium text-navy">
                  Operating hours: {tenant.hub?.operatingHours ?? "8:00 AM – 10:00 PM"}
                </span>
              </div>

              <Table className="min-w-[700px]">
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Special zone</TableHead>
                    <TableHead>Covered areas</TableHead>
                    <TableHead>ETA / Cutoff</TableHead>
                    <TableHead>Delivery fee ({tenant.currencySymbol})</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(tenant.hub?.zones ?? []).map((zone) => {
                    const draftFee = editingZoneFee[zone.id] ?? String(zone.deliveryFee);
                    const feeNum = Number(draftFee);
                    const dirty =
                      Number.isFinite(feeNum) && feeNum > 0 && Math.round(feeNum) !== zone.deliveryFee;
                    return (
                      <TableRow key={zone.id}>
                        <TableCell className="font-semibold text-navy-deep">{zone.name}</TableCell>
                        <TableCell className="text-xs text-secondary">
                          {zone.areas.join(", ")}
                        </TableCell>
                        <TableCell className="tabular text-xs text-secondary">
                          {formatZoneEta(zone)} · {zone.sameDayCutoff}
                        </TableCell>
                        <TableCell>
                          <Input
                            type="number"
                            min={1}
                            max={100000}
                            aria-label={`Delivery fee for ${zone.name}`}
                            value={draftFee}
                            onChange={(e) =>
                              setEditingZoneFee((prev) => ({ ...prev, [zone.id]: e.target.value }))
                            }
                            className="tabular h-9 w-24"
                          />
                        </TableCell>
                        <TableCell>
                          <button
                            type="button"
                            disabled={zoneMutation.isPending}
                            onClick={() =>
                              zoneMutation.mutate({
                                zoneId: zone.id,
                                patch: { active: !zone.active },
                              })
                            }
                            className={cn(
                              "rounded-full border px-3 py-1 font-sans text-xs font-semibold transition-colors",
                              zone.active
                                ? "border-emerald-700/25 bg-emerald-50 text-emerald-900 hover:bg-emerald-100"
                                : "border-danger/30 bg-danger-bg text-danger hover:bg-danger/10"
                            )}
                          >
                            {zone.active ? "Active" : "Paused"}
                          </button>
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            type="button"
                            size="sm"
                            variant={dirty ? "gold" : "outline"}
                            disabled={!dirty || zoneMutation.isPending}
                            onClick={() =>
                              zoneMutation.mutate({
                                zoneId: zone.id,
                                patch: { deliveryFee: Math.round(feeNum) },
                              })
                            }
                          >
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            Save
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </section>
          )}

          {tab === "campaigns" && accessToken && (
            <MarketingCampaignsPanel
              tenantId={tenantId}
              accessToken={accessToken}
              products={catalogProducts}
              onToast={showToast}
            />
          )}

          {tab === "inbox" && accessToken && (
            <UnifiedInboxPanel
              tenantId={tenantId}
              accessToken={accessToken}
              onToast={showToast}
            />
          )}

          {tab === "cod" && accessToken && (
            <CodReconciliationPanel
              tenantId={tenantId}
              accessToken={accessToken}
              onToast={showToast}
            />
          )}

          {tab === "finance" && accessToken && (
            <FinanceWorkspacePanel
              tenantId={tenantId}
              accessToken={accessToken}
              onToast={showToast}
            />
          )}

          {tab === "executive" && accessToken && (
            <OwnerExecutivePanel
              tenantId={tenantId}
              accessToken={accessToken}
              onToast={showToast}
            />
          )}

          {/* Team & Access Tab (Phase 2 Full CRUD + Audit Log) */}
          {tab === "users" && (
            <Can permission="users.manage">
              <TeamManagementPanel />
            </Can>
          )}
            </div>
          </div>
        </div>
      )}

      {/* Exact Stock Adjustment Modal */}
      <Dialog
        open={Boolean(exactStockProduct)}
        onOpenChange={(open) => {
          if (!open) setExactStockProduct(null);
        }}
      >
        <DialogContent
          side="center"
          data-testid="exact-stock-modal"
          className="w-[calc(100%-1.5rem)] max-w-md rounded-2xl border border-line bg-paper p-6 shadow-[0_24px_70px_rgba(14,24,40,0.26)]"
        >
          {exactStockProduct && (
            <form onSubmit={handleExactStockSubmit} className="space-y-4">
              <div className="pr-8">
                <DialogTitle className="font-serif text-xl font-medium text-navy-deep">
                  Adjust stock count
                </DialogTitle>
                <DialogDescription className="mt-1 font-sans text-xs text-secondary">
                  {exactStockProduct.name} · {exactStockProduct.reservedQty ?? 0} currently reserved
                </DialogDescription>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="exact-onhand" className="mb-1 block font-sans text-xs font-semibold text-ink">
                    On-hand units
                  </label>
                  <Input
                    id="exact-onhand"
                    type="number"
                    min={exactStockProduct.reservedQty ?? 0}
                    max={100000}
                    value={exactStockQty}
                    onChange={(e) => setExactStockQty(e.target.value)}
                    className="tabular"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="exact-threshold" className="mb-1 block font-sans text-xs font-semibold text-ink">
                    Low-stock alert at
                  </label>
                  <Input
                    id="exact-threshold"
                    type="number"
                    min={0}
                    max={1000}
                    value={exactStockThreshold}
                    onChange={(e) => setExactStockThreshold(e.target.value)}
                    className="tabular"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="exact-reason" className="mb-1 block font-sans text-xs font-semibold text-ink">
                  Reason
                </label>
                <select
                  id="exact-reason"
                  value={exactStockReason}
                  onChange={(e) => setExactStockReason(e.target.value as StockAdjustReason)}
                  className="h-10 w-full rounded-lg border border-line-strong bg-surface px-3 font-sans text-sm font-medium text-navy-deep focus:outline-2 focus:outline-navy"
                >
                  {STOCK_ADJUST_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="exact-note" className="mb-1 block font-sans text-xs font-semibold text-ink">
                  Short note <span className="font-normal text-muted">(optional)</span>
                </label>
                <Input
                  id="exact-note"
                  value={exactStockNote}
                  onChange={(e) => setExactStockNote(e.target.value)}
                  placeholder="e.g. Morning Gulshan warehouse delivery"
                  maxLength={160}
                />
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-line pt-4">
                <Button type="button" variant="outline" size="sm" onClick={() => setExactStockProduct(null)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" size="sm" disabled={stockAdjustMutation.isPending}>
                  {stockAdjustMutation.isPending ? "Saving…" : "Update inventory"}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <BarcodeScannerModal
        open={scannerOpen}
        onOpenChange={setScannerOpen}
        onScan={handleInventoryScan}
        title="Scan SKU for stock audit"
        description="Point your camera at a shelf label or scan with a handheld barcode reader."
        placeholder={`e.g. ${getProductSku(tenantId, 1)}`}
      />

      <Dialog
        open={Boolean(barcodeProduct)}
        onOpenChange={(open) => {
          if (!open) setBarcodeProduct(null);
        }}
      >
        <DialogContent
          side="center"
          data-testid="admin-barcode-label-dialog"
          className="w-[calc(100%-1.5rem)] max-w-md rounded-2xl border border-line bg-paper p-6 shadow-[0_24px_70px_rgba(14,24,40,0.26)]"
        >
          {barcodeProduct && (
            <>
              <div className="pr-8">
                <DialogTitle className="font-sans text-lg font-bold tracking-[-0.02em] text-navy-deep">
                  Printable barcode label
                </DialogTitle>
                <DialogDescription className="mt-0.5 font-sans text-xs text-secondary">
                  Code 128-B label ready for download or shelf printing.
                </DialogDescription>
              </div>
              <div className="mt-4">
                <BarcodeLabel
                  value={getProductSku(tenantId, barcodeProduct.id)}
                  title={barcodeProduct.name}
                  subtitle={`${tenant.name} · ${formatMoney(barcodeProduct.price, tenant.currencySymbol)}`}
                  compact={false}
                />
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
      </div>
    </div>
  );
}
