import { ApiProblemError, type ProblemDetails } from "./problemDetails";
import type { OrderTrackingDto } from "./tracking";
import type { Hub, Product } from "./catalogMeta";

export type UserRole =
  | "customer"
  | "commercial_sourcing"
  | "bd_marketing"
  | "marketing"
  | "customer_service"
  | "order_management"
  | "operations_inventory"
  | "logistics"
  | "logistics_finance"
  | "finance"
  | "owner";
export type UserStatus = "active" | "invited" | "suspended";
export type StockAdjustReason = "Restock" | "Damage" | "Correction" | "Return";
export type SlaStatus = "on_track" | "at_risk" | "breached";

export const STOCK_ADJUST_REASONS: readonly StockAdjustReason[] = [
  "Restock",
  "Damage",
  "Correction",
  "Return",
];

export type Permission =
  | "orders:read:all"
  | "orders:update_status"
  | "subscribers:read"
  | "catalog:write"
  | "analytics:read"
  | "users:read"
  | "users:update_role"
  | "orders.read"
  | "orders.note"
  | "tickets.manage"
  | "customers.read"
  | "refunds.request"
  | "catalog.write"
  | "inventory.write"
  | "orders.fulfill"
  | "bundles.manage"
  | "staff.view"
  | "users.manage"
  | "roles.manage"
  | "settings.write"
  | "audit.read"
  | "products.view"
  | "products.create"
  | "products.update"
  | "suppliers.manage"
  | "costing.calculate"
  | "pricing.propose"
  | "pricing.approve"
  | "offers.manage"
  | "campaigns.create"
  | "campaigns.update"
  | "campaigns.activate"
  | "campaigns.pause"
  | "marketing.analytics.view"
  | "inbox.view_assigned"
  | "inbox.reply"
  | "customers.view_assigned"
  | "leads.create"
  | "draft_orders.create"
  | "orders.verify"
  | "orders.confirm"
  | "orders.hold"
  | "orders.release_for_fulfilment"
  | "inventory.view"
  | "inventory.receive"
  | "inventory.count"
  | "inventory.reserve"
  | "inventory.adjust_request"
  | "warehouse.pick"
  | "warehouse.qc"
  | "warehouse.pack"
  | "dispatch.handover.record"
  | "shipments.book"
  | "shipments.track"
  | "shipments.update"
  | "shipments.exceptions.manage"
  | "cod.collection.record"
  | "finance.transactions.view"
  | "finance.reconciliation.prepare"
  | "finance.reconcile"
  | "finance.expenses.manage"
  | "finance.refunds.approve"
  | "finance.profitability.view"
  | "analytics.executive.view"
  | "approvals.view"
  | "approvals.authorise"
  | "business.reports.view";

export const PERMISSION_ALIASES: Record<string, Permission[]> = {
  "orders:read:all": ["orders.read"],
  "orders.read": ["orders:read:all"],
  "orders:update_status": ["orders.note", "orders.fulfill"],
  "orders.note": ["orders:update_status"],
  "orders.fulfill": ["orders:update_status"],
  "subscribers:read": ["customers.read"],
  "customers.read": ["subscribers:read"],
  "catalog:write": ["catalog.write"],
  "catalog.write": ["catalog:write"],
  "inventory.write": [],
  "analytics:read": ["staff.view"],
  "staff.view": ["analytics:read"],
  "users:read": ["users.manage"],
  "users:update_role": ["users.manage", "roles.manage"],
  "users.manage": ["users:read", "users:update_role"],
  "roles.manage": ["users:update_role"],
};

