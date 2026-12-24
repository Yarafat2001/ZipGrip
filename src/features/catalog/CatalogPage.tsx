import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { fetchProducts } from "@/lib/api/client";
import { CATEGORIES, HERO_MEDIA } from "@/lib/api/catalogMeta";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useTenant } from "@/features/tenant/TenantContext";
import { ProductCard } from "./ProductCard";
import { ProductGridSkeleton } from "./ProductGridSkeleton";

export function CatalogPage() {
  const { categoryId } = useParams<{ categoryId?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { tenantId } = useTenant();

  const activeCategory = categoryId ?? "all";
  const categoryMeta = CATEGORIES.find((c) => c.id === activeCategory);
  const [subcategory, setSubcategory] = useState<string>("all");
  const [search, setSearch] = useState<string>(searchParams.get("q") ?? "");

  useEffect(() => {
    setSubcategory("all");
  }, [activeCategory]);

  useEffect(() => {
    const q = searchParams.get("q") ?? "";
    setSearch(q);
  }, [searchParams]);

  const {
    data: products,
    isLoading,
    isFetching,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["products", tenantId, activeCategory, subcategory, search],
    queryFn: () =>
      fetchProducts(tenantId, {
        category: activeCategory,
        subcategory,
        search,
      }),
    placeholderData: keepPreviousData,
  });

  const subcategories = categoryMeta ? categoryMeta.subcategories : [];

  const handleSearchChange = (value: string) => {
    setSearch(value);
    if (value.trim()) setSearchParams({ q: value }, { replace: true });
    else setSearchParams({}, { replace: true });
  };

  const filterButtonClass = (active: boolean) =>
    active
      ? "inline-flex min-h-11 items-center rounded-lg border border-navy bg-navy px-4 py-2 text-xs font-medium text-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy sm:min-h-10"
      : "inline-flex min-h-11 items-center rounded-lg border border-line-strong bg-surface px-4 py-2 text-xs font-medium text-secondary transition-colors hover:bg-cream hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy sm:min-h-10";

  return (
    <div className="mx-auto max-w-[1280px] px-4 py-8 sm:px-6 sm:py-12">
      <div className="relative mb-6 flex h-56 items-center overflow-hidden rounded-2xl border border-line bg-charcoal text-surface sm:h-64">
        <img
          src={categoryMeta?.imageUrl ?? HERO_MEDIA.shopAllHero}
          alt=""
          width={categoryMeta ? 900 : 1400}
          height={categoryMeta ? 675 : 640}
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-overlay/90 via-overlay/60 to-overlay/20"
        />
        <div className="relative z-10 max-w-xl px-6 sm:px-10">
          <p className="text-xs font-medium text-gold-soft">
            {categoryMeta?.kicker ?? "All six curated worlds"}
          </p>
          <h1 className="mt-2 font-serif text-3xl font-normal tracking-[-0.015em] text-surface sm:text-5xl">
            {categoryMeta?.name ?? "The complete collection"}
          </h1>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-surface/95">
            {categoryMeta?.description ??
              "Discover thoughtful everyday finds packed and delivered directly from our local hub."}
          </p>
        </div>
      </div>

      <p className="mb-6 rounded-xl border border-line bg-cream px-5 py-4 text-sm text-secondary">
        {categoryMeta?.audience ??
          "Curated essentials across pantry, skincare, personal style, home, family, and gifting."}
      </p>

      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by subcategory">
          <button
            type="button"
            onClick={() => setSubcategory("all")}
            aria-pressed={subcategory === "all"}
            className={filterButtonClass(subcategory === "all")}
          >
            All
          </button>
          {subcategories.map((sub) => (
            <button
              key={sub}
              type="button"
              onClick={() => setSubcategory(sub)}
              aria-pressed={subcategory === sub}
              className={filterButtonClass(subcategory === sub)}
            >
              {sub}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <label htmlFor="catalog-search" className="sr-only">
            Search
          </label>
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <Input
            id="catalog-search"
            type="search"
            value={search}
            onChange={(e) => handleSearchChange(e.target.value)}
            placeholder="Search"
            maxLength={80}
            autoComplete="off"
            className="h-11 pl-9 sm:h-10"
          />
        </div>
      </div>

      <h2 className="sr-only">Catalog results</h2>
      <p
        className="tabular mb-4 text-xs font-medium text-muted"
        role="status"
        aria-live="polite"
        data-testid="result-count"
      >
        {isLoading
          ? "Loading products"
          : isFetching
            ? "Updating products"
            : `${products?.length ?? 0} products to discover`}
      </p>

      {isLoading ? (
        <ProductGridSkeleton count={8} />
      ) : isError && !products ? (
        <div role="alert" className="rounded-xl border border-line bg-cream px-6 py-16 text-center">
          <p className="font-serif text-xl text-ink">We couldn&apos;t load these products</p>
          <p className="mt-1 text-sm text-secondary">
            Check your connection and try again.
          </p>
          <Button variant="primary" className="mt-5" onClick={() => void refetch()}>
            Try again
          </Button>
        </div>
      ) : products && products.length > 0 ? (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4" data-testid="shop-product-grid">
          {products.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-line bg-cream py-16 text-center">
          <p className="font-serif text-xl text-ink">No matching finds</p>
          <p className="mt-1 text-sm text-secondary">
            Try clearing your search or selecting another subcategory.
          </p>
        </div>
      )}
    </div>
  );
}
