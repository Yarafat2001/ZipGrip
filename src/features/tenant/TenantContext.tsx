import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchTenantConfig, fetchTenants } from "@/lib/api/client";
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
  setTenantId: (id: string) => void;
  isLoading: boolean;
}

const TenantContext = createContext<TenantContextValue | null>(null);

function readInitialTenantId(): string {
  try {
    const saved = localStorage.getItem(TENANT_STORAGE_KEY);
    if (saved && (saved in TENANT_BOOTSTRAP || /^[a-z0-9-]{3,64}$/.test(saved))) return saved;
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

  const setTenantId = (id: string) => {
    setTenantIdState(id);
    try {
      localStorage.setItem(TENANT_STORAGE_KEY, id);
    } catch {
      // ignore storage errors
    }
  };

  const tenantsQuery = useQuery({
    queryKey: ["tenants"],
    queryFn: fetchTenants,
    staleTime: 5 * 60_000,
  });

  const configQuery = useQuery({
    queryKey: ["tenant-config", tenantId],
    queryFn: () => fetchTenantConfig(tenantId),
    staleTime: 60_000,
  });

  const availableTenants = useMemo<TenantConfig[]>(() => {
    const live = tenantsQuery.data;
    if (live && live.length > 0) return live;
    return Object.values(TENANT_BOOTSTRAP);
  }, [tenantsQuery.data]);

  const tenant: TenantConfig =
    configQuery.data ??
    availableTenants.find((t) => t.id === tenantId) ??
    TENANT_BOOTSTRAP[tenantId] ??
    TENANT_BOOTSTRAP[DEFAULT_TENANT_ID]!;

  const isLoading = configQuery.isLoading || (tenantsQuery.isLoading && !tenantsQuery.data);

  const value = useMemo<TenantContextValue>(
    () => ({
      tenantId,
      tenant,
      availableTenants,
      setTenantId,
      isLoading,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tenantId, tenant, availableTenants, isLoading]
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
