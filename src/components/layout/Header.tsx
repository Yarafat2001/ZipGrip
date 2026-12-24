import { useEffect, useRef, useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { Crown, Heart, Menu, Moon, ShoppingBag, Sun, Truck, User } from "lucide-react";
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
import { GlobalSearchBar } from "@/features/catalog/GlobalSearchBar";
import { cn } from "@/lib/utils";

/**
 * Quiet editorial navigation bar (Direction 1: Dhaka Morning Parcel).
 * Collapses cleanly into a Radix Sheet at <= 1024px so 375x812 and 768x1024
 * keep zero horizontal overflow and unobstructed Bag/Search access.
 */
export function Header() {
  const { tenant } = useTenant();
  const { isDark, toggleTheme } = useTheme();
  const { user, setAuthModalOpen, setProfileModalOpen } = useAuth();
  const { totalCount, setDrawerOpen } = useCart();
  const { totalCount: wishlistCount, setDrawerOpen: setWishlistDrawerOpen } = useWishlist();
  const { openTracker } = useOrderTracking();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [bagBouncing, setBagBouncing] = useState(false);
  const prevTotalCountRef = useRef(totalCount);

  useEffect(() => {
    let timer: number | undefined;
    if (totalCount > prevTotalCountRef.current) {
      setBagBouncing(false);
      // Force next frame so rapid consecutive adds cleanly re-trigger the bounce
      const frame = window.requestAnimationFrame(() => {
        setBagBouncing(true);
        timer = window.setTimeout(() => setBagBouncing(false), 500);
      });
      prevTotalCountRef.current = totalCount;
      return () => {
        window.cancelAnimationFrame(frame);
        if (timer !== undefined) window.clearTimeout(timer);
      };
    }
    prevTotalCountRef.current = totalCount;
  }, [totalCount]);

  return (
    <>
      <div className="bg-announcement px-3 py-2 text-center text-[10px] font-semibold uppercase leading-snug tracking-[0.15em] text-navy sm:px-4 sm:text-[11px]">
        {tenant.announcement}
      </div>

      <header className="sticky top-0 z-30 border-b border-line bg-paper/95 backdrop-blur-md transition-colors duration-200">
        <div className="mx-auto flex h-[68px] max-w-[1360px] items-center justify-between gap-3 px-3 sm:px-5 lg:h-[74px] xl:gap-4 xl:px-6">
          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink transition-colors hover:bg-cream hover:text-navy focus-visible:outline-2 focus-visible:outline-navy lg:hidden"
            >
              <Menu className="h-[18px] w-[18px]" strokeWidth={1.6} aria-hidden="true" />
            </button>
            <Link
              to="/"
              aria-label="ZIPGRIP.DELIVERY Home"
              className="inline-flex min-h-11 shrink-0 items-center rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy"
            >
              <BrandLogo tone="light" />
            </Link>
          </div>

          <nav
            aria-label="Primary navigation"
            className="hidden shrink-0 items-center gap-3 lg:flex xl:gap-5 2xl:gap-6"
          >
            <NavLink
              to="/"
              end
              className={({ isActive }) =>
                cn(
                  "text-[12.5px] font-semibold whitespace-nowrap transition-colors hover:text-gold-text xl:text-[13px]",
                  isActive ? "text-navy" : "text-ink"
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
                    "text-[12.5px] font-semibold whitespace-nowrap transition-colors hover:text-gold-text xl:text-[13px]",
                    isActive ? "text-navy" : "text-ink"
                  )
                }
              >
                {cat.shortName}
              </NavLink>
            ))}
          </nav>

          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5 xl:gap-2">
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
                "relative inline-flex h-8 w-[54px] shrink-0 items-center rounded-full border p-0.5 transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy",
                isDark
                  ? "border-gold/55 bg-[#121a2d] shadow-[inset_0_1px_3px_rgba(0,0,0,0.55)]"
                  : "border-line-strong bg-cream shadow-[inset_0_1px_2px_rgba(14,24,40,0.08)]"
              )}
            >
              <Sun
                className={cn(
                  "pointer-events-none absolute left-1.5 h-3.5 w-3.5 transition-opacity duration-200",
                  isDark ? "text-muted/70 opacity-60" : "text-gold-text opacity-0"
                )}
                strokeWidth={2}
                aria-hidden="true"
              />
              <Moon
                className={cn(
                  "pointer-events-none absolute right-1.5 h-3.5 w-3.5 transition-opacity duration-200",
                  isDark ? "text-gold-soft opacity-0" : "text-secondary/75 opacity-60"
                )}
                strokeWidth={2}
                aria-hidden="true"
              />
              <span
                className={cn(
                  "inline-flex h-6 w-6 items-center justify-center rounded-full shadow-[0_2px_6px_rgba(14,24,40,0.22)] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
                  isDark
                    ? "translate-x-[24px] bg-gradient-to-br from-[#fae06c] to-[#dfb000] text-[#0e172a]"
                    : "translate-x-0 bg-surface text-gold-text"
                )}
              >
                {isDark ? (
                  <Moon className="h-3.5 w-3.5" strokeWidth={2.1} aria-hidden="true" />
                ) : (
                  <Sun className="h-3.5 w-3.5" strokeWidth={2.1} aria-hidden="true" />
                )}
              </span>
            </button>

            {user ? (
              <button
                type="button"
                onClick={() => setProfileModalOpen(true)}
                data-testid="profile-open-btn"
                className="hidden h-10 items-center gap-1.5 rounded-full border border-line-strong bg-cream px-3 text-[13px] font-semibold text-navy transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-navy sm:inline-flex"
                title="View profile & VIP rewards"
                aria-label={`Open profile and VIP rewards for ${user.fullName}`}
              >
                <Crown className="h-3.5 w-3.5 text-gold-text" strokeWidth={1.7} aria-hidden="true" />
                <span className="max-w-24 truncate">{user.fullName}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                data-testid="auth-open-btn"
                aria-label="Sign in"
                className="hidden h-10 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-semibold text-ink transition-colors hover:bg-cream hover:text-navy focus-visible:outline-2 focus-visible:outline-navy sm:inline-flex"
              >
                <User className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
                <span className="hidden xl:inline">Sign in</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setWishlistDrawerOpen(true)}
              data-testid="wishlist-open-btn"
              aria-label={`Wishlist ${wishlistCount}, open saved wishlist`}
              className="hidden h-10 items-center justify-center gap-1.5 rounded-full border border-line-strong/80 bg-surface px-3 font-sans text-[13px] font-semibold tracking-[-0.01em] text-navy-deep shadow-[0_1px_2px_rgba(14,24,40,0.04)] transition-all duration-150 hover:border-navy/35 hover:bg-cream focus-visible:outline-2 focus-visible:outline-navy sm:inline-flex"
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
                  "tabular inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 font-sans text-[11px] font-bold transition-colors",
                  wishlistCount > 0
                    ? "bg-navy/10 text-navy-deep"
                    : "bg-cream text-muted"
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
              className="inline-flex h-11 items-center justify-center gap-1.5 rounded-full border border-line-strong bg-surface px-2.5 font-sans text-[13px] font-semibold tracking-[-0.01em] text-navy-deep shadow-[0_1px_2px_rgba(14,24,40,0.05)] transition-all duration-150 hover:border-navy/35 hover:bg-cream focus-visible:outline-2 focus-visible:outline-navy sm:h-10 sm:gap-2 sm:px-3.5"
            >
              <ShoppingBag className="h-4 w-4 text-navy" strokeWidth={1.7} aria-hidden="true" />
              <span className="hidden sm:inline">Bag</span>
              <span
                data-testid="bag-count"
                className={cn(
                  "badge-gold-luminous tabular inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 font-sans text-[11px] font-bold text-[#0e2350]",
                  bagBouncing && "animate-badge-bounce"
                )}
              >
                {totalCount}
              </span>
            </button>
          </div>
        </div>
      </header>

      <Dialog open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
        <DialogContent side="left" className="p-0">
          <div className="border-b border-line px-6 py-5">
            <DialogTitle className="text-lg">
              <BrandLogo tone="light" />
            </DialogTitle>
            <DialogDescription className="mt-1">Explore ZipGrip worlds and region settings</DialogDescription>
          </div>

          <div className="border-b border-line px-6 py-4 md:hidden">
            <p className="mb-2 text-xs font-medium text-muted">Delivery hub</p>
            <TenantSwitcher compact />
          </div>

          <div className="flex items-center justify-between border-b border-line px-6 py-3.5">
            <span className="font-sans text-xs font-medium text-secondary">
              Appearance
            </span>
            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex min-h-9 items-center gap-2 rounded-full border border-line-strong bg-cream px-3.5 font-sans text-xs font-semibold text-navy-deep transition-colors hover:bg-surface"
            >
              {isDark ? (
                <>
                  <Sun className="h-3.5 w-3.5 text-gold-text" aria-hidden="true" />
                  Light mode
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5 text-navy" aria-hidden="true" />
                  Midnight mode
                </>
              )}
            </button>
          </div>

          <nav aria-label="Mobile navigation" className="flex-1 overflow-y-auto px-6 py-3">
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

          <div className="border-t border-line bg-cream p-6">
            {user ? (
              <Button
                variant="gold"
                className="w-full"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setProfileModalOpen(true);
                }}
              >
                <Crown className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
                My VIP rewards ({user.fullName})
              </Button>
            ) : (
              <Button
                variant="primary"
                className="w-full"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setAuthModalOpen(true);
                }}
              >
                Sign in or create account
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
