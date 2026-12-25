import createClient from "openapi-fetch";
import type { components, paths } from "./schema";
import { ApiProblemError, type ProblemDetails } from "./problemDetails";

export type CreateOrderRequest = components["schemas"]["CreateOrderRequest"];
export type OrderConfirmationDto = components["schemas"]["OrderConfirmationDto"];
export type LoginRequest = components["schemas"]["LoginRequest"];
export type RegisterRequest = components["schemas"]["RegisterRequest"];
export type AuthSessionDto = components["schemas"]["AuthSessionDto"];
export type UserProfileDto = components["schemas"]["UserProfileDto"];
export type TenantConfigDto = components["schemas"]["TenantConfigDto"];
export type FeatureFlagsDto = components["schemas"]["FeatureFlagsDto"];
export type ProductDto = components["schemas"]["ProductDto"];
export type BundleDto = components["schemas"]["BundleDto"];
export type CartDto = components["schemas"]["CartDto"];
export type CartLineDto = components["schemas"]["CartLineDto"];

const API_BASE_URL = ((import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() ?? "").replace(
  /\/+$/,
  ""
);

/**
 * Same-origin client: the Express server (`server.ts`) hosts both the SPA and `/api` in
 * development and production, so requests go to the current origin. Refresh cookies are
 * HttpOnly, so every call includes credentials. Set VITE_API_BASE_URL only when the API is
 * hosted on a different origin (the server does not enable cross-origin CORS by default).
 */
export const api = createClient<paths>({
  baseUrl: API_BASE_URL,
  credentials: "include",
});

function toProblem(error: unknown, response: Response, fallbackTitle: string): ProblemDetails {
  if (error && typeof error === "object") {
    return error as ProblemDetails;
  }
  return {
    title: fallbackTitle,
    status: response.status,
    detail: response.statusText || fallbackTitle,
  };
}

function unwrap<T>(result: { data?: T; error?: unknown; response: Response }, fallbackTitle: string): T {
  if (result.error !== undefined || result.data === undefined) {
    throw new ApiProblemError(toProblem(result.error, result.response, fallbackTitle), result.response.status);
  }
  return result.data;
}

const tenantHeader = (tenantId: string) => ({ "X-Tenant-Id": tenantId });
const cartHeaders = (tenantId: string, cartId: string) => ({
  "X-Tenant-Id": tenantId,
  "X-Cart-Id": cartId,
});

// ---------------------------------------------------------------------------
// Tenants
// ---------------------------------------------------------------------------

export async function fetchTenants(): Promise<TenantConfigDto[]> {
  const res = await api.GET("/api/v1/tenants");
  return unwrap(res, "Unable to load storefronts");
}

export async function fetchTenantConfig(tenantId: string): Promise<TenantConfigDto> {
  const res = await api.GET("/api/v1/tenants/{tenantId}/config", {
    params: { path: { tenantId } },
  });
  return unwrap(res, "Tenant lookup failed");
}

// ---------------------------------------------------------------------------
// Catalog
// ---------------------------------------------------------------------------

export async function fetchProducts(
  tenantId: string,
  filters?: { category?: string; subcategory?: string; search?: string }
): Promise<ProductDto[]> {
  const res = await api.GET("/api/v1/products", {
    params: {
      header: tenantHeader(tenantId),
      query: {
        category: filters?.category,
        subcategory: filters?.subcategory,
        search: filters?.search,
      },
    },
  });
  return unwrap(res, "Unable to load products");
}

export async function fetchProduct(tenantId: string, productId: number): Promise<ProductDto> {
  const res = await api.GET("/api/v1/products/{productId}", {
    params: {
      path: { productId },
      header: tenantHeader(tenantId),
    },
  });
  return unwrap(res, "Unable to load product");
}

export async function fetchBundles(tenantId: string): Promise<BundleDto[]> {
  const res = await api.GET("/api/v1/bundles", {
    params: { header: tenantHeader(tenantId) },
  });
  // 403 is the documented capability-flag response when bundles are disabled for a tenant.
  if (res.response.status === 403) {
    return [];
  }
  return unwrap(res, "Unable to load bundles");
}

// ---------------------------------------------------------------------------
// Cart
// ---------------------------------------------------------------------------

export async function fetchCart(
  tenantId: string,
  cartId: string,
  accessToken?: string | null
): Promise<CartLineDto[]> {
  const res = await api.GET("/api/v1/cart", {
    params: { header: cartHeaders(tenantId, cartId) },
    headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
  });
  return unwrap(res, "Unable to load your bag").items;
}

export async function replaceCart(
  tenantId: string,
  cartId: string,
  items: CartLineDto[],
  accessToken?: string | null
): Promise<CartLineDto[]> {
  const res = await api.PUT("/api/v1/cart", {
    params: { header: cartHeaders(tenantId, cartId) },
    headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
    body: { items },
  });
  return unwrap(res, "Unable to save your bag").items;
}

export async function mergeCart(
  tenantId: string,
  cartId: string,
  accessToken: string,
  items: CartLineDto[]
): Promise<CartLineDto[]> {
  const response = await fetch(`${API_BASE_URL}/api/v1/cart/merge`, {
    method: "POST",
    credentials: "include",
    headers: {
      "X-Tenant-Id": tenantId,
      "X-Cart-Id": cartId,
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ items }),
  });

  if (!response.ok) {
    let problem: ProblemDetails = {
      title: "Unable to merge your bag",
      status: response.status,
      detail: response.statusText || "Unable to merge your bag",
    };
    try {
      const parsed = (await response.json()) as ProblemDetails;
      if (parsed && typeof parsed === "object") problem = parsed;
    } catch {
      // ignore parse failure
    }
    throw new ApiProblemError(problem, response.status);
  }

  const data = (await response.json()) as { items?: CartLineDto[] };
  return Array.isArray(data.items) ? data.items : [];
}

