import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronDown, Loader2, Tag, TicketPercent, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fetchAvailableCoupons } from "@/lib/api/coupons";
import { cn, formatMoney } from "@/lib/utils";
import { useTenant } from "@/features/tenant/TenantContext";
import { useCart } from "./CartContext";

interface PromoCodePanelProps {
  compact?: boolean;
  deliveryZone?: "inside_metro" | "outside_metro";
  className?: string;
}

export function PromoCodePanel({
  compact = false,
  deliveryZone,
  className,
}: PromoCodePanelProps) {
  const { tenantId, tenant } = useTenant();
  const {
    subtotal,
    appliedCoupon,
    promoLoading,
    promoError,
    applyPromoCode,
    removePromoCode,
  } = useCart();

  const [inputCode, setInputCode] = useState("");
  const [offersOpen, setOffersOpen] = useState(false);

  const couponsQuery = useQuery({
    queryKey: ["coupons", tenantId],
    queryFn: () => fetchAvailableCoupons(tenantId),
    staleTime: 5 * 60_000,
  });

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await applyPromoCode(inputCode, deliveryZone);
    if (ok) {
      setInputCode("");
      setOffersOpen(false);
    }
  };

  const handleQuickApply = async (code: string) => {
    setInputCode(code);
    const ok = await applyPromoCode(code, deliveryZone);
    if (ok) {
      setInputCode("");
      setOffersOpen(false);
    }
  };

  const coupons = couponsQuery.data ?? [];

  if (appliedCoupon) {
    return (
      <div
        data-testid="promo-applied-card"
        className={cn(
          "flex items-center justify-between gap-2.5 rounded-xl border border-emerald-700/25 bg-emerald-50 px-3 py-2.5",
          className
        )}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-700/12 text-emerald-700">
            <Check className="h-3.5 w-3.5" strokeWidth={2.2} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-sans text-[12px] font-bold tracking-[0.06em] text-emerald-800">
                {appliedCoupon.code}
              </span>
              <span className="tabular font-sans text-[11.5px] font-semibold text-emerald-700">
                −{formatMoney(appliedCoupon.discountAmount, tenant.currencySymbol)}
              </span>
            </div>
            <p className="truncate font-sans text-[11px] text-emerald-800/80">
              {appliedCoupon.label}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={removePromoCode}
          data-testid="promo-remove-btn"
          aria-label={`Remove promo code ${appliedCoupon.code}`}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-emerald-800/80 transition-colors hover:bg-emerald-100 hover:text-emerald-900 focus-visible:outline-2 focus-visible:outline-navy"
        >
          <X className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
    );
  }

  return (
    <div className={cn("space-y-2", className)} data-testid="promo-panel">
      <form onSubmit={(e) => void handleSubmit(e)} className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Tag
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted"
            strokeWidth={1.7}
            aria-hidden="true"
          />
          <Input
            type="text"
            value={inputCode}
            onChange={(e) => setInputCode(e.target.value.toUpperCase())}
            placeholder="Promo code (e.g. WELCOME10)"
            aria-label="Promo or coupon code"
            data-testid="promo-input"
            maxLength={24}
            autoComplete="off"
            className={cn(
              "rounded-lg border-line-strong bg-surface pl-8 font-sans text-xs font-semibold uppercase tracking-[0.06em] placeholder:font-normal placeholder:normal-case placeholder:tracking-normal",
              compact ? "h-9" : "h-10"
            )}
          />
        </div>
        <Button
          type="submit"
          variant="primary"
          size="sm"
          disabled={promoLoading || !inputCode.trim()}
          data-testid="promo-apply-btn"
          className={cn("shrink-0 px-4 font-sans text-xs", compact ? "h-9" : "h-10")}
        >
          {promoLoading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            "Apply"
          )}
        </Button>
      </form>

      {promoError && (
        <p
          role="alert"
          data-testid="promo-error"
          className="font-sans text-[11.5px] font-medium text-danger"
        >
          {promoError}
        </p>
      )}

      {coupons.length > 0 && (
        <div>
          <button
            type="button"
            onClick={() => setOffersOpen((prev) => !prev)}
            aria-expanded={offersOpen}
            data-testid="promo-offers-toggle"
            className="inline-flex items-center gap-1.5 font-sans text-[11.5px] font-semibold text-navy transition-colors hover:text-gold-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy"
          >
            <TicketPercent className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
            <span>{offersOpen ? "Hide available offers" : `Available offers (${coupons.length})`}</span>
            <ChevronDown
              className={cn("h-3 w-3 transition-transform", offersOpen && "rotate-180")}
              aria-hidden="true"
            />
          </button>

          {offersOpen && (
            <div
              className="mt-2 grid gap-1.5"
              data-testid="promo-offers-list"
            >
              {coupons.map((coupon) => {
                const eligible = subtotal >= coupon.minSubtotal;
                const shortfall = Math.max(0, coupon.minSubtotal - subtotal);
                return (
                  <button
                    key={coupon.code}
                    type="button"
                    disabled={promoLoading}
                    onClick={() => void handleQuickApply(coupon.code)}
                    className={cn(
                      "flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-navy",
                      eligible
                        ? "border-line-strong bg-surface hover:border-navy/45 hover:bg-cream"
                        : "border-line bg-surface/60 opacity-75 hover:opacity-100"
                    )}
                  >
                    <div className="min-w-0">
                      <p className="font-sans text-[11.5px] font-bold tracking-[0.06em] text-navy-deep">
                        {coupon.code}
                      </p>
                      <p className="truncate font-sans text-[11px] text-secondary">
                        {coupon.label}
                      </p>
                    </div>
                    <span
                      className={cn(
                        "tabular shrink-0 font-sans text-[10.5px] font-semibold",
                        eligible ? "text-emerald-700" : "text-muted"
                      )}
                    >
                      {eligible
                        ? "Tap to apply"
                        : `+${formatMoney(shortfall, tenant.currencySymbol)}`}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
