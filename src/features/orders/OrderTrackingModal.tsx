import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Gift,
  Home,
  MapPin,
  Package,
  Search,
  Truck,
} from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useTenant } from "@/features/tenant/TenantContext";
import { useAuth } from "@/features/auth/AuthContext";
import {
  ORDER_NUMBER_REGEX,
  fetchMyRecentOrders,
  fetchOrderTracking,
  type OrderTimelineStepDto,
} from "@/lib/api/tracking";
import { ApiProblemError } from "@/lib/api/problemDetails";
import { cn, formatMoney } from "@/lib/utils";
import { useOrderTracking } from "./OrderTrackingContext";

const SAMPLE_ORDERS_BY_TENANT: Record<string, string[]> = {
  "zipgrip-dhaka": ["ZG-482190", "ZG-481042"],
  "zipgrip-chattogram": ["ZG-582114"],
};

function getStageIcon(stepKey: string) {
  switch (stepKey) {
    case "confirmed":
      return CheckCircle2;
    case "packed":
      return Package;
    case "out_for_delivery":
      return Truck;
    case "delivered":
      return Home;
    default:
      return CheckCircle2;
  }
}

function formatTimestamp(iso: string | null): string {
  if (!iso) return "Pending";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Pending";
  try {
    return new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
}

function formatOrderDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  try {
    return new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(date);
  } catch {
    return "";
  }
}

/**
 * Interactive order tracking timeline modal for looking up any order by number
 * or inspecting recent purchases for the active delivery hub.
 */
