import { useEffect, useState, type FormEvent } from "react";
import { Bell, CheckCircle2, Mail, MessageSquare, Minus, Plus } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Product } from "@/lib/api/catalogMeta";
import { ApiProblemError } from "@/lib/api/problemDetails";
import {
  subscribeRestockAlert,
  type RestockAlertChannel,
  type RestockAlertConfirmationDto,
} from "@/lib/api/restockAlerts";
import { getProductSku } from "@/lib/barcode";
import { resolveProductImageUrl } from "@/lib/mediaAssets";
import { cn, formatMoney } from "@/lib/utils";
import { useTenant } from "@/features/tenant/TenantContext";
import { useAuth } from "@/features/auth/AuthContext";
import { useCart } from "@/features/checkout/CartContext";

interface RestockNotifyModalProps {
  product: Product;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubscribed?: (confirmation: RestockAlertConfirmationDto) => void;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function RestockNotifyModal({
  product,
  open,
  onOpenChange,
  onSubscribed,
}: RestockNotifyModalProps) {
  const { tenantId, tenant } = useTenant();
  const { user, getAccessToken } = useAuth();
  const { showToast } = useCart();

  const [channel, setChannel] = useState<RestockAlertChannel>("email");
  const [email, setEmail] = useState(user?.email ?? "");
  const [phone, setPhone] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [confirmation, setConfirmation] = useState<RestockAlertConfirmationDto | null>(null);

  useEffect(() => {
    if (open) {
      setError("");
      setConfirmation(null);
      setQuantity(1);
      if (user?.email) {
        setEmail((prev) => prev || user.email);
      }
    }
  }, [open, product.id, user?.email]);

  const sku = getProductSku(tenantId, product.id);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");

    if (channel === "email") {
      const cleaned = email.trim();
      if (!cleaned || !EMAIL_PATTERN.test(cleaned)) {
        setError("Enter a valid email address so we can notify you.");
        return;
      }
    } else {
      const digits = phone.replace(/\D/g, "");
      if (digits.length < 10 || digits.length > 15) {
        setError("Enter a valid 10+ digit mobile number for SMS alerts.");
        return;
      }
    }

    setSubmitting(true);
    try {
      const result = await subscribeRestockAlert(
        tenantId,
        product.id,
        {
          channel,
          email: channel === "email" ? email.trim() : undefined,
          phone: channel === "sms" ? phone.trim() : undefined,
          quantity,
        },
        getAccessToken()
      );
      setConfirmation(result);
      onSubscribed?.(result);
      showToast(`Restock alert set for ${product.name}`);
    } catch (err) {
      if (err instanceof ApiProblemError) {
        const firstField = Object.values(err.fieldErrors)[0];
        setError(firstField ?? err.message);
      } else {
        setError("Could not save your back-in-stock alert right now. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        side="center"
        data-testid="restock-notify-modal"
        className="w-[calc(100%-1.5rem)] max-w-md rounded-2xl border border-line bg-paper p-0 shadow-[0_28px_80px_rgba(14,24,40,0.28)]"
      >
        <div className="border-b border-line bg-cream/75 px-5 py-4 pr-14 sm:px-6 sm:py-5">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line-strong bg-surface text-navy">
              <Bell className="h-[18px] w-[18px]" strokeWidth={1.8} aria-hidden="true" />
            </span>
            <div>
              <DialogTitle className="font-sans text-[18px] font-bold leading-tight tracking-[-0.02em] text-navy-deep">
                Notify me when back in stock
              </DialogTitle>
              <DialogDescription className="mt-0.5 font-sans text-[12px] text-secondary">
                Receive a one-time priority alert the moment this item returns.
              </DialogDescription>
            </div>
          </div>
        </div>

        <div className="p-5 sm:p-6">
          {/* Product summary card */}
          <div className="flex items-center gap-3.5 rounded-xl border border-line bg-surface p-3">
            <img
              src={resolveProductImageUrl(product)}
              alt={product.name}
              width={64}
              height={64}
              referrerPolicy="no-referrer"
              className="h-16 w-16 shrink-0 rounded-lg border border-line object-cover"
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full border border-danger/30 bg-danger-bg px-2 py-0.5 font-sans text-[10px] font-bold uppercase tracking-[0.08em] text-danger">
                  Out of stock
                </span>
                <span className="tabular font-sans text-[11px] font-semibold tracking-[0.04em] text-muted">
                  {sku}
                </span>
              </div>
              <p className="mt-1 truncate font-sans text-sm font-semibold text-navy-deep">
                {product.name}
              </p>
              <p className="tabular font-sans text-xs font-semibold text-secondary">
                {formatMoney(product.price, tenant.currencySymbol)}
              </p>
            </div>
          </div>

          {confirmation ? (
            <div
              data-testid="restock-notify-success"
              className="mt-5 rounded-xl border border-emerald-700/25 bg-emerald-50 p-5 text-center"
            >
              <CheckCircle2
                className="mx-auto h-9 w-9 text-emerald-700"
                strokeWidth={1.7}
                aria-hidden="true"
              />
              <h3 className="mt-3 font-sans text-base font-bold text-navy-deep">
                You&apos;re on the priority restock list
              </h3>
              <p className="mt-1.5 font-sans text-xs leading-relaxed text-secondary">
                {confirmation.message}
              </p>
              <p className="tabular mt-2.5 font-sans text-[11px] font-semibold text-muted">
                {confirmation.estimatedRestockWindow} · Qty {confirmation.quantity}
              </p>
              <Button
                type="button"
                variant="primary"
                className="mt-5 w-full"
                data-testid="restock-notify-done-btn"
                onClick={() => onOpenChange(false)}
              >
                Done
              </Button>
            </div>
          ) : (
            <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4" noValidate>
              {/* Notification channel */}
              <fieldset>
                <legend className="mb-2 block font-sans text-[11px] font-bold uppercase tracking-[0.12em] text-muted">
                  Notify via
                </legend>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setChannel("email");
                      setError("");
                    }}
                    aria-pressed={channel === "email"}
                    data-testid="restock-channel-email"
                    className={cn(
                      "flex min-h-10 items-center justify-center gap-2 rounded-xl border px-3 font-sans text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-navy",
                      channel === "email"
                        ? "border-navy bg-cream text-navy-deep"
                        : "border-line-strong bg-surface text-secondary hover:bg-cream"
                    )}
                  >
                    <Mail className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                    Email
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setChannel("sms");
                      setError("");
                    }}
                    aria-pressed={channel === "sms"}
                    data-testid="restock-channel-sms"
                    className={cn(
                      "flex min-h-10 items-center justify-center gap-2 rounded-xl border px-3 font-sans text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-navy",
                      channel === "sms"
                        ? "border-navy bg-cream text-navy-deep"
                        : "border-line-strong bg-surface text-secondary hover:bg-cream"
                    )}
                  >
                    <MessageSquare className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                    SMS text
                  </button>
                </div>
              </fieldset>

              {channel === "email" ? (
                <div>
                  <label
                    htmlFor="restock-email-input"
                    className="mb-1.5 block font-sans text-xs font-semibold text-navy-deep"
                  >
                    Email address
                  </label>
                  <Input
                    id="restock-email-input"
                    data-testid="restock-email-input"
                    type="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (error) setError("");
                    }}
                    placeholder="you@example.com"
                    autoComplete="email"
                    maxLength={256}
                    required
                  />
                </div>
              ) : (
                <div>
                  <label
                    htmlFor="restock-phone-input"
                    className="mb-1.5 block font-sans text-xs font-semibold text-navy-deep"
                  >
                    Mobile number
                  </label>
                  <Input
                    id="restock-phone-input"
                    data-testid="restock-phone-input"
                    type="tel"
                    inputMode="tel"
                    value={phone}
                    onChange={(e) => {
                      setPhone(e.target.value);
                      if (error) setError("");
                    }}
                    placeholder="017XXXXXXXX"
                    autoComplete="tel"
                    maxLength={32}
                    required
                  />
                </div>
              )}