export const PERMISSION_LABELS: Partial<Record<Permission, string>> = {
  "orders.read": "View storefront orders & statuses",
  "orders.note": "Add order notes & customer updates",
  "tickets.manage": "Manage unified inbox & support tickets",
  "customers.read": "View customer profiles & Circle subscribers",
  "refunds.request": "Submit threshold-capped refund requests",
  "catalog.write": "Edit catalog pricing, tags & availability",
  "inventory.write": "Adjust live stock quantities & thresholds",
  "orders.fulfill": "Advance order fulfillment & courier dispatch",
  "bundles.manage": "Manage campaigns, bundles & Dhaka zones",
  "staff.view": "Inspect departmental performance & SLA metrics",
  "users.manage": "Invite, edit, suspend & remove team accounts",
  "roles.manage": "Assign role presets & custom capabilities",
  "settings.write": "Update storefront operational settings",
  "audit.read": "Review immutable security & stock audit trail",
  "products.view": "Inspect commercial catalog & margin desk",
  "products.create": "Create new commercial product listings",
  "products.update": "Update product pricing, cost & readiness",
  "suppliers.manage": "Manage suppliers, MOQ & lead times",
  "costing.calculate": "Calculate landed cost & gross margin",
  "pricing.propose": "Propose SKU selling price changes",
  "pricing.approve": "Approve commercial pricing & offers",
  "offers.manage": "Publish & approve campaign offer readiness",
  "campaigns.create": "Create demand-generation campaigns",
  "campaigns.update": "Update campaign channels & budgets",
  "campaigns.activate": "Launch commercial-approved campaigns",
  "campaigns.pause": "Pause active marketing campaigns",
  "marketing.analytics.view": "View campaign leads & attribution metrics",
  "inbox.view_assigned": "View assigned customer conversations",
  "inbox.reply": "Reply across WhatsApp, Messenger & web chat",
  "customers.view_assigned": "View assigned customer history & orders",
  "leads.create": "Capture & qualify sales leads",
  "draft_orders.create": "Create draft orders for verification",
  "orders.verify": "Verify customer identity, address & COD",
  "orders.confirm": "Confirm verified orders for warehouse",
  "orders.hold": "Place orders on verification hold",
  "orders.release_for_fulfilment": "Release confirmed orders to warehouse",
  "inventory.view": "Monitor live warehouse stock & ledger",
  "inventory.receive": "Record inbound goods receiving",
  "inventory.count": "Perform cycle counts & stock audits",
  "inventory.reserve": "Reserve stock safely for confirmed orders",
  "inventory.adjust_request": "Submit stock adjustment requests",
  "warehouse.pick": "Execute warehouse picking queue",
  "warehouse.qc": "Perform quality control inspection",
  "warehouse.pack": "Pack & label outbound parcels",
  "dispatch.handover.record": "Record courier dispatch handover",
  "shipments.book": "Book courier shipments & air waybills",
  "shipments.track": "Track live courier delivery outcomes",
  "shipments.update": "Update shipment & zone delivery status",
  "shipments.exceptions.manage": "Handle failed deliveries & RTO",
  "cod.collection.record": "Record courier COD cash collection",
  "finance.transactions.view": "View store P&L & ledger transactions",
  "finance.reconciliation.prepare": "Prepare COD & bank settlement matching",
  "finance.reconcile": "Approve bank settlement reconciliation",
  "finance.expenses.manage": "Record operating & courier expenses",
  "finance.refunds.approve": "Approve customer refund payouts",
  "finance.profitability.view": "Inspect gross & net profitability",
  "analytics.executive.view": "View company-wide Stage 7 executive BI",
  "approvals.view": "Inspect separation-of-duties approval queue",
  "approvals.authorise": "Approve or reject governed requests",
  "business.reports.view": "Access cross-department business reports",
};

export function formatPermissionLabel(perm: Permission): string {
  return (
    PERMISSION_LABELS[perm] ??
    perm
      .replace(/[.:_]/g, " ")
      .replace(/\b\w/g, (ch) => ch.toUpperCase())
  );
}

export function matchesPermission(granted: readonly Permission[], required: Permission): boolean {
  if (granted.includes(required)) return true;
  const aliases = PERMISSION_ALIASES[required];
  return aliases ? aliases.some((alias) => granted.includes(alias)) : false;
}

export interface CapabilityDefinitionDto {
  id: Permission;
  label: string;
  group: "Support" | "Store Operations" | "Administration";
  description: string;
}

export interface RoleDefinitionDto {
  id: UserRole;
  label: string;
  description: string;
  permissions?: Permission[];
  permissionCount?: number;
}

