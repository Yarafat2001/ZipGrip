import { ApiProblemError, type ProblemDetails } from "./problemDetails";

export type RestockAlertChannel = "email" | "sms";

export interface SubscribeRestockAlertPayload {
  channel: RestockAlertChannel;
  email?: string;
  phone?: string;
  quantity?: number;
}

export interface RestockAlertConfirmationDto {
  id: string;
  productId: number;
  productName: string;
  sku: string;
  channel: RestockAlertChannel;
  maskedContact: string;
  quantity: number;
  estimatedRestockWindow: string;
  message: string;
  createdAtUtc: string;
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

export async function subscribeRestockAlert(
  tenantId: string,
  productId: number,
  payload: SubscribeRestockAlertPayload,
  accessToken?: string | null
): Promise<RestockAlertConfirmationDto> {
  const headers: Record<string, string> = {
    "X-Tenant-Id": tenantId,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  const response = await fetch(`${API_BASE_URL}/api/v1/products/${productId}/restock-alert`, {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw await parseError(response, "Unable to save back-in-stock alert");
  }
  return (await response.json()) as RestockAlertConfirmationDto;
}
