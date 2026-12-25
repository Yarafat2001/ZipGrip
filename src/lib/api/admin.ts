import { ApiProblemError, type ProblemDetails } from "./problemDetails";
import type { OrderTrackingDto } from "./tracking";
import type { Hub, Product } from "./catalogMeta";

export type UserRole = "customer" | "support" | "manager" | "admin";

export type Permission =
  | "orders:read:all"
  | "orders:update_status"
  | "subscribers:read"
  | "catalog:write"
  | "analytics:read"
  | "users:read"
  | "users:update_role";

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

export interface AdminOverviewDto {
  tenantId: string;
  totalOrders: number;
  pendingOrders: number;
  totalRevenue: number | null;
  totalProducts: number;
  inStockCount: number;
  outOfStockCount: number;
  subscriberCount: number | null;
  userCount: number | null;
  roleCounts: Record<UserRole, number> | null;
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
  permissions: Permission[];
  createdAtUtc: string;
  orderCount?: number;
}

export interface AdminUsersResponse {
  users: AdminUserDto[];
  roles: RoleDefinitionDto[];
}

export interface BootstrapSessionResponse {
  userId: string;
  fullName: string;
  email: string;
  role: UserRole;
  permissions: Permission[];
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
  if (!res.ok) throw await parseError(res, "Unable to check role console status");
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
  if (!res.ok) throw await parseError(res, "Unable to load store overview");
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

export type AdminProductUpdateResult = Product & { notifiedCount?: number };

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

export async function fetchAdminUsers(
  tenantId: string,
  accessToken: string
): Promise<AdminUsersResponse> {
  const res = await fetch(`${API_BASE_URL}/api/v1/admin/users`, {
    method: "GET",
    credentials: "include",
    headers: authHeaders(tenantId, accessToken),
  });
  if (!res.ok) throw await parseError(res, "Unable to load users");
  return (await res.json()) as AdminUsersResponse;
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
