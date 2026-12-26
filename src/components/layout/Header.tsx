import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import {
  Bell,
  ChevronDown,
  Crown,
  Heart,
  LogIn,
  Menu,
  Moon,
  ShoppingBag,
  Sun,
  Truck,
  UserPlus,
} from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { CATEGORIES } from "@/lib/api/catalogMeta";
import { useTenant } from "@/features/tenant/TenantContext";
import { TenantSwitcher } from "@/features/tenant/TenantSwitcher";
import { useTheme } from "@/features/theme/ThemeContext";
import { useAuth } from "@/features/auth/AuthContext";
import { useCart } from "@/features/checkout/CartContext";
import { useWishlist } from "@/features/wishlist/WishlistContext";
import { useOrderTracking } from "@/features/orders/OrderTrackingContext";
import { useNotifications } from "@/features/notifications/NotificationContext";
import { GlobalSearchBar } from "@/features/catalog/GlobalSearchBar";
import { cn } from "@/lib/utils";

function getUserInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

/**
 * Quiet editorial navigation bar (Direction 1: Dhaka Morning Parcel).
 * - Single-row across 375px, 768px, and 1280px+ without horizontal clipping.
 * - Guests see a single clean "Sign in" link; Notification Bell + unread badge
 *   render cleanly beside the Member Profile pill for authenticated users.
 */
