import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { fetchProducts } from "@/lib/api/client";
import { CATEGORIES, FEATURED_SLUGS, productQueryKey } from "@/lib/api/catalogMeta";
import { EDITORIAL_MEDIA } from "@/lib/mediaAssets";
import { subscribeToCircle } from "@/lib/api/concierge";
import { ApiProblemError } from "@/lib/api/problemDetails";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { HeroSection } from "@/features/catalog/HeroSection";
import { CategoryGrid } from "@/features/catalog/CategoryGrid";
import { ProductCard } from "@/features/catalog/ProductCard";
import { ProductGridSkeleton } from "@/features/catalog/ProductGridSkeleton";
import { BundlesSection } from "@/features/bundles/BundlesSection";
import { useTenant } from "@/features/tenant/TenantContext";
import { cn } from "@/lib/utils";

interface JournalStory {
  id: string;
  img: string;
  alt: string;
  tag: string;
  readTime: string;
  title: string;
  body: string;
  pullQuote: string;
  paragraphs: string[];
  to: string;
  ctaLabel: string;
}

const JOURNAL_STORIES: readonly JournalStory[] = [
  {
    id: "gourmet-life",
    img: EDITORIAL_MEDIA.journalGourmet,
    alt: "Stoneware bowl filled with Dutch cocoa powder beside flaky sea salt and folded natural linen",
    tag: "The gourmet life",
    readTime: "3 min read",
    title: "Making ordinary moments delicious.",
    body: "Small rituals, new ingredients, and the joy of creating something with your own hands.",
    pullQuote: "A Sunday afternoon needs little more than warm cacao, good vanilla, and time.",
    paragraphs: [
      "The quietest luxuries rarely arrive in grand gestures — they live in the tin of Dutch-process cocoa waiting on the top shelf, the scent of Madagascar vanilla drifting from a warm kitchen, and the ceramic bowl pulled out for unhurried guests.",
      "Our Gourmet Kitchen edit brings together small-batch pantry staples chosen for flavor clarity and everyday versatility. Whisk them into weekend cakes, gift a tin alongside a handwritten recipe card, or simply keep a quiet tea ritual waiting for 4 p.m.",
    ],
    to: "/shop/gourmet",
    ctaLabel: "Shop Gourmet Kitchen",
  },
  {
    id: "self-care-edit",
    img: EDITORIAL_MEDIA.journalSelfCare,
    alt: "Minimalist amber apothecary bottles arranged on a carved limestone tray beside a cream cotton towel",
    tag: "The self-care edit",
    readTime: "4 min read",
    title: "Make a little room for yourself.",
    body: "Simple ways to bring more calm intention into your morning and evening rituals.",
    pullQuote: "Care feels most restorative when it asks for five calm minutes, not an overhaul.",
    paragraphs: [
      "Between busy mornings and late evenings, our skin and senses carry the pace of the day. Replacing cluttered shelves with two or three tactile essentials turns a rushed routine into a pause you look forward to.",
      "Pair our Hydrating Face Serum with a soft veil of Nourishing Face Cream, finish with a whisper of signature parfum, and let a botanical candle mark the shift from workday to rest.",
    ],
    to: "/shop/beauty",
    ctaLabel: "Shop Beauty & Care",
  },
  {
    id: "motherhood-family",
    img: EDITORIAL_MEDIA.journalFamily,
    alt: "Beechwood stacking blocks beside an open linen-bound family album on sunlit oak floorboards",
    tag: "Motherhood & family",
    readTime: "3 min read",
    title: "For the beautiful chaos of growing together.",
    body: "Little ideas for family life, children, keepsakes, and moments worth remembering.",
    pullQuote: "The seasons move quickly — keep tactile things that slow the room down.",
    paragraphs: [
      "Family homes deserve objects built to last through sticky fingers, bedtime stories, and spontaneous living-room forts. From GOTS organic newborn sets to smooth beechwood blocks, every piece in Mom & Kids is selected for warmth and durability.",
      "Start a Linen Family Memory Journal to capture one small note each week, and pair it with an organiser tote designed to keep every errand effortless.",
    ],
    to: "/shop/momkids",
    ctaLabel: "Shop Mom & Kids",
  },
];

const FEATURED_TABS = [
  { id: "all", label: "Featured" },
  ...CATEGORIES.map((c) => ({ id: c.id, label: c.shortName })),
] as const;

