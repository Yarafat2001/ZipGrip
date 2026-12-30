import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { CheckCircle2, Clock, Gift, MapPin, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  findActiveHubZone,
  formatZoneEta,
  getActiveHubZones,
} from "@/lib/api/catalogMeta";
import {
  GIFT_WRAP_OPTIONS,
  submitOrderWithGift,
  type GiftWrapPayload,
  type GiftWrapStyle,
  type OrderConfirmationWithGiftDto,
} from "@/lib/api/giftWrap";
import { ApiProblemError } from "@/lib/api/problemDetails";
import { cn, formatMoney } from "@/lib/utils";
import { resolveProductImageUrl } from "@/lib/mediaAssets";
import { useTenant } from "@/features/tenant/TenantContext";
import { useAuth } from "@/features/auth/AuthContext";
import { useOrderTracking } from "@/features/orders/OrderTrackingContext";
import { useCart } from "./CartContext";
import { GiftWrapSection } from "./GiftWrapSection";
import { PromoCodePanel } from "./PromoCodePanel";

const checkoutSchema = z.object({
  customerName: z.string().trim().min(2, "Full name is required.").max(120, "Name is too long."),
  customerPhone: z
    .string()
    .trim()
    .max(32, "Phone number is too long.")
    .refine((v) => v.replace(/\D/g, "").length >= 10, "Enter a valid 10+ digit mobile number."),
  customerEmail: z
    .string()
    .trim()
    .max(256, "Email address is too long.")
    .refine(
      (v) => v === "" || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v),
      "Enter a valid email address."
    ),
  address: z.string().trim().min(4, "Street address is required.").max(240, "Address is too long."),
  area: z.string().trim().min(2, "Area or Thana is required.").max(120, "Area is too long."),
});

const INITIAL_GIFT_DETAILS: GiftWrapPayload = {
  recipientName: "",
  senderName: "",
  message: "",
  hidePrices: true,
};

function generateIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `ord_${crypto.randomUUID()}`;
  }
  return `ord_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

export function CheckoutPage() {
  const {
    items,
    subtotal,
    clearCart,
    showToast,
    cartId,
    isHydrating,
    appliedCoupon,
    promoCode,
    setPromoZoneId,
  } = useCart();
  const { tenantId, tenant } = useTenant();
  const { user, getAccessToken } = useAuth();
  const { openTracker, recordRecentOrder } = useOrderTracking();
  const queryClient = useQueryClient();

  const hub = tenant.hub;
  const activeZones = useMemo(() => getActiveHubZones(tenant), [tenant]);
  const primaryCity = hub.city;
  const hubAcceptingOrders = hub.active && activeZones.length > 0;

  const [customerName, setCustomerName] = useState(user?.fullName ?? "");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerEmail, setCustomerEmail] = useState(user?.email ?? "");
  const [address, setAddress] = useState("");
  const [area, setArea] = useState("");
  const [deliveryNote, setDeliveryNote] = useState("");
  const [selectedZoneId, setSelectedZoneId] = useState<string>(activeZones[0]?.id ?? "");
  const [paymentMethod] = useState<"cash_on_delivery" | "bkash" | "card">("cash_on_delivery");
  const [giftWrapStyle, setGiftWrapStyle] = useState<GiftWrapStyle>("none");
  const [giftDetails, setGiftDetails] = useState<GiftWrapPayload>(INITIAL_GIFT_DETAILS);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [confirmation, setConfirmation] = useState<OrderConfirmationWithGiftDto | null>(null);

  // Keep a stable Idempotency-Key per checkout payload so retries/double-clicks never duplicate orders.
  const idempotencyKeyRef = useRef<{ signature: string; key: string } | null>(null);

  // Keep the selected zone valid when the hub configuration refreshes.
  useEffect(() => {
    if (activeZones.length === 0) {
      setSelectedZoneId("");
      return;
    }
    if (!activeZones.some((z) => z.id === selectedZoneId)) {
      setSelectedZoneId(activeZones[0]!.id);
    }
  }, [activeZones, selectedZoneId]);

  const selectedZone =
    findActiveHubZone(tenant, selectedZoneId) ?? activeZones[0] ?? null;

  useEffect(() => {
    setPromoZoneId(selectedZone?.id ?? null);
  }, [selectedZone?.id, setPromoZoneId]);

  const deliveryFee = selectedZone?.deliveryFee ?? 0;
  const selectedGiftWrap =
    GIFT_WRAP_OPTIONS.find((opt) => opt.id === giftWrapStyle) ?? GIFT_WRAP_OPTIONS[0]!;
  const giftWrapFee = selectedGiftWrap.fee;
  const discountAmount = appliedCoupon?.discountAmount ?? 0;
  const grandTotal = Math.max(0, subtotal + deliveryFee + giftWrapFee - discountAmount);

  if (confirmation) {
    const gift = confirmation.giftWrap;
    const confirmationHub = confirmation.hubName ?? hub.name;
    return (
      <section className="mx-auto max-w-xl px-4 py-20 text-center" data-testid="order-success">
        <CheckCircle2 className="mx-auto h-11 w-11 text-navy" strokeWidth={1.5} aria-hidden="true" />
        <p className="kicker-editorial tabular mt-4 text-gold-text" data-testid="order-number">
          Order {confirmation.orderNumber}
        </p>
        <h1 className="mt-2 font-sans text-4xl font-semibold text-navy">Order confirmed</h1>
        <p className="mt-3 text-sm leading-relaxed text-secondary">
          Thank you — {confirmationHub} will dispatch your order and message you before delivery.
        </p>

        <div
          data-testid="confirm-hub-zone"
          className="mt-3 flex flex-wrap items-center justify-center gap-1.5 text-xs font-semibold text-navy"
        >
          <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 py-1">
            <MapPin className="h-3.5 w-3.5 text-gold-text" strokeWidth={1.8} aria-hidden="true" />
            {confirmationHub}
          </span>
          {confirmation.deliveryZoneName && (
            <span
              data-testid="confirm-zone"
              className="inline-flex items-center gap-1.5 rounded-full border border-line bg-cream px-3.5 py-1"
            >
              {confirmation.deliveryZoneName}
              {confirmation.estimatedWindow ? ` · ${confirmation.estimatedWindow}` : ""}
            </span>
          )}
        </div>

        <dl className="tabular mx-auto mt-8 max-w-sm space-y-2.5 border border-line bg-cream p-6 text-left text-sm">
          <div className="flex justify-between">
            <dt className="text-secondary">Subtotal</dt>
            <dd className="font-medium text-ink" data-testid="confirm-subtotal">
              {formatMoney(confirmation.subtotal, tenant.currencySymbol)}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-secondary">Delivery</dt>
            <dd className="font-medium text-ink" data-testid="confirm-delivery">
              {formatMoney(confirmation.deliveryFee, tenant.currencySymbol)}
            </dd>
          </div>
          {gift && (
            <div className="flex justify-between">
              <dt className="text-secondary">Gift wrap ({gift.label})</dt>
              <dd className="font-medium text-ink" data-testid="confirm-gift-fee">
                {formatMoney(confirmation.giftWrapFee, tenant.currencySymbol)}
              </dd>
            </div>
          )}
          {confirmation.promoCode && (confirmation.discountAmount ?? 0) > 0 && (
            <div className="flex justify-between text-emerald-700" data-testid="confirm-discount-row">
              <dt>Promo ({confirmation.promoCode})</dt>
              <dd className="font-semibold" data-testid="confirm-discount">
                −{formatMoney(confirmation.discountAmount ?? 0, tenant.currencySymbol)}
              </dd>
            </div>
          )}
          <div className="flex justify-between border-t border-line pt-2.5 text-base font-semibold text-navy">
            <dt>Total</dt>
            <dd data-testid="confirm-total">
              {formatMoney(confirmation.total, tenant.currencySymbol)}
            </dd>
          </div>
        </dl>

        {gift && (
          <div
            className="mx-auto mt-6 max-w-sm rounded-xl border border-line-strong bg-surface p-5 text-center"
            data-testid="confirm-gift-card"
          >
            <div className="rounded-lg border border-gold/55 px-4 py-5">
              <p className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-gold-text">
                <Gift className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                {gift.label}
              </p>
              {gift.recipientName && (
                <p className="mt-3 font-sans text-base italic text-navy">
                  To {gift.recipientName},
                </p>
              )}
              {gift.message && (
                <p className="mt-2 whitespace-pre-line font-sans text-base italic leading-relaxed text-ink">
                  &ldquo;{gift.message}&rdquo;
                </p>
              )}
              {gift.senderName && (
                <p className="mt-2.5 font-sans text-sm text-secondary">— {gift.senderName}</p>
              )}
              {gift.hidePrices && (
                <p className="mt-3 text-[11px] text-muted">Prices omitted from packing slip</p>
              )}
            </div>
          </div>
        )}

        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Button
            type="button"
            variant="secondary"
            size="lg"
            data-testid="confirm-track-order-btn"
            onClick={() => openTracker(confirmation.orderNumber)}
          >
            <Truck className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
            Track this order
          </Button>
          <Button asChild variant="primary" size="lg">
            <Link to="/">Continue browsing</Link>
          </Button>
        </div>
      </section>
    );
  }

  if (isHydrating && items.length === 0) {
    return (
      <section
        className="mx-auto max-w-xl px-4 py-20 text-center"
        role="status"
        aria-live="polite"
        data-testid="checkout-loading"
      >
        <div className="mx-auto h-10 w-10 animate-pulse rounded-full bg-cream" aria-hidden="true" />
        <h1 className="mt-4 font-sans text-3xl font-semibold text-navy">Loading your bag…</h1>
        <p className="mt-2 text-sm text-secondary">Syncing your saved items before checkout.</p>
      </section>
    );
  }

  if (items.length === 0) {
    return (
      <section className="mx-auto max-w-xl px-4 py-20 text-center">
        <h1 className="font-sans text-3xl font-semibold text-navy">Your bag is empty</h1>
        <p className="mt-2 text-sm text-secondary">Add items to your bag before checking out.</p>
        <Button asChild variant="primary" size="lg" className="mt-6">
          <Link to="/shop">Explore the collection</Link>
        </Button>
      </section>
    );
  }

  const handleSubmit = async (e?: FormEvent) => {
    e?.preventDefault();
    setFieldErrors({});

    const parsed = checkoutSchema.safeParse({
      customerName,
      customerPhone,
      customerEmail,
      address,
      area,
    });

    const nextErrors: Record<string, string> = {};
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "");
        if (key && !nextErrors[key]) nextErrors[key] = issue.message;
      }
    }

    if (!hub.active) {
      nextErrors.zoneId = `${hub.name} is not accepting orders right now.`;
    } else if (!selectedZone) {
      nextErrors.zoneId = `Select an active ${hub.city} special delivery zone.`;
    }

    if (giftWrapStyle !== "none") {
      if (giftDetails.recipientName.trim().length > 80) {
        nextErrors.giftRecipient = "Recipient name must be 80 characters or fewer.";
      }
      if (giftDetails.senderName.trim().length > 80) {
        nextErrors.giftSender = "Sender name must be 80 characters or fewer.";
      }
      if (giftDetails.message.trim().length > 280) {
        nextErrors.giftMessage = "Personalized message must be 280 characters or fewer.";
      }
    }

    if (!parsed.success || Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      showToast("Please complete the highlighted checkout details.");
      return;
    }

    const orderPayload = {
      ...parsed.data,
      district: primaryCity,
      customerEmail: parsed.data.customerEmail || null,
      deliveryNote: deliveryNote.trim().slice(0, 500) || null,
      deliveryZone: "inside_metro" as const,
      zoneId: selectedZone?.id ?? null,
      paymentMethod,
      items: items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
      giftWrapStyle,
      giftWrap:
        giftWrapStyle === "none"
          ? null
          : {
              recipientName: giftDetails.recipientName.trim(),
              senderName: giftDetails.senderName.trim(),
              message: giftDetails.message.trim(),
              hidePrices: giftDetails.hidePrices,
            },
      promoCode: promoCode ?? null,
    };

    const signature = JSON.stringify(orderPayload);
    if (!idempotencyKeyRef.current || idempotencyKeyRef.current.signature !== signature) {
      idempotencyKeyRef.current = {
        signature,
        key: generateIdempotencyKey(),
      };
    }

    setSubmitting(true);
    try {
      const order = await submitOrderWithGift(
        tenantId,
        cartId,
        orderPayload,
        getAccessToken(),
        idempotencyKeyRef.current.key
      );
      idempotencyKeyRef.current = null;
      if (user) {
        void queryClient.invalidateQueries({ queryKey: ["loyalty", tenantId, user.userId] });
        void queryClient.invalidateQueries({ queryKey: ["my-orders", tenantId, user.userId] });
      }
      recordRecentOrder(order.orderNumber);
      clearCart();
      setConfirmation(order);
    } catch (err) {
      if (err instanceof ApiProblemError) {
        setFieldErrors(err.fieldErrors);
        showToast(err.message);
      } else {
        showToast("Could not place order right now. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="mx-auto max-w-[1220px] px-4 py-8 sm:px-6 sm:py-12">
      <p className="kicker-editorial text-gold-text">Checkout</p>
      <h1 className="mt-2 font-serif text-[clamp(2rem,4vw,2.75rem)] font-medium leading-[1.1] tracking-[-0.02em] text-ink">
        Delivery, gifting, and payment
      </h1>
      <p className="mt-1.5 text-sm text-secondary sm:text-[15px]">
        Same-day dispatch from {hub.name} across {activeZones.length} {hub.city} special{" "}
        {activeZones.length === 1 ? "zone" : "zones"}.
      </p>

      {/* Not a <form>: PromoCodePanel renders its own form and HTML forbids nested forms. */}
      <div className="mt-8 grid gap-8 lg:grid-cols-[1.22fr_0.78fr]">
        <div className="space-y-6">
          <fieldset className="rounded-2xl border border-line bg-surface p-5 shadow-[0_8px_28px_rgba(14,24,40,0.04)] sm:p-7">
            <legend className="sr-only">1. Contact details</legend>
            <div className="flex items-center gap-3 border-b border-line pb-4">
              <span className="tabular inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-navy font-sans text-xs font-bold text-[#fdfbf7]">
                1
              </span>
              <h2 className="font-serif text-[22px] font-medium leading-tight text-ink">
                Contact details
              </h2>
            </div>
            <div className="mt-5 space-y-4">
              <div>
                <label htmlFor="checkout-name" className="mb-1.5 block text-[13px] font-semibold text-ink">
                  Full name
                </label>
                <Input
                  id="checkout-name"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  autoComplete="name"
                  maxLength={120}
                  aria-invalid={Boolean(fieldErrors.customerName)}
                  aria-describedby="err-name"
                  className="h-10.5 rounded-lg border-line-strong bg-paper/45 focus-visible:bg-surface"
                />
                <p id="err-name" className="mt-1 min-h-4 text-xs text-danger">
                  {fieldErrors.customerName ?? ""}
                </p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="checkout-phone" className="mb-1.5 block text-[13px] font-semibold text-ink">
                    Mobile number
                  </label>
                  <Input
                    id="checkout-phone"
                    type="tel"
                    inputMode="tel"
                    placeholder="017XXXXXXXX"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    autoComplete="tel"
                    maxLength={32}
                    aria-invalid={Boolean(fieldErrors.customerPhone)}
                    aria-describedby="err-phone"
                    className="h-10.5 rounded-lg border-line-strong bg-paper/45 focus-visible:bg-surface"
                  />
                  <p id="err-phone" className="mt-1 min-h-4 text-xs text-danger">
                    {fieldErrors.customerPhone ?? ""}
                  </p>
                </div>
                <div>
                  <label htmlFor="checkout-email" className="mb-1.5 block text-[13px] font-semibold text-ink">
                    Email address <span className="font-normal text-muted">(optional)</span>
                  </label>
                  <Input
                    id="checkout-email"
                    type="email"
                    inputMode="email"
                    placeholder="you@example.com"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    autoComplete="email"
                    maxLength={256}
                    aria-invalid={Boolean(fieldErrors.customerEmail)}
                    aria-describedby="err-email"
                    className="h-10.5 rounded-lg border-line-strong bg-paper/45 focus-visible:bg-surface"
                  />
                  <p id="err-email" className="mt-1 min-h-4 text-xs text-danger">
                    {fieldErrors.customerEmail ?? ""}
                  </p>
                </div>
              </div>
            </div>
          </fieldset>

          <fieldset className="rounded-2xl border border-line bg-surface p-5 shadow-[0_8px_28px_rgba(14,24,40,0.04)] sm:p-7">
            <legend className="sr-only">
              2. {tenant.regionLabel} special delivery zone
            </legend>
            <div className="flex items-center gap-3 border-b border-line pb-4">
              <span className="tabular inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-navy font-sans text-xs font-bold text-[#fdfbf7]">
                2
              </span>
              <h2 className="font-serif text-[22px] font-medium leading-tight text-ink">
                {tenant.regionLabel} special delivery zone
              </h2>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-secondary">
              {hub.name} dispatches across {hub.regionLabel}. Choose your special zone for same-day
              handling, its cutoff, and accurate zone pricing.
            </p>
            <div
              data-testid="checkout-hub-summary"
              className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-line bg-cream/60 px-3.5 py-2.5 text-xs text-secondary"
            >
              <span className="inline-flex items-center gap-1.5 font-semibold text-navy">
                <MapPin className="h-3.5 w-3.5 text-gold-text" strokeWidth={1.8} aria-hidden="true" />
                {hub.name}
              </span>
              <span>{hub.address}</span>
              <span className="tabular">
                Open {hub.operatingHours} · Same-day cutoff {hub.sameDayCutoff}
              </span>
            </div>
            {!hubAcceptingOrders && (
              <p className="mt-3 rounded-lg border border-danger/30 bg-danger-bg px-3.5 py-2 text-xs text-danger">
                {hub.name} has no active special zones right now. Please check back shortly.
              </p>
            )}
            <div className="mt-4 grid gap-3 sm:grid-cols-2" data-testid="special-zones-list">
              {activeZones.map((zone) => {
                const isSelected = selectedZone?.id === zone.id;
                return (
                  <label
                    key={zone.id}
                    data-testid={`zone-option-${zone.id}`}
                    className={cn(
                      "tabular flex cursor-pointer flex-col justify-between gap-2 rounded-xl border p-3.5 text-sm transition-all",
                      isSelected
                        ? "border-navy bg-cream shadow-[0_4px_14px_rgba(14,24,40,0.06)]"
                        : "border-line-strong bg-paper/35 hover:border-navy/50 hover:bg-cream/40"
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5">
                        <input
                          type="radio"
                          name="specialZone"
                          value={zone.id}
                          checked={isSelected}
                          onChange={() => {
                            setSelectedZoneId(zone.id);
                            if (!area.trim() && zone.areas[0]) {
                              setArea(zone.areas[0]);
                            }
                          }}
                          className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--zg-accent)]"
                        />
                        <span className="font-semibold leading-snug text-navy">{zone.name}</span>
                      </div>
                      <span className="shrink-0 font-semibold text-navy">
                        {formatMoney(zone.deliveryFee, tenant.currencySymbol)}
                      </span>
                    </div>
                    <p className="pl-6.5 text-xs text-secondary">{zone.areas.join(", ")}</p>
                    <div className="flex flex-wrap items-center justify-between gap-2 pl-6.5 text-[11px] text-muted">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3 shrink-0" strokeWidth={1.7} aria-hidden="true" />
                        {formatZoneEta(zone)}
                      </span>
                      <span>Same-day cutoff {zone.sameDayCutoff}</span>
                    </div>
                  </label>
                );
              })}
            </div>
            {fieldErrors.zoneId && (
              <p className="mt-2 text-xs text-danger">{fieldErrors.zoneId}</p>
            )}
          </fieldset>

          <fieldset className="rounded-2xl border border-line bg-surface p-5 shadow-[0_8px_28px_rgba(14,24,40,0.04)] sm:p-7">
            <legend className="sr-only">3. Delivery address</legend>
            <div className="flex items-center gap-3 border-b border-line pb-4">
              <span className="tabular inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-navy font-sans text-xs font-bold text-[#fdfbf7]">
                3
              </span>
              <h2 className="font-serif text-[22px] font-medium leading-tight text-ink">
                Delivery address
              </h2>
            </div>
            <div className="mt-5 space-y-4">
              <div>
                <label htmlFor="checkout-address" className="mb-1.5 block text-[13px] font-semibold text-ink">
                  Street address
                </label>
                <Input
                  id="checkout-address"
                  placeholder="House, road, apartment"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  autoComplete="street-address"
                  maxLength={240}
                  aria-invalid={Boolean(fieldErrors.address)}
                  aria-describedby="err-address"
                  className="h-10.5 rounded-lg border-line-strong bg-paper/45 focus-visible:bg-surface"
                />
                <p id="err-address" className="mt-1 min-h-4 text-xs text-danger">
                  {fieldErrors.address ?? ""}
                </p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="checkout-area" className="mb-1.5 block text-[13px] font-semibold text-ink">
                    Area or Thana
                  </label>
                  <Input
                    id="checkout-area"
                    placeholder={selectedZone?.areas[0] ?? "Gulshan / Dhanmondi / Uttara"}
                    value={area}
                    onChange={(e) => setArea(e.target.value)}
                    autoComplete="address-level3"
                    maxLength={120}
                    aria-invalid={Boolean(fieldErrors.area)}
                    aria-describedby="err-area"
                    className="h-10.5 rounded-lg border-line-strong bg-paper/45 focus-visible:bg-surface"
                  />
                  {selectedZone && selectedZone.areas.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {selectedZone.areas.map((chip) => (
                        <button
                          key={chip}
                          type="button"
                          onClick={() => setArea(chip)}
                          className={cn(
                            "rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors",
                            area.trim().toLowerCase() === chip.toLowerCase()
                              ? "border-navy bg-navy text-surface"
                              : "border-line-strong bg-cream/60 text-secondary hover:border-navy hover:text-navy"
                          )}
                        >
                          {chip}
                        </button>
                      ))}
                    </div>
                  )}
                  <p id="err-area" className="mt-1 min-h-4 text-xs text-danger">
                    {fieldErrors.area ?? ""}
                  </p>
                </div>
                <div>
                  <label htmlFor="checkout-district" className="mb-1.5 block text-[13px] font-semibold text-ink">
                    Hub city
                  </label>
                  <Input
                    id="checkout-district"
                    value={primaryCity}
                    readOnly
                    aria-readonly="true"
                    autoComplete="address-level1"
                    aria-describedby="checkout-hub-hint"
                    className="h-10.5 cursor-default rounded-lg border-line-strong bg-cream/60 text-ink focus-visible:bg-cream/60"
                  />
                  <p id="checkout-hub-hint" className="mt-1.5 text-xs text-muted">
                    Fulfilled by {hub.name} across active {hub.regionLabel} special zones.
                  </p>
                </div>
              </div>
              <div>
                <label htmlFor="checkout-note" className="mb-1.5 block text-[13px] font-semibold text-ink">
                  Delivery instructions <span className="font-normal text-muted">(optional)</span>
                </label>
                <textarea
                  id="checkout-note"
                  rows={3}
                  value={deliveryNote}
                  onChange={(e) => setDeliveryNote(e.target.value)}
                  maxLength={500}
                  placeholder="Gate code or preferred window"
                  className="w-full rounded-lg border border-line-strong bg-paper/45 p-3 text-sm text-ink placeholder:text-muted focus-visible:bg-surface focus-visible:outline-2 focus-visible:outline-navy"
                />
              </div>
            </div>
          </fieldset>

          <GiftWrapSection
            style={giftWrapStyle}
            onStyleChange={setGiftWrapStyle}
            details={giftDetails}
            onDetailsChange={setGiftDetails}
            currencySymbol={tenant.currencySymbol}
            fieldErrors={fieldErrors}
          />

          <fieldset className="rounded-2xl border border-line bg-surface p-5 shadow-[0_8px_28px_rgba(14,24,40,0.04)] sm:p-7">
            <legend className="sr-only">5. Payment method</legend>
            <div className="flex items-center gap-3 border-b border-line pb-4">
              <span className="tabular inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-navy font-sans text-xs font-bold text-[#fdfbf7]">
                5
              </span>
              <h2 className="font-serif text-[22px] font-medium leading-tight text-ink">
                Payment method
              </h2>
            </div>
            <div className="mt-5 space-y-2.5">
              <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-navy bg-cream p-3.5 text-sm font-medium text-ink">
                <input
                  type="radio"
                  name="paymentMethod"
                  checked={paymentMethod === "cash_on_delivery"}
                  onChange={() => undefined}
                  className="h-4 w-4 accent-[var(--zg-accent)]"
                />
                <span>Cash on Delivery</span>
              </label>
              <label className="flex min-h-11 cursor-not-allowed items-center gap-3 rounded-xl border border-line bg-paper/40 p-3.5 text-sm text-muted opacity-70">
                <input
                  type="radio"
                  name="paymentMethod"
                  disabled
                  checked={false}
                  onChange={() => undefined}
                  aria-describedby="payment-coming-soon"
                  className="h-4 w-4"
                />
                <span>bKash (coming soon)</span>
              </label>
              <label className="flex min-h-11 cursor-not-allowed items-center gap-3 rounded-xl border border-line bg-paper/40 p-3.5 text-sm text-muted opacity-70">
                <input
                  type="radio"
                  name="paymentMethod"
                  disabled
                  checked={false}
                  onChange={() => undefined}
                  aria-describedby="payment-coming-soon"
                  className="h-4 w-4"
                />
                <span>Card or Online Payment (coming soon)</span>
              </label>
              <p id="payment-coming-soon" className="text-xs text-muted">
                Online payment gateways are not live yet. Please pay cash when your order arrives.
              </p>
            </div>
          </fieldset>
        </div>

        <aside className="h-max rounded-2xl border border-line bg-cream p-5 shadow-[0_10px_30px_rgba(14,24,40,0.05)] sm:p-7 lg:sticky lg:top-24">
          <h2 className="font-serif text-2xl font-medium text-ink">Order summary</h2>
          {selectedZone && (
            <div className="mt-3 rounded-lg border border-line bg-surface px-3 py-2 text-xs text-secondary">
              <p className="font-semibold text-navy">{selectedZone.name}</p>
              <p className="mt-0.5 tabular text-[11px] text-muted">
                Estimated arrival: {formatZoneEta(selectedZone)} · Cutoff {selectedZone.sameDayCutoff}
              </p>
            </div>
          )}
          <ul className="mt-4 divide-y divide-line">
            {items.map(({ product, quantity }) => (
              <li key={product.id} className="flex items-center gap-3 py-3 text-xs">
                <img
                  src={resolveProductImageUrl(product)}
                  alt={product.name}
                  width={56}
                  height={56}
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className="h-14 w-14 shrink-0 border border-line object-cover"
                />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-navy">{product.name}</p>
                  <p className="tabular text-muted">
                    {quantity} × {formatMoney(product.price, tenant.currencySymbol)}
                  </p>
                </div>
                <strong className="tabular font-semibold text-navy">
                  {formatMoney(product.price * quantity, tenant.currencySymbol)}
                </strong>
              </li>
            ))}
          </ul>

          <PromoCodePanel
            zoneId={selectedZone?.id ?? null}
            className="mt-4 border-t border-line pt-4"
          />

          <div className="tabular mt-4 space-y-2.5 border-t border-line pt-4 text-sm">
            <div className="flex justify-between">
              <span className="text-secondary">Subtotal</span>
              <strong className="font-medium text-ink" data-testid="summary-subtotal">
                {formatMoney(subtotal, tenant.currencySymbol)}
              </strong>
            </div>
            <div className="flex justify-between">
              <span className="text-secondary">Delivery</span>
              <strong className="font-medium text-ink" data-testid="summary-delivery">
                {appliedCoupon?.deliveryWaived ? (
                  <span className="font-semibold text-emerald-700">Free</span>
                ) : (
                  formatMoney(deliveryFee, tenant.currencySymbol)
                )}
              </strong>
            </div>
            {giftWrapStyle !== "none" && (
              <div className="flex justify-between gap-2" data-testid="summary-gift-row">
                <span className="inline-flex items-center gap-1.5 text-secondary">
                  <Gift className="h-3.5 w-3.5 text-gold-text" strokeWidth={1.6} aria-hidden="true" />
                  {selectedGiftWrap.label}
                </span>
                <strong className="font-medium text-ink" data-testid="summary-gift-fee">
                  {formatMoney(giftWrapFee, tenant.currencySymbol)}
                </strong>
              </div>
            )}
            {appliedCoupon && discountAmount > 0 && !appliedCoupon.deliveryWaived && (
              <div
                className="flex justify-between gap-2 text-emerald-700"
                data-testid="summary-discount-row"
              >
                <span className="font-medium">Discount ({appliedCoupon.code})</span>
                <strong className="font-semibold" data-testid="summary-discount">
                  −{formatMoney(discountAmount, tenant.currencySymbol)}
                </strong>
              </div>
            )}
            <div className="flex justify-between border-t border-line pt-3 text-base font-semibold text-navy">
              <span>Total</span>
              <span data-testid="summary-total">
                {formatMoney(grandTotal, tenant.currencySymbol)}
              </span>
            </div>
          </div>

          <Button
            type="button"
            variant="primary"
            size="lg"
            className="mt-6 w-full"
            disabled={submitting || !hubAcceptingOrders}
            onClick={() => void handleSubmit()}
            data-testid="place-order-btn"
          >
            {submitting ? "Placing order…" : "Place order"}
          </Button>
        </aside>
      </div>
    </section>
  );
}