export interface BootstrapStatusDto {
  adminConfigured: boolean;
  envOverride: boolean;
  bootstrapAllowed?: boolean;
  bootstrapTokenRequired?: boolean;
  roles: RoleDefinitionDto[];
}

export interface SlaKpiCardDto {
  id: string;
  label: string;
  value: string;
  target: string;
  detail: string;
  status: SlaStatus;
}

export interface AdminOverviewDto {
  tenantId: string;
  totalOrders: number;
  pendingOrders: number;
  totalRevenue: number | null;
  totalProducts: number;
  inStockCount: number;
  lowStockCount?: number;
  outOfStockCount: number;
  subscriberCount: number | null;
  userCount: number | null;
  roleCounts: Record<UserRole, number> | null;
  activeTeamCount?: number;
  slaScope?: "support" | "manager" | "admin";
  slaMetrics?: SlaKpiCardDto[];
}

export interface AdminOrderStageDto {
  status: string;
  stageIndex: number;
}

export interface AdminOrdersResponse {
  orders: OrderTrackingDto[];
  stages: AdminOrderStageDto[];
}

export interface AdminUserDto {
  userId: string;
  fullName: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  capabilityOverrides?: Permission[];
  permissions: Permission[];
  createdAtUtc: string;
  orderCount?: number;
  accessResetIssued?: boolean;
}

export interface AdminUsersResponse {
  users: AdminUserDto[];
  totalCount?: number;
  activeAdminCount?: number;
  roles: RoleDefinitionDto[];
  capabilities?: CapabilityDefinitionDto[];
}

export interface AuditLogDto {
  id: string;
  tenantId: string;
  actorId?: string;
  actorUserId?: string;
  actorEmail?: string;
  actorName: string;
  actorRole?: string;
  action: string;
  targetType: string;
  targetId: string;
  targetLabel: string;
  reason: string;
  metadata: Record<string, unknown>;
  createdAtUtc: string;
}

export interface AdminAuditLogsResponse {
  entries: AuditLogDto[];
  totalCount: number;
}

export interface BootstrapSessionResponse {
  userId: string;
  fullName: string;
  email: string;
  role: UserRole;
  status?: UserStatus;
  permissions: Permission[];
  capabilityOverrides?: Permission[];
  tenantId: string;
  accessToken: string;
  accessTokenExpiresAtUtc: string;
}

const ROLE_LABELS: Record<UserRole, string> = {
  customer: "Customer",
  commercial_sourcing: "Commercial / Sourcing",
  bd_marketing: "BD / Marketing",
  marketing: "Marketing",
  customer_service: "Customer Service",
  order_management: "Order Management",
  operations_inventory: "Ops / Inventory",
  logistics: "Logistics",
  logistics_finance: "Logistics / Finance",
  finance: "Finance & Accounts",
  owner: "Merchant Owner / CEO",
};

export function formatRoleLabel(role: UserRole | undefined): string {
  return role ? ROLE_LABELS[role] ?? "Customer" : "Customer";
}

export function isStaffRole(role: UserRole | undefined): boolean {
  return Boolean(role && role !== "customer");
}

const API_BASE_URL = (
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() ?? ""
).replace(/\/+$/, "");

async function parseError(response: Response, fallbackTitle: string): Promise<ApiProblemError> {
  try {
    const body = (await response.json()) as ProblemDetails;
    if (body && typeof body === "object") {
      return new ApiProblemError(body, response.status);
    }
  } catch {
    // fallback below
  }
  return new ApiProblemError(
    {
      title: fallbackTitle,
      status: response.status,
      detail: response.statusText || fallbackTitle,
    },
    response.status
  );
}

function authHeaders(tenantId: string, token: string): HeadersInit {
  return {
    "X-Tenant-Id": tenantId,
    Authorization: `Bearer ${token}`,
    Accept: "application/json",
  };
}

