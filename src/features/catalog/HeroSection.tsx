import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { HERO_MEDIA } from "@/lib/api/catalogMeta";

/**
 * Unobstructed editorial hero for Direction 1 (Dhaka Morning Parcel).
 */
export function HeroSection() {
  return (
    <section
      className="mx-auto max-w-[1340px] px-3 pt-4 pb-2 sm:px-6 sm:pt-5"
      aria-labelledby="hero-heading"
    >
      <div className="relative flex min-h-[450px] items-end overflow-hidden rounded-2xl bg-overlay text-[#fdfbf7] dark:ring-1 dark:ring-white/10 dark:shadow-[0_24px_64px_rgba(2,5,16,0.65)] sm:min-h-[520px] md:min-h-[550px] md:items-center lg:h-[min(620px,50vw)]">
        <img
          src={HERO_MEDIA.mainHero}
          alt="Sunlit living room table set with ceramics, textiles, and everyday home essentials"
          width={1400}
          height={1000}
          decoding="async"
          fetchPriority="high"
          referrerPolicy="no-referrer"
          className="hero-slow-zoom absolute inset-0 h-full w-full object-cover object-center"
        />

        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#0b1322]/90 via-[#0b1322]/52 to-[#0b1322]/15 md:bg-gradient-to-r md:from-[#0b1322]/88 md:via-[#0b1322]/48 md:to-transparent"
        />

        <div className="relative z-10 w-full max-w-xl px-6 py-10 sm:px-10 md:ml-[5%] md:py-14">
          <p className="kicker-editorial text-gold-soft">A world of little pleasures</p>

          <h1
            id="hero-heading"
            className="mt-4 font-serif text-[clamp(2.45rem,5.2vw,4.5rem)] font-medium leading-[1.04] tracking-[-0.022em] text-[#fdfbf7]"
          >
            For all the ways you are.
          </h1>

          <p className="mt-4 max-w-[445px] font-sans text-[15px] font-normal leading-[1.75] text-[#f4f0e8]">
            For the moments you make, the people you love, the rituals you cherish, and the life
            you are building. Find something thoughtful delivered to your door.
          </p>

          <div className="mt-7 flex flex-wrap items-center gap-3">
            <Button asChild variant="light" size="lg" data-testid="hero-primary-cta">
              <Link to="/shop">
                Discover your ZipGrip world
                <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </div>

        <p className="pointer-events-none absolute bottom-7 right-9 z-10 hidden font-serif text-[19px] italic tracking-[0.01em] text-[#fdfbf7]/90 xl:block">
          A little joy belongs in every day.
        </p>
      </div>
    </section>
  );
}
