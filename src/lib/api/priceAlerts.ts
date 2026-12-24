import { ApiProblemError, type ProblemDetails } from "./problemDetails";

export type PriceAlertChannel = "email" | "sms" | "concierge";

export interface PriceAlertDto {
  id: string;
  productId: number;
  productName: string;
  productImageUrl: string;
  currentPrice: number;
  targetPrice: number;
  percentOff: number;
  channel: PriceAlertChannel;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface UpsertPriceAlertPayload {
  targetPrice: number;
  channel: PriceAlertChannel;
}

export const PRICE_ALERT_CHANNEL_META: Record<
  PriceAlertChannel,
  { label: string; shortLabel: string; note: string }
> = {
  email: {
    label: "Email alert",
    shortLabel: "Email",
    note: "Private note to your account email",
  },
  sms: {
    label: "Priority SMS",
    shortLabel: "SMS",
    note: "Instant text when the price drops",
  },
  concierge: {
    label: "VIP Concierge",
    shortLabel: "Concierge",
    note: "Curated Circle dispatch brief",
  },
};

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

export async function fetchMyPriceAlerts(
  tenantId: string,
  accessToken: string
): Promise<PriceAlertDto[]> {
  const response = await fetch(`${API_BASE_URL}/api/v1/price-alerts`, {
    method: "GET",
    credentials: "include",
    headers: {
      "X-Tenant-Id": tenantId,
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
  });
  if (!response.ok) {
    throw await parseError(response, "Unable to load price alerts");
  }
  return (await response.json()) as PriceAlertDto[];
}

export async function fetchProductPriceAlert(
  tenantId: string,
  productId: number,
  accessToken: string
): Promise<PriceAlertDto | null> {
  const response = await fetch(
    `${API_BASE_URL}/api/v1/products/${productId}/price-alert`,
    {
      method: "GET",
      credentials: "include",
      headers: {
        "X-Tenant-Id": tenantId,
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      },
    }
  );
  if (!response.ok) {
    throw await parseError(response, "Unable to load price alert");
  }
  return (await response.json()) as PriceAlertDto | null;
}

export async function upsertProductPriceAlert(
  tenantId: string,
  productId: number,
  payload: UpsertPriceAlertPayload,
  accessToken: string
): Promise<PriceAlertDto> {
  const response = await fetch(
    `${API_BASE_URL}/api/v1/products/${productId}/price-alert`,
    {
      method: "PUT",
      credentials: "include",
      headers: {
        "X-Tenant-Id": tenantId,
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
    }
  );
  if (!response.ok) {
    throw await parseError(response, "Unable to save price alert");
  }
  return (await response.json()) as PriceAlertDto;
}

export async function deleteProductPriceAlert(
  tenantId: string,
  productId: number,
  accessToken: string
): Promise<void> {
  const response = await fetch(
    `${API_BASE_URL}/api/v1/products/${productId}/price-alert`,
    {
      method: "DELETE",
      credentials: "include",
      headers: {
        "X-Tenant-Id": tenantId,
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );
  if (!response.ok) {
    throw await parseError(response, "Unable to remove price alert");
  }
}
