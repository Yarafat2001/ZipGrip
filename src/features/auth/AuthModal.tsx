import { useState, type FormEvent } from "react";
import { z } from "zod";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { loginUser, registerUser } from "@/lib/api/client";
import { ApiProblemError } from "@/lib/api/problemDetails";
import { useTenant } from "@/features/tenant/TenantContext";
import { useAuth } from "./AuthContext";

const credentialsSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address."),
  password: z.string().min(8, "Password must be at least 8 characters."),
});

export function AuthModal() {
  const { authModalOpen, setAuthModalOpen, setSession } = useAuth();
  const { tenantId, tenant } = useTenant();
  const [mode, setMode] = useState<"signin" | "register">("signin");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const switchMode = (next: "signin" | "register") => {
    setMode(next);
    setFieldErrors({});
    setFormError("");
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFieldErrors({});
    setFormError("");

    const parsed = credentialsSchema.safeParse({ email, password });
    const errs: Record<string, string> = {};
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "");
        if (key && !errs[key]) errs[key] = issue.message;
      }
    }
    if (mode === "register") {
      if (fullName.trim().length < 2) errs.fullName = "Full name is required.";
      if (parsed.success && !/[A-Za-z]/.test(password)) {
        errs.password = "Password must include at least one letter and one number.";
      } else if (parsed.success && !/\d/.test(password)) {
        errs.password = "Password must include at least one letter and one number.";
      }
    }
    if (Object.keys(errs).length > 0 || !parsed.success) {
      setFieldErrors(errs);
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
      setAuthModalOpen(false);
      setPassword("");
      setFormError("");
    } catch (err) {
      if (err instanceof ApiProblemError) {
        setFieldErrors(err.fieldErrors);
        if (Object.keys(err.fieldErrors).length === 0) setFormError(err.message);
        else if (err.status !== 400) setFormError(err.message);
      } else {
        setFormError("Unable to reach ZipGrip right now. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={authModalOpen} onOpenChange={setAuthModalOpen}>
      <DialogContent side="center" className="max-h-[90vh] overflow-y-auto rounded-2xl">
        <p className="text-xs font-medium text-gold-text">{tenant.name}</p>
        <DialogTitle className="mt-1 font-normal text-ink">
          {mode === "signin" ? "Sign in to ZipGrip" : "Create your account"}
        </DialogTitle>
        <DialogDescription className="mt-1">
          {mode === "signin"
            ? "Access saved addresses, order history, and regional delivery perks."
            : "Save your delivery details for faster checkout and bundle access."}
        </DialogDescription>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
          {mode === "register" && (
            <div>
              <label htmlFor="auth-name" className="mb-1.5 block text-xs font-medium text-ink">
                Full name
              </label>
              <Input
                id="auth-name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                autoComplete="name"
                maxLength={120}
                aria-invalid={Boolean(fieldErrors.fullName)}
                aria-describedby="auth-name-error"
              />
              <p id="auth-name-error" className="mt-1 min-h-4 text-xs text-danger">
                {fieldErrors.fullName ?? ""}
              </p>
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="mb-1.5 block text-xs font-medium text-ink">
              Email address
            </label>
            <Input
              id="auth-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              maxLength={256}
              placeholder="you@example.com"
              aria-invalid={Boolean(fieldErrors.email)}
              aria-describedby="auth-email-error"
            />
            <p id="auth-email-error" className="mt-1 min-h-4 text-xs text-danger">
              {fieldErrors.email ?? ""}
            </p>
          </div>

          <div>
            <label htmlFor="auth-password" className="mb-1.5 block text-xs font-medium text-ink">
              Password
            </label>
            <Input
              id="auth-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === "signin" ? "current-password" : "new-password"}
              maxLength={128}
              placeholder="At least 8 characters"
              aria-invalid={Boolean(fieldErrors.password)}
              aria-describedby="auth-password-error"
            />
            <p id="auth-password-error" className="mt-1 min-h-4 text-xs text-danger">
              {fieldErrors.password ?? ""}
            </p>
          </div>

          {formError && (
            <div
              role="alert"
              className="rounded-lg border border-danger/30 bg-danger-bg px-3 py-2 text-xs text-danger"
            >
              {formError}
            </div>
          )}

          <Button type="submit" variant="primary" className="w-full" disabled={submitting}>
            {submitting ? "Please wait" : mode === "signin" ? "Sign in" : "Create account"}
          </Button>
        </form>

        <div className="mt-4 text-center text-xs text-secondary">
          {mode === "signin" ? (
            <>
              New to ZipGrip?{" "}
              <button
                type="button"
                className="inline-flex min-h-10 items-center font-medium text-navy underline"
                onClick={() => switchMode("register")}
              >
                Create an account
              </button>
            </>
          ) : (
            <>
              Already have an account?{" "}
              <button
                type="button"
                className="inline-flex min-h-10 items-center font-medium text-navy underline"
                onClick={() => switchMode("signin")}
              >
                Sign in
              </button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