export async function fetchBootstrapStatus(tenantId: string): Promise<BootstrapStatusDto> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/bootstrap-status`, {
    method: "GET",
    credentials: "include",
    headers: { "X-Tenant-Id": tenantId, Accept: "application/json" },
  });
  if (!res.ok) throw await parseError(res, "Unable to check operations setup status");
  return (await res.json()) as BootstrapStatusDto;
}

export async function claimInitialAdmin(
  tenantId: string,
  payload: { fullName: string; email: string; password: string; bootstrapToken?: string }
): Promise<BootstrapSessionResponse> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/bootstrap`, {
    method: "POST",
    credentials: "include",
    headers: {
      "X-Tenant-Id": tenantId,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await parseError(res, "Unable to initialize administrator account");
  return (await res.json()) as BootstrapSessionResponse;
}

export async function fetchAdminOverview(
  tenantId: string,
  accessToken: string
): Promise<AdminOverviewDto> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/overview`, {
    method: "GET",
    credentials: "include",
    headers: authHeaders(tenantId, accessToken),
  });
  if (!res.ok) throw await parseError(res, "Unable to load operations overview");
  return (await res.json()) as AdminOverviewDto;
}

export async function fetchAdminOrders(
  tenantId: string,
  accessToken: string
): Promise<AdminOrdersResponse> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/orders`, {
    method: "GET",
    credentials: "include",
    headers: authHeaders(tenantId, accessToken),
  });
  if (!res.ok) throw await parseError(res, "Unable to load orders");
  return (await res.json()) as AdminOrdersResponse;
}

export async function updateAdminOrderStatus(
  tenantId: string,
  accessToken: string,
  orderNumber: string,
  stageIndex: number
): Promise<OrderTrackingDto> {
  const res = await fetch(
    `${API_BASE_URL}/api/v1/admin/orders/${encodeURIComponent(orderNumber)}/status`,
    {
      method: "PATCH",
      credentials: "include",
      headers: { ...authHeaders(tenantId, accessToken), "Content-Type": "application/json" },
      body: JSON.stringify({ stageIndex }),
    }
  );
  if (!res.ok) throw await parseError(res, "Unable to update order status");
  return (await res.json()) as OrderTrackingDto;
}

export type AdminProductUpdateResult = Product & {
  notifiedCount?: number;
  auditEntry?: AuditLogDto;
};

export async function createAdminProduct(
  tenantId: string,
  accessToken: string,
  payload: {
    name: string;
    categoryId: string;
    subcategory: string;
    price: number;
    landedCost?: number;
    supplierName?: string;
    moq?: number;
    leadTimeDays?: number;
    offerReady?: boolean;
    tag?: string;
    description?: string;
    onHandQty?: number;
    fileDataBase64?: string;
    mimeType?: string;
  }
): Promise<Product> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/products`, {
    method: "POST",
    credentials: "include",
    headers: { ...authHeaders(tenantId, accessToken), "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await parseError(res, "Unable to create product");
  return (await res.json()) as Product;
}

export async function updateAdminProduct(
  tenantId: string,
  accessToken: string,
  productId: number,
  patch: {
    inStock?: boolean;
    price?: number;
    tag?: string;
    name?: string;
    categoryId?: string;
    subcategory?: string;
    description?: string;
    landedCost?: number;
    supplierName?: string;
    moq?: number;
    leadTimeDays?: number;
    offerReady?: boolean;
  }
): Promise<AdminProductUpdateResult> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/products/${productId}`, {
    method: "PATCH",
    credentials: "include",
    headers: { ...authHeaders(tenantId, accessToken), "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
  if (!res.ok) throw await parseError(res, "Unable to update product");
  return (await res.json()) as AdminProductUpdateResult;
}

export async function adjustAdminProductStock(
  tenantId: string,
  accessToken: string,
  productId: number,
  payload: {
    mode: "delta" | "set";
    quantity: number;
    reason: StockAdjustReason;
    note?: string;
    lowStockThreshold?: number;
  }
): Promise<AdminProductUpdateResult> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/products/${productId}/stock`, {
    method: "POST",
    credentials: "include",
    headers: { ...authHeaders(tenantId, accessToken), "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await parseError(res, "Unable to adjust stock quantity");
  return (await res.json()) as AdminProductUpdateResult;
}

export async function fetchAdminUsers(
  tenantId: string,
  accessToken: string,
  filters?: { q?: string; role?: string; status?: string }
): Promise<AdminUsersResponse> {
  const params = new URLSearchParams();
  if (filters?.q?.trim()) params.set("q", filters.q.trim());
  if (filters?.role && filters.role !== "all") params.set("role", filters.role);
  if (filters?.status && filters.status !== "all") params.set("status", filters.status);
  const qs = params.toString();
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/users${qs ? `?${qs}` : ""}`, {
    method: "GET",
    credentials: "include",
    headers: authHeaders(tenantId, accessToken),
  });
  if (!res.ok) throw await parseError(res, "Unable to load team members");
  return (await res.json()) as AdminUsersResponse;
}