export function Header() {
  const location = useLocation();
  const { tenant } = useTenant();
  const { isDark, toggleTheme } = useTheme();
  const { user, setProfileModalOpen } = useAuth();
  const { totalCount, isHydrating, cartChangeTick, setDrawerOpen } = useCart();
  const { totalCount: wishlistCount, setDrawerOpen: setWishlistDrawerOpen } = useWishlist();
  const { openTracker } = useOrderTracking();
  const { notifications, unreadCount, markAllRead, clearNotifications } = useNotifications();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notificationsExpanded, setNotificationsExpanded] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [bagPulseSeq, setBagPulseSeq] = useState(0);
  const [bagPulsing, setBagPulsing] = useState(false);
  const prevTotalCountRef = useRef(totalCount);
  const prevChangeTickRef = useRef(cartChangeTick);
  const bagBadgeRef = useRef<HTMLSpanElement | null>(null);
  const bellContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const tickChanged = cartChangeTick !== prevChangeTickRef.current;
    const countChangedPostHydration = !isHydrating && totalCount !== prevTotalCountRef.current;
    prevChangeTickRef.current = cartChangeTick;
    prevTotalCountRef.current = totalCount;

    if (!tickChanged && !countChangedPostHydration) return;

    const badgeEl = bagBadgeRef.current;
    if (badgeEl) {
      badgeEl.classList.remove("animate-badge-pulse");
      void badgeEl.offsetWidth;
      badgeEl.classList.add("animate-badge-pulse");
    }

    setBagPulsing(true);
    setBagPulseSeq((seq) => seq + 1);
    const timer = window.setTimeout(() => setBagPulsing(false), 600);
    return () => window.clearTimeout(timer);
  }, [cartChangeTick, totalCount, isHydrating]);

  useEffect(() => {
    if (!bellOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (bellContainerRef.current && !bellContainerRef.current.contains(event.target as Node)) {
        setBellOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setBellOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [bellOpen]);

  useEffect(() => {
    if (!user) {
      setBellOpen(false);
      setNotificationsExpanded(false);
    }
  }, [user]);

  return (
    <>
      <div className="relative border-b border-transparent bg-announcement px-3 py-2 text-center text-[11px] font-semibold uppercase leading-snug tracking-[0.12em] text-navy dark:border-[#2a241d]/85 sm:px-4 sm:text-xs">
        {tenant.announcement}
        {/* Desktop / laptop region switcher lives in the announcement bar so the header never crowds. */}
        <TenantSwitcher
          bar
          className="absolute right-4 top-1/2 hidden -translate-y-1/2 lg:inline-flex xl:right-6"
        />
      </div>

      <header className="sticky top-0 z-30 border-b border-line bg-paper/95 backdrop-blur-md transition-colors duration-200 dark:border-[#2d2720]/95 dark:bg-[#100e0c]/88 dark:shadow-[0_12px_34px_rgba(4,3,2,0.52)]">
        <div className="mx-auto flex h-[62px] max-w-[1360px] items-center justify-between gap-1.5 px-3 sm:h-[68px] sm:gap-3 sm:px-5 lg:h-[74px] xl:gap-4 xl:px-6">
          {/* Left Zone: Mobile Menu + Brand Wordmark */}
          <div className="flex min-w-0 shrink-0 items-center gap-1 sm:gap-2">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-ink transition-colors hover:bg-cream hover:text-navy focus-visible:outline-2 focus-visible:outline-navy sm:h-10 sm:w-10 lg:hidden"
            >
              <Menu className="h-[18px] w-[18px]" strokeWidth={1.65} aria-hidden="true" />
            </button>
            <Link
              to="/"
              aria-label="ZIPGRIP.DELIVERY Home"
              className="inline-flex min-h-10 shrink-0 items-center rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy"
            >
              <BrandLogo tone="light" compactMobile />
            </Link>
          </div>

          {/* Center Zone: Desktop Primary Navigation */}
          <nav
            aria-label="Primary navigation"
            className="hidden shrink-0 items-center gap-3.5 lg:flex xl:gap-5 2xl:gap-6"
          >
            <NavLink
              to="/"
              end
              className={({ isActive }) =>
                cn(
                  "border-b-2 py-1.5 text-[13.5px] tracking-[-0.005em] whitespace-nowrap transition-colors hover:text-navy xl:text-sm",
                  isActive ? "border-[#f0c400] font-semibold text-navy" : "border-transparent font-medium text-ink"
                )
              }
            >
              Home
            </NavLink>
            {CATEGORIES.map((cat) => (
              <NavLink
                key={cat.id}
                to={`/shop/${cat.id}`}
                className={({ isActive }) =>
                  cn(
                    "border-b-2 py-1.5 text-[13.5px] tracking-[-0.005em] whitespace-nowrap transition-colors hover:text-navy xl:text-sm",
                    isActive ? "border-[#f0c400] font-semibold text-navy" : "border-transparent font-medium text-ink"
                  )
                }
              >
                {cat.shortName}
              </NavLink>
            ))}
          </nav>

          {/* Right Zone: Search + Theme | Shopping (Wishlist, Bag) + Member Account (Bell, Profile) */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <GlobalSearchBar />

            <button
              type="button"
              role="switch"
              aria-checked={isDark}
              aria-label={isDark ? "Switch to light mode" : "Switch to midnight dark mode"}
              title={isDark ? "Switch to light mode" : "Switch to midnight dark mode"}
              data-testid="theme-toggle-btn"
              onClick={toggleTheme}
              className={cn(
                "relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy sm:w-[52px] sm:justify-start sm:p-0.5",
                isDark
                  ? "border-[#f0c400]/55 bg-[#221c14] text-[#f0c400]"
                  : "border-line-strong bg-cream text-navy"
              )}
            >
              <Sun
                className={cn(
                  "pointer-events-none hidden sm:block sm:absolute sm:left-1.5 sm:h-3.5 sm:w-3.5 sm:transition-opacity sm:duration-200",
                  isDark ? "text-muted/70 opacity-60" : "text-navy opacity-0"
                )}
                strokeWidth={2}
                aria-hidden="true"
              />
              <Moon
                className={cn(
                  "pointer-events-none hidden sm:block sm:absolute sm:right-1.5 sm:h-3.5 sm:w-3.5 sm:transition-opacity sm:duration-200",
                  isDark ? "text-[#f0c400] opacity-0" : "text-secondary/75 opacity-60"
                )}
                strokeWidth={2}
                aria-hidden="true"
              />
              <span
                className={cn(
                  "inline-flex h-6 w-6 items-center justify-center rounded-full transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] sm:shadow-[0_1px_4px_rgba(14,24,40,0.2)]",
                  isDark
                    ? "sm:translate-x-[22px] sm:bg-[#f0c400] sm:text-[#0e172a]"
                    : "sm:translate-x-0 sm:bg-surface sm:text-navy"
                )}
              >
                {isDark ? (
                  <Moon className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                ) : (
                  <Sun className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                )}
              </span>
            </button>

            <span
              aria-hidden="true"
              className="mx-0.5 hidden h-5 w-px shrink-0 bg-line sm:block"
            />

            <button
              type="button"
              onClick={() => setWishlistDrawerOpen(true)}
              data-testid="wishlist-open-btn"
              aria-label={`Wishlist ${wishlistCount}, open saved wishlist`}
              className="btn-ivory-luminous hidden h-10 shrink-0 items-center justify-center gap-1.5 rounded-full px-3 font-sans text-sm font-semibold tracking-[-0.01em] text-navy-deep transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-[0.5px] active:translate-y-0 active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-navy md:inline-flex"
            >
              <Heart
                className={cn(
                  "h-4 w-4 transition-colors",
                  wishlistCount > 0 ? "fill-navy text-navy" : "text-navy"
                )}
                strokeWidth={1.7}
                aria-hidden="true"
              />
              <span
                data-testid="wishlist-count"
                className={cn(
                  "tabular inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 font-sans text-xs font-bold transition-colors",
                  wishlistCount > 0 ? "bg-navy/10 text-navy-deep" : "bg-cream text-muted"
                )}
              >
                {wishlistCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              data-testid="bag-open-btn"
              aria-label={`Bag ${totalCount}, open shopping bag`}
              className="btn-ivory-luminous inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full px-3 font-sans text-[13.5px] font-semibold tracking-[-0.01em] text-navy-deep transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-[0.5px] active:translate-y-0 active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-navy sm:h-10 sm:gap-2 sm:px-3.5 sm:text-sm"
            >
              <ShoppingBag className="h-4 w-4 shrink-0 text-navy" strokeWidth={1.75} aria-hidden="true" />
              {/* The non-breaking space keeps the visible label ("Bag 0") a contiguous substring of the aria-label. */}
              <span className="hidden sm:inline">Bag&nbsp;</span>
              <span
                ref={bagBadgeRef}
                data-testid="bag-count"
                data-pulsing={bagPulsing ? "true" : "false"}
                className={cn(
                  "tabular relative inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 font-sans text-xs font-bold transition-colors",
                  totalCount > 0 ? "bg-navy text-[#fdfbf7]" : "bg-cream text-muted",
                  bagPulsing && "animate-badge-pulse"
                )}
              >
                {bagPulsing && bagPulseSeq > 0 && (
                  <span
                    key={bagPulseSeq}
                    aria-hidden="true"
                    className="animate-badge-pulse-ring pointer-events-none absolute inset-0 rounded-full ring-2 ring-[#f0c400]"
                  />
                )}
                {totalCount}
              </span>
            </button>

            {/* Member Controls: Notification Bell cleanly paired beside the Member Profile pill */}
            {user && (
              <div ref={bellContainerRef} className="relative shrink-0">
                <button
                  type="button"
                  data-testid="notification-bell-btn"
                  aria-expanded={bellOpen}
                  aria-haspopup="dialog"
                  onClick={() => {
                    const next = !bellOpen;
                    setBellOpen(next);
                    if (next && unreadCount > 0) markAllRead();
                  }}
                  className={cn(
                    "btn-ivory-luminous relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-navy transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-[0.5px] active:translate-y-0 active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-navy sm:h-10 sm:w-10",
                    bellOpen && "ring-2 ring-[#f0c400]/65"
                  )}
                >
                  <span className="sr-only">
                    {unreadCount > 0 ? `Notifications (${unreadCount} unread)` : "Notifications"}
                  </span>
                  <Bell className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  {unreadCount > 0 && (
                    <span
                      aria-hidden="true"
                      data-testid="notification-unread-badge"
                      className="tabular absolute -right-0.5 -top-0.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-navy px-1 font-sans text-[10px] font-bold text-[#fdfbf7] ring-2 ring-paper"
                    >
                      {unreadCount > 9 ? "9+" : unreadCount}
                    </span>
                  )}
                </button>

                {bellOpen && (
                  <div
                    role="dialog"
                    aria-label="Account notifications"
                    data-testid="notification-popover"
                    className="absolute right-0 top-[calc(100%+10px)] z-50 w-[min(340px,calc(100vw-1.5rem))] overflow-hidden rounded-2xl border border-line-strong bg-surface shadow-[0_22px_54px_rgba(14,24,40,0.18)] dark:border-[#3d342a] dark:shadow-[0_24px_64px_rgba(4,3,2,0.72)]"
                  >
                    <div className="flex items-center justify-between border-b border-line bg-cream/55 px-4 py-3">
                      <span className="inline-flex items-center gap-2 font-sans text-[13px] font-semibold text-ink">
                        <Bell className="h-3.5 w-3.5 text-navy" strokeWidth={1.85} aria-hidden="true" />
                        Notifications
                        {notifications.length > 0 && (
                          <span className="tabular rounded-full bg-surface px-2 py-0.5 text-[11px] font-semibold text-secondary">
                            {notifications.length}
                          </span>
                        )}
                      </span>
                      {notifications.length > 0 && (
                        <button
                          type="button"
                          onClick={clearNotifications}
                          className="font-sans text-xs font-medium text-secondary transition-colors hover:text-danger"
                        >
                          Clear all
                        </button>
                      )}
                    </div>

                    {notifications.length === 0 ? (
                      <div className="px-5 py-8 text-center">
                        <Bell className="mx-auto h-5 w-5 text-muted" strokeWidth={1.6} aria-hidden="true" />
                        <p className="mt-2 font-sans text-sm font-medium text-ink">
                          All caught up
                        </p>
                        <p className="mt-1 font-sans text-xs leading-relaxed text-secondary">
                          Dispatch milestones, restock alerts, and bag updates appear here.
                        </p>
                      </div>
                    ) : (
                      <ul className="scrollbar-refined max-h-72 space-y-2 overflow-y-auto p-3">
                        {notifications.slice(0, 8).map((item) => (
                          <li
                            key={item.id}
                            className="rounded-xl border border-line bg-cream/55 px-3.5 py-2.5 transition-colors hover:border-line-strong"
                          >
                            <p className="font-sans text-[11px] font-semibold uppercase tracking-[0.08em] text-navy">
                              {item.title}
                            </p>
                            <p className="mt-0.5 font-sans text-[13px] leading-snug text-ink">
                              {item.message}
                            </p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Auth Control: Single clean "Sign in" link for guests; Monogram Member Hub button when signed in */}
            {user ? (
              <button
                type="button"
                onClick={() => setProfileModalOpen(true)}
                data-testid="profile-open-btn"
                className="btn-ivory-luminous inline-flex h-9 shrink-0 items-center gap-2 rounded-full pl-1.5 pr-2.5 text-[13px] font-semibold text-navy-deep transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-[0.5px] active:translate-y-0 active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-navy sm:h-10 sm:pl-1.5 sm:pr-3 sm:text-sm"
                title="Open account profile and workspace"
              >
                <span
                  aria-hidden="true"
                  className="inline-flex h-6.5 w-6.5 shrink-0 items-center justify-center rounded-full bg-navy font-sans text-[11px] font-bold tracking-[0.02em] text-[#fdfbf7] ring-1 ring-[#f0c400]/55 sm:h-7 sm:w-7"
                >
                  {getUserInitials(user.fullName) || "Z"}
                </span>
                <span className="hidden max-w-20 truncate min-[420px]:inline">
                  {user.fullName.split(" ")[0]}
                </span>
                <span className="sr-only"> — Open account menu for {user.fullName}</span>
                <ChevronDown
                  className="hidden h-3.5 w-3.5 shrink-0 text-muted sm:inline"
                  strokeWidth={1.9}
                  aria-hidden="true"
                />
              </button>
            ) : (
              <Link
                to="/login"
                state={{ from: location.pathname }}
                data-testid="auth-open-btn"
                className="inline-flex h-9 shrink-0 items-center justify-center rounded-full px-2.5 font-sans text-[13.5px] font-semibold whitespace-nowrap text-navy transition-colors hover:bg-cream hover:text-navy-deep focus-visible:outline-2 focus-visible:outline-navy sm:h-10 sm:px-3.5 sm:text-sm"
              >
                Sign in
              </Link>
            )}
          </div>
        </div>
      </header>

      <Dialog open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
        <DialogContent side="left" className="p-0">
          <div className="border-b border-line px-5 py-4 pr-14 sm:px-6 sm:py-5">
            <DialogTitle className="text-lg">
              <BrandLogo tone="light" />
            </DialogTitle>
            <DialogDescription className="mt-1 text-xs">
              Explore ZipGrip worlds and Dhaka delivery zones
            </DialogDescription>
          </div>

          <div className="border-b border-line px-5 py-4 sm:px-6">
            <p className="mb-2 text-xs font-medium text-muted">Delivery coverage</p>
            <TenantSwitcher compact />
          </div>

          {/* Persistent Notification Panel inside Mobile Drawer: strictly hidden for guests */}
          {user && (
            <div className="border-b border-line px-5 py-3 sm:px-6">
              <button
                type="button"
                data-testid="mobile-menu-notifications-toggle"
                aria-expanded={notificationsExpanded}
                onClick={() => {
                  const next = !notificationsExpanded;
                  setNotificationsExpanded(next);
                  if (next && unreadCount > 0) markAllRead();
                }}
                className="flex w-full items-center justify-between gap-2 py-1 text-left focus-visible:outline-2 focus-visible:outline-navy"
              >
                <span className="inline-flex items-center gap-2 font-sans text-xs font-semibold text-navy-deep">
                  <Bell className="h-4 w-4 text-navy" strokeWidth={1.8} aria-hidden="true" />
                  Notifications
                </span>
                <span className="inline-flex items-center gap-1.5">
                  {unreadCount > 0 ? (
                    <span className="tabular inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-navy px-1.5 font-sans text-[10.5px] font-bold text-[#fdfbf7]">
                      {unreadCount}
                    </span>
                  ) : (
                    <span className="font-sans text-[11px] font-medium text-muted">
                      {notifications.length > 0 ? `${notifications.length} recent` : "All caught up"}
                    </span>
                  )}
                  <ChevronDown
                    className={cn(
                      "h-3.5 w-3.5 text-muted transition-transform duration-200",
                      notificationsExpanded && "rotate-180"
                    )}
                    aria-hidden="true"
                  />
                </span>
              </button>

              {notificationsExpanded && (
                <div
                  data-testid="mobile-menu-notifications-list"
                  className="mt-2.5 space-y-2 rounded-xl border border-line bg-cream/65 p-2.5"
                >
                  {notifications.length === 0 ? (
                    <p className="px-1 py-2 text-center font-sans text-[11.5px] leading-relaxed text-muted">
                      No alerts yet. Bag updates, restock alerts, and order statuses appear here.
                    </p>
                  ) : (
                    <>
                      <div className="flex items-center justify-between px-1">
                        <span className="font-sans text-[10.5px] font-bold uppercase tracking-[0.09em] text-muted">
                          Recent updates
                        </span>
                        <button
                          type="button"
                          onClick={clearNotifications}
                          className="font-sans text-[11px] font-semibold text-secondary hover:text-danger"
                        >
                          Clear all
                        </button>
                      </div>
                      <ul className="max-h-40 space-y-1.5 overflow-y-auto pr-0.5">
                        {notifications.slice(0, 5).map((item) => (
                          <li
                            key={item.id}
                            className="rounded-lg border border-line bg-surface px-2.5 py-2"
                          >
                            <p className="font-sans text-[10px] font-bold uppercase tracking-[0.08em] text-muted">
                              {item.title}
                            </p>
                            <p className="mt-0.5 font-sans text-[12px] leading-snug text-ink">
                              {item.message}
                            </p>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          <nav aria-label="Mobile navigation" className="flex-1 overflow-y-auto px-5 py-3 sm:px-6">
            <ul className="divide-y divide-line">
              <li>
                <Link
                  to="/"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex min-h-11 items-center text-sm font-medium text-ink hover:text-navy"
                >
                  Home
                </Link>
              </li>
              <li>
                <Link
                  to="/shop"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex min-h-11 items-center text-sm font-medium text-ink hover:text-navy"
                >
                  All collections
                </Link>
              </li>
              <li>
                <Link
                  to="/wishlist"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex min-h-11 items-center justify-between text-sm font-medium text-ink hover:text-navy"
                >
                  <span className="inline-flex items-center gap-2">
                    <Heart className="h-4 w-4 text-navy" strokeWidth={1.5} aria-hidden="true" />
                    Saved wishlist
                  </span>
                  <span className="tabular inline-flex h-5 min-w-5 items-center justify-center rounded bg-cream px-1.5 text-xs font-medium text-ink">
                    {wishlistCount}
                  </span>
                </Link>
              </li>
              <li>
                <button
                  type="button"
                  data-testid="mobile-track-order-btn"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    openTracker();
                  }}
                  className="flex min-h-11 w-full items-center gap-2 text-left text-sm font-medium text-ink hover:text-navy"
                >
                  <Truck className="h-4 w-4 text-navy" strokeWidth={1.5} aria-hidden="true" />
                  Track order
                </button>
              </li>
              {CATEGORIES.map((cat) => (
                <li key={cat.id}>
                  <Link
                    to={`/shop/${cat.id}`}
                    onClick={() => setMobileMenuOpen(false)}
                    className="flex min-h-11 items-center text-sm font-medium text-ink hover:text-navy"
                  >
                    {cat.name}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <div className="border-t border-line bg-cream p-5 sm:p-6">
            {user ? (
              <Button
                variant="primary"
                className="w-full"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setProfileModalOpen(true);
                }}
              >
                <Crown className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
                {user.role === "customer"
                  ? `My VIP rewards (${user.fullName})`
                  : `Staff workspace (${user.fullName})`}
              </Button>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                <Button asChild variant="outline" className="h-11 w-full px-3 text-xs">
                  <Link
                    to="/login"
                    state={{ from: location.pathname }}
                    onClick={() => setMobileMenuOpen(false)}
                  >
                    <LogIn className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                    Sign in
                  </Link>
                </Button>
                <Button asChild variant="primary" className="h-11 w-full px-3 text-xs">
                  <Link
                    to="/register"
                    state={{ from: location.pathname }}
                    onClick={() => setMobileMenuOpen(false)}
                  >
                    <UserPlus className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                    Register
                  </Link>
                </Button>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
