import { ApiProblemError, type ProblemDetails } from "./problemDetails";
import type { UserRole } from "./admin";

export type OAuthProviderId = "google" | "facebook" | "github";

export interface OAuthProviderInfo {
  id: OAuthProviderId;
  name: string;
  configured: boolean;
  missingEnvKeys: string[];
}

export interface OAuthProvidersResponse {
  callbackUrl: string;
  providers: OAuthProviderInfo[];
}

export interface OAuthUrlResponse {
  provider: OAuthProviderId;
  url: string;
  callbackUrl: string;
}

export interface OAuthProblemDetails extends ProblemDetails {
  provider?: OAuthProviderId;
  missingEnvKeys?: string[];
  callbackUrl?: string;
}

export interface TestAccountCredential {
  role: UserRole;
  roleLabel: string;
  fullName: string;
  email: string;
  password: string;
  summary: string;
}

export interface TestAccountsResponse {
  enabled: boolean;
  accounts: TestAccountCredential[];
}

const API_BASE_URL = ((import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() ?? "").replace(
  /\/+$/,
  ""
);

async function readProblem(response: Response, fallbackTitle: string): Promise<OAuthProblemDetails> {
  try {
    const parsed = (await response.json()) as OAuthProblemDetails;
    if (parsed && typeof parsed === "object") {
      return parsed;
    }
  } catch {
    // ignore JSON parse failure
  }
  return {
    title: fallbackTitle,
    status: response.status,
    detail: response.statusText || fallbackTitle,
  };
}

export async function fetchTestAccounts(tenantId: string): Promise<TestAccountsResponse> {
  const res = await fetch(`${API_BASE_URL}/api/v1/auth/test-accounts`, {
    method: "GET",
    credentials: "include",
    headers: {
      "X-Tenant-Id": tenantId,
      Accept: "application/json",
    },
  });
  if (!res.ok) {
    return { enabled: false, accounts: [] };
  }
  return (await res.json()) as TestAccountsResponse;
}

export async function fetchOAuthProviders(tenantId: string): Promise<OAuthProvidersResponse> {
  const res = await fetch(`${API_BASE_URL}/api/v1/auth/oauth/providers`, {
    method: "GET",
    credentials: "include",
    headers: {
      "X-Tenant-Id": tenantId,
      Accept: "application/json",
    },
  });
  if (!res.ok) {
    throw new ApiProblemError(await readProblem(res, "Unable to load OAuth providers"), res.status);
  }
  return (await res.json()) as OAuthProvidersResponse;
}

export async function fetchOAuthStartUrl(
  tenantId: string,
  provider: OAuthProviderId
): Promise<OAuthUrlResponse> {
  const res = await fetch(
    `${API_BASE_URL}/api/v1/auth/oauth/${encodeURIComponent(provider)}/url`,
    {
      method: "GET",
      credentials: "include",
      headers: {
        "X-Tenant-Id": tenantId,
        Accept: "application/json",
      },
    }
  );
  if (!res.ok) {
    throw new ApiProblemError(await readProblem(res, "OAuth sign-in unavailable"), res.status);
  }
  return (await res.json()) as OAuthUrlResponse;
}

export function isTrustedOAuthMessageOrigin(origin: string): boolean {
  if (!origin) return false;
  if (origin === window.location.origin) return true;
  if (API_BASE_URL) {
    try {
      return origin === new URL(API_BASE_URL).origin;
    } catch {
      return false;
    }
  }
  return false;
}
