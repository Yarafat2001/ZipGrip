import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, BellRing, Check, Crown, Mail, MessageSquare, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  PRICE_ALERT_CHANNEL_META,
  deleteProductPriceAlert,
  fetchProductPriceAlert,
  upsertProductPriceAlert,
  type PriceAlertChannel,
} from "@/lib/api/priceAlerts";
import { ApiProblemError } from "@/lib/api/problemDetails";
import { useAuth } from "@/features/auth/AuthContext";
import { useTenant } from "@/features/tenant/TenantContext";
import { useCart } from "@/features/checkout/CartContext";
import { cn, formatMoney } from "@/lib/utils";

interface PriceAlertCardProps {
  productId: number;
  productName: string;
  currentPrice: number;
}

const PRESET_DISCOUNTS = [10, 15, 20] as const;
const CHANNELS: ReadonlyArray<{
  id: PriceAlertChannel;
  icon: typeof Mail;
}> = [
  { id: "email", icon: Mail },
  { id: "sms", icon: MessageSquare },
  { id: "concierge", icon: Sparkles },
];

function computeDiscountedPrice(currentPrice: number, percent: number): number {
  const raw = Math.round(currentPrice * (1 - percent / 100));
  return Math.max(1, Math.min(currentPrice - 1, raw));
}

/**
 * Luxury VIP price-drop notification alert card for product detail pages.
 * Allows ZipGrip Circle members to subscribe to custom target prices and
 * choose their preferred notification channel.
 */
