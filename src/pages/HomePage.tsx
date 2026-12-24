import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { fetchProducts } from "@/lib/api/client";
import { CATEGORIES, FEATURED_SLUGS, HERO_MEDIA } from "@/lib/api/catalogMeta";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { HeroSection } from "@/features/catalog/HeroSection";
import { CategoryGrid } from "@/features/catalog/CategoryGrid";
import { ProductCard } from "@/features/catalog/ProductCard";
import { ProductGridSkeleton } from "@/features/catalog/ProductGridSkeleton";
import { BundlesSection } from "@/features/bundles/BundlesSection";
import { useTenant } from "@/features/tenant/TenantContext";

export function HomePage() {
  const { tenantId } = useTenant();
  const [circleEmail, setCircleEmail] = useState("");
  const [circleStatus, setCircleStatus] = useState("");

  const {
    data: products,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["products", tenantId, "all"],
    queryFn: () => fetchProducts(tenantId),
    staleTime: 60_000,
  });

  const featuredProducts = FEATURED_SLUGS.map((slug) =>
    products?.find((p) => p.slug === slug)
  ).filter((p): p is NonNullable<typeof p> => Boolean(p));

  const handleCircleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(circleEmail.trim())) {
      setCircleStatus("Please enter a valid email address.");
      return;
    }
    setCircleEmail("");
    setCircleStatus("Subscribed to ZipGrip Circle updates.");
  };

  return (
    <>
      <HeroSection />
      <CategoryGrid />
      <BundlesSection />

      <section
        className="mx-auto max-w-[1280px] px-4 py-12 sm:px-6 sm:py-16"
        aria-labelledby="story-heading"
      >
        <div className="grid overflow-hidden rounded-2xl border border-line bg-surface md:grid-cols-2">
          <img
            src={HERO_MEDIA.storyEditorial}
            alt="Kraft-wrapped seasonal bouquet, handwritten note and morning coffee on a cream table"
            width={800}
            height={600}
            loading="lazy"
            decoding="async"
            className="h-64 w-full object-cover md:h-full md:min-h-[380px]"
          />
          <div className="flex flex-col items-start justify-center p-8 sm:p-12">
            <p className="text-xs font-medium text-gold-text">Packed with care</p>
            <h2
              id="story-heading"
              className="mt-2 font-serif text-3xl font-normal leading-tight tracking-[-0.015em] text-ink sm:text-4xl"
            >
              One parcel for the kitchen, home, and people you care for
            </h2>
            <p className="mt-3 max-w-md text-sm leading-relaxed text-secondary">
              Instead of juggling five separate shops and delivery windows, ZipGrip brings baking
              ingredients, botanical skincare, leather essentials, and fresh bouquets together in
              one dependable drop.
            </p>
            <Button asChild variant="secondary" size="lg" className="mt-6">
              <Link to="/shop">
                Browse the full catalog
                <ArrowRight className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </div>
      </section>

      <section
        className="mx-auto max-w-[1280px] px-4 py-12 sm:px-6 sm:py-16"
        aria-labelledby="featured-heading"
      >
        <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-medium text-gold-text">Popular this week</p>
            <h2
              id="featured-heading"
              className="mt-2 font-serif text-3xl font-normal tracking-[-0.015em] text-ink sm:text-4xl"
            >
              Everyday favourites from all six worlds
            </h2>
          </div>
          <Button asChild variant="outline" size="md">
            <Link to="/shop">View all products</Link>
          </Button>
        </div>

        {isLoading ? (
          <ProductGridSkeleton count={8} />
        ) : isError ? (
          <div
            role="alert"
            className="rounded-xl border border-line bg-cream px-6 py-12 text-center"
          >
            <p className="font-serif text-xl text-ink">We couldn&apos;t load the collection</p>
            <p className="mt-1 text-sm text-secondary">
              Check your connection and try again.
            </p>
            <Button variant="primary" className="mt-5" onClick={() => void refetch()}>
              Try again
            </Button>
          </div>
        ) : featuredProducts.length === 0 ? (
          <div className="rounded-xl border border-line bg-cream px-6 py-12 text-center">
            <p className="font-serif text-xl text-ink">New finds are on the way</p>
            <p className="mt-1 text-sm text-secondary">
              Browse the full collection while we restock this shelf.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {featuredProducts.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        )}
      </section>

      <section
        className="border-y border-line bg-cream px-4 py-16 text-center"
        aria-labelledby="circle-heading"
      >
        <div className="mx-auto max-w-xl">
          <p className="text-xs font-medium text-gold-text">ZipGrip Circle</p>
          <h2
            id="circle-heading"
            className="mt-2 font-serif text-3xl font-normal tracking-[-0.015em] text-ink sm:text-4xl"
          >
            Seasonal drops and quiet gift notes
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-secondary">
            Receive restock alerts on small-batch pantry staples and early access to curated gift
            bundles.
          </p>
          <form
            onSubmit={handleCircleSubmit}
            className="mx-auto mt-6 flex max-w-md flex-col gap-2 sm:flex-row"
            noValidate
          >
            <label htmlFor="circle-email" className="sr-only">
              Email address for ZipGrip Circle
            </label>
            <Input
              id="circle-email"
              type="email"
              value={circleEmail}
              onChange={(e) => setCircleEmail(e.target.value)}
              placeholder="you@example.com"
              autoComplete="email"
              maxLength={256}
              className="flex-1"
            />
            <Button type="submit" variant="primary" size="md">
              Subscribe
            </Button>
          </form>
          <p
            className={
              circleStatus.startsWith("Please")
                ? "mt-3 min-h-5 text-xs font-medium text-danger"
                : "mt-3 min-h-5 text-xs font-medium text-navy"
            }
            role={circleStatus.startsWith("Please") ? "alert" : "status"}
            aria-live="polite"
          >
            {circleStatus}
          </p>
        </div>
      </section>

      <section
        className="mx-auto max-w-[1280px] px-4 py-14 sm:px-6 sm:py-16"
        aria-labelledby="journal-heading"
      >
        <div className="mb-8">
          <p className="text-xs font-medium text-gold-text">The journal</p>
          <h2
            id="journal-heading"
            className="mt-2 font-serif text-3xl font-normal tracking-[-0.015em] text-ink sm:text-4xl"
          >
            Notes on home rituals and gifting
          </h2>
        </div>

        <div className="grid gap-6 md:grid-cols-3">
          {[
            {
              img: CATEGORIES[0]!.imageUrl,
              alt: "Baking ingredients, cocoa and ceramic bowls on a warm cream counter",
              tag: "The gourmet life",
              title: "Making ordinary mornings delicious",
              body: "Small rituals, fresh ingredients and the quiet joy of baking something from scratch.",
            },
            {
              img: CATEGORIES[1]!.imageUrl,
              alt: "Curated minimalist skincare and beauty essentials on cream linen",
              tag: "The self-care edit",
              title: "Make a little room for yourself",
              body: "Simple ways to bring calm and steadiness into morning and evening skincare routines.",
            },
            {
              img: HERO_MEDIA.journalFamily,
              alt: "Warm family reading and play moment at home",
              tag: "Motherhood and family",
              title: "For the days of growing together",
              body: "Thoughtful wooden toys, organic muslin, and keepsake journals chosen for family life.",
            },
          ].map((article) => (
            <article key={article.tag}>
              <img
                src={article.img}
                alt={article.alt}
                width={720}
                height={540}
                loading="lazy"
                decoding="async"
                className="h-56 w-full rounded-xl border border-line object-cover"
              />
              <p className="mt-4 text-xs font-medium text-gold-text">{article.tag}</p>
              <h3 className="mt-1 font-serif text-xl font-normal leading-snug text-ink">
                {article.title}
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-secondary">{article.body}</p>
            </article>
          ))}
        </div>
      </section>
    </>
  );
}
