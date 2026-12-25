import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Search, SlidersHorizontal, X } from "lucide-react";
import { fetchProducts } from "@/lib/api/client";
import { CATEGORIES, HERO_MEDIA, productQueryKey } from "@/lib/api/catalogMeta";
import {
  ARTISAN_MATERIALS,
  GOLD_FINISHES,
  PRICE_PRESETS,
  SORT_OPTIONS,
  applyCatalogFilters,
  countActiveFilters,
  countFacetOptions,
  isCatalogSortId,
  parseFilterStateFromParams,
  type ArtisanMaterialId,
  type CatalogFilterState,
  type CatalogSortId,
  type GoldFinishId,
  type PricePresetId,
} from "@/lib/catalogFilters";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useTenant } from "@/features/tenant/TenantContext";
import { cn, formatMoney } from "@/lib/utils";
import { CatalogFilterSidebar } from "./CatalogFilterSidebar";
import { ProductCard } from "./ProductCard";
import { ProductGridSkeleton } from "./ProductGridSkeleton";

export function CatalogPage() {
  const { categoryId } = useParams<{ categoryId?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { tenantId, tenant } = useTenant();

  const activeCategory = categoryId ?? "all";
  const categoryMeta = CATEGORIES.find((c) => c.id === activeCategory);
  const [subcategory, setSubcategory] = useState<string>("all");
  const [search, setSearch] = useState<string>(searchParams.get("q") ?? "");
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const filters = useMemo<CatalogFilterState>(
    () => parseFilterStateFromParams(searchParams),
    [searchParams]
  );

  useEffect(() => {
    setSubcategory("all");
  }, [activeCategory]);

  useEffect(() => {
    setSearch(searchParams.get("q") ?? "");
  }, [searchParams]);

  const updateParams = useCallback(
    (mutator: (next: URLSearchParams) => void) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          mutator(next);
          return next;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );

  // One shared, cached full-catalog request per tenant. Category, subcategory and
  // search filter client-side instantly, so switching views never re-fetches or flickers.
  const {
    data: rawProducts,
    isLoading,
    isFetching,
    isError,
    refetch,
  } = useQuery({
    queryKey: productQueryKey(tenantId),
    queryFn: () => fetchProducts(tenantId),
    staleTime: 60_000,
  });

  const baseProducts = useMemo(() => {
    const all = rawProducts ?? [];
    const catLower = activeCategory.toLowerCase();
    const subLower = subcategory.toLowerCase();
    const query = search.trim().toLowerCase();
    return all.filter((product) => {
      if (catLower !== "all" && product.categoryId.toLowerCase() !== catLower) return false;
      if (subLower !== "all" && product.subcategory.toLowerCase() !== subLower) return false;
      if (
        query &&
        !`${product.name} ${product.description} ${product.tag} ${product.subcategory}`
          .toLowerCase()
          .includes(query)
      ) {
        return false;
      }
      return true;
    });
  }, [rawProducts, activeCategory, subcategory, search]);

  const facetCounts = useMemo(
    () => countFacetOptions(baseProducts),
    [baseProducts]
  );

  const products = useMemo(
    () => applyCatalogFilters(baseProducts, filters),
    [baseProducts, filters]
  );

  const activeFilterCount = countActiveFilters(filters);
  const subcategories = categoryMeta ? categoryMeta.subcategories : [];

  const handleSearchChange = (value: string) => {
    setSearch(value);
    updateParams((next) => {
      if (value.trim()) next.set("q", value);
      else next.delete("q");
    });
  };

  const handleToggleMaterial = (id: ArtisanMaterialId) => {
    updateParams((next) => {
      const current = new Set(filters.materials);
      if (current.has(id)) current.delete(id);
      else current.add(id);
      if (current.size > 0) next.set("mat", [...current].join(","));
      else next.delete("mat");
    });
  };

  const handleToggleFinish = (id: GoldFinishId) => {
    updateParams((next) => {
      const current = new Set(filters.finishes);
      if (current.has(id)) current.delete(id);
      else current.add(id);
      if (current.size > 0) next.set("fin", [...current].join(","));
      else next.delete("fin");
    });
  };

  const handleSelectPricePreset = (id: PricePresetId) => {
    updateParams((next) => {
      next.delete("min");
      next.delete("max");
      if (id === "all") next.delete("price");
      else next.set("price", id);
    });
  };

  const handleCustomPriceChange = (min: string, max: string) => {
    updateParams((next) => {
      next.delete("price");
      if (min) next.set("min", min);
      else next.delete("min");
      if (max) next.set("max", max);
      else next.delete("max");
    });
  };

  const handleSelectSort = (id: CatalogSortId) => {
    updateParams((next) => {
      if (id === "featured") next.delete("sort");
      else next.set("sort", id);
    });
  };

  const handleResetFilters = () => {
    updateParams((next) => {
      next.delete("mat");
      next.delete("fin");
      next.delete("price");
      next.delete("min");
      next.delete("max");
    });
  };

  const activeChips: Array<{ key: string; label: string; onRemove: () => void }> = [];
  for (const matId of filters.materials) {
    const meta = ARTISAN_MATERIALS.find((m) => m.id === matId);
    if (meta) {
      activeChips.push({
        key: `mat-${matId}`,
        label: meta.label,
        onRemove: () => handleToggleMaterial(matId),
      });
    }
  }
  for (const finId of filters.finishes) {
    const meta = GOLD_FINISHES.find((f) => f.id === finId);
    if (meta) {
      activeChips.push({
        key: `fin-${finId}`,
        label: meta.label,
        onRemove: () => handleToggleFinish(finId),
      });
    }
  }
  if (filters.customMin !== "" || filters.customMax !== "") {
    const minText =
      filters.customMin !== ""
        ? formatMoney(Number(filters.customMin), tenant.currencySymbol)
        : `${tenant.currencySymbol}0`;
    const maxText =
      filters.customMax !== ""
        ? formatMoney(Number(filters.customMax), tenant.currencySymbol)
        : "any";
    activeChips.push({
      key: "price-custom",
      label: `${minText} – ${maxText}`,
      onRemove: () => handleCustomPriceChange("", ""),
    });
  } else if (filters.pricePreset !== "all") {
    const meta = PRICE_PRESETS.find((p) => p.id === filters.pricePreset);
    if (meta) {
      activeChips.push({
        key: `price-${meta.id}`,
        label: meta.label,
        onRemove: () => handleSelectPricePreset("all"),
      });
    }
  }

  const filterButtonClass = (active: boolean) =>
    active
      ? "btn-gold-luminous inline-flex h-9.5 shrink-0 items-center rounded-full px-4 text-[13.5px] font-semibold tracking-[0.01em] text-[#0e172a] transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-[0.5px] active:translate-y-0 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy"
      : "btn-ivory-luminous inline-flex h-9.5 shrink-0 items-center rounded-full px-4 text-[13.5px] font-medium tracking-[0.005em] text-secondary transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-[0.5px] hover:text-navy-deep active:translate-y-0 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy";

  return (
    <div className="mx-auto max-w-[1320px] px-3 py-6 sm:px-6 sm:py-12">
      {/* Category editorial banner */}
      <div className="relative mb-7 flex min-h-[260px] items-center overflow-hidden bg-overlay text-surface sm:min-h-[300px]">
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
          className="absolute inset-0 bg-gradient-to-r from-[#101c2d]/88 via-[#101c2d]/55 to-[#101c2d]/15"
        />
        <div className="relative z-10 max-w-xl px-6 py-10 sm:px-12">
          <p className="kicker-editorial text-gold-soft">
            {categoryMeta?.kicker ?? "All six worlds"}
          </p>
          <h1 className="mt-3 font-serif text-[clamp(2.35rem,4.7vw,3.45rem)] font-medium leading-[1.06] tracking-[-0.022em] text-surface [text-shadow:0_2px_18px_rgba(8,14,26,0.35)]">
            {categoryMeta?.name ?? "The complete collection"}
          </h1>
          <p className="mt-3 max-w-md text-[15px] leading-[1.75] text-[#f9f6f0] sm:text-base">
            {categoryMeta?.description ??
              "Discover thoughtful everyday finds for your kitchen, rituals, style, home, family, and celebrations."}
          </p>
        </div>
      </div>

      <p className="mb-7 rounded-xl bg-cream px-6 py-5 font-serif text-[19px] font-medium italic leading-[1.5] text-navy sm:text-[21px]">
        {categoryMeta?.audience ??
          "For every version of you — room for your rituals, your home, your style, and the people you love."}
      </p>

      {/* Top subcategory & search bar */}
      <div className="mb-7 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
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
            className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <Input
            id="catalog-search"
            type="text"
            role="searchbox"
            value={search}
            onChange={(e) => handleSearchChange(e.target.value)}
            placeholder="Search finds..."
            maxLength={80}
            autoComplete="off"
            className={cn(
              "h-10 rounded-full border-line-strong bg-surface pl-10",
              search ? "pr-9" : "pr-4"
            )}
          />
          {search && (
            <button
              type="button"
              onClick={() => handleSearchChange("")}
              aria-label="Clear catalog search"
              className="absolute right-2.5 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-muted transition-colors hover:bg-cream hover:text-navy"
            >
              <X className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Two-column editorial catalog: sticky sidebar + products */}
      <div className="grid gap-8 lg:grid-cols-[272px_minmax(0,1fr)] xl:grid-cols-[288px_minmax(0,1fr)]">
        {/* Desktop luxury filter sidebar */}
        <aside
          aria-label="Catalog filters and sorting"
          className="hidden self-start rounded-xl border border-line bg-surface p-5 lg:sticky lg:top-24 lg:block"
        >
          <CatalogFilterSidebar
            filters={filters}
            facetCounts={facetCounts}
            currencySymbol={tenant.currencySymbol}
            onToggleMaterial={handleToggleMaterial}
            onToggleFinish={handleToggleFinish}
            onSelectPricePreset={handleSelectPricePreset}
            onCustomPriceChange={handleCustomPriceChange}
            onSelectSort={handleSelectSort}
            onReset={handleResetFilters}
          />
        </aside>

        {/* Results column */}
        <div className="min-w-0">
          {/* Toolbar: result count, mobile filter trigger, quick sort */}
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
            <div className="flex items-center gap-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="mobile-filters-open-btn"
                onClick={() => setMobileFiltersOpen(true)}
                className="lg:hidden"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                Filters &amp; sort
                {activeFilterCount > 0 && (
                  <span className="tabular ml-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-gold px-1 text-[10px] font-bold text-navy-deep">
                    {activeFilterCount}
                  </span>
                )}
              </Button>

              <p
                className="tabular text-xs font-medium text-muted"
                role="status"
                aria-live="polite"
                data-testid="result-count"
              >
                {isLoading
                  ? "Loading products"
                  : isFetching
                    ? "Updating products"
                    : `${products.length} ${products.length === 1 ? "product" : "products"} to discover`}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <label
                htmlFor="catalog-quick-sort"
                className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted"
              >
                Sort
              </label>
              <select
                id="catalog-quick-sort"
                data-testid="catalog-quick-sort"
                value={filters.sort}
                onChange={(e) => {
                  if (isCatalogSortId(e.target.value)) handleSelectSort(e.target.value);
                }}
                className="h-9 border border-line-strong bg-surface px-3 text-xs font-medium text-navy focus-visible:outline-2 focus-visible:outline-navy"
              >
                {SORT_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Active filter chips */}
          {activeChips.length > 0 && (
            <div
              className="mb-5 flex flex-wrap items-center gap-2"
              aria-label="Active filters"
              data-testid="active-filter-chips"
            >
              {activeChips.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  onClick={chip.onRemove}
                  aria-label={`Remove filter ${chip.label}`}
                  className="btn-ivory-luminous inline-flex min-h-8 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold text-navy-deep transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-[0.5px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy"
                >
                  <span>{chip.label}</span>
                  <X className="h-3 w-3 text-navy/70" strokeWidth={2} aria-hidden="true" />
                </button>
              ))}
              <button
                type="button"
                onClick={handleResetFilters}
                className="px-2 text-xs font-semibold text-secondary underline underline-offset-4 transition-colors hover:text-navy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy"
              >
                Clear all
              </button>
            </div>
          )}

          <h2 className="sr-only">Catalog results</h2>

          {isLoading ? (
            <ProductGridSkeleton count={6} />
          ) : isError && !rawProducts ? (
            <div role="alert" className="border border-line bg-cream px-6 py-16 text-center">
              <p className="font-sans font-semibold text-xl text-navy">We couldn&apos;t load these products</p>
              <p className="mt-1 text-sm text-secondary">
                Check your connection and try again.
              </p>
              <Button variant="primary" className="mt-5" onClick={() => void refetch()}>
                Try again
              </Button>
            </div>
          ) : products.length > 0 ? (
            <div
              className="grid grid-cols-2 gap-3 sm:gap-6 md:grid-cols-3"
              data-testid="shop-product-grid"
            >
              {products.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          ) : (
            <div
              className="border border-line bg-cream px-6 py-16 text-center"
              data-testid="catalog-empty-filtered"
            >
              <p className="font-sans text-2xl font-semibold text-navy">No matching finds</p>
              <p className="mx-auto mt-1.5 max-w-sm text-sm text-secondary">
                Try adjusting your artisan material, gold finish, or price range selection.
              </p>
              {activeFilterCount > 0 && (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  className="mt-5"
                  onClick={handleResetFilters}
                >
                  Clear filters
                </Button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Mobile / Tablet Filter Drawer */}
      <Dialog open={mobileFiltersOpen} onOpenChange={setMobileFiltersOpen}>
        <DialogContent
          side="left"
          className="flex flex-col p-0"
          data-testid="mobile-filter-drawer"
        >
          <div className="border-b border-line px-6 py-5 pr-12">
            <DialogTitle className="font-sans text-2xl font-semibold text-navy">
              Filters &amp; sort
            </DialogTitle>
            <DialogDescription className="mt-0.5 text-xs text-muted">
              Refine by artisan material, gold finish, or price range
            </DialogDescription>
          </div>
          <div className="flex-1 overflow-y-auto px-6 py-5">
            <CatalogFilterSidebar
              filters={filters}
              facetCounts={facetCounts}
              currencySymbol={tenant.currencySymbol}
              onToggleMaterial={handleToggleMaterial}
              onToggleFinish={handleToggleFinish}
              onSelectPricePreset={handleSelectPricePreset}
              onCustomPriceChange={handleCustomPriceChange}
              onSelectSort={handleSelectSort}
              onReset={handleResetFilters}
            />
          </div>
          <div className="border-t border-line bg-cream p-4">
            <Button
              type="button"
              variant="primary"
              className="tabular w-full"
              onClick={() => setMobileFiltersOpen(false)}
            >
              View {products.length} {products.length === 1 ? "result" : "results"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
