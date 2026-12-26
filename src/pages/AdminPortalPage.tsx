import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  BarChart3,
  Barcode,
  Check,
  Lock,
  MapPin,
  Minus,
  Package,
  Plus,
  RefreshCw,
  ScanBarcode,
  ShieldCheck,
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
  claimInitialAdmin,
  fetchAdminOrders,
  fetchAdminOverview,
  fetchBootstrapStatus,
  formatRoleLabel,
  updateAdminHubZone,
  updateAdminOrderStatus,
  updateAdminProduct,
  type StockAdjustReason,
} from "@/lib/api/admin";
import { ApiProblemError } from "@/lib/api/problemDetails";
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

type ConsoleTab = "overview" | "orders" | "catalog" | "zones" | "users";

function isConsoleTab(value: string | null): value is ConsoleTab {
  return (
    value === "overview" ||
    value === "orders" ||
    value === "catalog" ||
    value === "zones" ||
    value === "users"
  );
}

export function AdminPortalPage() {
  const { tenantId, tenant } = useTenant();
  const { user, getAccessToken, setSession } = useAuth();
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

  const [setupName, setSetupName] = useState("");
  const [setupEmail, setSetupEmail] = useState("");
  const [setupPassword, setSetupPassword] = useState("");
  const [setupToken, setSetupToken] = useState("");
  const [setupError, setSetupError] = useState("");
  const [setupBusy, setSetupBusy] = useState(false);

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

  const accessToken = user ? getAccessToken() : null;

  // Dynamic capability checks (zero hardcoded role-name page switches)
  const hasAnyOpsAccess = useAnyPermission([
    "orders.read",
    "catalog.write",
    "inventory.write",
    "staff.view",
    "users.manage",
  ]);
  const canOverview = Boolean(
    user && accessToken && useAnyPermission(["staff.view", "orders.read"])
  );
  const canOrders = Boolean(user && accessToken && usePermission("orders.read"));
  const canCatalog = Boolean(
    user && accessToken && useAnyPermission(["catalog.write", "inventory.write"])
  );
  const canZones = Boolean(
    user && accessToken && useAnyPermission(["bundles.manage", "catalog.write"])
  );
  const canUsers = Boolean(user && accessToken && usePermission("users.manage"));

  const bootstrapQuery = useQuery({
    queryKey: ["admin-bootstrap-status", tenantId],
    queryFn: () => fetchBootstrapStatus(tenantId),
    staleTime: 15_000,
  });

  const availableTabs = useMemo(() => {
    const list: Array<{ id: ConsoleTab; label: string; icon: typeof BarChart3 }> = [];
    if (canOverview) list.push({ id: "overview", label: "Overview", icon: BarChart3 });
    if (canOrders) list.push({ id: "orders", label: "Orders", icon: ShoppingBag });
    if (canCatalog) list.push({ id: "catalog", label: "Catalog & Stock", icon: Package });
    if (canZones) list.push({ id: "zones", label: "Delivery Zones", icon: MapPin });
    if (canUsers) list.push({ id: "users", label: "Team & Access", icon: Users });
    return list;
  }, [canOverview, canOrders, canCatalog, canZones, canUsers]);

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
    enabled: (canCatalog || canOrders) && (tab === "catalog" || tab === "orders"),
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

  const handleBootstrap = async (e: FormEvent) => {
    e.preventDefault();
    setSetupError("");
    setSetupBusy(true);
    try {
      const session = await claimInitialAdmin(tenantId, {
        fullName: setupName.trim(),
        email: setupEmail.trim(),
        password: setupPassword,
        ...(bootstrapQuery.data?.bootstrapTokenRequired
          ? { bootstrapToken: setupToken.trim() }
          : {}),
      });
      setSession(session);
      setSetupPassword("");
      setSetupToken("");
      await queryClient.invalidateQueries({ queryKey: ["admin-bootstrap-status", tenantId] });
      showToast("Administrator account ready");
    } catch (err) {
      if (err instanceof ApiProblemError) {
        const firstField = Object.values(err.fieldErrors)[0];
        setSetupError(firstField ?? err.message);
      } else {
        setSetupError("Could not complete setup. Please try again.");
      }
    } finally {
      setSetupBusy(false);
    }
  };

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

  return (
    <div className="mx-auto max-w-[1260px] px-4 py-8 sm:px-6 sm:py-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Link
          to="/"
          className="btn-ivory-luminous inline-flex min-h-10 items-center gap-2 rounded-full px-4 py-2 font-sans text-xs font-semibold text-navy-deep transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-[0.5px]"
        >
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
          Back to storefront
        </Link>
        {user && (
          <div className="flex items-center gap-2 font-sans text-xs text-secondary">
            <span>{user.fullName}</span>
            <span
              data-testid="ops-role-badge"
              className="inline-flex items-center gap-1.5 rounded-full border border-line-strong bg-surface px-2.5 py-0.5 font-sans text-xs font-semibold text-navy-deep"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-gold" aria-hidden="true" />
              {formatRoleLabel(user.role)}
            </span>
          </div>
        )}
      </div>

      <header className="mt-6 border-b border-line pb-6">
        <p className="kicker-editorial text-gold-text">{tenant.name}</p>
        <h1 className="mt-1.5 font-serif text-[clamp(2rem,3.4vw,2.65rem)] font-medium leading-tight tracking-[-0.02em] text-navy-deep">
          Operations Hub
        </h1>
        <p className="mt-2 max-w-2xl font-sans text-[15px] leading-relaxed text-secondary">
          Everything you need to manage orders, support customers, and keep your store running smoothly.
        </p>
      </header>

      {/* First-run administrator claim form when no admin exists */}
      {bootstrapQuery.data &&
        !bootstrapQuery.data.adminConfigured &&
        !bootstrapQuery.data.envOverride &&
        bootstrapQuery.data.bootstrapAllowed !== false && (
          <section
            data-testid="admin-bootstrap-form"
            className="mx-auto mt-8 max-w-lg rounded-2xl border border-line-strong bg-surface p-6 shadow-[0_14px_40px_rgba(14,24,40,0.06)] sm:p-8"
          >
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line-strong bg-cream text-navy">
                <ShieldCheck className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
              </span>
              <div>
                <h2 className="font-sans text-lg font-semibold text-navy-deep">
                  Set up your store administrator
                </h2>
                <p className="font-sans text-xs text-secondary">
                  Create the first Administrator account to begin managing your team and storefront.
                </p>
              </div>
            </div>

            <form onSubmit={handleBootstrap} className="mt-6 space-y-4">
              <div>
                <label htmlFor="admin-setup-name" className="mb-1.5 block font-sans text-xs font-semibold text-ink">
                  Full name
                </label>
                <Input
                  id="admin-setup-name"
                  value={setupName}
                  onChange={(e) => setSetupName(e.target.value)}
                  placeholder="Store Owner"
                  required
                  minLength={2}
                />
              </div>
              <div>
                <label htmlFor="admin-setup-email" className="mb-1.5 block font-sans text-xs font-semibold text-ink">
                  Administrator email
                </label>
                <Input
                  id="admin-setup-email"
                  type="email"
                  value={setupEmail}
                  onChange={(e) => setSetupEmail(e.target.value)}
                  placeholder="owner@zipgrip.com"
                  required
                />
              </div>
              <div>
                <label htmlFor="admin-setup-password" className="mb-1.5 block font-sans text-xs font-semibold text-ink">
                  Password
                </label>
                <Input
                  id="admin-setup-password"
                  type="password"
                  value={setupPassword}
                  onChange={(e) => setSetupPassword(e.target.value)}
                  placeholder="At least 8 characters with a letter and number"
                  required
                  minLength={8}
                />
              </div>
              {bootstrapQuery.data?.bootstrapTokenRequired && (
                <div>
                  <label htmlFor="admin-setup-token" className="mb-1.5 block font-sans text-xs font-semibold text-ink">
                    Setup token
                  </label>
                  <Input
                    id="admin-setup-token"
                    type="password"
                    value={setupToken}
                    onChange={(e) => setSetupToken(e.target.value)}
                    placeholder="Enter your setup token"
                    autoComplete="off"
                    required
                  />
                </div>
              )}

              {setupError && (
                <p role="alert" className="rounded-lg border border-danger/30 bg-danger-bg px-3 py-2 text-xs text-danger">
                  {setupError}
                </p>
              )}

              <Button type="submit" variant="primary" className="w-full" disabled={setupBusy}>
                {setupBusy ? "Setting up…" : "Create administrator account"}
              </Button>
            </form>
          </section>
        )}

      {/* First-run setup disabled */}
      {bootstrapQuery.data &&
        !bootstrapQuery.data.adminConfigured &&
        !bootstrapQuery.data.envOverride &&
        bootstrapQuery.data.bootstrapAllowed === false && (
          <section
            data-testid="admin-bootstrap-disabled"
            className="mx-auto mt-8 max-w-lg rounded-2xl border border-line bg-surface p-6 text-center sm:p-8"
          >
            <Lock className="mx-auto h-8 w-8 text-navy" strokeWidth={1.6} aria-hidden="true" />
            <h2 className="mt-3 font-sans text-lg font-semibold text-navy-deep">
              Administrator setup is locked
            </h2>
            <p className="mt-2 font-sans text-sm leading-relaxed text-secondary">
              Please configure an administrator account through your deployment settings before signing in.
            </p>
          </section>
        )}

      {/* Signed out state */}
      {!user && bootstrapQuery.data?.adminConfigured && (
        <section className="mx-auto mt-10 max-w-md rounded-2xl border border-line bg-surface p-8 text-center">
          <Lock className="mx-auto h-9 w-9 text-navy" strokeWidth={1.6} aria-hidden="true" />
          <h2 className="mt-4 font-sans text-xl font-semibold text-navy-deep">
            Sign in to continue
          </h2>
          <p className="mt-2 font-sans text-sm text-secondary">
            Sign in with your team account to manage orders, inventory, and customer support.
          </p>
          <Button asChild variant="primary" className="mt-6">
            <Link to="/login" state={{ from: "/admin" }}>
              Sign in
            </Link>
          </Button>
        </section>
      )}

      {/* Customer / non-operations account notice */}
      {user && !hasAnyOpsAccess && bootstrapQuery.data?.adminConfigured && (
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
        <div>
          {/* Phase 4: Role-Scoped SLA KPI Strip */}
          <RoleSlaKpiStrip
            metrics={overviewQuery.data?.slaMetrics}
            loading={overviewQuery.isLoading}
            roleLabel={formatRoleLabel(user.role)}
          />

          <nav
            aria-label="Operations Hub sections"
            className="mt-6 flex flex-wrap items-center gap-2 border-b border-line pb-4"
          >
            {availableTabs.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  data-testid={`admin-tab-${item.id}`}
                  className={cn(
                    "inline-flex min-h-10 items-center gap-2 rounded-full px-4 font-sans text-xs font-semibold transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-[0.5px] active:translate-y-0 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-navy",
                    active
                      ? "bg-navy text-[#fdfbf7] shadow-[0_4px_12px_rgba(23,59,130,0.22)] ring-1 ring-navy"
                      : "btn-ivory-luminous text-secondary hover:text-navy-deep"
                  )}
                >
                  <Icon className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Overview Tab */}
          {tab === "overview" && (
            <section className="mt-6 space-y-6">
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
                        {(["customer", "support", "manager", "admin"] as const).map((r) => (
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
            <section className="mt-6">
              <div className="mb-4 flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-sans text-lg font-semibold text-navy-deep">
                    Storefront orders ({ordersQuery.data?.orders.length ?? 0})
                  </h2>
                  <p className="font-sans text-xs text-secondary">
                    Review customer orders, check item availability, and advance delivery stages.
                  </p>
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
                    {(ordersQuery.data?.orders ?? []).map((order) => (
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
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </section>
          )}

          {/* Catalog & Stock Tab */}
          {tab === "catalog" && (
            <section className="mt-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-sans text-lg font-semibold text-navy-deep">
                    Manage catalog ({catalogProducts.length} items)
                  </h2>
                  <p className="font-sans text-xs text-secondary">
                    Adjust live stock quantities with an audit reason, update prices, or scan any SKU barcode.
                  </p>
                </div>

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
                  {catalogProducts.map((prod) => {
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
                        </TableCell>
                        <TableCell>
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
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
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

          {/* Team & Access Tab (Phase 2 Full CRUD + Audit Log) */}
          {tab === "users" && (
            <Can permission="users.manage">
              <TeamManagementPanel />
            </Can>
          )}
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
  );
}
