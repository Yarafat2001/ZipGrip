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
import { ApiProblemError } from "@/lib/api/problemDetails";
import { useTenant } from "@/features/tenant/TenantContext";

const AUTH_PROFILE_KEY = "zipgrip_auth_session";

/** Only non-sensitive profile fields are persisted; the JWT never touches localStorage. */
export interface AuthProfile {
  userId: string;
  fullName: string;
  email: string;
  tenantId: string;
}

interface AuthContextValue {
  user: AuthProfile | null;
  authModalOpen: boolean;
  setAuthModalOpen: (open: boolean) => void;
  setSession: (session: AuthSessionDto | null) => void;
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
  const [user, setUser] = useState<AuthProfile | null>(readProfile);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const accessTokenRef = useRef<string | null>(null);
  const versionRef = useRef(0);
  const hasStoredSessionRef = useRef(user !== null);

  const applySession = useCallback((session: AuthSessionDto) => {
    hasStoredSessionRef.current = true;
    accessTokenRef.current = session.accessToken;
    const profile: AuthProfile = {
      userId: session.userId,
      fullName: session.fullName,
      email: session.email,
      tenantId: session.tenantId,
    };
    setUser(profile);
    persistProfile(profile);
  }, []);

  const clearLocalSession = useCallback(() => {
    hasStoredSessionRef.current = false;
    accessTokenRef.current = null;
    setUser(null);
    persistProfile(null);
  }, []);

  const setSession = useCallback(
    (session: AuthSessionDto | null) => {
      versionRef.current += 1;
      if (session) applySession(session);
      else clearLocalSession();
    },
    [applySession, clearLocalSession]
  );

  // On mount and tenant switch, trade the HttpOnly refresh cookie for a fresh short-lived JWT.
  // A 401 means the cookie is missing/expired; network failures keep the local profile as-is.
  useEffect(() => {
    // Anonymous visitors have no profile and no refresh cookie: skip the guaranteed 401.
    if (!hasStoredSessionRef.current) return;
    const version = versionRef.current;
    let cancelled = false;

    void (async () => {
      try {
        const session = await refreshSession(tenantId);
        if (cancelled || versionRef.current !== version) return;
        applySession({ ...session, tenantId });
      } catch (err) {
        if (cancelled || versionRef.current !== version) return;
        if (err instanceof ApiProblemError && err.status === 401) {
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
    void logoutUser(tenantId).catch(() => undefined);
  }, [tenantId, clearLocalSession]);

  const value = useMemo<AuthContextValue>(
    () => ({ user, authModalOpen, setAuthModalOpen, setSession, signOut }),
    [user, authModalOpen, setSession, signOut]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
