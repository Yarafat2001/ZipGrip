import { ApiProblemError, type ProblemDetails } from "./problemDetails";
import type { OrderTrackingDto } from "./tracking";
import type { Hub, Product } from "./catalogMeta";

export type UserRole = "customer" | "support" | "manager" | "admin";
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
  | "audit.read";

export const PERMISSION_ALIASES: Record<string, Permission[]> = {
  "orders:read:all": ["orders.read"],
  "orders.read": ["orders:read:all"],
  "orders:update_status": ["orders.note", "orders.fulfill"],
  "orders.note": ["orders:update_status"],
  "orders.fulfill": ["orders:update_status"],
  "subscribers:read": ["customers.read"],
  "customers.read": ["subscribers:read"],
  "catalog:write": ["catalog.write", "inventory.write"],
  "catalog.write": ["catalog:write"],
  "inventory.write": ["catalog:write"],
  "analytics:read": ["staff.view"],
  "staff.view": ["analytics:read"],
  "users:read": ["users.manage"],
  "users:update_role": ["users.manage", "roles.manage"],
  "users.manage": ["users:read", "users:update_role"],
  "roles.manage": ["users:update_role"],
};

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
  support: "Support Staff",
  manager: "Store Manager",
  admin: "Administrator",
};

export function formatRoleLabel(role: UserRole | undefined): string {
  return role ? ROLE_LABELS[role] ?? "Customer" : "Customer";
}

export function isStaffRole(role: UserRole | undefined): boolean {
  return role === "support" || role === "manager" || role === "admin";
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

export async function updateAdminProduct(
  tenantId: string,
  accessToken: string,
  productId: number,
  patch: { inStock?: boolean; price?: number; tag?: string }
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