export async function clearServerCart(
  tenantId: string,
  cartId: string,
  accessToken?: string | null
): Promise<void> {
  const res = await api.DELETE("/api/v1/cart", {
    params: { header: cartHeaders(tenantId, cartId) },
    headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
  });
  if (res.response.status !== 204 && res.error !== undefined) {
    throw new ApiProblemError(toProblem(res.error, res.response, "Unable to clear your bag"), res.response.status);
  }
}

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------

export async function submitOrder(
  tenantId: string,
  cartId: string,
  payload: CreateOrderRequest
): Promise<OrderConfirmationDto> {
  const res = await api.POST("/api/v1/orders", {
    params: { header: tenantHeader(tenantId) },
    headers: { "X-Cart-Id": cartId },
    body: payload,
  });
  return unwrap(res, "Order submission failed");
}

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

export async function registerUser(
  tenantId: string,
  payload: RegisterRequest
): Promise<AuthSessionDto> {
  const res = await api.POST("/api/v1/auth/register", {
    params: { header: tenantHeader(tenantId) },
    body: payload,
  });
  return unwrap(res, "Unable to create your account");
}

export async function loginUser(tenantId: string, payload: LoginRequest): Promise<AuthSessionDto> {
  const res = await api.POST("/api/v1/auth/login", {
    params: { header: tenantHeader(tenantId) },
    body: payload,
  });
  return unwrap(res, "Authentication failed");
}

export async function forgotPassword(
  tenantId: string,
  email: string
): Promise<{ ok: boolean; message: string }> {
  const response = await fetch(`${API_BASE_URL}/api/v1/auth/forgot-password`, {
    method: "POST",
    credentials: "include",
    headers: {
      "X-Tenant-Id": tenantId,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ email }),
  });

  if (!response.ok) {
    let problem: ProblemDetails = {
      title: "Unable to send reset instructions",
      status: response.status,
      detail: response.statusText || "Unable to send reset instructions",
    };
    try {
      const parsed = (await response.json()) as ProblemDetails;
      if (parsed && typeof parsed === "object") problem = parsed;
    } catch {
      // ignore parse failure
    }
    throw new ApiProblemError(problem, response.status);
  }

  return (await response.json()) as { ok: boolean; message: string };
}

// React StrictMode double-invokes mount effects in dev, and a refresh token may only be rotated
// once per cookie. Coalesce concurrent refreshes for the same tenant into a single request so
// both effect runs observe the same fresh session instead of the second one racing to a 401.
const refreshInFlight = new Map<string, Promise<AuthSessionDto>>();

export function refreshSession(tenantId: string): Promise<AuthSessionDto> {
  const existing = refreshInFlight.get(tenantId);
  if (existing) return existing;
  const request = (async () => {
    const res = await api.POST("/api/v1/auth/refresh", {
      params: { header: tenantHeader(tenantId) },
    });
    return unwrap(res, "Session refresh failed");
  })().finally(() => {
    refreshInFlight.delete(tenantId);
  });
  refreshInFlight.set(tenantId, request);
  return request;
}

export async function logoutUser(tenantId: string): Promise<void> {
  // Best-effort refresh-cookie revocation; the caller clears local state regardless.
  try {
    await api.POST("/api/v1/auth/logout", {
      params: { header: tenantHeader(tenantId) },
    });
  } catch {
    // Network failures are ignored on sign-out.
  }
}

export async function fetchMe(tenantId: string, accessToken: string): Promise<UserProfileDto> {
  const res = await api.GET("/api/v1/auth/me", {
    headers: { "X-Tenant-Id": tenantId, Authorization: `Bearer ${accessToken}` },
  });
  return unwrap(res, "Unable to load your profile");
}
