import { AlertCircle, Bell, CheckCircle2, Info, X } from "lucide-react";
import { useNotifications } from "@/features/notifications/NotificationContext";
import { useCart } from "@/features/checkout/CartContext";
import { useWishlist } from "@/features/wishlist/WishlistContext";
import { useOrderTracking } from "@/features/orders/OrderTrackingContext";
import { cn } from "@/lib/utils";

/**
 * Aligned non-blocking UI notification toast pinned below the sticky header
 * so mobile floating concierge & compare controls never overlap it.
 */
export function NotificationToastViewport() {
  const { activeToast, dismissToast } = useNotifications();
  const { setDrawerOpen: setBagOpen } = useCart();
  const { setDrawerOpen: setWishlistOpen } = useWishlist();
  const { openTracker } = useOrderTracking();

  if (!activeToast) return null;

  const handleAction = () => {
    if (activeToast.actionType === "open_bag") setBagOpen(true);
    else if (activeToast.actionType === "open_wishlist") setWishlistOpen(true);
    else if (activeToast.actionType === "open_tracker") openTracker();
    dismissToast();
  };

  const Icon =
    activeToast.tone === "success"
      ? CheckCircle2
      : activeToast.tone === "warning"
        ? AlertCircle
        : activeToast.title.includes("Alert")
          ? Bell
          : Info;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="notification-toast"
      className="pointer-events-none fixed inset-x-3 top-[74px] z-50 flex justify-center sm:inset-x-auto sm:right-5 sm:top-[84px] sm:justify-end"
    >
      <div
        className={cn(
          "pointer-events-auto flex w-full max-w-[400px] items-start gap-3 rounded-xl border bg-surface/98 px-3.5 py-3 text-ink shadow-[0_14px_34px_rgba(14,24,40,0.16)] backdrop-blur-md transition-all duration-200 sm:w-[360px]",
          activeToast.tone === "success" && "border-emerald-700/30",
          activeToast.tone === "warning" && "border-danger/35",
          activeToast.tone === "info" && "border-gold/50"
        )}
      >
        <span
          className={cn(
            "mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full",
            activeToast.tone === "success" && "bg-emerald-50 text-emerald-700",
            activeToast.tone === "warning" && "bg-danger-bg text-danger",
            activeToast.tone === "info" && "bg-cream-gold text-gold-text"
          )}
          aria-hidden="true"
        >
          <Icon className="h-4 w-4" strokeWidth={2} />
        </span>

        <div className="min-w-0 flex-1">
          <p className="font-sans text-[11px] font-bold uppercase tracking-[0.09em] text-muted">
            {activeToast.title}
          </p>
          <p className="mt-0.5 font-sans text-[13px] font-medium leading-snug text-navy-deep">
            {activeToast.message}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {activeToast.actionLabel && activeToast.actionType && (
            <button
              type="button"
              onClick={handleAction}
              className="inline-flex h-7 items-center rounded-full border border-line-strong bg-cream px-2.5 font-sans text-[11px] font-semibold text-navy transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-navy"
            >
              {activeToast.actionLabel}
            </button>
          )}
          <button
            type="button"
            onClick={dismissToast}
            aria-label="Dismiss notification"
            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-muted transition-colors hover:bg-cream hover:text-ink focus-visible:outline-2 focus-visible:outline-navy"
          >
            <X className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
