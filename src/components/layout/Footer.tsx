import { Link } from "react-router-dom";
import { BrandLogo } from "@/components/BrandLogo";

const FOOTER_LINK_CLASS =
  "inline-flex min-h-10 items-center rounded text-sm text-on-dark transition-colors hover:text-gold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold";

export function Footer() {
  return (
    <footer className="border-t border-line bg-charcoal text-on-dark">
      <div className="mx-auto max-w-[1280px] px-4 py-14 sm:px-6 sm:py-16">
        <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr]">
          <div>
            <BrandLogo tone="dark" />
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-on-dark">
              Same-day curated pantry, skincare, leather goods, home objects, and gifts across Dhaka
              and Chattogram.
            </p>
          </div>

          <nav aria-labelledby="footer-discover">
            <h2 id="footer-discover" className="font-serif text-lg font-normal text-surface">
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
            <h2 id="footer-worlds" className="font-serif text-lg font-normal text-surface">
              More worlds
            </h2>
            <ul className="mt-2 space-y-0.5">
              <li><Link to="/shop/momkids" className={FOOTER_LINK_CLASS}>Mom &amp; Kids</Link></li>
              <li><Link to="/shop/gifting" className={FOOTER_LINK_CLASS}>Gifts &amp; Flowers</Link></li>
              <li><Link to="/shop" className={FOOTER_LINK_CLASS}>Complete collection</Link></li>
            </ul>
          </nav>

          <div>
            <h2 className="font-serif text-lg font-normal text-surface">Connect</h2>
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
                    className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-surface/25 bg-surface/5 text-[11px] font-semibold tracking-wide text-on-dark transition-colors hover:border-gold hover:text-gold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
                  >
                    {s.short}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="mt-12 border-t border-surface/15 pt-6 text-xs text-on-dark-muted">
          © 2026 ZipGrip Delivery. All rights reserved.
        </div>
      </div>
    </footer>
  );
}
