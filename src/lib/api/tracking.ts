import { ApiProblemError, type ProblemDetails } from "./problemDetails";
import type { GiftWrapConfirmation } from "./giftWrap";

export type TimelineStepStatus = "completed" | "current" | "upcoming";

export interface OrderTimelineStepDto {
  key: string;
  label: string;
  description: string;
  detail: string;
  status: TimelineStepStatus;
  timestampUtc: string | null;
}

export interface OrderItemSummaryDto {
  productId: number;
  name: string;
  quantity: number;
  imageUrl: string;
  unitPrice: number;
}

export interface OrderTrackingDto {
  orderNumber: string;
  tenantId: string;
  status: string;
  stageIndex: number;
  deliveryArea: string;
  deliveryZone: "inside_metro" | "outside_metro";
  /** Hub special zone the order was placed for (null for legacy metro orders). */
  deliveryZoneId?: string | null;
  deliveryZoneName?: string | null;
  hubName?: string | null;
  estimatedWindow: string;
  courierName: string;
  items: OrderItemSummaryDto[];
  subtotal: number;
  deliveryFee: number;
  giftWrapFee: number;
  total: number;
  giftWrap: GiftWrapConfirmation | null;
  createdAtUtc: string;
  timeline: OrderTimelineStepDto[];
}

export const ORDER_NUMBER_REGEX = /^ZG-\d{6}(?:-\d{3})?$/;
const RECENT_ORDERS_PREFIX = "zipgrip_recent_orders_v1:";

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
    // Fallback below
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

export async function fetchOrderTracking(
  tenantId: string,
  orderNumber: string
): Promise<OrderTrackingDto> {
  const normalized = orderNumber.trim().toUpperCase();
  const response = await fetch(
    `${API_BASE_URL}/api/v1/orders/${encodeURIComponent(normalized)}`,
    {
      method: "GET",
      credentials: "include",
      headers: {
        "X-Tenant-Id": tenantId,
        Accept: "application/json",
      },
    }
  );
  if (!response.ok) {
    throw await parseError(response, "Unable to locate that order");
  }
  return (await response.json()) as OrderTrackingDto;
}

export async function fetchMyRecentOrders(
  tenantId: string,
  accessToken: string
): Promise<OrderTrackingDto[]> {
  const response = await fetch(`${API_BASE_URL}/api/v1/orders`, {
    method: "GET",
    credentials: "include",
    headers: {
      "X-Tenant-Id": tenantId,
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
  });
  if (!response.ok) {
    throw await parseError(response, "Unable to load recent orders");
  }
  return (await response.json()) as OrderTrackingDto[];
}

export function readRecentOrderNumbers(tenantId: string): string[] {
  try {
    const raw = localStorage.getItem(`${RECENT_ORDERS_PREFIX}${tenantId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (x): x is string => typeof x === "string" && ORDER_NUMBER_REGEX.test(x)
    );
  } catch {
    return [];
  }
}

export function saveRecentOrderNumber(tenantId: string, orderNumber: string): string[] {
  const normalized = orderNumber.trim().toUpperCase();
  if (!ORDER_NUMBER_REGEX.test(normalized)) return readRecentOrderNumbers(tenantId);
  const current = readRecentOrderNumbers(tenantId).filter((id) => id !== normalized);
  const next = [normalized, ...current].slice(0, 10);
  try {
    localStorage.setItem(`${RECENT_ORDERS_PREFIX}${tenantId}`, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
}