export function OrderTrackingModal() {
  const { tenantId, tenant } = useTenant();
  const { user, getAccessToken } = useAuth();
  const {
    open,
    setOpen,
    selectedOrderNumber,
    setSelectedOrderNumber,
    recentOrderNumbers,
  } = useOrderTracking();

  const [inputValue, setInputValue] = useState("");
  const [inputError, setInputError] = useState("");
  const [expandedStepKey, setExpandedStepKey] = useState<string | null>(null);

  const accessToken = user ? getAccessToken() : null;

  const myOrdersQuery = useQuery({
    queryKey: ["my-orders", tenantId, user?.userId],
    queryFn: () => fetchMyRecentOrders(tenantId, accessToken ?? ""),
    enabled: open && Boolean(user && accessToken),
    staleTime: 20_000,
  });

  const combinedRecentOrders = useMemo(() => {
    const serverNumbers = (myOrdersQuery.data ?? []).map((o) => o.orderNumber);
    const seen = new Set<string>();
    const list: Array<{ orderNumber: string; status?: string; source: "account" | "recent" }> = [];

    for (const order of myOrdersQuery.data ?? []) {
      if (!seen.has(order.orderNumber)) {
        seen.add(order.orderNumber);
        list.push({ orderNumber: order.orderNumber, status: order.status, source: "account" });
      }
    }
    for (const orderNumber of recentOrderNumbers) {
      if (!seen.has(orderNumber) && !serverNumbers.includes(orderNumber)) {
        seen.add(orderNumber);
        list.push({ orderNumber, source: "recent" });
      }
    }
    return list;
  }, [myOrdersQuery.data, recentOrderNumbers]);

  const sampleOrders = SAMPLE_ORDERS_BY_TENANT[tenantId] ?? [];

  // Auto-select the user's first available recent order when opened without an explicit ID.
  useEffect(() => {
    if (!open) return;
    if (selectedOrderNumber) {
      setInputValue(selectedOrderNumber);
      return;
    }
    const firstRecent = combinedRecentOrders[0]?.orderNumber;
    if (firstRecent) {
      setSelectedOrderNumber(firstRecent);
      setInputValue(firstRecent);
    } else {
      setInputValue("");
    }
  }, [open, selectedOrderNumber, combinedRecentOrders, setSelectedOrderNumber]);

  const trackingQuery = useQuery({
    queryKey: ["order-tracking", tenantId, selectedOrderNumber],
    queryFn: () => fetchOrderTracking(tenantId, selectedOrderNumber),
    enabled: open && ORDER_NUMBER_REGEX.test(selectedOrderNumber),
    staleTime: 15_000,
  });

  const order = trackingQuery.data ?? null;

  // Default expanded step to the current active milestone whenever a new order loads.
  useEffect(() => {
    if (!order?.timeline?.length) {
      setExpandedStepKey(null);
      return;
    }
    const currentStep =
      order.timeline.find((s) => s.status === "current") ??
      order.timeline[Math.min(order.stageIndex, order.timeline.length - 1)] ??
      order.timeline[0];
    setExpandedStepKey(currentStep?.key ?? null);
  }, [order?.orderNumber, order?.stageIndex, order?.timeline]);

  const handleSelectOrder = (orderNumber: string) => {
    const normalized = orderNumber.trim().toUpperCase();
    setInputError("");
    setInputValue(normalized);
    setSelectedOrderNumber(normalized);
  };

  const handleLookupSubmit = (e: FormEvent) => {
    e.preventDefault();
    const normalized = inputValue.trim().toUpperCase();
    if (!normalized) {
      setInputError("Enter your order number to check live delivery status.");
      return;
    }
    if (!ORDER_NUMBER_REGEX.test(normalized)) {
      setInputError("Use the format ZG-123456 (or ZG-123456-001).");
      return;
    }
    setInputError("");
    setSelectedOrderNumber(normalized);
  };

  const handleTimelineKeyDown = (
    step: OrderTimelineStepDto,
    isExpanded: boolean
  ) => {
    setExpandedStepKey(isExpanded ? null : step.key);
  };

  const errorMessage =
    trackingQuery.error instanceof ApiProblemError
      ? trackingQuery.error.status === 404
        ? `No order matching ${selectedOrderNumber} was found under ${tenant.name}.`
        : trackingQuery.error.message
      : trackingQuery.error
        ? "Could not load tracking details right now. Please try again."
        : "";

  const progressPercent = order
    ? Math.min(100, Math.max(0, Math.round(((order.stageIndex + 1) / 4) * 100)))
    : 0;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        side="center"
        data-testid="order-tracking-modal"
        className="max-h-[90vh] w-[calc(100%-1.5rem)] max-w-2xl overflow-y-auto rounded-none border border-line bg-paper p-6 shadow-[0_28px_80px_rgba(19,33,54,0.24)] sm:p-8"
      >
        {/* Header */}
        <div className="border-b border-line pb-5 pr-8">
          <p className="kicker-editorial text-gold-text">Order Concierge</p>
          <DialogTitle className="mt-1.5 font-sans text-3xl font-semibold leading-tight text-navy">
            Track your delivery
          </DialogTitle>
          <DialogDescription className="mt-1 text-sm text-secondary">
            Live milestone updates for orders dispatched by {tenant.name}.
          </DialogDescription>
        </div>

        {/* Order Number Lookup */}
        <form onSubmit={handleLookupSubmit} className="mt-5" noValidate>
          <label
            htmlFor="track-order-input"
            className="mb-1.5 block text-xs font-semibold text-navy"
          >
            Order number
          </label>
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
                strokeWidth={1.6}
                aria-hidden="true"
              />
              <Input
                id="track-order-input"
                data-testid="track-order-input"
                value={inputValue}
                onChange={(e) => {
                  setInputValue(e.target.value);
                  if (inputError) setInputError("");
                }}
                placeholder="e.g. ZG-482190"
                autoComplete="off"
                spellCheck={false}
                maxLength={14}
                aria-invalid={Boolean(inputError)}
                aria-describedby={inputError ? "track-order-error" : undefined}
                className="tabular h-11 rounded-none border-line-strong bg-surface pl-9 uppercase tracking-[0.04em]"
              />
            </div>
            <Button
              type="submit"
              variant="primary"
              className="h-11 shrink-0 px-7"
              data-testid="track-order-submit"
            >
              Track
            </Button>
          </div>
          {inputError && (
            <p
              id="track-order-error"
              role="alert"
              className="mt-1.5 text-xs text-danger"
              data-testid="track-order-error"
            >
              {inputError}
            </p>
          )}
        </form>

        {/* Recent Purchases / Sample Selector */}
        {combinedRecentOrders.length > 0 ? (
          <div className="mt-5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
              Recent purchases
            </p>
            <div className="mt-2 flex flex-wrap gap-2" data-testid="recent-orders-list">
              {combinedRecentOrders.map((item) => {
                const isActive = item.orderNumber === selectedOrderNumber;
                return (
                  <button
                    key={item.orderNumber}
                    type="button"
                    onClick={() => handleSelectOrder(item.orderNumber)}
                    aria-pressed={isActive}
                    className={cn(
                      "tabular inline-flex min-h-9 items-center gap-2 border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy",
                      isActive
                        ? "border-navy bg-navy text-surface"
                        : "border-line-strong bg-surface text-navy hover:bg-cream"
                    )}
                  >
                    <span>{item.orderNumber}</span>
                    {item.status && (
                      <span
                        className={cn(
                          "font-normal",
                          isActive ? "text-surface/80" : "text-muted"
                        )}
                      >
                        · {item.status}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ) : sampleOrders.length > 0 ? (
          <div className="mt-5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
              Sample deliveries to preview
            </p>
            <div className="mt-2 flex flex-wrap gap-2" data-testid="sample-orders-list">
              {sampleOrders.map((sampleId) => {
                const isActive = sampleId === selectedOrderNumber;
                return (
                  <button
                    key={sampleId}
                    type="button"
                    onClick={() => handleSelectOrder(sampleId)}
                    aria-pressed={isActive}
                    className={cn(
                      "tabular inline-flex min-h-9 items-center gap-1.5 border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy",
                      isActive
                        ? "border-navy bg-navy text-surface"
                        : "border-line-strong bg-surface text-navy hover:bg-cream"
                    )}
                  >
                    <Truck className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                    {sampleId}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* Results Region */}
        <div className="mt-6">
          {trackingQuery.isFetching && !order && (
            <div
              className="space-y-4 border border-line bg-cream/60 p-5"
              role="status"
              aria-live="polite"
              data-testid="tracking-loading"
            >
              <div className="h-5 w-36 animate-pulse bg-line" />
              <div className="h-7 w-56 animate-pulse bg-line" />
              <div className="space-y-3 pt-2">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="flex items-center gap-3">
                    <div className="h-9 w-9 animate-pulse rounded-full bg-line" />
                    <div className="h-4 flex-1 animate-pulse bg-line" />
                  </div>
                ))}
              </div>
            </div>
          )}

          {!trackingQuery.isFetching && trackingQuery.isError && selectedOrderNumber && (
            <div
              role="alert"
              className="flex flex-col items-start gap-3 border border-line-strong bg-cream p-5 sm:flex-row sm:items-center sm:justify-between"
              data-testid="tracking-error"
            >
              <div className="flex items-start gap-3">
                <AlertCircle
                  className="mt-0.5 h-5 w-5 shrink-0 text-danger"
                  strokeWidth={1.6}
                  aria-hidden="true"
                />
                <div>
                  <p className="text-sm font-semibold text-navy">Order not found</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-secondary">{errorMessage}</p>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void trackingQuery.refetch()}
              >
                Retry
              </Button>
            </div>
          )}

          {!selectedOrderNumber && !trackingQuery.isFetching && (
            <div className="border border-dashed border-line-strong bg-cream/40 px-5 py-8 text-center">
              <Package
                className="mx-auto h-8 w-8 text-muted"
                strokeWidth={1.4}
                aria-hidden="true"
              />
              <p className="mt-3 font-sans font-semibold text-xl text-navy">Ready when you are</p>
              <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-secondary">
                Enter your ZipGrip order number above
                {sampleOrders.length > 0 ? ", or select a sample delivery to inspect the timeline." : "."}
              </p>
            </div>
          )}

          {order && (
            <div className="space-y-6" data-testid="tracking-details">
              {/* Status Summary Strip */}
              <div className="border border-line bg-cream p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="tabular text-[11px] font-semibold uppercase tracking-[0.14em] text-gold-text">
                      Order {order.orderNumber}
                      {formatOrderDate(order.createdAtUtc)
                        ? ` · Placed ${formatOrderDate(order.createdAtUtc)}`
                        : ""}
                    </p>
                    <h3
                      className="mt-1 font-sans text-2xl font-semibold text-navy sm:text-[26px]"
                      data-testid="tracking-status"
                    >
                      {order.status}
                    </h3>
                  </div>
                  <div className="text-left sm:text-right">
                    <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-navy">
                      <Clock className="h-3.5 w-3.5 text-gold-text" strokeWidth={1.7} aria-hidden="true" />
                      {order.estimatedWindow}
                    </p>
                    <p className="mt-0.5 flex items-center gap-1 text-xs text-secondary sm:justify-end">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-muted" strokeWidth={1.5} aria-hidden="true" />
                      <span>
                        {order.deliveryZoneName
                          ? `${order.deliveryZoneName} · ${order.deliveryArea}`
                          : `${order.deliveryArea} · ${order.courierName}`}
                      </span>
                    </p>
                  </div>
                </div>

                {/* Progress Bar */}
                <div className="mt-4">
                  <div className="flex items-center justify-between text-[11px] text-secondary">
                    <span>Delivery progress</span>
                    <span className="tabular font-semibold text-navy">
                      Step {Math.min(4, order.stageIndex + 1)} of 4
                    </span>
                  </div>
                  <div
                    className="mt-1.5 h-1.5 w-full overflow-hidden bg-line"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={progressPercent}
                    aria-label="Order delivery progress"
                  >
                    <div
                      className="h-full bg-navy transition-[width] duration-500 motion-reduce:transition-none"
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* Interactive 4-Stage Vertical Timeline */}
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
                  Status timeline
                </p>
                <p className="mt-0.5 text-xs text-secondary">
                  Select any milestone to view dispatch notes and timestamp.
                </p>

                <ol className="mt-4 space-y-0" data-testid="tracking-timeline">
                  {order.timeline.map((step, index) => {
                    const Icon = getStageIcon(step.key);
                    const isLast = index === order.timeline.length - 1;
                    const isExpanded = expandedStepKey === step.key;
                    const isCompleted = step.status === "completed";
                    const isCurrent = step.status === "current";

                    return (
                      <li key={step.key} className="relative flex gap-4">
                        {/* Vertical connector */}
                        {!isLast && (
                          <span
                            aria-hidden="true"
                            className={cn(
                              "absolute left-[18px] top-9 bottom-0 w-px",
                              isCompleted ? "bg-gold" : "bg-line-strong"
                            )}
                          />
                        )}

                        {/* Node icon */}
                        <span
                          aria-hidden="true"
                          className={cn(
                            "relative z-10 mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-colors",
                            isCompleted && "border-navy bg-navy text-surface",
                            isCurrent &&
                              "border-gold bg-cream-gold text-navy ring-4 ring-gold/25",
                            step.status === "upcoming" &&
                              "border-line-strong bg-surface text-muted"
                          )}
                        >
                          <Icon className="h-4 w-4" strokeWidth={1.7} />
                        </span>

                        {/* Clickable milestone content */}
                        <button
                          type="button"
                          onClick={() => handleTimelineKeyDown(step, isExpanded)}
                          aria-expanded={isExpanded}
                          data-testid={`timeline-step-${step.key}`}
                          className={cn(
                            "mb-3 flex-1 border px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy",
                            isExpanded
                              ? "border-navy/40 bg-cream/70"
                              : "border-transparent bg-transparent hover:border-line hover:bg-cream/35"
                          )}
                        >
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <span
                              className={cn(
                                "text-sm font-semibold",
                                step.status === "upcoming" ? "text-muted" : "text-navy"
                              )}
                            >
                              {step.label}
                              {isCurrent && (
                                <span className="ml-2 text-[10px] font-bold uppercase tracking-[0.14em] text-gold-text">
                                  Current
                                </span>
                              )}
                            </span>
                            <span className="tabular text-[11px] text-muted">
                              {formatTimestamp(step.timestampUtc)}
                            </span>
                          </div>
                          <p
                            className={cn(
                              "mt-0.5 text-xs",
                              step.status === "upcoming" ? "text-muted" : "text-secondary"
                            )}
                          >
                            {step.description}
                          </p>
                          {isExpanded && (
                            <p
                              className="mt-2.5 border-t border-line pt-2 text-xs leading-relaxed text-ink"
                              data-testid={`timeline-detail-${step.key}`}
                            >
                              {step.detail}
                            </p>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </div>

              {/* Gift Presentation Note (non-PII summary) */}
              {order.giftWrap && (
                <div
                  className="flex items-center gap-3 rounded-xl border border-gold/50 bg-surface px-4 py-3 text-xs text-navy"
                  data-testid="tracking-gift-badge"
                >
                  <Gift className="h-4 w-4 shrink-0 text-gold-text" strokeWidth={1.6} aria-hidden="true" />
                  <p>
                    <strong className="font-semibold">{order.giftWrap.label}</strong>
                    {order.giftWrap.hidePrices
                      ? " · Prices omitted from packing slip."
                      : " · Presentation gift wrap included."}
                  </p>
                </div>
              )}

              {/* Parcel Items */}
              {order.items.length > 0 && (
                <div className="border-t border-line pt-5">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
                    Inside this parcel
                  </p>
                  <ul className="mt-3 divide-y divide-line">
                    {order.items.map((item) => (
                      <li key={item.productId} className="flex items-center gap-3 py-2.5 text-xs">
                        <img
                          src={item.imageUrl}
                          alt={item.name}
                          width={48}
                          height={48}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className="h-12 w-12 shrink-0 rounded-lg border border-line object-cover"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-semibold text-navy">{item.name}</p>
                          <p className="tabular text-muted">
                            {item.quantity} × {formatMoney(item.unitPrice, tenant.currencySymbol)}
                          </p>
                        </div>
                        <span className="tabular font-semibold text-navy">
                          {formatMoney(item.unitPrice * item.quantity, tenant.currencySymbol)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Totals Summary */}
              <dl className="tabular space-y-2 border-t border-line pt-4 text-xs sm:text-sm">
                <div className="flex justify-between">
                  <dt className="text-secondary">Subtotal</dt>
                  <dd className="font-medium text-ink">
                    {formatMoney(order.subtotal, tenant.currencySymbol)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-secondary">Delivery</dt>
                  <dd className="font-medium text-ink">
                    {formatMoney(order.deliveryFee, tenant.currencySymbol)}
                  </dd>
                </div>
                {order.giftWrapFee > 0 && (
                  <div className="flex justify-between">
                    <dt className="text-secondary">Gift wrap</dt>
                    <dd className="font-medium text-ink">
                      {formatMoney(order.giftWrapFee, tenant.currencySymbol)}
                    </dd>
                  </div>
                )}
                <div className="flex justify-between border-t border-line pt-2.5 text-sm font-semibold text-navy sm:text-base">
                  <dt>Total</dt>
                  <dd>{formatMoney(order.total, tenant.currencySymbol)}</dd>
                </div>
              </dl>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