export async function createAdminUser(
  tenantId: string,
  accessToken: string,
  payload: {
    fullName: string;
    email: string;
    role: UserRole;
    status?: "active" | "invited";
    password?: string;
    capabilityOverrides?: Permission[];
    reason?: string;
  }
): Promise<AdminUserDto> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/users`, {
    method: "POST",
    credentials: "include",
    headers: { ...authHeaders(tenantId, accessToken), "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await parseError(res, "Unable to invite team member");
  return (await res.json()) as AdminUserDto;
}

export async function updateAdminUser(
  tenantId: string,
  accessToken: string,
  userId: string,
  payload: {
    fullName?: string;
    role?: UserRole;
    status?: UserStatus;
    capabilityOverrides?: Permission[];
    resetAccess?: boolean;
    reason?: string;
  }
): Promise<AdminUserDto> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/users/${encodeURIComponent(userId)}`, {
    method: "PATCH",
    credentials: "include",
    headers: { ...authHeaders(tenantId, accessToken), "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await parseError(res, "Unable to update team member");
  return (await res.json()) as AdminUserDto;
}

export async function deleteAdminUser(
  tenantId: string,
  accessToken: string,
  userId: string,
  reason?: string
): Promise<{ deletedUserId: string; email: string }> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/users/${encodeURIComponent(userId)}`, {
    method: "DELETE",
    credentials: "include",
    headers: { ...authHeaders(tenantId, accessToken), "Content-Type": "application/json" },
    body: JSON.stringify({ reason }),
  });
  if (!res.ok) throw await parseError(res, "Unable to remove team member");
  return (await res.json()) as { deletedUserId: string; email: string };
}

export async function updateAdminUserRole(
  tenantId: string,
  accessToken: string,
  userId: string,
  role: UserRole
): Promise<AdminUserDto> {
  const res = await fetch(
    `${API_BASE_URL}/api/v1/admin/users/${encodeURIComponent(userId)}/role`,
    {
      method: "PATCH",
      credentials: "include",
      headers: { ...authHeaders(tenantId, accessToken), "Content-Type": "application/json" },
      body: JSON.stringify({ role }),
    }
  );
  if (!res.ok) throw await parseError(res, "Unable to update user role");
  return (await res.json()) as AdminUserDto;
}

export async function fetchAdminAuditLogs(
  tenantId: string,
  accessToken: string,
  limit = 40
): Promise<AdminAuditLogsResponse> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/audit-logs?limit=${limit}`, {
    method: "GET",
    credentials: "include",
    headers: authHeaders(tenantId, accessToken),
  });
  if (!res.ok) throw await parseError(res, "Unable to load audit trail");
  return (await res.json()) as AdminAuditLogsResponse;
}

export interface MarketingCampaignDto {
  id: string;
  tenantId: string;
  name: string;
  channel: "Meta Ads" | "TikTok" | "Google" | "Email" | "Influencer";
  productId: number | null;
  budgetMinor: number;
  status: "Draft" | "Active" | "Paused" | "Completed";
  leadsGenerated: number;
  ordersAttributed: number;
  createdAtUtc: string;
}

