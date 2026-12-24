import { ApiProblemError, type ProblemDetails } from "./problemDetails";

export type LoyaltyTierId = "circle_member" | "atelier_gold" | "maison_prive";

export interface LoyaltyBreakdownRow {
  label: string;
  points: number;
}

export interface LoyaltyNextTier {
  tier: LoyaltyTierId;
  label: string;
  thresholdPoints: number;
  pointsRemaining: number;
}

export interface LoyaltyProfileDto {
  userId: string;
  tier: LoyaltyTierId;
  tierLabel: string;
  pointsBalance: number;
  lifetimePoints: number;
  multiplier: number;
  creditValueBdt: number;
  progressPercent: number;
  nextTier: LoyaltyNextTier | null;
  perks: string[];
  breakdown: LoyaltyBreakdownRow[];
  memberSince: string;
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

export async function fetchLoyaltyProfile(
  tenantId: string,
  accessToken: string
): Promise<LoyaltyProfileDto> {
  const response = await fetch(`${API_BASE_URL}/api/v1/auth/loyalty`, {
    method: "GET",
    credentials: "include",
    headers: {
      "X-Tenant-Id": tenantId,
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
  });
  if (!response.ok) {
    throw await parseError(response, "Unable to load loyalty rewards");
  }
  return (await response.json()) as LoyaltyProfileDto;
}