export function PriceAlertCard({
  productId,
  productName,
  currentPrice,
}: PriceAlertCardProps) {
  const { tenantId, tenant } = useTenant();
  const location = useLocation();
  const { user, getAccessToken } = useAuth();
  const { showToast } = useCart();
  const queryClient = useQueryClient();

  const defaultTarget = computeDiscountedPrice(currentPrice, 15);
  const [isEditing, setIsEditing] = useState(false);
  const [targetInput, setTargetInput] = useState(String(defaultTarget));
  const [channel, setChannel] = useState<PriceAlertChannel>("email");
  const [formError, setFormError] = useState("");

  const accessToken = user ? getAccessToken() : null;

  const alertQuery = useQuery({
    queryKey: ["price-alert", tenantId, user?.userId, productId],
    queryFn: () => fetchProductPriceAlert(tenantId, productId, accessToken ?? ""),
    enabled: Boolean(user && accessToken),
    staleTime: 20_000,
  });

  const existingAlert = alertQuery.data ?? null;

  useEffect(() => {
    if (existingAlert) {
      setTargetInput(String(existingAlert.targetPrice));
      setChannel(existingAlert.channel);
      setIsEditing(false);
    } else {
      setTargetInput(String(computeDiscountedPrice(currentPrice, 15)));
      setChannel("email");
    }
    setFormError("");
  }, [existingAlert, currentPrice, productId]);

  const invalidateAlerts = () => {
    if (!user) return;
    void queryClient.invalidateQueries({
      queryKey: ["price-alert", tenantId, user.userId, productId],
    });
    void queryClient.invalidateQueries({
      queryKey: ["price-alerts", tenantId, user.userId],
    });
  };

  const saveMutation = useMutation({
    mutationFn: (payload: { targetPrice: number; channel: PriceAlertChannel }) =>
      upsertProductPriceAlert(tenantId, productId, payload, getAccessToken() ?? ""),
    onSuccess: (saved) => {
      invalidateAlerts();
      setIsEditing(false);
      setFormError("");
      showToast(
        `Price alert set at ${formatMoney(saved.targetPrice, tenant.currencySymbol)} for ${productName}.`
      );
    },
    onError: (err) => {
      if (err instanceof ApiProblemError) {
        const firstFieldError = Object.values(err.fieldErrors)[0];
        setFormError(firstFieldError ?? err.message);
      } else {
        setFormError("Could not save your price alert right now. Please try again.");
      }
    },
  });

  const removeMutation = useMutation({
    mutationFn: () =>
      deleteProductPriceAlert(tenantId, productId, getAccessToken() ?? ""),
    onSuccess: () => {
      invalidateAlerts();
      setIsEditing(false);
      setFormError("");
      showToast(`Price alert removed for ${productName}.`);
    },
    onError: () => {
      setFormError("Could not remove your price alert right now. Please try again.");
    },
  });

  const parsedTarget = Number.parseInt(targetInput, 10);
  const isValidPreview =
    Number.isInteger(parsedTarget) && parsedTarget > 0 && parsedTarget < currentPrice;
  const previewPercentOff = isValidPreview
    ? Math.max(1, Math.round(((currentPrice - parsedTarget) / currentPrice) * 100))
    : 0;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError("");
    const trimmed = targetInput.trim();
    if (!/^\d+$/.test(trimmed)) {
      setFormError("Enter a whole number target price.");
      return;
    }
    const targetPrice = Number.parseInt(trimmed, 10);
    if (targetPrice <= 0) {
      setFormError("Target price must be greater than zero.");
      return;
    }
    if (targetPrice >= currentPrice) {
      setFormError(
        `Choose a target below ${formatMoney(currentPrice, tenant.currencySymbol)}.`
      );
      return;
    }
    saveMutation.mutate({ targetPrice, channel });
  };

  // Signed-out VIP invitation state
  if (!user) {
    return (
      <div
        className="mt-6 rounded-xl border border-line bg-surface p-5"
        data-testid="price-alert-vip-gate"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span
              className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-gold/60 bg-cream-gold text-navy"
              aria-hidden="true"
            >
              <Crown className="h-4 w-4 text-gold-text" strokeWidth={1.6} />
            </span>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-gold-text">
                ZipGrip Circle VIP
              </p>
              <h2 className="mt-0.5 font-sans text-xl font-semibold leading-snug text-navy">
                Private price-drop alerts
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-secondary">
                Set a custom target price on this piece and receive a discreet note the moment it dips.
              </p>
            </div>
          </div>
          <Button
            asChild
            variant="secondary"
            size="sm"
            className="shrink-0"
            data-testid="price-alert-signin-btn"
          >
            <Link to="/login" state={{ from: location.pathname }}>
              <Bell className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
              Sign in for alerts
            </Link>
          </Button>
        </div>
      </div>
    );
  }

  // Active subscription summary state (when not actively editing)
  if (existingAlert && !isEditing) {
    const channelMeta = PRICE_ALERT_CHANNEL_META[existingAlert.channel];
    return (
      <div
        className="mt-6 rounded-xl border border-gold/55 bg-surface p-5"
        data-testid="price-alert-active"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <span
              className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-navy text-surface"
              aria-hidden="true"
            >
              <BellRing className="h-4 w-4" strokeWidth={1.6} />
            </span>
            <div>
              <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-gold-text">
                <Check className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                VIP alert active
              </p>
              <p
                className="tabular mt-1 font-sans text-xl font-semibold text-navy"
                data-testid="price-alert-active-target"
              >
                Notify at {formatMoney(existingAlert.targetPrice, tenant.currencySymbol)}
              </p>
              <p className="tabular mt-0.5 text-xs text-secondary">
                {existingAlert.percentOff}% below current price ({formatMoney(currentPrice, tenant.currencySymbol)}) · via {channelMeta.label}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="price-alert-edit-btn"
              onClick={() => setIsEditing(true)}
            >
              Edit
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={removeMutation.isPending}
              data-testid="price-alert-remove-btn"
              aria-label="Remove price alert"
              onClick={() => removeMutation.mutate()}
            >
              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
              Remove
            </Button>
          </div>
        </div>
        {formError && (
          <p role="alert" className="mt-3 text-xs text-danger">
            {formError}
          </p>
        )}
      </div>
    );
  }

  // Subscribe / Edit form state
  return (
    <div
      className="mt-6 rounded-xl border border-line bg-surface p-5"
      data-testid="price-alert-form-card"
    >
      <div className="flex items-start gap-3 border-b border-line pb-4">
        <span
          className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-gold/60 bg-cream-gold text-navy"
          aria-hidden="true"
        >
          <Crown className="h-4 w-4 text-gold-text" strokeWidth={1.6} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-gold-text">
            ZipGrip Circle VIP
          </p>
          <h2 className="mt-0.5 font-sans text-xl font-semibold leading-snug text-navy">
            {existingAlert ? "Adjust your price alert" : "Private price-drop alert"}
          </h2>
          <p className="tabular mt-0.5 text-xs text-secondary">
            Current price: {formatMoney(currentPrice, tenant.currencySymbol)}. We will notify you when it reaches your target.
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="mt-4 space-y-4" noValidate>
        {/* Preset discount chips */}
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
            Quick targets
          </span>
          <div className="mt-2 flex flex-wrap gap-2">
            {PRESET_DISCOUNTS.map((pct) => {
              const presetValue = computeDiscountedPrice(currentPrice, pct);
              const isSelected = parsedTarget === presetValue;
              return (
                <button
                  key={pct}
                  type="button"
                  onClick={() => {
                    setTargetInput(String(presetValue));
                    setFormError("");
                  }}
                  aria-pressed={isSelected}
                  className={cn(
                    "tabular inline-flex min-h-9 items-center gap-1.5 border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy",
                    isSelected
                      ? "border-navy bg-navy text-surface"
                      : "border-line-strong bg-surface text-navy hover:bg-cream"
                  )}
                >
                  <span>−{pct}%</span>
                  <span className={cn("font-normal", isSelected ? "text-surface/80" : "text-muted")}>
                    {formatMoney(presetValue, tenant.currencySymbol)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Custom price input */}
        <div>
          <div className="flex items-baseline justify-between gap-2">
            <label
              htmlFor={`price-alert-target-${productId}`}
              className="text-xs font-semibold text-navy"
            >
              Custom target price
            </label>
            {isValidPreview && (
              <span className="tabular text-[11px] font-semibold text-gold-text">
                {previewPercentOff}% below current
              </span>
            )}
          </div>
          <div className="relative mt-1.5">
            <span
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-navy"
              aria-hidden="true"
            >
              {tenant.currencySymbol}
            </span>
            <Input
              id={`price-alert-target-${productId}`}
              data-testid="price-alert-input"
              type="text"
              inputMode="numeric"
              value={targetInput}
              onChange={(e) => {
                setTargetInput(e.target.value.replace(/[^\d]/g, ""));
                if (formError) setFormError("");
              }}
              aria-invalid={Boolean(formError)}
              aria-describedby={formError ? `price-alert-error-${productId}` : undefined}
              className="tabular h-11 rounded-none border-line-strong bg-surface pl-8 text-sm"
            />
          </div>
          {formError && (
            <p
              id={`price-alert-error-${productId}`}
              role="alert"
              data-testid="price-alert-error"
              className="mt-1.5 text-xs text-danger"
            >
              {formError}
            </p>
          )}
        </div>

        {/* Notification channel selector */}
        <fieldset>
          <legend className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
            Notify via
          </legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-3">
            {CHANNELS.map(({ id, icon: Icon }) => {
              const meta = PRICE_ALERT_CHANNEL_META[id];
              const isSelected = channel === id;
              return (
                <label
                  key={id}
                  className={cn(
                    "flex cursor-pointer items-center gap-2 border px-3 py-2.5 text-xs transition-colors",
                    isSelected
                      ? "border-navy bg-cream text-navy"
                      : "border-line-strong bg-surface text-secondary hover:bg-cream/50"
                  )}
                >
                  <input
                    type="radio"
                    name={`price-alert-channel-${productId}`}
                    value={id}
                    checked={isSelected}
                    onChange={() => setChannel(id)}
                    className="sr-only"
                  />
                  <Icon
                    className={cn("h-3.5 w-3.5 shrink-0", isSelected ? "text-navy" : "text-muted")}
                    strokeWidth={1.6}
                    aria-hidden="true"
                  />
                  <span className="font-semibold">{meta.shortLabel}</span>
                </label>
              );
            })}
          </div>
          <p className="mt-1.5 text-[11px] text-muted">
            {PRICE_ALERT_CHANNEL_META[channel].note}
            {channel === "email" && user.email ? ` (${user.email})` : ""}.
          </p>
        </fieldset>

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <Button
            type="submit"
            variant="primary"
            size="sm"
            disabled={saveMutation.isPending}
            data-testid="price-alert-submit-btn"
          >
            <Bell className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
            {saveMutation.isPending
              ? "Saving…"
              : existingAlert
                ? "Update alert"
                : "Activate alert"}
          </Button>
          {existingAlert && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setTargetInput(String(existingAlert.targetPrice));
                setChannel(existingAlert.channel);
                setFormError("");
                setIsEditing(false);
              }}
            >
              Cancel
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}
