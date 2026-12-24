import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { z } from "zod";
import { CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { submitOrder, type OrderConfirmationDto } from "@/lib/api/client";
import { ApiProblemError } from "@/lib/api/problemDetails";
import { formatMoney } from "@/lib/utils";
import { useTenant } from "@/features/tenant/TenantContext";
import { useAuth } from "@/features/auth/AuthContext";
import { useCart } from "./CartContext";

const DISTRICTS = [
  "Dhaka",
  "Chattogram",
  "Gazipur",
  "Narayanganj",
  "Rajshahi",
  "Khulna",
  "Sylhet",
  "Barishal",
  "Rangpur",
  "Other",
];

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
    .refine((v) => v === "" || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v), "Enter a valid email address."),
  address: z.string().trim().min(4, "Street address is required.").max(240, "Address is too long."),
  area: z.string().trim().min(2, "Area or Thana is required.").max(120, "Area is too long."),
  district: z.string().min(1, "Select a delivery district."),
});

export function CheckoutPage() {
  const { items, subtotal, clearCart, showToast, cartId, isHydrating } = useCart();
  const { tenantId, tenant } = useTenant();
  const { user } = useAuth();

  const [customerName, setCustomerName] = useState(user?.fullName ?? "");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerEmail, setCustomerEmail] = useState(user?.email ?? "");
  const [address, setAddress] = useState("");
  const [area, setArea] = useState("");
  const [district, setDistrict] = useState("");
  const [deliveryNote, setDeliveryNote] = useState("");
  const [deliveryZone, setDeliveryZone] = useState<"inside_metro" | "outside_metro">("inside_metro");
  const [paymentMethod] = useState<"cash_on_delivery" | "bkash" | "card">("cash_on_delivery");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [confirmation, setConfirmation] = useState<OrderConfirmationDto | null>(null);

  const deliveryFee =
    deliveryZone === "outside_metro"
      ? tenant.deliveryFees.outsideMetro
      : tenant.deliveryFees.insideMetro;
  const grandTotal = subtotal + deliveryFee;

  if (confirmation) {
    return (
      <section className="mx-auto max-w-xl px-4 py-20 text-center" data-testid="order-success">
        <CheckCircle2 className="mx-auto h-11 w-11 text-navy" strokeWidth={1.5} aria-hidden="true" />
        <p className="tabular mt-4 text-xs font-medium text-gold-text" data-testid="order-number">
          Order {confirmation.orderNumber}
        </p>
        <h1 className="mt-2 font-serif text-4xl font-normal text-ink">Order confirmed</h1>
        <p className="mt-3 text-sm text-secondary">
          Thank you — our {tenant.name} dispatch team will message you prior to delivery.
        </p>

        <dl className="tabular mx-auto mt-8 max-w-sm space-y-2.5 rounded-xl border border-line bg-cream p-5 text-left text-sm">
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
          <div className="flex justify-between border-t border-line pt-2.5 text-base font-medium text-ink">
            <dt>Total</dt>
            <dd data-testid="confirm-total">{formatMoney(confirmation.total, tenant.currencySymbol)}</dd>
          </div>
        </dl>

        <Button asChild variant="primary" size="lg" className="mt-8">
          <Link to="/">Continue browsing</Link>
        </Button>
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
        <h1 className="mt-4 font-serif text-3xl font-normal text-ink">Loading your bag…</h1>
        <p className="mt-2 text-sm text-secondary">Syncing your saved items before checkout.</p>
      </section>
    );
  }

  if (items.length === 0) {
    return (
      <section className="mx-auto max-w-xl px-4 py-20 text-center">
        <h1 className="font-serif text-3xl font-normal text-ink">Your bag is empty</h1>
        <p className="mt-2 text-sm text-secondary">Add items to your bag before checking out.</p>
        <Button asChild variant="primary" className="mt-6">
          <Link to="/shop">Explore the collection</Link>
        </Button>
      </section>
    );
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFieldErrors({});

    const parsed = checkoutSchema.safeParse({
      customerName,
      customerPhone,
      customerEmail,
      address,
      area,
      district,
    });

    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "");
        if (key && !nextErrors[key]) nextErrors[key] = issue.message;
      }
      setFieldErrors(nextErrors);
      showToast("Please complete the highlighted delivery details.");
      return;
    }

    setSubmitting(true);
    try {
      const order = await submitOrder(tenantId, cartId, {
        ...parsed.data,
        customerEmail: parsed.data.customerEmail || null,
        deliveryNote: deliveryNote.trim().slice(0, 500) || null,
        deliveryZone,
        paymentMethod,
        items: items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
      });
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
    <section className="mx-auto max-w-[1200px] px-4 py-10 sm:px-6">
      <p className="text-xs font-medium text-gold-text">Checkout</p>
      <h1 className="mt-2 font-serif text-4xl font-normal text-ink">Delivery and payment</h1>
      <p className="mt-1 text-sm text-secondary">Dispatching via {tenant.name}.</p>

      <form onSubmit={handleSubmit} className="mt-8 grid gap-8 lg:grid-cols-[1.2fr_0.8fr]" noValidate>
        <div className="space-y-6">
          <fieldset className="rounded-xl border border-line bg-surface p-5 sm:p-6">
            <legend className="font-serif text-xl font-normal text-ink">1. Contact details</legend>
            <div className="mt-4 space-y-4">
              <div>
                <label htmlFor="checkout-name" className="mb-1.5 block text-xs font-medium text-ink">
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
                />
                <p id="err-name" className="mt-1 min-h-4 text-xs text-danger">
                  {fieldErrors.customerName ?? ""}
                </p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="checkout-phone" className="mb-1.5 block text-xs font-medium text-ink">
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
                  />
                  <p id="err-phone" className="mt-1 min-h-4 text-xs text-danger">
                    {fieldErrors.customerPhone ?? ""}
                  </p>
                </div>
                <div>
                  <label htmlFor="checkout-email" className="mb-1.5 block text-xs font-medium text-ink">
                    Email address (optional)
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
                  />
                  <p id="err-email" className="mt-1 min-h-4 text-xs text-danger">
                    {fieldErrors.customerEmail ?? ""}
                  </p>
                </div>
              </div>
            </div>
          </fieldset>

          <fieldset className="rounded-xl border border-line bg-surface p-5 sm:p-6">
            <legend className="font-serif text-xl font-normal text-ink">2. Delivery address</legend>
            <div className="mt-4 space-y-4">
              <div>
                <label htmlFor="checkout-address" className="mb-1.5 block text-xs font-medium text-ink">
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
                />
                <p id="err-address" className="mt-1 min-h-4 text-xs text-danger">
                  {fieldErrors.address ?? ""}
                </p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="checkout-area" className="mb-1.5 block text-xs font-medium text-ink">
                    Area or Thana
                  </label>
                  <Input
                    id="checkout-area"
                    value={area}
                    onChange={(e) => setArea(e.target.value)}
                    autoComplete="address-level3"
                    maxLength={120}
                    aria-invalid={Boolean(fieldErrors.area)}
                    aria-describedby="err-area"
                  />
                  <p id="err-area" className="mt-1 min-h-4 text-xs text-danger">
                    {fieldErrors.area ?? ""}
                  </p>
                </div>
                <div>
                  <label htmlFor="checkout-district" className="mb-1.5 block text-xs font-medium text-ink">
                    District
                  </label>
                  <select
                    id="checkout-district"
                    value={district}
                    onChange={(e) => setDistrict(e.target.value)}
                    autoComplete="address-level1"
                    aria-invalid={Boolean(fieldErrors.district)}
                    aria-describedby="err-district"
                    className="flex h-11 w-full rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink focus-visible:outline-2 focus-visible:outline-navy sm:h-10"
                  >
                    <option value="">Select district</option>
                    {DISTRICTS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                  <p id="err-district" className="mt-1 min-h-4 text-xs text-danger">
                    {fieldErrors.district ?? ""}
                  </p>
                </div>
              </div>
              <div>
                <label htmlFor="checkout-note" className="mb-1.5 block text-xs font-medium text-ink">
                  Delivery instructions (optional)
                </label>
                <textarea
                  id="checkout-note"
                  rows={3}
                  value={deliveryNote}
                  onChange={(e) => setDeliveryNote(e.target.value)}
                  maxLength={500}
                  placeholder="Gate code or preferred window"
                  className="w-full rounded-lg border border-line-strong bg-surface p-3 text-sm text-ink focus-visible:outline-2 focus-visible:outline-navy"
                />
              </div>
            </div>
          </fieldset>

          <fieldset className="rounded-xl border border-line bg-surface p-5 sm:p-6">
            <legend className="font-serif text-xl font-normal text-ink">3. Delivery speed</legend>
            <div className="mt-3 space-y-2.5">
              <label className="tabular flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-line-strong p-3.5 text-sm has-[:checked]:border-navy has-[:checked]:bg-cream">
                <input
                  type="radio"
                  name="deliveryZone"
                  checked={deliveryZone === "inside_metro"}
                  onChange={() => setDeliveryZone("inside_metro")}
                  className="h-4 w-4 accent-[var(--zg-accent)]"
                />
                <span>
                  Standard — Inside {tenant.regionLabel} ({formatMoney(tenant.deliveryFees.insideMetro, tenant.currencySymbol)})
                </span>
              </label>
              <label className="tabular flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-line-strong p-3.5 text-sm has-[:checked]:border-navy has-[:checked]:bg-cream">
                <input
                  type="radio"
                  name="deliveryZone"
                  checked={deliveryZone === "outside_metro"}
                  onChange={() => setDeliveryZone("outside_metro")}
                  className="h-4 w-4 accent-[var(--zg-accent)]"
                />
                <span>
                  Standard — Outside {tenant.regionLabel} ({formatMoney(tenant.deliveryFees.outsideMetro, tenant.currencySymbol)})
                </span>
              </label>
            </div>
          </fieldset>

          <fieldset className="rounded-xl border border-line bg-surface p-5 sm:p-6">
            <legend className="font-serif text-xl font-normal text-ink">4. Payment method</legend>
            <div className="mt-3 space-y-2.5">
              <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-navy bg-cream p-3.5 text-sm">
                <input
                  type="radio"
                  name="paymentMethod"
                  checked={paymentMethod === "cash_on_delivery"}
                  onChange={() => undefined}
                  className="h-4 w-4 accent-[var(--zg-accent)]"
                />
                <span>Cash on Delivery</span>
              </label>
              <label className="flex min-h-11 cursor-not-allowed items-center gap-3 rounded-lg border border-line p-3.5 text-sm text-muted opacity-70">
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
              <label className="flex min-h-11 cursor-not-allowed items-center gap-3 rounded-lg border border-line p-3.5 text-sm text-muted opacity-70">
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
                Online payment gateways are not live yet. Please pay cash when your parcel arrives.
              </p>
            </div>
          </fieldset>
        </div>

        <aside className="h-max rounded-xl border border-line bg-cream p-5 sm:p-6 lg:sticky lg:top-24">
          <h2 className="font-serif text-2xl font-normal text-ink">Order summary</h2>
          <ul className="mt-4 divide-y divide-line">
            {items.map(({ product, quantity }) => (
              <li key={product.id} className="flex items-center gap-3 py-3 text-xs">
                <img
                  src={product.imageUrl}
                  alt={product.name}
                  width={56}
                  height={56}
                  decoding="async"
                  className="h-14 w-14 shrink-0 rounded-lg border border-line object-cover"
                />
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-ink">{product.name}</p>
                  <p className="tabular text-muted">
                    {quantity} × {formatMoney(product.price, tenant.currencySymbol)}
                  </p>
                </div>
                <strong className="tabular font-medium text-ink">
                  {formatMoney(product.price * quantity, tenant.currencySymbol)}
                </strong>
              </li>
            ))}
          </ul>

          <div className="tabular mt-4 space-y-2.5 border-t border-line pt-4 text-sm">
            <div className="flex justify-between">
              <span className="text-secondary">Subtotal</span>
              <strong className="font-medium" data-testid="summary-subtotal">
                {formatMoney(subtotal, tenant.currencySymbol)}
              </strong>
            </div>
            <div className="flex justify-between">
              <span className="text-secondary">Delivery</span>
              <strong className="font-medium" data-testid="summary-delivery">
                {formatMoney(deliveryFee, tenant.currencySymbol)}
              </strong>
            </div>
            <div className="flex justify-between border-t border-line pt-3 text-base font-medium text-ink">
              <span>Total</span>
              <span data-testid="summary-total">{formatMoney(grandTotal, tenant.currencySymbol)}</span>
            </div>
          </div>

          <Button
            type="submit"
            variant="primary"
            size="lg"
            className="mt-5 w-full"
            disabled={submitting}
            data-testid="place-order-btn"
          >
            {submitting ? "Placing order" : "Place order"}
          </Button>
        </aside>
      </form>
    </section>
  );
}
