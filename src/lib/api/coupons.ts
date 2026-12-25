import type { ApiProblemError } from "./problemDetails";

export type CouponDiscountType = "percent" | "fixed" | "free_shipping";

export interface CouponSummaryDto {
  code: string;
  label: string;
  description: string;
  discountType: CouponDiscountType;
  discountValue: number;
  maxDiscount: number | null;
  minSubtotal: number;
}

export interface AppliedCoupon extends CouponSummaryDto {
  discountAmount: number;
  deliveryWaived: boolean;
}

export interface ValidateCouponResult {
  valid: boolean;
  code: string;
  message: string;
  coupon: AppliedCoupon | null;
  minSubtotal?: number;
  shortfall?: number;
}

const API_BASE_URL = (
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() ?? ""
).replace(/\/+$/, "");

export async function fetchAvailableCoupons(tenantId: string): Promise<CouponSummaryDto[]> {
  const response = await fetch(`${API_BASE_URL}/api/v1/coupons`, {
    method: "GET",
    headers: {
      "X-Tenant-Id": tenantId,
      Accept: "application/json",
    },
  });
  if (!response.ok) return [];
  const data = (await response.json()) as { coupons?: CouponSummaryDto[] };
  return Array.isArray(data.coupons) ? data.coupons : [];
}

export async function validateCouponCode(
  tenantId: string,
  payload: {
    code: string;
    items: Array<{ productId: number; quantity: number }>;
    zoneId?: string | null;
  }
): Promise<ValidateCouponResult> {
  const response = await fetch(`${API_BASE_URL}/api/v1/coupons/validate`, {
    method: "POST",
    headers: {
      "X-Tenant-Id": tenantId,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      code: payload.code,
      items: payload.items,
      ...(payload.zoneId ? { zoneId: payload.zoneId } : {}),
    }),
  });

  if (!response.ok) {
    let message = "Could not validate promo code right now.";
    try {
      const problem = (await response.json()) as Partial<ApiProblemError> & { detail?: string };
      if (typeof problem.detail === "string" && problem.detail.trim()) {
        message = problem.detail;
      }
    } catch {
      // keep default message
    }
    return {
      valid: false,
      code: payload.code.trim().toUpperCase(),
      message,
      coupon: null,
    };
  }

  return (await response.json()) as ValidateCouponResult;
}
