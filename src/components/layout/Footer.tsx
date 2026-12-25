import { Link } from "react-router-dom";
import { BrandLogo } from "@/components/BrandLogo";
import { useOrderTracking } from "@/features/orders/OrderTrackingContext";

const FOOTER_LINK_CLASS =
  "inline-flex min-h-10 items-center rounded text-sm text-on-dark transition-colors hover:text-gold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold";

export function Footer() {
  const { openTracker } = useOrderTracking();
  return (
    <footer className="border-t-2 border-[#c9a43b]/45 bg-charcoal text-on-dark dark:border-[#f0c400]/26">
      <div className="mx-auto max-w-[1280px] px-4 py-14 sm:px-6 sm:py-16">
        <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr]">
          <div>
            <Link
              to="/"
              aria-label="ZIPGRIP.DELIVERY Home"
              className="inline-flex items-center rounded-lg border border-[#d8c181]/45 bg-paper px-3.5 py-2 shadow-[0_6px_18px_rgba(0,0,0,0.22)] transition-transform duration-200 hover:-translate-y-0.5 dark:border-[#3d342a] dark:bg-[#14110e] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
            >
              <BrandLogo tone="light" />
            </Link>
            <p className="mt-4 max-w-xs text-sm leading-[1.75] text-on-dark">
              A little more life, in every little thing. Thoughtful finds for your kitchen,
              beauty rituals, personal style, home, family, and gifting.
            </p>
          </div>

          <nav aria-labelledby="footer-discover">
            <h2 id="footer-discover" className="font-sans text-[21px] font-medium text-surface">
              Discover
            </h2>
            <ul className="mt-2 space-y-0.5">
              <li><Link to="/shop/gourmet" className={FOOTER_LINK_CLASS}>Gourmet Kitchen</Link></li>
              <li><Link to="/shop/beauty" className={FOOTER_LINK_CLASS}>Beauty &amp; Care</Link></li>
              <li><Link to="/shop/style" className={FOOTER_LINK_CLASS}>Personal Style</Link></li>
              <li><Link to="/shop/living" className={FOOTER_LINK_CLASS}>Home &amp; Living</Link></li>
            </ul>
          </nav>

          <nav aria-labelledby="footer-worlds">
            <h2 id="footer-worlds" className="font-sans text-[21px] font-medium text-surface">
              More worlds
            </h2>
            <ul className="mt-2 space-y-0.5">
              <li><Link to="/shop/momkids" className={FOOTER_LINK_CLASS}>Mom &amp; Kids</Link></li>
              <li><Link to="/shop/gifting" className={FOOTER_LINK_CLASS}>Gifts &amp; Flowers</Link></li>
              <li><Link to="/shop" className={FOOTER_LINK_CLASS}>Complete collection</Link></li>
              <li><Link to="/wishlist" className={FOOTER_LINK_CLASS}>Saved wishlist</Link></li>
              <li>
                <button
                  type="button"
                  data-testid="footer-track-order-btn"
                  onClick={() => openTracker()}
                  className={FOOTER_LINK_CLASS}
                >
                  Track an order
                </button>
              </li>
              <li>
                <Link to="/admin" className={FOOTER_LINK_CLASS}>
                  Role console
                </Link>
              </li>
            </ul>
          </nav>

          <div>
            <h2 className="font-sans text-[21px] font-medium text-surface">Connect</h2>
            <p className="mt-2 text-sm text-on-dark">Dhaka, Bangladesh</p>
            <a href="mailto:hello@zipgrip.com" className={`${FOOTER_LINK_CLASS} break-all`}>
              hello@zipgrip.com
            </a>
            <ul className="mt-3 flex flex-wrap gap-2" aria-label="ZipGrip social links">
              {[
                { label: "Facebook", short: "FB", href: "https://www.facebook.com/zipgripdelivery" },
                { label: "Instagram", short: "IG", href: "https://www.instagram.com/zipgripdelivery" },
                { label: "Pinterest", short: "Pin", href: "https://www.pinterest.com/zipgripdelivery" },
                { label: "TikTok", short: "TT", href: "https://www.tiktok.com/@zipgripdelivery" },
              ].map((s) => (
                <li key={s.label}>
                  <a
                    href={s.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`${s.label} ${s.short}`}
                    className="inline-flex h-10 min-w-10 items-center justify-center rounded-full border border-surface/30 bg-surface/5 px-3 text-[11px] font-bold tracking-wide text-surface transition-colors hover:border-gold hover:bg-gold hover:text-[#0c162b] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
                  >
                    {s.short}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="mt-12 border-t border-surface/20 pt-6 text-[13px] text-on-dark-muted">
          © 2026 ZipGrip Delivery. All rights reserved.
        </div>
      </div>
    </footer>
  );
}