              <div className="flex items-center justify-between gap-4 rounded-xl border border-line bg-cream/55 px-3.5 py-2.5">
                <span className="font-sans text-xs font-semibold text-navy-deep">
                  Preferred quantity
                </span>
                <div className="inline-flex items-center rounded-full border border-line-strong bg-surface">
                  <button
                    type="button"
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    disabled={quantity <= 1}
                    aria-label="Decrease preferred quantity"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-l-full text-secondary hover:text-navy disabled:opacity-40"
                  >
                    <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <span className="tabular min-w-7 text-center font-sans text-xs font-bold text-navy-deep">
                    {quantity}
                  </span>
                  <button
                    type="button"
                    onClick={() => setQuantity((q) => Math.min(5, q + 1))}
                    disabled={quantity >= 5}
                    aria-label="Increase preferred quantity"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-r-full text-secondary hover:text-navy disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {error && (
                <p
                  role="alert"
                  data-testid="restock-notify-error"
                  className="rounded-lg border border-danger/30 bg-danger-bg px-3 py-2 font-sans text-xs text-danger"
                >
                  {error}
                </p>
              )}

              <div className="flex items-center gap-2.5 pt-1">
                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  className="flex-1"
                  disabled={submitting}
                  data-testid="restock-notify-submit-btn"
                >
                  <Bell className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
                  {submitting ? "Saving alert…" : "Notify me"}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => onOpenChange(false)}
                >
                  Cancel
                </Button>
              </div>
            </form>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