export interface UnifiedConversationDto {
  id: string;
  tenantId: string;
  channel: "whatsapp" | "messenger" | "instagram" | "webchat";
  customerName: string;
  customerPhone: string;
  productId: number | null;
  status: "open" | "awaiting_customer" | "draft_order_created" | "resolved";
  messages: Array<{ id: string; sender: "customer" | "agent"; text: string; createdAtUtc: string }>;
  linkedOrderNumber: string | null;
  updatedAtUtc: string;
}

export interface StockMovementDto {
  id: string;
  tenantId: string;
  productId: number;
  productName: string;
  movementType: string;
  deltaQty: number;
  balanceAfter: number;
  reason: string;
  actorName: string;
  actorRole: string;
  createdAtUtc: string;
}

export interface CodReconciliationDto {
  orderNumber: string;
  customerName: string;
  orderStatus: string;
  paymentMethod: string;
  total: number;
  codStatus: "pending_collection" | "collected_pending_remittance" | "bank_reconciled";
  courierFee: number;
  netSettled: number;
  bankRef: string;
  reconciledAtUtc: string | null;
}

export async function fetchMarketingCampaigns(
  tenantId: string,
  accessToken: string
): Promise<{ campaigns: MarketingCampaignDto[] }> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/marketing/campaigns`, {
    method: "GET",
    credentials: "include",
    headers: authHeaders(tenantId, accessToken),
  });
  if (!res.ok) throw await parseError(res, "Unable to load campaigns");
  return (await res.json()) as { campaigns: MarketingCampaignDto[] };
}

export async function createMarketingCampaign(
  tenantId: string,
  accessToken: string,
  payload: { name: string; channel: MarketingCampaignDto["channel"]; productId: number | null; budgetMinor: number; status: "Draft" | "Active" }
): Promise<MarketingCampaignDto> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/marketing/campaigns`, {
    method: "POST",
    credentials: "include",
    headers: { ...authHeaders(tenantId, accessToken), "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await parseError(res, "Unable to create campaign");
  return (await res.json()) as MarketingCampaignDto;
}

export async function updateMarketingCampaignStatus(
  tenantId: string,
  accessToken: string,
  campaignId: string,
  status: MarketingCampaignDto["status"]
): Promise<MarketingCampaignDto> {
  const res = await fetch(
    `${API_BASE_URL}/api/v1/admin/marketing/campaigns/${encodeURIComponent(campaignId)}`,
    {
      method: "PATCH",
      credentials: "include",
      headers: { ...authHeaders(tenantId, accessToken), "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    }
  );
  if (!res.ok) throw await parseError(res, "Unable to update campaign");
  return (await res.json()) as MarketingCampaignDto;
}

export async function fetchUnifiedInbox(
  tenantId: string,
  accessToken: string
): Promise<{ conversations: UnifiedConversationDto[] }> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/inbox`, {
    method: "GET",
    credentials: "include",
    headers: authHeaders(tenantId, accessToken),
  });
  if (!res.ok) throw await parseError(res, "Unable to load unified inbox");
  return (await res.json()) as { conversations: UnifiedConversationDto[] };
}

export async function replyUnifiedConversation(
  tenantId: string,
  accessToken: string,
  conversationId: string,
  text: string
): Promise<UnifiedConversationDto> {
  const res = await fetch(
    `${API_BASE_URL}/api/v1/admin/inbox/${encodeURIComponent(conversationId)}/reply`,
    {
      method: "POST",
      credentials: "include",
      headers: { ...authHeaders(tenantId, accessToken), "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    }
  );
  if (!res.ok) throw await parseError(res, "Unable to send reply");
  return (await res.json()) as UnifiedConversationDto;
}

export async function createDraftOrderFromConversation(
  tenantId: string,
  accessToken: string,
  conversationId: string,
  payload: { productId?: number; quantity?: number; address?: string }
): Promise<{ order: OrderTrackingDto; conversation: UnifiedConversationDto }> {
  const res = await fetch(
    `${API_BASE_URL}/api/v1/admin/inbox/${encodeURIComponent(conversationId)}/draft-order`,
    {
      method: "POST",
      credentials: "include",
      headers: { ...authHeaders(tenantId, accessToken), "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
  if (!res.ok) throw await parseError(res, "Unable to create draft order");
  return (await res.json()) as { order: OrderTrackingDto; conversation: UnifiedConversationDto };
}

export async function verifyAdminOrder(
  tenantId: string,
  accessToken: string,
  orderNumber: string,
  decision: "confirmed" | "on_hold",
  note?: string
): Promise<OrderTrackingDto> {
  const res = await fetch(
    `${API_BASE_URL}/api/v1/admin/orders/${encodeURIComponent(orderNumber)}/verify`,
    {
      method: "POST",
      credentials: "include",
      headers: { ...authHeaders(tenantId, accessToken), "Content-Type": "application/json" },
      body: JSON.stringify({ decision, note }),
    }
  );
  if (!res.ok) throw await parseError(res, "Unable to verify order");
  return (await res.json()) as OrderTrackingDto;
}

export async function fetchInventoryMovements(
  tenantId: string,
  accessToken: string
): Promise<{ movements: StockMovementDto[] }> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/inventory/movements`, {
    method: "GET",
    credentials: "include",
    headers: authHeaders(tenantId, accessToken),
  });
  if (!res.ok) throw await parseError(res, "Unable to load stock movements");
  return (await res.json()) as { movements: StockMovementDto[] };
}

export async function reserveInventoryStock(
  tenantId: string,
  accessToken: string,
  payload: { orderNumber: string; productId: number; quantity: number }
): Promise<{ orderNumber: string; productId: number; reservedQty: number; availableQty: number }> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/inventory/reserve`, {
    method: "POST",
    credentials: "include",
    headers: { ...authHeaders(tenantId, accessToken), "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await parseError(res, "Unable to reserve inventory stock");
  return (await res.json()) as { orderNumber: string; productId: number; reservedQty: number; availableQty: number };
}

export async function advanceWarehouseFulfilment(
  tenantId: string,
  accessToken: string,
  orderNumber: string,
  stage: "allocated" | "picking" | "picked" | "quality_checked" | "packing" | "packed" | "outbound_ready" | "handed_over",
  note?: string
): Promise<{ orderNumber: string; stage: string }> {
  const res = await fetch(
    `${API_BASE_URL}/api/v1/admin/warehouse/fulfilment/${encodeURIComponent(orderNumber)}`,
    {
      method: "POST",
      credentials: "include",
      headers: { ...authHeaders(tenantId, accessToken), "Content-Type": "application/json" },
      body: JSON.stringify({ stage, note }),
    }
  );
  if (!res.ok) throw await parseError(res, "Unable to advance warehouse fulfilment");
  return (await res.json()) as { orderNumber: string; stage: string };
}

export async function inspectInventoryReturn(
  tenantId: string,
  accessToken: string,
  payload: { productId: number; quantity: number; grade: "sellable" | "damaged" | "quarantine" | "write_off" }
): Promise<{ productId: number; grade: string; onHandQty: number; availableQty: number }> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/inventory/return-inspect`, {
    method: "POST",
    credentials: "include",
    headers: { ...authHeaders(tenantId, accessToken), "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await parseError(res, "Unable to inspect returned item");
  return (await res.json()) as { productId: number; grade: string; onHandQty: number; availableQty: number };
}

export async function fetchCodReconciliation(
  tenantId: string,
  accessToken: string
): Promise<{ records: CodReconciliationDto[] }> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/logistics/cod-reconciliation`, {
    method: "GET",
    credentials: "include",
    headers: authHeaders(tenantId, accessToken),
  });
  if (!res.ok) throw await parseError(res, "Unable to load COD reconciliation");
  return (await res.json()) as { records: CodReconciliationDto[] };
}

export async function reconcileCodOrder(
  tenantId: string,
  accessToken: string,
  orderNumber: string,
  payload: { codStatus: CodReconciliationDto["codStatus"]; courierFee: number; netSettled: number; bankRef: string }
): Promise<CodReconciliationDto> {
  const res = await fetch(
    `${API_BASE_URL}/api/v1/admin/logistics/cod-reconciliation/${encodeURIComponent(orderNumber)}`,
    {
      method: "POST",
      credentials: "include",
      headers: { ...authHeaders(tenantId, accessToken), "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
  if (!res.ok) throw await parseError(res, "Unable to reconcile COD order");
  return (await res.json()) as CodReconciliationDto;
}

export interface FinanceSummaryDto {
  revenue: number;
  cogs: number;
  grossProfit: number;
  operatingExpenses: number;
  netProfit: number;
  codReconciled: number;
  expenses: Array<{ id: string; category: string; description: string; amount: number; recordedBy: string; createdAtUtc: string }>;
}

export interface ExecutiveAnalyticsDto {
  commercial: { totalProducts: number; offerReadyCount: number; researchPipeline: number };
  marketing: { activeCampaigns: number; totalBudget: number };
  customerService: { openConversations: number; draftOrdersCreated: number };
  sales: { totalOrders: number; revenue: number; averageOrderValue: number };
  operations: { lowStockCount: number; outOfStockCount: number };
  finance: { reconciledOrders: number; pendingApprovals: number };
}

export interface ApprovalRequestDto {
  id: string;
  actionType: string;
  targetType: string;
  targetId: string;
  targetLabel: string;
  initiatorId: string;
  initiatorName: string;
  status: "pending" | "approved" | "rejected" | "changes_requested";
  decidedBy: string | null;
  decisionNote: string;
  createdAtUtc: string;
}

export async function fetchFinanceSummary(tenantId: string, accessToken: string): Promise<FinanceSummaryDto> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/finance/summary`, {
    method: "GET",
    credentials: "include",
    headers: authHeaders(tenantId, accessToken),
  });
  if (!res.ok) throw await parseError(res, "Unable to load finance summary");
  return (await res.json()) as FinanceSummaryDto;
}

