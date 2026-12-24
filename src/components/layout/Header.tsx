import { useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { Menu, Search, ShoppingBag, User } from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { CATEGORIES } from "@/lib/api/catalogMeta";
import { useTenant } from "@/features/tenant/TenantContext";
import { TenantSwitcher } from "@/features/tenant/TenantSwitcher";
import { useAuth } from "@/features/auth/AuthContext";
import { useCart } from "@/features/checkout/CartContext";
import { cn } from "@/lib/utils";

/**
 * Quiet editorial navigation bar (Direction 1: Dhaka Morning Parcel).
 * Collapses cleanly into a Radix Sheet at <= 1024px so 375x812 and 768x1024
 * keep zero horizontal overflow and unobstructed Bag/Search access.
 */
export function Header() {
  const { tenant } = useTenant();
  const { user, setAuthModalOpen, signOut } = useAuth();
  const { totalCount, setDrawerOpen } = useCart();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const navigate = useNavigate();

  return (
    <>
      <div className="border-b border-line bg-cream px-3 py-2 text-center text-[11px] font-medium leading-snug text-secondary sm:px-4 sm:text-xs">
        {tenant.announcement}
      </div>

      <header className="sticky top-0 z-30 border-b border-line bg-surface/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-[1280px] items-center justify-between gap-2 px-3 sm:gap-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-1 sm:gap-2">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-secondary transition-colors hover:bg-cream hover:text-ink focus-visible:outline-2 focus-visible:outline-navy lg:hidden"
            >
              <Menu className="h-[18px] w-[18px]" strokeWidth={1.5} aria-hidden="true" />
            </button>
            <Link
              to="/"
              aria-label="ZIPGRIP.DELIVERY Home"
              className="inline-flex min-h-11 min-w-0 items-center rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy"
            >
              <BrandLogo tone="light" />
            </Link>
          </div>

          <nav aria-label="Primary navigation" className="hidden items-center gap-5 lg:flex xl:gap-6">
            <NavLink
              to="/"
              end
              className={({ isActive }) =>
                cn(
                  "text-sm font-medium whitespace-nowrap transition-colors hover:text-ink",
                  isActive ? "text-navy" : "text-secondary"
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
                    "text-sm font-medium whitespace-nowrap transition-colors hover:text-ink",
                    isActive ? "text-navy" : "text-secondary"
                  )
                }
              >
                {cat.shortName}
              </NavLink>
            ))}
          </nav>

          <div className="flex shrink-0 items-center gap-0.5 sm:gap-2">
            <div className="hidden md:block">
              <TenantSwitcher />
            </div>

            <button
              type="button"
              onClick={() => navigate("/shop")}
              aria-label="Search catalog"
              className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-sm font-medium text-secondary transition-colors hover:bg-cream hover:text-ink focus-visible:outline-2 focus-visible:outline-navy sm:h-10 sm:w-auto sm:justify-start sm:gap-2 sm:px-2.5"
            >
              <Search className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              <span className="hidden sm:inline">Search</span>
            </button>

            {user ? (
              <button
                type="button"
                onClick={signOut}
                className="hidden h-10 items-center gap-2 rounded-lg border border-line-strong bg-surface px-3 text-sm font-medium text-ink transition-colors hover:bg-cream focus-visible:outline-2 focus-visible:outline-navy sm:inline-flex"
                title="Sign out"
              >
                <User className="h-4 w-4 text-muted" strokeWidth={1.5} aria-hidden="true" />
                <span className="max-w-20 truncate">{user.fullName}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                data-testid="auth-open-btn"
                aria-label="Sign in"
                className="hidden h-10 items-center gap-2 rounded-lg px-2.5 text-sm font-medium text-secondary transition-colors hover:bg-cream hover:text-ink focus-visible:outline-2 focus-visible:outline-navy sm:inline-flex"
              >
                <User className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                <span className="hidden md:inline">Sign in</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              data-testid="bag-open-btn"
              aria-label={`Bag ${totalCount}, open shopping bag`}
              className="inline-flex h-11 items-center justify-center gap-1 rounded-lg border border-line-strong bg-surface px-2 text-sm font-medium text-ink transition-colors hover:bg-cream focus-visible:outline-2 focus-visible:outline-navy sm:h-10 sm:gap-2 sm:px-3"
            >
              <ShoppingBag className="h-4 w-4 text-navy" strokeWidth={1.5} aria-hidden="true" />
              <span className="hidden sm:inline">Bag</span>{" "}
              <span
                data-testid="bag-count"
                className="tabular inline-flex h-5 min-w-5 items-center justify-center rounded bg-cream px-1.5 text-xs font-medium text-ink"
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
                variant="outline"
                className="w-full"
                onClick={() => {
                  signOut();
                  setMobileMenuOpen(false);
                }}
              >
                Sign out ({user.fullName})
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
