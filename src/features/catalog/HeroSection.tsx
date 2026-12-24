import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { Hub } from "@lucasmarkes/hairline/react";
import { Button } from "@/components/ui/button";
import { HERO_MEDIA } from "@/lib/api/catalogMeta";
import { useTenant } from "@/features/tenant/TenantContext";

/**
 * Direction 1 — Dhaka Morning Parcel Hero:
 * Asymmetric editorial split on warm #f7f4ee plaster ground, calm negative space for
 * Newsreader display typography, subtle interactive Hairline Hub figure + gold
 * delivery-arc stroke beside the primary heading, and guaranteed above-the-fold CTA.
 */
export function HeroSection() {
  const { tenant } = useTenant();

  return (
    <section
      className="mx-auto max-w-[1280px] px-4 pt-6 pb-8 sm:px-6 sm:pt-8 sm:pb-12"
      aria-labelledby="hero-heading"
    >
      <div className="grid overflow-hidden rounded-2xl border border-line bg-surface lg:grid-cols-[1.05fr_0.95fr]">
        <div className="flex flex-col justify-center px-6 py-10 sm:px-10 sm:py-12 lg:px-12 lg:py-14">
          <div className="flex items-center gap-3">
            <span
              className="inline-block h-2 w-2 rounded-full bg-gold"
              aria-hidden="true"
            />
            <p className="text-xs font-medium text-secondary">
              {tenant.name} · Same-day dispatch across {tenant.regionLabel}
            </p>
          </div>

          <div className="relative mt-4 flex items-start justify-between gap-4">
            <h1
              id="hero-heading"
              className="font-serif text-4xl font-normal leading-[1.06] tracking-[-0.02em] text-ink sm:text-5xl lg:text-[54px]"
            >
              Curated everyday finds, delivered across {tenant.regionLabel} today
            </h1>
            <div
              className="hidden h-20 w-20 shrink-0 opacity-85 sm:block"
              aria-hidden="true"
            >
              <Hub
                theme="light"
                intensity={0.45}
                label="Interactive ZipGrip parcel hub line drawing"
                className="h-full w-full"
              />
            </div>
          </div>

          {/* Signature Direction 1 delivery-arc hairline */}
          <svg
            viewBox="0 0 220 14"
            className="mt-3 h-3.5 w-44 text-gold"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M2 11 C 58 2, 148 2, 214 9"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            <circle cx="215" cy="9" r="2.5" fill="var(--zg-accent, #173b82)" />
          </svg>

          <p className="mt-4 max-w-lg text-sm leading-relaxed text-secondary sm:text-base">
            Pantry staples, botanical skincare, supple leather goods, table linens, and hand-tied
            gifts packed in unbleached kraft paper and dispatched directly from our{" "}
            {tenant.regionLabel} hub.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Button asChild variant="primary" size="lg" data-testid="hero-primary-cta">
              <Link to="/shop">
                Explore the collection
                <ArrowRight className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              </Link>
            </Button>
            <Button asChild variant="secondary" size="lg">
              <Link to="/shop/gifting">Send a gift today</Link>
            </Button>
          </div>
        </div>

        <div className="relative min-h-[260px] bg-cream lg:min-h-[460px]">
          <img
            src={HERO_MEDIA.mainHero}
            alt="Sunlit living room table set with ceramics, textiles, and everyday home essentials"
            width={1200}
            height={1100}
            decoding="async"
            className="h-full w-full object-cover"
            fetchPriority="high"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 hidden w-16 bg-gradient-to-r from-surface to-transparent lg:block"
          />
        </div>
      </div>
    </section>
  );
}
