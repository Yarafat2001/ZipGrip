import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { z } from "zod";
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Lock,
  PackageCheck,
  Settings2,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Truck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { forgotPassword, loginUser, refreshSession, registerUser } from "@/lib/api/client";
import {
  fetchOAuthProviders,
  fetchOAuthStartUrl,
  isTrustedOAuthMessageOrigin,
  type OAuthProblemDetails,
  type OAuthProviderId,
  type OAuthProviderInfo,
} from "@/lib/api/oauth";
import { ApiProblemError } from "@/lib/api/problemDetails";
import { EDITORIAL_MEDIA, PRODUCT_SHOWCASE_MEDIA } from "@/lib/mediaAssets";
import { useTenant } from "@/features/tenant/TenantContext";
import { useNotifications } from "@/features/notifications/NotificationContext";
import { useAuth } from "@/features/auth/AuthContext";
import { useCart } from "@/features/checkout/CartContext";
import { cn } from "@/lib/utils";

export type AuthRouteMode = "login" | "register" | "forgot-password";

const credentialsSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address."),
  password: z.string().min(8, "Password must be at least 8 characters."),
});

const emailOnlySchema = z.object({
  email: z.string().trim().email("Please enter a valid email address."),
});

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

function FacebookMark() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden="true">
      <path
        fill="#1877F2"
        d="M24 12.073C24 5.405 18.627 0 12 0S0 5.405 0 12.073C0 18.1 4.388 23.094 10.125 24v-8.437H7.078v-3.49h3.047V9.41c0-3.025 1.792-4.697 4.533-4.697 1.312 0 2.686.235 2.686.235v2.97h-1.513c-1.491 0-1.956.93-1.956 1.886v2.269h3.328l-.532 3.49h-2.796V24C19.612 23.094 24 18.1 24 12.073Z"
      />
    </svg>
  );
}

function GitHubMark() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 fill-current" aria-hidden="true">
      <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
    </svg>
  );
}

const PROVIDER_META: Record<OAuthProviderId, { label: string; icon: () => ReactNode }> = {
  google: { label: "Google", icon: GoogleMark },
  facebook: { label: "Facebook", icon: FacebookMark },
  github: { label: "GitHub", icon: GitHubMark },
};

