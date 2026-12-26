import type { ReactNode } from "react";
import { useAuth } from "./AuthContext";
import type { Permission } from "@/lib/api/admin";

/**
 * Capability-based permission hook backed by the authenticated session claims.
 * Supports single capability checks, any-of checks, and all-of checks without
 * hardcoding role names in UI components.
 */
export function usePermission(
  permission: Permission | readonly Permission[],
  mode: "all" | "any" = "all"
): boolean {
  const { hasPermission } = useAuth();
  if (!Array.isArray(permission)) {
    return hasPermission(permission as Permission);
  }
  if (permission.length === 0) return true;
  return mode === "any"
    ? permission.some((cap) => hasPermission(cap))
    : permission.every((cap) => hasPermission(cap));
}

export function useAnyPermission(permissions: readonly Permission[]): boolean {
  return usePermission(permissions, "any");
}

interface CanProps {
  permission?: Permission;
  anyOf?: readonly Permission[];
  allOf?: readonly Permission[];
  fallback?: ReactNode;
  children: ReactNode;
}

/**
 * Declarative capability guard. Renders `children` only when the signed-in user
 * holds the requested server-enforced capability (or falls back cleanly).
 */
export function Can({ permission, anyOf, allOf, fallback = null, children }: CanProps) {
  const { hasPermission } = useAuth();

  let allowed = true;
  if (permission) {
    allowed = allowed && hasPermission(permission);
  }
  if (anyOf && anyOf.length > 0) {
    allowed = allowed && anyOf.some((cap) => hasPermission(cap));
  }
  if (allOf && allOf.length > 0) {
    allowed = allowed && allOf.every((cap) => hasPermission(cap));
  }

  return <>{allowed ? children : fallback}</>;
}
