import { ApiProblemError, type ProblemDetails } from "./problemDetails";

export interface ReviewDto {
  id: string;
  productId: number;
  authorName: string;
  rating: number;
  title: string;
  comment: string;
  verifiedPurchase: boolean;
  createdAtUtc: string;
}

export interface RatingBreakdownRow {
  stars: number;
  count: number;
  percentage: number;
}

export interface ReviewSummaryDto {
  averageRating: number;
  totalCount: number;
  breakdown: RatingBreakdownRow[];
}

export interface ProductReviewsResponse {
  summary: ReviewSummaryDto;
  reviews: ReviewDto[];
}

export interface CreateReviewPayload {
  authorName: string;
  rating: number;
  title: string;
  comment: string;
}

export interface CreateReviewResponse {
  review: ReviewDto;
  summary: ReviewSummaryDto;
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
    // Fallback below if body isn't valid JSON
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

export async function fetchProductReviews(
  tenantId: string,
  productId: number
): Promise<ProductReviewsResponse> {
  const response = await fetch(`${API_BASE_URL}/api/v1/products/${productId}/reviews`, {
    method: "GET",
    credentials: "include",
    headers: {
      "X-Tenant-Id": tenantId,
      Accept: "application/json",
    },
  });
  if (!response.ok) {
    throw await parseError(response, "Unable to load reviews");
  }
  return (await response.json()) as ProductReviewsResponse;
}

export async function submitProductReview(
  tenantId: string,
  productId: number,
  payload: CreateReviewPayload
): Promise<CreateReviewResponse> {
  const response = await fetch(`${API_BASE_URL}/api/v1/products/${productId}/reviews`, {
    method: "POST",
    credentials: "include",
    headers: {
      "X-Tenant-Id": tenantId,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw await parseError(response, "Unable to submit review");
  }
  return (await response.json()) as CreateReviewResponse;
}
