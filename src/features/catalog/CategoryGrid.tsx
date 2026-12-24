import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { CATEGORIES } from "@/lib/api/catalogMeta";

export function CategoryGrid() {
  return (
    <section
      className="mx-auto max-w-[1280px] px-4 py-12 sm:px-6 sm:py-16"
      aria-labelledby="worlds-heading"
    >
      <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-medium text-gold-text">Six curated worlds</p>
          <h2
            id="worlds-heading"
            className="mt-2 font-serif text-3xl font-normal tracking-[-0.015em] text-ink sm:text-4xl"
          >
            Shop by room, ritual, or occasion
          </h2>
        </div>
        <Link
          to="/shop"
          className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-navy hover:underline"
        >
          Browse all 21 items
          <ArrowRight className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
        </Link>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
        {CATEGORIES.map((category) => (
          <Link
            key={category.id}
            to={`/shop/${category.id}`}
            className="group relative flex h-56 items-end overflow-hidden rounded-xl border border-line bg-charcoal text-surface transition-colors duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy sm:h-72"
          >
            <img
              src={category.imageUrl}
              alt={category.name}
              width={900}
              height={675}
              loading="lazy"
              decoding="async"
              className="absolute inset-0 h-full w-full object-cover"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-t from-overlay/90 via-overlay/35 to-overlay/5"
            />
            <div className="relative z-10 p-4 sm:p-6">
              <p className="text-xs font-medium text-gold-soft">{category.kicker}</p>
              <h3 className="mt-1 font-serif text-xl font-normal leading-tight text-surface sm:text-2xl">
                {category.name}
              </h3>
              <span className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-surface/95">
                Explore collection
                <ArrowRight
                  className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
                  strokeWidth={1.5}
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
