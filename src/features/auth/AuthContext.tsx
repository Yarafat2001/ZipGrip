import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { logoutUser, refreshSession, type AuthSessionDto } from "@/lib/api/client";
import { matchesPermission, type Permission, type UserRole, type UserStatus } from "@/lib/api/admin";
import { ApiProblemError } from "@/lib/api/problemDetails";
import { useTenant } from "@/features/tenant/TenantContext";
import { useNotifications } from "@/features/notifications/NotificationContext";

const AUTH_PROFILE_KEY = "zipgrip_auth_session";

type SessionWithRole = AuthSessionDto & {
  role?: UserRole;
  status?: UserStatus;
  permissions?: Permission[];
  capabilityOverrides?: Permission[];
};

const VALID_ROLES = new Set<UserRole>([
  "customer",
  "commercial_sourcing",
  "bd_marketing",
  "marketing",
  "customer_service",
  "order_management",
  "operations_inventory",
  "logistics",
  "logistics_finance",
  "finance",
  "owner",
]);

function normalizeRole(value: unknown): UserRole {
  return typeof value === "string" && VALID_ROLES.has(value as UserRole)
    ? (value as UserRole)
    : "customer";
}

function normalizePermissions(value: unknown): Permission[] {
  return Array.isArray(value) ? (value.filter((v): v is Permission => typeof v === "string")) : [];
}

/** Only non-sensitive profile fields are persisted; the JWT never touches localStorage. */
export interface AuthProfile {
  userId: string;
  fullName: string;
  email: string;
  tenantId: string;
  role: UserRole;
  permissions: Permission[];
}

interface AuthContextValue {
  user: AuthProfile | null;
  sessionVersion: number;
  profileModalOpen: boolean;
  setProfileModalOpen: (open: boolean) => void;
  getAccessToken: () => string | null;
  hasPermission: (permission: Permission) => boolean;
  setSession: (session: SessionWithRole | null) => void;
  signOut: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function readProfile(): AuthProfile | null {
  try {
    const raw = localStorage.getItem(AUTH_PROFILE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AuthProfile>;
    if (
      typeof parsed.userId === "string" &&
      typeof parsed.fullName === "string" &&
      typeof parsed.email === "string"
    ) {
      return {
        userId: parsed.userId,
        fullName: parsed.fullName,
        email: parsed.email,
        tenantId: typeof parsed.tenantId === "string" ? parsed.tenantId : "zipgrip-dhaka",
        role: normalizeRole(parsed.role),
        permissions: normalizePermissions(parsed.permissions),
      };
    }
    localStorage.removeItem(AUTH_PROFILE_KEY);
    return null;
  } catch {
    return null;
  }
}

function persistProfile(profile: AuthProfile | null): void {
  try {
    if (profile) localStorage.setItem(AUTH_PROFILE_KEY, JSON.stringify(profile));
    else localStorage.removeItem(AUTH_PROFILE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const { tenantId } = useTenant();
  const { notify } = useNotifications();
  const [user, setUser] = useState<AuthProfile | null>(readProfile);
  const [sessionVersion, setSessionVersion] = useState(0);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const accessTokenRef = useRef<string | null>(null);
  const versionRef = useRef(0);
  const hasStoredSessionRef = useRef(user !== null);

  const getAccessToken = useCallback(() => accessTokenRef.current, []);

  const hasPermission = useCallback(
    (permission: Permission) => (user ? matchesPermission(user.permissions, permission) : false),
    [user]
  );

  const applySession = useCallback((session: SessionWithRole) => {
    hasStoredSessionRef.current = true;
    accessTokenRef.current = session.accessToken;
    const profile: AuthProfile = {
      userId: session.userId,
      fullName: session.fullName,
      email: session.email,
      tenantId: session.tenantId,
      role: normalizeRole(session.role),
      permissions: normalizePermissions(session.permissions),
    };
    setUser(profile);
    persistProfile(profile);
    setSessionVersion((v) => v + 1);
  }, []);

  const clearLocalSession = useCallback(() => {
    hasStoredSessionRef.current = false;
    accessTokenRef.current = null;
    setUser(null);
    setProfileModalOpen(false);
    persistProfile(null);
    setSessionVersion((v) => v + 1);
  }, []);

  const setSession = useCallback(
    (session: SessionWithRole | null) => {
      versionRef.current += 1;
      if (session) applySession(session);
      else clearLocalSession();
    },
    [applySession, clearLocalSession]
  );

  useEffect(() => {
    if (!hasStoredSessionRef.current) return;
    const version = versionRef.current;
    let cancelled = false;

    void (async () => {
      try {
        const session = (await refreshSession(tenantId)) as SessionWithRole;
        if (cancelled || versionRef.current !== version) return;
        applySession({ ...session, tenantId });
      } catch (err) {
        if (cancelled || versionRef.current !== version) return;
        if (err instanceof ApiProblemError && (err.status === 401 || err.status === 403)) {
          clearLocalSession();
        } else {
          setUser((prev) => (prev ? { ...prev, tenantId } : prev));
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [tenantId, applySession, clearLocalSession]);

  const signOut = useCallback(() => {
    versionRef.current += 1;
    clearLocalSession();
    notify({ title: "Account", message: "You have signed out cleanly.", tone: "info" });
    void logoutUser(tenantId).catch(() => undefined);
  }, [tenantId, clearLocalSession, notify]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      sessionVersion,
      profileModalOpen,
      setProfileModalOpen,
      getAccessToken,
      hasPermission,
      setSession,
      signOut,
    }),
    [
      user,
      sessionVersion,
      profileModalOpen,
      getAccessToken,
      hasPermission,
      setSession,
      signOut,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