export async function createFinanceExpense(
  tenantId: string,
  accessToken: string,
  payload: { category: string; description: string; amount: number }
): Promise<void> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/finance/expenses`, {
    method: "POST",
    credentials: "include",
    headers: { ...authHeaders(tenantId, accessToken), "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await parseError(res, "Unable to record expense");
}

export async function fetchExecutiveAnalytics(tenantId: string, accessToken: string): Promise<ExecutiveAnalyticsDto> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/analytics/executive`, {
    method: "GET",
    credentials: "include",
    headers: authHeaders(tenantId, accessToken),
  });
  if (!res.ok) throw await parseError(res, "Unable to load executive intelligence");
  return (await res.json()) as ExecutiveAnalyticsDto;
}

export async function fetchApprovals(tenantId: string, accessToken: string): Promise<{ requests: ApprovalRequestDto[] }> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/approvals`, {
    method: "GET",
    credentials: "include",
    headers: authHeaders(tenantId, accessToken),
  });
  if (!res.ok) throw await parseError(res, "Unable to load approvals");
  return (await res.json()) as { requests: ApprovalRequestDto[] };
}

export async function decideApproval(
  tenantId: string,
  accessToken: string,
  requestId: string,
  decision: "approved" | "rejected" | "changes_requested",
  note?: string
): Promise<ApprovalRequestDto> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/approvals/${encodeURIComponent(requestId)}/decide`, {
    method: "POST",
    credentials: "include",
    headers: { ...authHeaders(tenantId, accessToken), "Content-Type": "application/json" },
    body: JSON.stringify({ decision, note }),
  });
  if (!res.ok) throw await parseError(res, "Unable to process approval decision");
  return (await res.json()) as ApprovalRequestDto;
}

export async function updateAdminHubZone(
  tenantId: string,
  accessToken: string,
  zoneId: string,
  patch: { active?: boolean; deliveryFee?: number }
): Promise<Hub> {
  const res = await fetch(
    `${API_BASE_URL}/api/v1/admin/hub/zones/${encodeURIComponent(zoneId)}`,
    {
      method: "PATCH",
      credentials: "include",
      headers: { ...authHeaders(tenantId, accessToken), "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    }
  );
  if (!res.ok) throw await parseError(res, "Unable to update delivery zone");
  return (await res.json()) as Hub;
}
