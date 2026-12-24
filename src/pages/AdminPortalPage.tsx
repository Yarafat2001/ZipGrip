import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  BarChart3,
  Barcode,
  Check,
  Lock,
  Package,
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
import { fetchProducts } from "@/lib/api/client";
import type { Product } from "@/lib/api/catalogMeta";
import {
  claimInitialAdmin,
  fetchAdminOrders,
  fetchAdminOverview,
  fetchAdminUsers,
  fetchBootstrapStatus,
  formatRoleLabel,
  isStaffRole,
  updateAdminOrderStatus,
  updateAdminProduct,
  updateAdminUserRole,
  type UserRole,
} from "@/lib/api/admin";
import { ApiProblemError } from "@/lib/api/problemDetails";
import { findProductByScan, getProductSku } from "@/lib/barcode";
import { BarcodeLabel } from "@/components/BarcodeLabel";
import { BarcodeScannerModal } from "@/components/BarcodeScannerModal";
import { cn, formatMoney } from "@/lib/utils";
import { useTenant } from "@/features/tenant/TenantContext";
import { useAuth } from "@/features/auth/AuthContext";
import { useCart } from "@/features/checkout/CartContext";

type ConsoleTab = "overview" | "orders" | "catalog" | "users";

export function AdminPortalPage() {
  const { tenantId, tenant } = useTenant();
  const { user, getAccessToken, setSession, setAuthModalOpen, hasPermission } = useAuth();
  const { showToast } = useCart();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<ConsoleTab>("overview");
  const [setupName, setSetupName] = useState("");
  const [setupEmail, setSetupEmail] = useState("");
  const [setupPassword, setSetupPassword] = useState("");
  const [setupError, setSetupError] = useState("");
  const [setupBusy, setSetupBusy] = useState(false);

  const [editingPrice, setEditingPrice] = useState<Record<number, string>>({});
  const [editingTag, setEditingTag] = useState<Record<number, string>>({});
  const [scannerOpen, setScannerOpen] = useState(false);
  const [auditedProductId, setAuditedProductId] = useState<number | null>(null);
  const [barcodeProduct, setBarcodeProduct] = useState<Product | null>(null);

  const accessToken = user ? getAccessToken() : null;
  const staff = isStaffRole(user?.role);

  const bootstrapQuery = useQuery({
    queryKey: ["admin-bootstrap-status", tenantId],
    queryFn: () => fetchBootstrapStatus(tenantId),
    staleTime: 15_000,
  });

  const canOverview = Boolean(
    user && accessToken && (hasPermission("analytics:read") || hasPermission("orders:read:all"))
  );
  const canOrders = Boolean(user && accessToken && hasPermission("orders:read:all"));
  const canUpdateOrders = hasPermission("orders:update_status");
  const canCatalog = Boolean(user && accessToken && hasPermission("catalog:write"));
  const canUsers = Boolean(user && accessToken && hasPermission("users:read"));
  const canUpdateRoles = hasPermission("users:update_role");

  const availableTabs: Array<{ id: ConsoleTab; label: string; icon: typeof BarChart3 }> = [];
  if (canOverview) availableTabs.push({ id: "overview", label: "Overview", icon: BarChart3 });
  if (canOrders) availableTabs.push({ id: "orders", label: "Orders", icon: ShoppingBag });
  if (canCatalog) availableTabs.push({ id: "catalog", label: "Catalog", icon: Package });
  if (canUsers) availableTabs.push({ id: "users", label: "Users & Roles", icon: Users });

  useEffect(() => {
    if (availableTabs.length > 0 && !availableTabs.some((t) => t.id === tab)) {
      setTab(availableTabs[0]!.id);
    }
  }, [availableTabs, tab]);

  const overviewQuery = useQuery({
    queryKey: ["admin-overview", tenantId, user?.userId, user?.role],
    queryFn: () => fetchAdminOverview(tenantId, accessToken ?? ""),
    enabled: canOverview && tab === "overview",
  });

  const ordersQuery = useQuery({
    queryKey: ["admin-orders", tenantId, user?.userId, user?.role],
    queryFn: () => fetchAdminOrders(tenantId, accessToken ?? ""),
    enabled: canOrders && tab === "orders",
  });

  const productsQuery = useQuery({
    queryKey: ["products", tenantId, "all"],
    queryFn: () => fetchProducts(tenantId),
    enabled: canCatalog && tab === "catalog",
  });

  const usersQuery = useQuery({
    queryKey: ["admin-users", tenantId, user?.userId, user?.role],
    queryFn: () => fetchAdminUsers(tenantId, accessToken ?? ""),
    enabled: canUsers && tab === "users",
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
      void queryClient.invalidateQueries({ queryKey: ["products", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["admin-overview", tenantId] });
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
      showToast(`Updated ${updated.name}`);
    },
    onError: (err) => {
      showToast(err instanceof Error ? err.message : "Could not update product");
    },
  });

  const roleMutation = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: UserRole }) =>
      updateAdminUserRole(tenantId, getAccessToken() ?? "", userId, role),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ["admin-users", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["admin-overview", tenantId] });
      showToast(`${updated.fullName} is now ${formatRoleLabel(updated.role)}`);
    },
    onError: (err) => {
      showToast(err instanceof Error ? err.message : "Could not update user role");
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
      });
      setSession(session);
      setSetupPassword("");
      await queryClient.invalidateQueries({ queryKey: ["admin-bootstrap-status", tenantId] });
      showToast("Administrator account initialized");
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

  return (
    <div className="mx-auto max-w-[1260px] px-4 py-8 sm:px-6 sm:py-12">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Link
          to="/"
          className="inline-flex min-h-10 items-center gap-2 rounded-full border border-line-strong bg-surface px-4 py-2 font-sans text-xs font-semibold text-secondary transition-colors hover:bg-cream hover:text-navy"
        >
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
          Back to storefront
        </Link>
        {user && (
          <div className="flex items-center gap-2 font-sans text-xs text-secondary">
            <ShieldCheck className="h-4 w-4 text-navy" strokeWidth={1.7} aria-hidden="true" />
            <span>{user.fullName}</span>
            <span className="text-line-strong" aria-hidden="true">
              ·
            </span>
            <span className="font-semibold text-navy-deep">{formatRoleLabel(user.role)}</span>
          </div>
        )}
      </div>

      <header className="mt-6 border-b border-line pb-6">
        <p className="font-sans text-[11.5px] font-bold uppercase tracking-[0.14em] text-gold-text">
          {tenant.name} · Access Control
        </p>
        <h1 className="mt-1.5 font-sans text-3xl font-bold tracking-[-0.025em] text-navy-deep sm:text-4xl">
          Role &amp; Operations Console
        </h1>
        <p className="mt-2 max-w-2xl font-sans text-sm leading-relaxed text-secondary">
          Every action below is enforced dynamically on the server based on your assigned role
          (Customer, Support Staff, Store Manager, or Administrator).
        </p>
      </header>

      {/* First-run administrator claim form when no admin exists */}
      {bootstrapQuery.data && !bootstrapQuery.data.adminConfigured && !bootstrapQuery.data.envOverride && (
        <section
          data-testid="admin-bootstrap-form"
          className="mx-auto mt-8 max-w-lg rounded-2xl border border-[#c9ad63]/65 bg-surface p-6 shadow-[0_14px_40px_rgba(14,24,40,0.08)] sm:p-8"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line-strong bg-cream text-navy">
              <ShieldCheck className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
            </span>
            <div>
              <h2 className="font-sans text-lg font-semibold text-navy-deep">
                First-run administrator setup
              </h2>
              <p className="font-sans text-xs text-secondary">
                Create the initial Administrator account to unlock role management. This locks automatically once claimed.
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
                placeholder="At least 8 chars with letter & number"
                required
                minLength={8}
              />
            </div>

            {setupError && (
              <p role="alert" className="rounded-lg border border-danger/30 bg-danger-bg px-3 py-2 text-xs text-danger">
                {setupError}
              </p>
            )}

            <Button type="submit" variant="primary" className="w-full" disabled={setupBusy}>
              {setupBusy ? "Setting up…" : "Claim administrator role"}
            </Button>
          </form>
        </section>
      )}

      {/* Signed out state when admin already configured */}
      {!user && bootstrapQuery.data?.adminConfigured && (
        <section className="mx-auto mt-10 max-w-md rounded-2xl border border-line bg-surface p-8 text-center">
          <Lock className="mx-auto h-9 w-9 text-navy" strokeWidth={1.6} aria-hidden="true" />
          <h2 className="mt-4 font-sans text-xl font-semibold text-navy-deep">
            Sign in required
          </h2>
          <p className="mt-2 font-sans text-sm text-secondary">
            Sign in with a Support Staff, Store Manager, or Administrator account to manage operations.
          </p>
          <Button variant="primary" className="mt-6" onClick={() => setAuthModalOpen(true)}>
            Sign in
          </Button>
        </section>
      )}

      {/* Customer (non-staff) access notice */}
      {user && !staff && bootstrapQuery.data?.adminConfigured && (
        <section className="mx-auto mt-8 max-w-2xl rounded-2xl border border-line bg-surface p-7">
          <div className="flex items-start gap-3.5">
            <Lock className="mt-0.5 h-5 w-5 shrink-0 text-navy" strokeWidth={1.8} aria-hidden="true" />
            <div>
              <h2 className="font-sans text-lg font-semibold text-navy-deep">
                Staff access required
              </h2>
              <p className="mt-1 font-sans text-sm text-secondary">
                You are currently signed in as <strong className="text-ink">{formatRoleLabel(user.role)}</strong>.
                Ask an Administrator to elevate your account if you need operational access.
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

      {/* Staff workspace */}
      {user && staff && availableTabs.length > 0 && (
        <div className="mt-7">
          <nav
            aria-label="Role console sections"
            className="flex flex-wrap items-center gap-2 border-b border-line pb-4"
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
                    "inline-flex min-h-10 items-center gap-2 rounded-full border px-4 font-sans text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-navy",
                    active
                      ? "border-navy bg-navy text-surface"
                      : "border-line-strong bg-surface text-secondary hover:bg-cream hover:text-navy"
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
                    <div key={i} className="h-28 animate-pulse rounded-2xl border border-line bg-cream" />
                  ))}
                </div>
              ) : overviewQuery.data ? (
                <>
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-2xl border border-line bg-surface p-5">
                      <p className="font-sans text-xs font-medium text-muted">Total orders</p>
                      <p className="tabular mt-2 font-sans text-3xl font-bold tracking-[-0.02em] text-navy-deep">
                        {overviewQuery.data.totalOrders}
                      </p>
                      <p className="tabular mt-1 font-sans text-xs text-secondary">
                        {overviewQuery.data.pendingOrders} awaiting delivery
                      </p>
                    </div>
                    {overviewQuery.data.totalRevenue !== null && (
                      <div className="rounded-2xl border border-line bg-surface p-5">
                        <p className="font-sans text-xs font-medium text-muted">Store revenue</p>
                        <p className="tabular mt-2 font-sans text-3xl font-bold tracking-[-0.02em] text-navy-deep">
                          {formatMoney(overviewQuery.data.totalRevenue, tenant.currencySymbol)}
                        </p>
                        <p className="mt-1 font-sans text-xs text-secondary">{tenant.regionLabel}</p>
                      </div>
                    )}
                    <div className="rounded-2xl border border-line bg-surface p-5">
                      <p className="font-sans text-xs font-medium text-muted">Catalog inventory</p>
                      <p className="tabular mt-2 font-sans text-3xl font-bold tracking-[-0.02em] text-navy-deep">
                        {overviewQuery.data.inStockCount}/{overviewQuery.data.totalProducts}
                      </p>
                      <p className="tabular mt-1 font-sans text-xs text-secondary">
                        {overviewQuery.data.outOfStockCount} sold out
                      </p>
                    </div>
                    {overviewQuery.data.userCount !== null && (
                      <div className="rounded-2xl border border-line bg-surface p-5">
                        <p className="font-sans text-xs font-medium text-muted">Registered users</p>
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
                    <div className="rounded-2xl border border-line bg-surface p-6">
                      <h2 className="font-sans text-base font-semibold text-navy-deep">
                        Active accounts by role
                      </h2>
                      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        {(["customer", "support", "manager", "admin"] as const).map((r) => (
                          <div key={r} className="rounded-xl border border-line bg-cream/60 px-4 py-3">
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
              <div className="mb-4 flex items-center justify-between">
                <h2 className="font-sans text-lg font-semibold text-navy-deep">
                  Storefront orders ({ordersQuery.data?.orders.length ?? 0})
                </h2>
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
                <div className="rounded-2xl border border-line bg-surface p-10 text-center font-sans text-sm text-secondary">
                  No orders have been placed in {tenant.name} yet.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
                  <table className="w-full min-w-[680px] border-collapse font-sans text-left text-sm">
                    <thead>
                      <tr className="border-b border-line bg-cream/70 text-xs font-semibold text-muted">
                        <th className="px-4 py-3">Order</th>
                        <th className="px-4 py-3">Area</th>
                        <th className="px-4 py-3">Items</th>
                        <th className="px-4 py-3">Total</th>
                        <th className="px-4 py-3">Fulfillment stage</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {(ordersQuery.data?.orders ?? []).map((order) => (
                        <tr key={order.orderNumber}>
                          <td className="px-4 py-3 font-semibold text-navy-deep">
                            {order.orderNumber}
                          </td>
                          <td className="px-4 py-3 text-secondary">{order.deliveryArea}</td>
                          <td className="tabular px-4 py-3 text-secondary">
                            {order.items.reduce((s, i) => s + i.quantity, 0)}
                          </td>
                          <td className="tabular px-4 py-3 font-semibold text-navy-deep">
                            {formatMoney(order.total, tenant.currencySymbol)}
                          </td>
                          <td className="px-4 py-3">
                            {canUpdateOrders ? (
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
                            ) : (
                              <span className="font-semibold text-navy">{order.status}</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {/* Catalog Tab */}
          {tab === "catalog" && (
            <section className="mt-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-sans text-lg font-semibold text-navy-deep">
                    Manage catalog ({catalogProducts.length} items)
                  </h2>
                  <p className="font-sans text-xs text-secondary">
                    Scan any SKU label to audit availability, update price, or print replacement barcodes.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="gold"
                  size="sm"
                  data-testid="admin-scan-audit-btn"
                  onClick={() => setScannerOpen(true)}
                >
                  <ScanBarcode className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
                  Scan to audit stock
                </Button>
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
                    className="rounded-2xl border border-[#c9ad63]/70 bg-cream/70 p-4 shadow-[0_10px_28px_rgba(14,24,40,0.06)] sm:p-5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="flex items-center gap-3.5">
                        <img
                          src={auditedProduct.imageUrl}
                          alt={auditedProduct.name}
                          width={56}
                          height={56}
                          className="h-14 w-14 rounded-xl border border-line object-cover"
                        />
                        <div>
                          <p className="font-sans text-[10.5px] font-bold uppercase tracking-[0.14em] text-gold-text">
                            Active stock audit
                          </p>
                          <h3 className="font-sans text-base font-bold text-navy-deep">
                            {auditedProduct.name}
                          </h3>
                          <p className="tabular font-sans text-xs font-semibold tracking-[0.06em] text-secondary">
                            {auditSku} · {auditedProduct.subcategory}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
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
                          variant="outline"
                          size="sm"
                          onClick={() => setScannerOpen(true)}
                        >
                          <ScanBarcode className="h-3.5 w-3.5" aria-hidden="true" />
                          Scan next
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
                          className="mb-1 block font-sans text-[11px] font-semibold text-muted"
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
                          className="mb-1 block font-sans text-[11px] font-semibold text-muted"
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
                      <button
                        type="button"
                        onClick={() =>
                          productMutation.mutate({
                            productId: auditedProduct.id,
                            patch: { inStock: !auditedProduct.inStock },
                          })
                        }
                        className={cn(
                          "h-9 rounded-full border px-4 font-sans text-xs font-semibold transition-colors",
                          auditedProduct.inStock
                            ? "border-emerald-700/25 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                            : "border-danger/30 bg-danger-bg text-danger hover:bg-danger/10"
                        )}
                      >
                        {auditedProduct.inStock ? "In stock (tap to mark sold out)" : "Sold out (tap to restock)"}
                      </button>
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

              <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
                <table className="w-full min-w-[860px] border-collapse font-sans text-left text-sm">
                  <thead>
                    <tr className="border-b border-line bg-cream/70 text-xs font-semibold text-muted">
                      <th className="px-4 py-3">Product</th>
                      <th className="px-4 py-3">SKU</th>
                      <th className="px-4 py-3">Price ({tenant.currencySymbol})</th>
                      <th className="px-4 py-3">Label tag</th>
                      <th className="px-4 py-3">Availability</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {catalogProducts.map((prod) => {
                      const prodSku = getProductSku(tenantId, prod.id);
                      const draftPrice = editingPrice[prod.id] ?? String(prod.price);
                      const draftTag = editingTag[prod.id] ?? prod.tag;
                      const dirty =
                        draftPrice !== String(prod.price) || draftTag !== prod.tag;
                      const isAudited = auditedProductId === prod.id;
                      return (
                        <tr
                          key={prod.id}
                          className={cn(isAudited && "bg-[#f8f0d8]/55")}
                        >
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3">
                              <img
                                src={prod.imageUrl}
                                alt={prod.name}
                                width={40}
                                height={40}
                                className="h-10 w-10 rounded-lg border border-line object-cover"
                              />
                              <div className="min-w-0">
                                <p className="truncate font-semibold text-navy-deep">{prod.name}</p>
                                <p className="text-xs text-muted">{prod.subcategory}</p>
                              </div>
                            </div>
                          </td>
                          <td className="tabular px-4 py-3 font-sans text-xs font-semibold tracking-[0.04em] text-secondary">
                            {prodSku}
                          </td>
                          <td className="px-4 py-3">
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
                              className="tabular h-9 w-28"
                            />
                          </td>
                          <td className="px-4 py-3">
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
                              className="h-9 w-40"
                            />
                          </td>
                          <td className="px-4 py-3">
                            <button
                              type="button"
                              onClick={() =>
                                productMutation.mutate({
                                  productId: prod.id,
                                  patch: { inStock: !prod.inStock },
                                })
                              }
                              className={cn(
                                "rounded-full border px-3 py-1 font-sans text-xs font-semibold transition-colors",
                                prod.inStock
                                  ? "border-emerald-700/25 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                                  : "border-danger/30 bg-danger-bg text-danger hover:bg-danger/10"
                              )}
                            >
                              {prod.inStock ? "In stock" : "Sold out"}
                            </button>
                          </td>
                          <td className="px-4 py-3 text-right">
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
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Users & Roles Tab */}
          {tab === "users" && (
            <section className="mt-6 space-y-6">
              <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
                <table className="w-full min-w-[680px] border-collapse font-sans text-left text-sm">
                  <thead>
                    <tr className="border-b border-line bg-cream/70 text-xs font-semibold text-muted">
                      <th className="px-4 py-3">Name</th>
                      <th className="px-4 py-3">Email</th>
                      <th className="px-4 py-3">Orders</th>
                      <th className="px-4 py-3">Assigned role</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {(usersQuery.data?.users ?? []).map((acct) => (
                      <tr key={acct.userId}>
                        <td className="px-4 py-3 font-semibold text-navy-deep">
                          {acct.fullName}
                        </td>
                        <td className="px-4 py-3 text-secondary">{acct.email}</td>
                        <td className="tabular px-4 py-3 text-secondary">
                          {acct.orderCount ?? 0}
                        </td>
                        <td className="px-4 py-3">
                          {canUpdateRoles ? (
                            <select
                              aria-label={`Role for ${acct.fullName}`}
                              value={acct.role}
                              disabled={roleMutation.isPending}
                              onChange={(e) =>
                                roleMutation.mutate({
                                  userId: acct.userId,
                                  role: e.target.value as UserRole,
                                })
                              }
                              className="h-9 rounded-lg border border-line-strong bg-paper px-3 font-sans text-xs font-semibold text-navy-deep focus:outline-2 focus:outline-navy"
                            >
                              {(["customer", "support", "manager", "admin"] as const).map((r) => (
                                <option key={r} value={r}>
                                  {formatRoleLabel(r)}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="font-semibold text-navy">
                              {formatRoleLabel(acct.role)}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {usersQuery.data?.roles && (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {usersQuery.data.roles.map((r) => (
                    <div key={r.id} className="rounded-xl border border-line bg-cream/60 p-4">
                      <p className="font-sans text-sm font-semibold text-navy-deep">{r.label}</p>
                      <p className="mt-1 font-sans text-xs leading-relaxed text-secondary">
                        {r.description}
                      </p>
                      <p className="tabular mt-2 font-sans text-[11px] font-semibold text-muted">
                        {(r.permissions ?? []).length} elevated permissions
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      )}
      <BarcodeScannerModal
        open={scannerOpen}
        onOpenChange={setScannerOpen}
        onScan={handleInventoryScan}
        title="Scan SKU for stock audit"
        description="Point your camera at a shelf/item label or scan with a handheld USB reader."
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
