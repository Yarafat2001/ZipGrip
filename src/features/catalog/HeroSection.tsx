import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { HERO_MEDIA } from "@/lib/api/catalogMeta";

/**
 * Full-bleed framed editorial hero aligned with the ZipGrip prototype.
 * Uses the self-hosted hero photography with a deep scrim for WCAG AA legibility
 * and gentle compositor-only motion honoring prefers-reduced-motion.
 */
export function HeroSection() {
  return (
    <section
      className="mx-auto max-w-[1340px] px-3 pt-4 pb-2 sm:px-6 sm:pt-5"
      aria-labelledby="hero-heading"
    >
      <div className="relative flex min-h-[490px] items-end overflow-hidden bg-overlay text-surface sm:min-h-[540px] md:min-h-[580px] md:items-center lg:h-[min(660px,54vw)]">
        <img
          src={HERO_MEDIA.mainHero}
          alt="Sunlit living room table set with ceramics, textiles, and everyday home essentials"
          width={1400}
          height={1000}
          decoding="async"
          fetchPriority="high"
          className="hero-slow-zoom absolute inset-0 h-full w-full object-cover object-center"
        />

        {/* Deep directional scrim ensuring >= 8:1 contrast for crisp luxury hero copy */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#0b1322]/92 via-[#0b1322]/56 to-[#0b1322]/18 md:bg-gradient-to-r md:from-[#0b1322]/90 md:via-[#0b1322]/52 md:to-transparent"
        />

        <div className="relative z-10 w-full max-w-xl px-6 py-12 sm:px-10 md:ml-[6%] md:py-16">
          <p className="kicker-editorial text-gold-soft">A world of little pleasures</p>

          <h1
            id="hero-heading"
            className="mt-5 font-sans text-[clamp(2.7rem,5.8vw,4.9rem)] font-medium leading-[1.04] tracking-[-0.022em] text-surface [text-shadow:0_2px_20px_rgba(8,14,26,0.35)]"
          >
            For all the ways you are.
          </h1>

          <p className="mt-5 max-w-[445px] text-[15.5px] font-normal leading-[1.78] text-[#f9f6f0]">
            For the moments you make, the people you love, the rituals you cherish and the woman
            you are becoming. Find a little something that feels like you.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Button asChild variant="light" size="lg" data-testid="hero-primary-cta">
              <Link to="/shop">
                Discover your ZipGrip world
                <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </div>

        <p className="pointer-events-none absolute bottom-8 right-10 z-10 hidden font-sans text-[19px] font-medium italic tracking-[0.01em] text-surface [text-shadow:0_1px_12px_rgba(8,14,26,0.45)] xl:block">
          A little joy belongs in every day.
        </p>
      </div>
    </section>
  );
}
