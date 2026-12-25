import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchTenantConfig, fetchTenants } from "@/lib/api/client";
import { ApiProblemError } from "@/lib/api/problemDetails";
import {
  DEFAULT_TENANT_ID,
  TENANT_BOOTSTRAP,
  type FeatureFlags,
  type TenantConfig,
} from "@/lib/api/catalogMeta";

const TENANT_STORAGE_KEY = "zipgrip_tenant_id";

interface TenantContextValue {
  tenantId: string;
  tenant: TenantConfig;
  availableTenants: TenantConfig[];
  multiHubEnabled: boolean;
  setTenantId: (id: string) => void;
  isLoading: boolean;
}

const TenantContext = createContext<TenantContextValue | null>(null);

function readInitialTenantId(): string {
  try {
    const saved = localStorage.getItem(TENANT_STORAGE_KEY);
    // In Dhaka-only special-zone mode (multi_hub_enabled = false), always boot on Dhaka
    // so stale multi-city selections from earlier builds never leak into the UI.
    const defaultMultiHub = Boolean(
      TENANT_BOOTSTRAP[DEFAULT_TENANT_ID]?.features.multi_hub_enabled
    );
    if (!defaultMultiHub) {
      if (saved && saved !== DEFAULT_TENANT_ID) {
        localStorage.setItem(TENANT_STORAGE_KEY, DEFAULT_TENANT_ID);
      }
      return DEFAULT_TENANT_ID;
    }
    if (saved && saved in TENANT_BOOTSTRAP) return saved;
    if (saved) localStorage.removeItem(TENANT_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
  return DEFAULT_TENANT_ID;
}

export function TenantProvider({ children }: { children: ReactNode }) {
  const [tenantId, setTenantIdState] = useState<string>(readInitialTenantId);

  useEffect(() => {
    document.documentElement.dataset.tenant = tenantId;
  }, [tenantId]);

  const setTenantId = useCallback((id: string) => {
    setTenantIdState(id);
    try {
      localStorage.setItem(TENANT_STORAGE_KEY, id);
    } catch {
      // ignore storage errors
    }
  }, []);

  const tenantsQuery = useQuery({
    queryKey: ["tenants"],
    queryFn: fetchTenants,
    staleTime: 5 * 60_000,
  });

  const configQuery = useQuery({
    queryKey: ["tenant-config", tenantId],
    queryFn: () => fetchTenantConfig(tenantId),
    staleTime: 60_000,
    retry: (failureCount, error) => {
      if (error instanceof ApiProblemError && (error.status === 400 || error.status === 404)) {
        return false;
      }
      return failureCount < 2;
    },
  });

  // Self-heal a stale tenant id that is no longer served by the live API, or when
  // single-city Dhaka special-zone mode is active (multi_hub_enabled = false).
  useEffect(() => {
    const live = tenantsQuery.data;
    if (!live || live.length === 0) return;
    const primary = live.find((t) => t.id === DEFAULT_TENANT_ID) ?? live[0]!;
    if (!primary.features.multi_hub_enabled) {
      if (tenantId !== primary.id) setTenantId(primary.id);
      return;
    }
    if (live.some((t) => t.id === tenantId)) return;
    setTenantId(primary.id);
  }, [tenantsQuery.data, tenantId, setTenantId]);

  // Self-heal when config lookup rejects the current tenant (400/404) by returning to Dhaka.
  useEffect(() => {
    if (!configQuery.isError) return;
    const status = configQuery.error instanceof ApiProblemError ? configQuery.error.status : 0;
    if (status !== 400 && status !== 404) return;
    if (tenantId !== DEFAULT_TENANT_ID) setTenantId(DEFAULT_TENANT_ID);
  }, [configQuery.isError, configQuery.error, tenantId, setTenantId]);

  const availableTenants = useMemo<TenantConfig[]>(() => {
    const live = tenantsQuery.data;
    if (live && live.length > 0) return live;
    return Object.values(TENANT_BOOTSTRAP);
  }, [tenantsQuery.data]);

  const rawTenant: TenantConfig =
    configQuery.data ??
    availableTenants.find((t) => t.id === tenantId) ??
    TENANT_BOOTSTRAP[tenantId] ??
    TENANT_BOOTSTRAP[DEFAULT_TENANT_ID]!;

  // Rolling-upgrade safety: if an older backend node omits `hub` or `multi_hub_enabled`,
  // fall back to bootstrap zone metadata so checkout and admin never lose zone data.
  const bootstrapTenant =
    TENANT_BOOTSTRAP[rawTenant.id] ?? TENANT_BOOTSTRAP[DEFAULT_TENANT_ID]!;
  const tenant: TenantConfig = useMemo(
    () => ({
      ...bootstrapTenant,
      ...rawTenant,
      features: {
        ...bootstrapTenant.features,
        ...rawTenant.features,
      },
      hub: rawTenant.hub ?? bootstrapTenant.hub,
    }),
    [bootstrapTenant, rawTenant]
  );

  const multiHubEnabled = Boolean(tenant.features.multi_hub_enabled);
  const isLoading = configQuery.isLoading || (tenantsQuery.isLoading && !tenantsQuery.data);

  const value = useMemo<TenantContextValue>(
    () => ({
      tenantId,
      tenant,
      availableTenants,
      multiHubEnabled,
      setTenantId,
      isLoading,
    }),
    [tenantId, tenant, availableTenants, multiHubEnabled, setTenantId, isLoading]
  );

  return <TenantContext.Provider value={value}>{children}</TenantContext.Provider>;
}

export function useTenant(): TenantContextValue {
  const ctx = useContext(TenantContext);
  if (!ctx) throw new Error("useTenant must be used inside TenantProvider");
  return ctx;
}

export function useFeatureFlag<K extends keyof FeatureFlags>(flag: K): boolean {
  const { tenant } = useTenant();
  return Boolean(tenant.features[flag]);
}