export function HomePage() {
  const { tenantId } = useTenant();
  const [activeTab, setActiveTab] = useState<string>("all");
  const [activeStory, setActiveStory] = useState<JournalStory | null>(null);

  const [circleEmail, setCircleEmail] = useState("");
  const [circleStatus, setCircleStatus] = useState("");
  const [circleState, setCircleState] = useState<"idle" | "submitting" | "success" | "error">("idle");
  const [showCircleForm, setShowCircleForm] = useState(false);

  const {
    data: products,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: productQueryKey(tenantId),
    queryFn: () => fetchProducts(tenantId),
    staleTime: 60_000,
  });

  const featuredProducts = FEATURED_SLUGS.map((slug) =>
    products?.find((p) => p.slug === slug)
  ).filter((p): p is NonNullable<typeof p> => Boolean(p));

  const visibleProducts =
    activeTab === "all"
      ? featuredProducts
      : (products ?? []).filter((p) => p.categoryId === activeTab).slice(0, 8);

  const handleCircleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = circleEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed)) {
      setCircleState("error");
      setCircleStatus("Please enter a valid email address.");
      return;
    }

    setCircleState("submitting");
    setCircleStatus("");
    try {
      const result = await subscribeToCircle(tenantId, trimmed);
      setCircleEmail("");
      setCircleState("success");
      setCircleStatus(result.message);
    } catch (err) {
      setCircleState("error");
      setCircleStatus(
        err instanceof ApiProblemError
          ? err.message
          : "We couldn't save your email right now. Please try again."
      );
    }
  };

  return (
    <>
      <HeroSection />
      <CategoryGrid />

      {/* Editorial Brand Story */}
      <section
        aria-labelledby="story-heading"
        className="mx-auto max-w-[1260px] px-4 py-10 sm:px-6 sm:py-14"
      >
        <div className="grid items-stretch overflow-hidden rounded-2xl border border-line bg-surface dark:border-[#342c24] dark:shadow-[0_22px_58px_rgba(4,3,2,0.56)] md:grid-cols-[5fr_6fr]">
          <div className="relative aspect-[4/3] w-full overflow-hidden bg-cream md:aspect-auto md:h-full md:min-h-[360px]">
            <img
              src={EDITORIAL_MEDIA.storyEditorial}
              alt="Kraft-wrapped ivory and blush garden roses beside a linen notebook and morning coffee on warm travertine"
              width={900}
              height={675}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover object-center"
            />
          </div>
          <div className="flex flex-col items-start justify-center px-6 py-8 sm:px-10 sm:py-12 lg:px-14">
            <p className="kicker-editorial text-navy">A note to yourself</p>
            <h2
              id="story-heading"
              className="mt-2.5 max-w-md font-serif text-[clamp(1.85rem,3vw,2.5rem)] font-medium leading-[1.12] tracking-[-0.02em] text-ink"
            >
              You don&apos;t have to be just one thing.
            </h2>
            <p className="mt-3 max-w-md font-sans text-[15px] leading-[1.75] text-secondary sm:text-base">
              You can love beautiful things, build a home, follow a dream, care for your family,
              make time for yourself, and start something new. There is room for every side of you
              here.
            </p>
            <Button asChild variant="primary" size="md" className="mt-6">
              <Link to="/shop">
                Explore the collection
                <ArrowRight className="h-4 w-4" strokeWidth={1.7} aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </div>
      </section>

      {/* Featured Collection with Interactive World Filter Tabs */}
      <section
        className="mx-auto max-w-[1260px] px-3 py-14 sm:px-6 sm:py-20"
        aria-labelledby="featured-heading"
        data-testid="featured-products-section"
      >
        <div className="mx-auto mb-8 max-w-2xl text-center">
          <p className="kicker-editorial text-navy">Little things worth loving</p>
          <h2
            id="featured-heading"
            className="mt-2.5 font-serif text-[clamp(2rem,4vw,3.15rem)] font-medium leading-[1.08] tracking-[-0.02em] text-ink"
          >
            Something for your everyday.
          </h2>
          <p className="mx-auto mt-3 font-sans text-[15px] leading-[1.7] text-secondary sm:text-base">
            A few thoughtful finds from across our collection.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Filter featured collection by world"
          className="mb-8 flex items-center justify-start gap-1.5 overflow-x-auto pb-2 sm:mb-10 sm:flex-wrap sm:justify-center sm:gap-2.5 sm:overflow-visible sm:pb-0"
        >
          {FEATURED_TABS.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "shrink-0 whitespace-nowrap border-b-2 px-4 py-2.5 font-sans text-sm tracking-[0.01em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy",
                  isActive
                    ? "border-gold font-semibold text-navy-deep"
                    : "border-transparent font-medium text-secondary hover:border-line-strong hover:text-navy"
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {isLoading ? (
          <ProductGridSkeleton count={8} />
        ) : isError ? (
          <div
            role="alert"
            className="rounded-xl border border-line bg-surface px-6 py-12 text-center"
          >
            <p className="font-serif text-xl font-medium text-ink">We couldn&apos;t load the collection</p>
            <p className="mt-1 font-sans text-sm text-secondary">
              Check your connection and try again.
            </p>
            <Button variant="primary" className="mt-5" onClick={() => void refetch()}>
              Try again
            </Button>
          </div>
        ) : visibleProducts.length === 0 ? (
          <div className="rounded-xl border border-line bg-surface px-6 py-12 text-center">
            <p className="font-serif text-xl font-medium text-ink">New finds are on the way</p>
            <p className="mt-1 font-sans text-sm text-secondary">
              Browse the full collection while we restock this shelf.
            </p>
            {activeTab !== "all" && (
              <Button variant="secondary" size="sm" className="mt-4" onClick={() => setActiveTab("all")}>
                Show all featured
              </Button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:gap-6 lg:grid-cols-4">
            {visibleProducts.map((product) => (
              <ProductCard key={product.id} product={product} eager />
            ))}
          </div>
        )}

        <div className="mt-10 text-center">
          <Button asChild variant="secondary" size="lg">
            <Link to={activeTab === "all" ? "/shop" : `/shop/${activeTab}`}>
              {activeTab === "all"
                ? "Explore everything"
                : `Explore ${FEATURED_TABS.find((t) => t.id === activeTab)?.label ?? "world"}`}
              <ArrowRight className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </section>

      <BundlesSection />

      {/* ZipGrip Circle VIP Newsletter */}
      <section
        className="bg-cream-gold px-4 py-16 text-center sm:py-20"
        aria-labelledby="circle-heading"
      >
        <div className="mx-auto max-w-xl">
          <p className="kicker-editorial text-navy">The ZipGrip Circle</p>
          <h2
            id="circle-heading"
            className="mt-2.5 font-serif text-[clamp(2rem,4vw,2.9rem)] font-medium leading-[1.1] tracking-[-0.02em] text-ink"
          >
            A place for every side of you.
          </h2>
          <p className="mt-4 font-sans text-[15px] leading-[1.75] text-secondary sm:text-base">
            Discover new favourites, share little inspirations, celebrate everyday moments, and find
            ideas from a community built around unhurried living.
          </p>

          {!showCircleForm ? (
            <Button
              type="button"
              variant="primary"
              size="lg"
              className="mt-7"
              onClick={() => setShowCircleForm(true)}
            >
              Join the ZipGrip Circle
            </Button>
          ) : circleState === "success" ? (
            <div
              role="status"
              aria-live="polite"
              className="mx-auto mt-7 flex max-w-md flex-col items-center gap-2 rounded-xl border border-line-strong bg-surface px-6 py-5"
            >
              <CheckCircle2 className="h-6 w-6 text-navy" strokeWidth={1.8} aria-hidden="true" />
              <p className="font-sans text-sm font-medium text-ink">{circleStatus}</p>
            </div>
          ) : (
            <form
              onSubmit={(e) => void handleCircleSubmit(e)}
              className="mx-auto mt-7 flex max-w-md flex-col gap-2.5 sm:flex-row"
              noValidate
            >
              <label htmlFor="circle-email" className="sr-only">
                Email address for ZipGrip Circle
              </label>
              <Input
                id="circle-email"
                type="email"
                value={circleEmail}
                onChange={(e) => {
                  setCircleEmail(e.target.value);
                  if (circleState === "error") {
                    setCircleState("idle");
                    setCircleStatus("");
                  }
                }}
                placeholder="you@example.com"
                autoComplete="email"
                maxLength={256}
                disabled={circleState === "submitting"}
                className="flex-1 rounded-full border-line-strong bg-surface px-5"
              />
              <Button
                type="submit"
                variant="primary"
                size="lg"
                disabled={circleState === "submitting"}
              >
                {circleState === "submitting" ? "Joining…" : "Join"}
              </Button>
            </form>
          )}

          {circleState !== "success" && (
            <p
              className={
                circleState === "error"
                  ? "mt-3 min-h-5 text-xs font-medium text-danger"
                  : "mt-3 min-h-5 text-xs font-medium text-navy"
              }
              role={circleState === "error" ? "alert" : "status"}
              aria-live="polite"
            >
              {circleStatus}
            </p>
          )}
        </div>
      </section>

      {/* The Journal */}
      <section
        className="mx-auto max-w-[1260px] px-4 py-16 sm:px-6 sm:py-20"
        aria-labelledby="journal-heading"
      >
        <div className="mx-auto mb-10 max-w-2xl text-center">
          <p className="kicker-editorial text-navy">The journal</p>
          <h2
            id="journal-heading"
            className="mt-2.5 font-serif text-[clamp(2rem,4vw,3.1rem)] font-medium leading-[1.08] tracking-[-0.02em] text-ink"
          >
            Stories for the life you live.
          </h2>
          <p className="mx-auto mt-3 font-sans text-[15px] leading-[1.7] text-secondary sm:text-base">
            Ideas, rituals, little discoveries, and inspiration for everyday living.
          </p>
        </div>

        <div className="grid gap-7 md:grid-cols-3">
          {JOURNAL_STORIES.map((article) => (
            <article key={article.id} className="group flex flex-col">
              <button
                type="button"
                onClick={() => setActiveStory(article)}
                className="block aspect-[4/3] w-full overflow-hidden rounded-xl bg-cream text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy"
                aria-label={`Read story: ${article.title}`}
              >
                <img
                  src={article.img}
                  alt={article.alt}
                  width={720}
                  height={540}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.03]"
                />
              </button>
              <div className="mt-4 flex items-center gap-2 font-sans text-[13px] font-medium text-muted">
                <span className="text-navy">{article.tag}</span>
                <span aria-hidden="true">·</span>
                <span>{article.readTime}</span>
              </div>
              <h3 className="mt-2 font-serif text-[23px] font-medium leading-[1.24] tracking-[-0.01em] text-ink">
                <button
                  type="button"
                  onClick={() => setActiveStory(article)}
                  className="text-left transition-colors hover:text-navy hover:underline focus-visible:outline-2 focus-visible:outline-navy"
                >
                  {article.title}
                </button>
              </h3>
              <p className="mt-2 font-sans text-[15px] leading-[1.7] text-secondary">{article.body}</p>
              <div className="mt-auto pt-4">
                <button
                  type="button"
                  onClick={() => setActiveStory(article)}
                  className="inline-flex items-center gap-1.5 font-sans text-[13.5px] font-semibold tracking-[0.02em] text-navy transition-colors hover:text-navy-dark focus-visible:outline-2 focus-visible:outline-navy"
                >
                  Read story
                  <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" strokeWidth={1.8} aria-hidden="true" />
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Editorial Journal Reader Dialog */}
      <Dialog open={Boolean(activeStory)} onOpenChange={(open) => !open && setActiveStory(null)}>
        <DialogContent
          side="center"
          className="max-h-[90dvh] w-[min(680px,calc(100vw-1.5rem))] overflow-y-auto p-0"
        >
          {activeStory && (
            <>
              <div className="relative aspect-[16/9] w-full overflow-hidden bg-cream">
                <img
                  src={activeStory.img}
                  alt={activeStory.alt}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              </div>
              <div className="p-6 sm:p-8">
                <div className="flex flex-wrap items-center gap-2 font-sans text-xs font-medium text-muted">
                  <span className="text-navy">{activeStory.tag}</span>
                  <span aria-hidden="true">·</span>
                  <span>{activeStory.readTime}</span>
                </div>
                <DialogTitle className="mt-3 font-serif text-[clamp(1.75rem,3vw,2.35rem)] font-medium leading-[1.15] text-ink">
                  {activeStory.title}
                </DialogTitle>
                <DialogDescription className="sr-only">{activeStory.body}</DialogDescription>

                <blockquote className="my-5 border-y border-line py-4 font-serif text-[19px] italic leading-[1.45] text-navy-deep">
                  &ldquo;{activeStory.pullQuote}&rdquo;
                </blockquote>

                <div className="space-y-4 font-sans text-[15px] leading-[1.8] text-secondary">
                  {activeStory.paragraphs.map((para, idx) => (
                    <p key={idx}>{para}</p>
                  ))}
                </div>

                <div className="mt-7 flex flex-wrap items-center justify-end gap-3 border-t border-line pt-5">
                  <Button variant="secondary" onClick={() => setActiveStory(null)}>
                    Close
                  </Button>
                  <Button asChild variant="primary" onClick={() => setActiveStory(null)}>
                    <Link to={activeStory.to}>
                      {activeStory.ctaLabel}
                      <ArrowRight className="h-4 w-4" strokeWidth={1.7} aria-hidden="true" />
                    </Link>
                  </Button>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
