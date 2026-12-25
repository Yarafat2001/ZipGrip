import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { CATEGORIES } from "@/lib/api/catalogMeta";

export function CategoryGrid() {
  return (
    <section
      className="mx-auto max-w-[1260px] px-4 py-14 sm:px-6 sm:py-20"
      aria-labelledby="worlds-heading"
      data-testid="category-grid-section"
    >
      <div className="mx-auto mb-10 max-w-2xl text-center">
        <p className="kicker-editorial text-navy">Six worlds · Endless discoveries</p>
        <h2
          id="worlds-heading"
          className="mt-2.5 font-serif text-[clamp(2rem,4vw,3.1rem)] font-medium leading-[1.08] tracking-[-0.02em] text-ink"
        >
          What feels like you today?
        </h2>
        <p className="mx-auto mt-3 max-w-xl font-sans text-[15px] leading-[1.7] text-secondary">
          Explore the things you love, the people you care for, and the moments you want to make
          special.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3">
        {CATEGORIES.map((category) => (
          <Link
            key={category.id}
            to={`/shop/${category.id}`}
            data-testid={`category-card-${category.id}`}
            className="group relative flex h-52 items-end overflow-hidden rounded-xl bg-charcoal text-[#fdfbf7] transition-all duration-300 dark:ring-1 dark:ring-white/10 dark:hover:ring-[#f0c400]/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy sm:h-[320px] lg:h-[345px]"
          >
            <img
              src={category.imageUrl}
              alt={category.name}
              width={900}
              height={675}
              loading="eager"
              decoding="async"
              referrerPolicy="no-referrer"
              className="absolute inset-0 h-full w-full object-cover transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.05]"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-t from-[#0b1322]/90 via-[#0b1322]/32 to-transparent"
            />
            <div className="relative z-10 p-3.5 sm:p-6">
              <p className="font-sans text-[10px] font-semibold uppercase tracking-[0.12em] text-gold-soft sm:text-[11px]">
                {category.kicker}
              </p>
              <h3 className="mt-1 font-serif text-[19px] font-medium leading-[1.14] tracking-[-0.01em] text-[#fdfbf7] sm:mt-1.5 sm:text-[28px] lg:text-[31px]">
                {category.name}
              </h3>
              <span className="mt-2 inline-flex items-center gap-1.5 font-sans text-xs font-semibold text-[#fdfbf7]/95 sm:text-[13px]">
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