const DEFAULT_PROVIDERS: OAuthProviderInfo[] = [
  { id: "google", name: "Google", configured: false, missingEnvKeys: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"] },
  { id: "facebook", name: "Facebook", configured: false, missingEnvKeys: ["FACEBOOK_APP_ID", "FACEBOOK_APP_SECRET"] },
  { id: "github", name: "GitHub", configured: false, missingEnvKeys: ["GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET"] },
];

const SHOWCASE_BY_MODE: Record<
  AuthRouteMode,
  {
    imageUrl: string;
    imageAlt: string;
    badge: string;
    headline: string;
    caption: string;
    featuredTag: string;
  }
> = {
  login: {
    imageUrl: PRODUCT_SHOWCASE_MEDIA.luxuryGiftBox,
    imageAlt: "Curated cream ZipGrip gift parcel tied with a midnight navy satin ribbon",
    badge: "Same-Day Metro Concierge",
    headline: "Thoughtful parcels, ready whenever you are.",
    caption: "Synced bags, live courier milestones, and express checkout tailored to your hub.",
    featuredTag: "Signature Satin Parcel",
  },
  register: {
    imageUrl: EDITORIAL_MEDIA.storyEditorial,
    imageAlt: "Artisan wrapped floral bouquet beside morning coffee and handwritten gift note",
    badge: "ZipGrip Circle Membership",
    headline: "Curated everyday living, delivered with care.",
    caption: "Create your account in seconds to unlock saved wishlists, order tracking, and VIP perks.",
    featuredTag: "Morning Ritual Edit",
  },
  "forgot-password": {
    imageUrl: EDITORIAL_MEDIA.journalGourmet,
    imageAlt: "Artisanal gourmet cocoa and baked essentials arranged on stone counter",
    badge: "Account Recovery",
    headline: "Pick up right where your bag left off.",
    caption: "Enter your account email and we will send secure recovery instructions straight away.",
    featuredTag: "Gourmet Kitchen Pantry",
  },
};

export function AuthPage({ mode }: { mode: AuthRouteMode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { tenantId, tenant } = useTenant();
  const { user, setSession } = useAuth();
  const { totalCount } = useCart();
  const { notify } = useNotifications();

  const locationState = location.state as { from?: string; email?: string } | null;
  const redirectState = locationState?.from;
  const redirectTarget =
    typeof redirectState === "string" &&
    redirectState.startsWith("/") &&
    !redirectState.startsWith("/login") &&
    !redirectState.startsWith("/register") &&
    !redirectState.startsWith("/forgot-password")
      ? redirectState
      : "/";

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState(() => locationState?.email ?? "");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [resetSuccessMessage, setResetSuccessMessage] = useState<string | null>(null);

  const [providers, setProviders] = useState<OAuthProviderInfo[]>(DEFAULT_PROVIDERS);
  const [callbackUrl, setCallbackUrl] = useState("");
  const [oauthPendingProvider, setOauthPendingProvider] = useState<OAuthProviderId | null>(null);
  const [setupGuide, setSetupGuide] = useState<{
    providerName: string;
    missingEnvKeys: string[];
    callbackUrl: string;
  } | null>(null);
  const [copiedCallback, setCopiedCallback] = useState(false);

  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const emailInputRef = useRef<HTMLInputElement | null>(null);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);
  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const handledOAuthResultRef = useRef(false);

  const passwordChecks = useMemo(
    () => ({
      minLength: password.length >= 8,
      hasLetter: /[A-Za-z]/.test(password),
      hasNumber: /\d/.test(password),
    }),
    [password]
  );

  const passwordScore =
    (passwordChecks.minLength ? 1 : 0) +
    (passwordChecks.hasLetter ? 1 : 0) +
    (passwordChecks.hasNumber ? 1 : 0);

  const cleanupOAuthPopup = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    popupRef.current = null;
    setOauthPendingProvider(null);
  }, []);

  useEffect(() => {
    setFieldErrors({});
    setFormError("");
    setShowPassword(false);
    setResetSuccessMessage(null);
    setSetupGuide(null);
    setCopiedCallback(false);

    if (mode === "forgot-password") return;
    let active = true;
    void fetchOAuthProviders(tenantId)
      .then((res) => {
        if (!active) return;
        setProviders(res.providers);
        setCallbackUrl(res.callbackUrl);
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [mode, tenantId]);

  useEffect(() => {
    return () => {
      if (pollTimerRef.current !== null) {
        window.clearInterval(pollTimerRef.current);
      }
    };
  }, []);

  const finalizeOAuthLogin = useCallback(
    async (providerLabel?: string) => {
      try {
        const session = await refreshSession(tenantId);
        setSession(session);
        setPassword("");
        setFormError("");
        setSetupGuide(null);
        notify({
          title: providerLabel ? `Signed in with ${providerLabel}` : "Signed in",
          message: `Welcome back, ${session.fullName}.`,
          tone: "success",
        });
        navigate(redirectTarget, { replace: true });
        return true;
      } catch {
        return false;
      }
    },
    [tenantId, setSession, notify, navigate, redirectTarget]
  );

  useEffect(() => {
    if (!oauthPendingProvider) return;

    const handleMessage = (event: MessageEvent) => {
      if (!isTrustedOAuthMessageOrigin(event.origin)) return;
      if (popupRef.current && event.source !== popupRef.current) return;
      const data = event.data as {
        type?: unknown;
        provider?: unknown;
        message?: unknown;
      } | null;
      if (!data || typeof data !== "object") return;

      if (data.type === "OAUTH_AUTH_SUCCESS") {
        handledOAuthResultRef.current = true;
        const label =
          typeof data.provider === "string" && data.provider in PROVIDER_META
            ? PROVIDER_META[data.provider as OAuthProviderId].label
            : PROVIDER_META[oauthPendingProvider].label;
        try {
          popupRef.current?.close();
        } catch {
          // ignore
        }
        cleanupOAuthPopup();
        void finalizeOAuthLogin(label).then((ok) => {
          if (!ok) {
            setFormError("OAuth completed, but the session cookie could not be loaded. Please try again.");
          }
        });
      } else if (data.type === "OAUTH_AUTH_ERROR") {
        handledOAuthResultRef.current = true;
        cleanupOAuthPopup();
        setFormError(
          typeof data.message === "string" && data.message.trim()
            ? data.message
            : "Social sign-in could not be completed. Please try again."
        );
      }
    };

    window.addEventListener("message", handleMessage);
    return () => {
      window.removeEventListener("message", handleMessage);
    };
  }, [oauthPendingProvider, cleanupOAuthPopup, finalizeOAuthLogin]);

  const handleOAuthClick = async (providerInfo: OAuthProviderInfo) => {
    setFormError("");
    setFieldErrors({});
    const fallbackCallback =
      callbackUrl || `${window.location.origin.replace(/\/+$/, "")}/auth/callback`;

    if (!providerInfo.configured) {
      setSetupGuide({
        providerName: providerInfo.name,
        missingEnvKeys: providerInfo.missingEnvKeys,
        callbackUrl: fallbackCallback,
      });
      return;
    }

    setSetupGuide(null);
    handledOAuthResultRef.current = false;

    const popup = window.open(
      "about:blank",
      "zipgrip_oauth_popup",
      "width=540,height=680,scrollbars=yes,resizable=yes"
    );
    if (!popup) {
      setFormError("Popup blocked by your browser. Allow popups for this site and try again.");
      return;
    }

    popupRef.current = popup;
    setOauthPendingProvider(providerInfo.id);

    try {
      const start = await fetchOAuthStartUrl(tenantId, providerInfo.id);
      if (popup.closed) {
        cleanupOAuthPopup();
        return;
      }
      popup.location.href = start.url;

      pollTimerRef.current = window.setInterval(() => {
        if (!popupRef.current || popupRef.current.closed) {
          const alreadyHandled = handledOAuthResultRef.current;
          cleanupOAuthPopup();
          if (!alreadyHandled) {
            void finalizeOAuthLogin(providerInfo.name);
          }
        }
      }, 500);
    } catch (err) {
      try {
        popup.close();
      } catch {
        // ignore
      }
      cleanupOAuthPopup();

      if (err instanceof ApiProblemError) {
        const problem = err.problem as OAuthProblemDetails;
        if (err.status === 503 && Array.isArray(problem.missingEnvKeys)) {
          setSetupGuide({
            providerName: providerInfo.name,
            missingEnvKeys: problem.missingEnvKeys,
            callbackUrl: problem.callbackUrl || fallbackCallback,
          });
          return;
        }
        setFormError(err.message);
      } else {
        setFormError(`Unable to start ${providerInfo.name} sign-in right now.`);
      }
    }
  };

  const handleCopyCallback = async () => {
    if (!setupGuide) return;
    try {
      await navigator.clipboard.writeText(setupGuide.callbackUrl);
      setCopiedCallback(true);
      window.setTimeout(() => setCopiedCallback(false), 2000);
    } catch {
      notify({
        title: "Copy manually",
        message: setupGuide.callbackUrl,
        tone: "info",
      });
    }
  };

  const focusFirstError = (errs: Record<string, string>) => {
    if (errs.fullName) nameInputRef.current?.focus();
    else if (errs.email) emailInputRef.current?.focus();
    else if (errs.password) passwordInputRef.current?.focus();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFieldErrors({});
    setFormError("");
    const normalizedEmail = email.trim();
    if (normalizedEmail !== email) setEmail(normalizedEmail);

    if (mode === "forgot-password") {
      const parsed = emailOnlySchema.safeParse({ email: normalizedEmail });
      if (!parsed.success) {
        const errs = { email: parsed.error.issues[0]?.message ?? "Enter a valid email." };
        setFieldErrors(errs);
        focusFirstError(errs);
        return;
      }
      setSubmitting(true);
      try {
        const res = await forgotPassword(tenantId, parsed.data.email);
        setResetSuccessMessage(res.message);
      } catch (err) {
        if (err instanceof ApiProblemError) {
          setFieldErrors(err.fieldErrors);
          if (Object.keys(err.fieldErrors).length === 0) setFormError(err.message);
        } else {
          setFormError("Unable to send password reset instructions right now.");
        }
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const parsed = credentialsSchema.safeParse({ email: normalizedEmail, password });
    const errs: Record<string, string> = {};
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "");
        if (key && !errs[key]) errs[key] = issue.message;
      }
    }
    if (mode === "register") {
      if (fullName.trim().length < 2) errs.fullName = "Full name is required.";
      if (parsed.success && (!/[A-Za-z]/.test(password) || !/\d/.test(password))) {
        errs.password = "Password must include at least one letter and one number.";
      }
    }
    if (Object.keys(errs).length > 0 || !parsed.success) {
      setFieldErrors(errs);
      focusFirstError(errs);
      return;
    }

    setSubmitting(true);
    try {
      const session =
        mode === "register"
          ? await registerUser(tenantId, {
              fullName: fullName.trim(),
              email: parsed.data.email,
              password: parsed.data.password,
            })
          : await loginUser(tenantId, parsed.data);
      setSession(session);
      setPassword("");
      setFormError("");
      notify({
        title: mode === "register" ? "Welcome to ZipGrip" : "Signed in",
        message:
          mode === "register"
            ? `Account created for ${session.fullName}.`
            : `Welcome back, ${session.fullName}.`,
        tone: "success",
      });
      navigate(redirectTarget, { replace: true });
    } catch (err) {
      if (err instanceof ApiProblemError) {
        setFieldErrors(err.fieldErrors);
        if (Object.keys(err.fieldErrors).length === 0) setFormError(err.message);
        else if (err.status !== 400) setFormError(err.message);
        focusFirstError(err.fieldErrors);
      } else {
        setFormError("Unable to reach ZipGrip right now. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const showcase = SHOWCASE_BY_MODE[mode];

  const title =
    mode === "login"
      ? "Sign in to ZipGrip"
      : mode === "register"
        ? "Create your account"
        : "Reset your password";

  const subtitle =
    mode === "login"
      ? "Access saved parcels, price-drop alerts, and express metro checkout."
      : mode === "register"
        ? "Join in seconds for coordinated delivery, VIP rewards, and quick reorder."
        : "Enter the email associated with your ZipGrip account and we will send reset instructions.";

  return (
    <div
      className="relative min-h-[calc(100vh-110px)] overflow-hidden"
      data-testid={`auth-page-${mode}`}
    >
      {/* Curated E-Commerce Studio Ambient Backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(960px_480px_at_12%_0%,rgba(240,196,0,0.09),transparent_62%),radial-gradient(880px_540px_at_92%_100%,rgba(23,59,130,0.11),transparent_64%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-24 top-10 hidden h-[420px] w-[420px] rounded-full opacity-[0.06] blur-3xl lg:block"
        style={{
          backgroundImage: `url(${showcase.imageUrl})`,
          backgroundSize: "cover",
          backgroundPosition: "center",
        }}
      />

      <div className="relative mx-auto max-w-[1140px] px-4 py-4 sm:px-6 lg:py-6">
        <div className="mb-3.5 flex items-center justify-between gap-3">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 font-sans text-xs font-medium text-secondary transition-colors hover:text-navy"
          >
            <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
            Continue browsing as guest
          </Link>
          <span className="hidden items-center gap-1.5 font-sans text-[11px] font-medium text-muted sm:inline-flex">
            <PackageCheck className="h-3.5 w-3.5 text-navy" strokeWidth={1.75} aria-hidden="true" />
            {tenant.regionLabel} · Express Metro Concierge
          </span>
        </div>

        <div className="grid overflow-hidden rounded-2xl border border-line-strong/80 bg-surface shadow-[0_20px_54px_rgba(14,24,40,0.1)] lg:grid-cols-[1.02fr_1fr]">
          {/* Mobile Real E-Commerce Parcel Header (< lg) */}
          <div className="relative h-32 w-full overflow-hidden border-b border-line lg:hidden">
            <img
              src={showcase.imageUrl}
              alt={showcase.imageAlt}
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#081329]/90 via-[#0d2047]/45 to-[#0a1836]/30" />
            <div className="absolute inset-x-4 bottom-3 flex items-end justify-between gap-3 text-[#fdfbf7]">
              <div>
                <p className="inline-flex items-center gap-1.5 font-sans text-[10px] font-semibold uppercase tracking-[0.14em] text-[#f0c400]">
                  <span className="h-1.5 w-3 rounded-full bg-[#f0c400]" aria-hidden="true" />
                  {tenant.name}
                </p>
                <p className="mt-0.5 font-serif text-lg font-medium leading-tight">
                  {showcase.headline}
                </p>
              </div>
            </div>
          </div>

          {/* Desktop Real E-Commerce Photographic Showcase Column */}
          <aside className="relative hidden min-h-[510px] flex-col justify-between overflow-hidden bg-[#0e2046] p-7 text-[#fdfbf7] lg:flex lg:p-8">
            <img
              src={showcase.imageUrl}
              alt={showcase.imageAlt}
              className="absolute inset-0 h-full w-full object-cover transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-t from-[#081228]/95 via-[#0e224d]/64 to-[#091734]/78"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-[radial-gradient(circle_at_20%_20%,rgba(240,196,0,0.12),transparent_48%)]"
            />

            <div className="relative z-10 flex items-center justify-between gap-3">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-[#08142e]/60 px-3 py-1.5 backdrop-blur-md">
                <span className="h-2 w-4 rounded-full bg-[#f0c400]" aria-hidden="true" />
                <span className="font-sans text-[10.5px] font-semibold uppercase tracking-[0.15em] text-[#fdfbf7]">
                  {tenant.name}
                </span>
              </div>
              <span className="rounded-full border border-[#f0c400]/40 bg-[#08142e]/55 px-2.5 py-1 font-sans text-[10.5px] font-medium text-[#f8de73] backdrop-blur-md">
                {showcase.featuredTag}
              </span>
            </div>

            <div className="relative z-10 mt-auto pt-10">
              <p className="font-sans text-[11px] font-semibold uppercase tracking-[0.16em] text-[#f0c400]">
                {showcase.badge}
              </p>
              <h2 className="mt-2 font-serif text-[2rem] font-medium leading-[1.12] tracking-[-0.02em] text-[#fdfbf7] drop-shadow-sm">
                {showcase.headline}
              </h2>
              <p className="mt-2.5 max-w-md font-sans text-[13px] leading-relaxed text-[#fdfbf7]/85">
                {showcase.caption}
              </p>

              <ul className="mt-5 grid gap-2.5 rounded-xl border border-white/15 bg-[#08142e]/72 p-4 font-sans text-xs text-[#fdfbf7]/92 backdrop-blur-md">
                <li className="flex items-start gap-2.5">
                  <ShoppingBag className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#f0c400]" strokeWidth={1.8} aria-hidden="true" />
                  <span>
                    <strong className="font-semibold text-white">Automatic bag merge:</strong> Guest
                    items carry seamlessly into your account.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Truck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#f0c400]" strokeWidth={1.8} aria-hidden="true" />
                  <span>
                    <strong className="font-semibold text-white">Live dispatch updates:</strong> Instant
                    parcel bell alerts from pack to doorstep.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#f0c400]" strokeWidth={1.8} aria-hidden="true" />
                  <span>
                    <strong className="font-semibold text-white">ZipGrip Circle VIP:</strong> Member-only
                    restock notices and priority dispatch.
                  </span>
                </li>
              </ul>
            </div>
          </aside>

          {/* Form Column — Compact Above-the-Fold Rhythm & Smart Mode Switching */}
          <section className="flex flex-col justify-center p-5 sm:p-7 lg:px-9 lg:py-7">
            {user && mode !== "forgot-password" ? (
              <div className="mx-auto max-w-md py-6 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-line bg-cream text-navy">
                  <CheckCircle2 className="h-6 w-6" strokeWidth={1.7} aria-hidden="true" />
                </div>
                <p className="mt-4 font-sans text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
                  Active session
                </p>
                <h1 className="mt-1 font-serif text-3xl font-medium tracking-[-0.015em] text-navy">
                  Signed in as {user.fullName}
                </h1>
                <p className="mt-2 font-sans text-sm text-secondary">{user.email}</p>
                <div className="mt-7 flex flex-wrap justify-center gap-3">
                  <Button asChild variant="primary">
                    <Link to="/account">Open dashboard</Link>
                  </Button>
                  <Button asChild variant="outline">
                    <Link to="/shop">Browse storefront</Link>
                  </Button>
                </div>
              </div>
            ) : (
              <div className="mx-auto w-full max-w-md">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="inline-flex items-center gap-1.5 font-sans text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">
                    <ShieldCheck className="h-3.5 w-3.5 text-navy" strokeWidth={1.8} aria-hidden="true" />
                    {tenant.name} Account
                  </p>

                  {mode !== "forgot-password" && (
                    <nav
                      aria-label="Switch authentication mode"
                      className="inline-flex rounded-full border border-line bg-cream p-0.5"
                    >
                      <Link
                        to="/login"
                        state={{ from: redirectTarget, email }}
                        className={cn(
                          "rounded-full px-3 py-1 font-sans text-[11.5px] font-semibold transition-all duration-200",
                          mode === "login"
                            ? "btn-gold-luminous text-[#0e172a]"
                            : "text-secondary hover:text-ink"
                        )}
                      >
                        Sign in
                      </Link>
                      <Link
                        to="/register"
                        state={{ from: redirectTarget, email }}
                        className={cn(
                          "rounded-full px-3 py-1 font-sans text-[11.5px] font-semibold transition-all duration-200",
                          mode === "register"
                            ? "btn-gold-luminous text-[#0e172a]"
                            : "text-secondary hover:text-ink"
                        )}
                      >
                        Create account
                      </Link>
                    </nav>
                  )}
                </div>

                <h1 className="mt-2.5 font-serif text-[27px] font-medium leading-[1.15] tracking-[-0.018em] text-navy-deep sm:text-[29px]">
                  {title}
                </h1>
                <p className="mt-1 font-sans text-[13px] leading-relaxed text-secondary">
                  {subtitle}
                </p>

                {totalCount > 0 && mode !== "forgot-password" && (
                  <p className="mt-2.5 rounded-lg border border-line bg-cream/75 px-3 py-1.5 font-sans text-xs text-ink">
                    Your <strong>{totalCount}</strong> guest bag item{totalCount === 1 ? "" : "s"} will
                    merge automatically once you {mode === "register" ? "register" : "sign in"}.
                  </p>
                )}

                {mode !== "forgot-password" && (
                  <div className="mt-4">
                    <div
                      className="grid grid-cols-3 gap-2"
                      role="group"
                      aria-label="OAuth 2.0 sign-in options"
                    >
                      {providers.map((provider) => {
                        const meta = PROVIDER_META[provider.id];
                        const Icon = meta.icon;
                        const isBusy = oauthPendingProvider === provider.id;
                        return (
                          <button
                            key={provider.id}
                            type="button"
                            data-testid={`oauth-btn-${provider.id}`}
                            disabled={submitting || (oauthPendingProvider !== null && !isBusy)}
                            onClick={() => void handleOAuthClick(provider)}
                            className={cn(
                              "btn-ivory-luminous inline-flex h-10 items-center justify-center gap-1.5 rounded-xl px-2 font-sans text-xs font-semibold text-ink transition-all duration-200 hover:-translate-y-[0.5px] active:translate-y-0 focus-visible:outline-2 focus-visible:outline-navy disabled:opacity-60",
                              isBusy && "ring-2 ring-[#f0c400]"
                            )}
                          >
                            <Icon />
                            <span className="truncate">{isBusy ? "Opening…" : meta.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    {setupGuide && (
                      <div
                        role="region"
                        aria-label={`${setupGuide.providerName} OAuth setup instructions`}
                        className="mt-2.5 rounded-xl border border-line-strong bg-cream-gold/85 p-3 text-xs text-ink"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="inline-flex items-center gap-1.5 font-sans font-semibold text-navy-deep">
                            <Settings2 className="h-3.5 w-3.5 shrink-0 text-gold-text" aria-hidden="true" />
                            {setupGuide.providerName} OAuth 2.0 setup required
                          </p>
                          <button
                            type="button"
                            onClick={() => setSetupGuide(null)}
                            className="text-[11px] font-medium text-secondary hover:text-ink"
                          >
                            Dismiss
                          </button>
                        </div>
                        <p className="mt-1 leading-relaxed text-secondary">
                          Configure{" "}
                          <code className="rounded bg-surface px-1 py-0.5 font-mono text-[10.5px] text-ink">
                            {setupGuide.missingEnvKeys.join(" & ")}
                          </code>{" "}
                          in environment secrets, or continue instantly with email below.
                        </p>
                        <div className="mt-2 flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1">
                          <code className="min-w-0 flex-1 truncate font-mono text-[10.5px] text-ink">
                            {setupGuide.callbackUrl}
                          </code>
                          <button
                            type="button"
                            onClick={() => void handleCopyCallback()}
                            className="inline-flex shrink-0 items-center gap-1 rounded-md bg-cream px-2 py-0.5 text-[11px] font-semibold text-navy-deep transition-colors hover:bg-[#f0c400] hover:text-[#0e172a]"
                          >
                            {copiedCallback ? (
                              <>
                                <Check className="h-3 w-3" aria-hidden="true" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" aria-hidden="true" />
                                Copy
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="relative my-4 flex items-center">
                      <div className="h-px flex-1 bg-line" />
                      <span className="px-3 font-sans text-[10.5px] font-medium uppercase tracking-[0.09em] text-muted">
                        or with email
                      </span>
                      <div className="h-px flex-1 bg-line" />
                    </div>
                  </div>
                )}

                {mode === "forgot-password" && resetSuccessMessage ? (
                  <div
                    className="mt-5 rounded-xl border border-line bg-cream p-5"
                    data-testid="forgot-password-success"
                  >
                    <div className="flex items-start gap-3">
                      <CheckCircle2
                        className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700"
                        aria-hidden="true"
                      />
                      <div>
                        <p className="font-sans text-sm font-semibold text-navy-deep">
                          Check your inbox
                        </p>
                        <p className="mt-1 font-sans text-xs leading-relaxed text-secondary">
                          {resetSuccessMessage}
                        </p>
                      </div>
                    </div>
                    <Button asChild variant="primary" className="mt-5 w-full">
                      <Link to="/login" state={{ from: redirectTarget, email }}>
                        Return to sign in
                      </Link>
                    </Button>
                  </div>
                ) : (
                  <form onSubmit={handleSubmit} className="mt-3 space-y-3" noValidate>
                    <div className={cn("grid gap-3", mode === "register" && "sm:grid-cols-2")}>
                      {mode === "register" && (
                        <div>
                          <label htmlFor="auth-name" className="mb-1 block text-xs font-semibold text-ink">
                            Full name
                          </label>
                          <Input
                            ref={nameInputRef}
                            id="auth-name"
                            value={fullName}
                            onChange={(e) => {
                              setFullName(e.target.value);
                              if (fieldErrors.fullName) {
                                setFieldErrors((prev) => ({ ...prev, fullName: "" }));
                              }
                            }}
                            autoComplete="name"
                            maxLength={120}
                            placeholder="Your full name"
                            aria-invalid={Boolean(fieldErrors.fullName)}
                            aria-describedby="auth-name-error"
                            className="h-10"
                          />
                          {fieldErrors.fullName && (
                            <p id="auth-name-error" className="mt-1 text-xs text-danger">
                              {fieldErrors.fullName}
                            </p>
                          )}
                        </div>
                      )}

                      <div>
                        <label htmlFor="auth-email" className="mb-1 block text-xs font-semibold text-ink">
                          Email address
                        </label>
                        <Input
                          ref={emailInputRef}
                          id="auth-email"
                          type="email"
                          value={email}
                          onChange={(e) => {
                            setEmail(e.target.value);
                            if (fieldErrors.email) {
                              setFieldErrors((prev) => ({ ...prev, email: "" }));
                            }
                          }}
                          autoComplete="email"
                          maxLength={256}
                          placeholder="you@example.com"
                          aria-invalid={Boolean(fieldErrors.email)}
                          aria-describedby="auth-email-error"
                          className="h-10"
                        />
                        {fieldErrors.email && (
                          <p id="auth-email-error" className="mt-1 text-xs text-danger">
                            {fieldErrors.email}
                          </p>
                        )}
                      </div>
                    </div>

                    {mode !== "forgot-password" && (
                      <div>
                        <div className="mb-1 flex items-center justify-between gap-2">
                          <label htmlFor="auth-password" className="text-xs font-semibold text-ink">
                            Password
                          </label>
                          {mode === "login" && (
                            <Link
                              to="/forgot-password"
                              state={{ from: redirectTarget, email }}
                              className="font-sans text-xs font-medium text-navy underline-offset-4 hover:underline"
                            >
                              Forgot password?
                            </Link>
                          )}
                        </div>
                        <div className="relative">
                          <Input
                            ref={passwordInputRef}
                            id="auth-password"
                            type={showPassword ? "text" : "password"}
                            value={password}
                            onChange={(e) => {
                              setPassword(e.target.value);
                              if (fieldErrors.password) {
                                setFieldErrors((prev) => ({ ...prev, password: "" }));
                              }
                            }}
                            autoComplete={mode === "login" ? "current-password" : "new-password"}
                            maxLength={128}
                            placeholder="At least 8 characters"
                            aria-invalid={Boolean(fieldErrors.password)}
                            aria-describedby="auth-password-error"
                            className="h-10 pr-11"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((prev) => !prev)}
                            aria-label={showPassword ? "Hide password" : "Show password"}
                            className="absolute right-1.5 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-muted transition-colors hover:bg-cream hover:text-navy focus-visible:outline-2 focus-visible:outline-navy"
                          >
                            {showPassword ? (
                              <EyeOff className="h-4 w-4" strokeWidth={1.7} aria-hidden="true" />
                            ) : (
                              <Eye className="h-4 w-4" strokeWidth={1.7} aria-hidden="true" />
                            )}
                          </button>
                        </div>

                        {mode === "register" && (
                          <div className="mt-2 space-y-1.5">
                            <div className="grid grid-cols-3 gap-1.5" aria-hidden="true">
                              {[1, 2, 3].map((step) => (
                                <span
                                  key={step}
                                  className={cn(
                                    "h-1 rounded-full transition-colors duration-200",
                                    password.length === 0
                                      ? "bg-line"
                                      : passwordScore >= step
                                        ? passwordScore === 3
                                          ? "bg-emerald-600"
                                          : "bg-[#f0c400]"
                                        : "bg-line"
                                  )}
                                />
                              ))}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
                              <span
                                className={cn(
                                  "inline-flex items-center gap-1 transition-colors",
                                  passwordChecks.minLength && "font-medium text-emerald-700"
                                )}
                              >
                                <Check className="h-3 w-3" strokeWidth={2.2} aria-hidden="true" />
                                8+ chars
                              </span>
                              <span
                                className={cn(
                                  "inline-flex items-center gap-1 transition-colors",
                                  passwordChecks.hasLetter && "font-medium text-emerald-700"
                                )}
                              >
                                <Check className="h-3 w-3" strokeWidth={2.2} aria-hidden="true" />
                                1 letter
                              </span>
                              <span
                                className={cn(
                                  "inline-flex items-center gap-1 transition-colors",
                                  passwordChecks.hasNumber && "font-medium text-emerald-700"
                                )}
                              >
                                <Check className="h-3 w-3" strokeWidth={2.2} aria-hidden="true" />
                                1 number
                              </span>
                            </div>
                          </div>
                        )}

                        {fieldErrors.password && (
                          <p id="auth-password-error" className="mt-1 text-xs text-danger">
                            {fieldErrors.password}
                          </p>
                        )}
                      </div>
                    )}

                    {formError && (
                      <div
                        role="alert"
                        className="rounded-lg border border-danger/30 bg-danger-bg px-3 py-2 text-xs text-danger"
                      >
                        {formError}
                      </div>
                    )}

                    <Button
                      type="submit"
                      variant="primary"
                      size="lg"
                      data-testid="auth-submit-btn"
                      className="mt-1 h-11 w-full"
                      disabled={submitting || oauthPendingProvider !== null}
                    >
                      {submitting
                        ? "Please wait…"
                        : mode === "login"
                          ? "Sign in"
                          : mode === "register"
                            ? "Create account"
                            : "Send reset instructions"}
                    </Button>
                  </form>
                )}

                <div className="mt-4 border-t border-line pt-3.5 text-center font-sans text-xs text-secondary">
                  {mode === "login" && (
                    <p>
                      New to ZipGrip?{" "}
                      <Link
                        to="/register"
                        state={{ from: redirectTarget, email }}
                        className="font-semibold text-navy underline-offset-4 hover:underline"
                      >
                        Create an account
                      </Link>
                    </p>
                  )}
                  {mode === "register" && (
                    <p>
                      Already have an account?{" "}
                      <Link
                        to="/login"
                        state={{ from: redirectTarget, email }}
                        className="font-semibold text-navy underline-offset-4 hover:underline"
                      >
                        Sign in
                      </Link>
                    </p>
                  )}
                  {mode === "forgot-password" && (
                    <p>
                      Remembered your password?{" "}
                      <Link
                        to="/login"
                        state={{ from: redirectTarget, email }}
                        className="font-semibold text-navy underline-offset-4 hover:underline"
                      >
                        Back to sign in
                      </Link>
                    </p>
                  )}

                  <div className="mt-2 inline-flex items-center gap-1.5 text-[11px] text-muted">
                    <Lock className="h-3 w-3 shrink-0" strokeWidth={1.8} aria-hidden="true" />
                    <span>OAuth 2.0 + HttpOnly refresh security</span>
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
