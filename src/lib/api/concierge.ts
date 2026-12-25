import { ApiProblemError, type ProblemDetails } from "./problemDetails";

export type ConciergeAction = "none" | "open_cart" | "open_tracker" | "open_gift_checkout";

export interface ConciergeProductDto {
  id: number;
  name: string;
  price: number;
  imageUrl: string;
  tag: string;
  categoryId: string;
}

export interface ConciergeRagSource {
  id: string;
  type: "product" | "bundle" | "policy" | "order" | "manual";
  title: string;
  snippet: string;
  productId?: number;
  manualId?: string;
}

export interface ConciergeManualSection {
  id: string;
  heading: string;
  body: string;
  keywords: string[];
}

export interface ConciergeCatalogManual {
  id: string;
  title: string;
  category: string;
  summary: string;
  relatedSlugs: string[];
  sections: ConciergeManualSection[];
}

export interface ConciergeInventoryItem {
  productId: number;
  sku: string;
  name: string;
  categoryId: string;
  subcategory: string;
  price: number;
  tag: string;
  stockQty: number;
  stockStatus: "in_stock" | "low_stock" | "out_of_stock";
  materialLabel: string;
  finishLabel: string;
  manualId: string;
  reviewCount: number;
  imageUrl: string;
}

export interface ConciergeKnowledgeResponse {
  tenantId: string;
  storeName: string;
  stats: {
    productCount: number;
    inStockCount: number;
    lowStockCount: number;
    bundleCount: number;
    manualCount: number;
    manualSectionCount: number;
    policyCount: number;
    totalChunks: number;
    lastIndexedAtUtc: string;
  };
  manuals: ConciergeCatalogManual[];
  inventory: ConciergeInventoryItem[];
}

export interface ConciergeChatTurn {
  role: "user" | "assistant";
  text: string;
}

export interface ConciergeRagHighlight {
  heading: string;
  guideTitle?: string;
  body: string;
}

export interface ConciergeRagFallback {
  recommendedProducts: ConciergeProductDto[];
  sources: ConciergeRagSource[];
  action: ConciergeAction;
  suggestedPrompts: string[];
  summary?: string;
  excerpt?: string;
  highlights?: ConciergeRagHighlight[];
}

export interface ConciergeChatResponse {
  reply: string;
  recommendedProducts: ConciergeProductDto[];
  suggestedPrompts: string[];
  action: ConciergeAction;
  sources?: ConciergeRagSource[];
  mode?: "gemini-rag";
  model?: string;
}

export interface ConciergeProblemPayload extends ProblemDetails {
  ragFallback?: ConciergeRagFallback;
}

export type ConciergeResult =
  | { ok: true; data: ConciergeChatResponse }
  | { ok: false; status: number; detail: string; ragFallback?: ConciergeRagFallback };

const API_BASE_URL = (
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() ?? ""
).replace(/\/+$/, "");

export async function fetchConciergeKnowledge(
  tenantId: string
): Promise<ConciergeKnowledgeResponse> {
  const response = await fetch(`${API_BASE_URL}/api/v1/concierge/knowledge`, {
    method: "GET",
    credentials: "include",
    headers: {
      "X-Tenant-Id": tenantId,
      Accept: "application/json",
    },
  });
  if (!response.ok) {
    throw new ApiProblemError(
      {
        title: "Knowledge base unavailable",
        status: response.status,
        detail: "Could not load catalog manuals and inventory index.",
      },
      response.status
    );
  }
  return (await response.json()) as ConciergeKnowledgeResponse;
}

export async function sendConciergeMessage(
  tenantId: string,
  payload: {
    message: string;
    history: ConciergeChatTurn[];
    cartItems: Array<{ productId: number; quantity: number }>;
    focusSourceId?: string;
  }
): Promise<ConciergeResult> {
  const response = await fetch(`${API_BASE_URL}/api/v1/concierge/chat`, {
    method: "POST",
    credentials: "include",
    headers: {
      "X-Tenant-Id": tenantId,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (response.ok) {
    const data = (await response.json()) as ConciergeChatResponse;
    return { ok: true, data };
  }

  let body: ConciergeProblemPayload | null = null;
  try {
    body = (await response.json()) as ConciergeProblemPayload;
  } catch {
    body = null;
  }

  if (body?.ragFallback) {
    return {
      ok: false,
      status: response.status,
      detail: body.detail || body.title || "Live AI is currently unavailable.",
      ragFallback: body.ragFallback,
    };
  }

  throw new ApiProblemError(
    body ?? {
      title: "Unable to reach ZipGrip Concierge",
      status: response.status,
      detail: response.statusText || "Unable to reach ZipGrip Concierge",
    },
    response.status
  );
}

export interface CircleSubscribeResponse {
  status: "subscribed" | "already_subscribed";
  email: string;
  message: string;
}

export async function subscribeToCircle(
  tenantId: string,
  email: string
): Promise<CircleSubscribeResponse> {
  const response = await fetch(`${API_BASE_URL}/api/v1/circle/subscribe`, {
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
    let problem: ProblemDetails | null = null;
    try {
      problem = (await response.json()) as ProblemDetails;
    } catch {
      problem = null;
    }
    throw new ApiProblemError(
      problem ?? {
        title: "Subscription failed",
        status: response.status,
        detail: "Please try again in a moment.",
      },
      response.status
    );
  }

  return (await response.json()) as CircleSubscribeResponse;
}
