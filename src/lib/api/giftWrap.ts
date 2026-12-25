import { ApiProblemError, type ProblemDetails } from "./problemDetails";

export type GiftWrapStyle = "none" | "signature_ribbon" | "velvet_keepsake";

export interface GiftWrapOption {
  id: GiftWrapStyle;
  label: string;
  tagline: string;
  description: string;
  fee: number;
}

export const GIFT_WRAP_OPTIONS: readonly GiftWrapOption[] = [
  {
    id: "none",
    label: "Standard kraft packing",
    tagline: "Complimentary",
    description: "Neatly packed in our signature unbleached kraft paper.",
    fee: 0,
  },
  {
    id: "signature_ribbon",
    label: "Signature Ribbon Box",
    tagline: "Most loved",
    description: "Rigid ivory linen box tied in deep navy grosgrain ribbon with gold seal.",
    fee: 180,
  },
  {
    id: "velvet_keepsake",
    label: "Velvet Keepsake Chest",
    tagline: "Collector's edit",
    description: "Reusable velvet-lined keepsake box with silk tissue and wax-sealed card.",
    fee: 350,
  },
] as const;

export interface GiftWrapPayload {
  recipientName: string;
  senderName: string;
  message: string;
  hidePrices: boolean;
}

export interface GiftWrapConfirmation {
  style: Exclude<GiftWrapStyle, "none">;
  label: string;
  fee: number;
  recipientName: string;
  senderName: string;
  message: string;
  hidePrices: boolean;
}

export interface CreateOrderWithGiftRequest {
  customerName: string;
  customerPhone: string;
  customerEmail: string | null;
  address: string;
  area: string;
  district: string;
  deliveryNote: string | null;
  /** Legacy zone kept for API compatibility; hub zoneId takes precedence when supplied. */
  deliveryZone: "inside_metro" | "outside_metro";
  /** Active special delivery zone id from GET /api/v1/hub (e.g. dhaka-gulshan-banani). */
  zoneId?: string | null;
  paymentMethod: "cash_on_delivery" | "bkash" | "card";
  items: { productId: number; quantity: number }[];
  giftWrapStyle: GiftWrapStyle;
  giftWrap: GiftWrapPayload | null;
  promoCode?: string | null;
}

export interface OrderConfirmationWithGiftDto {
  orderNumber: string;
  tenantId: string;
  status: string;
  subtotal: number;
  deliveryFee: number;
  giftWrapFee: number;
  discountAmount?: number;
  promoCode?: string | null;
  promoLabel?: string | null;
  total: number;
  giftWrap: GiftWrapConfirmation | null;
  createdAtUtc: string;
  deliveryZone?: "inside_metro" | "outside_metro";
  deliveryZoneId?: string | null;
  deliveryZoneName?: string | null;
  hubName?: string | null;
  estimatedWindow?: string;
  courierName?: string;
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
    // Fallback below when body isn't JSON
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

export async function submitOrderWithGift(
  tenantId: string,
  cartId: string,
  payload: CreateOrderWithGiftRequest,
  accessToken?: string | null,
  idempotencyKey?: string | null
): Promise<OrderConfirmationWithGiftDto> {
  const headers: Record<string, string> = {
    "X-Tenant-Id": tenantId,
    "X-Cart-Id": cartId,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  if (idempotencyKey) {
    headers["Idempotency-Key"] = idempotencyKey;
  }
  const response = await fetch(`${API_BASE_URL}/api/v1/orders`, {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw await parseError(response, "Order submission failed");
  }
  return (await response.json()) as OrderConfirmationWithGiftDto;
}
