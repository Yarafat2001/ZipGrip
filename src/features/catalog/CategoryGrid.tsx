import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { CATEGORIES } from "@/lib/api/catalogMeta";

export function CategoryGrid() {
  return (
    <section
      className="mx-auto max-w-[1260px] px-4 py-16 sm:px-6 sm:py-20"
      aria-labelledby="worlds-heading"
    >
      <div className="mx-auto mb-10 max-w-2xl text-center">
        <p className="kicker-editorial text-gold-text">Six worlds. Endless little discoveries.</p>
        <h2
          id="worlds-heading"
          className="mt-3 font-sans text-[clamp(2.1rem,4.2vw,3.2rem)] font-medium leading-[1.08] tracking-[-0.02em] text-navy"
        >
          What feels like you today?
        </h2>
        <p className="mx-auto mt-3.5 max-w-xl text-[15.5px] leading-[1.75] text-secondary">
          Explore the things you love, the people you care for and the moments you want to make
          special.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3">
        {CATEGORIES.map((category) => (
          <Link
            key={category.id}
            to={`/shop/${category.id}`}
            className="group relative flex h-60 items-end overflow-hidden bg-charcoal text-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy sm:h-[340px] lg:h-[365px]"
          >
            <img
              src={category.imageUrl}
              alt={category.name}
              width={900}
              height={675}
              loading="lazy"
              decoding="async"
              className="absolute inset-0 h-full w-full object-cover transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.06]"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-t from-[#0b1322]/90 via-[#0b1322]/28 to-transparent"
            />
            <div className="relative z-10 p-4 sm:p-7">
              <p className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-gold-soft sm:text-[11px]">
                {category.kicker}
              </p>
              <h3 className="mt-1.5 font-sans text-[22px] font-medium leading-[1.12] tracking-[-0.01em] text-surface [text-shadow:0_1px_14px_rgba(8,14,26,0.35)] sm:text-[32px]">
                {category.name}
              </h3>
              <span className="mt-2.5 inline-flex items-center gap-1.5 text-xs font-semibold tracking-[0.02em] text-surface sm:text-[13px]">
                Explore this world
                <ArrowRight
                  className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-1"
                  strokeWidth={1.8}
                  aria-hidden="true"
                />
              </span>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
