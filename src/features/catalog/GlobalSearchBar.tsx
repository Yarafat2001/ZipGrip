import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Check, Clock, Plus, Search, TrendingUp, X } from "lucide-react";
import { fetchProducts } from "@/lib/api/client";
import {
  CATEGORIES,
  FEATURED_SLUGS,
  productQueryKey,
  type Product,
} from "@/lib/api/catalogMeta";
import { ARTISAN_MATERIALS, GOLD_FINISHES, getProductCraftMeta } from "@/lib/catalogFilters";
import { useTenant } from "@/features/tenant/TenantContext";
import { useCart } from "@/features/checkout/CartContext";
import { cn, formatMoney } from "@/lib/utils";
import { resolveProductImageUrl } from "@/lib/mediaAssets";

const TRENDING_QUERIES = [
  "Gift Box",
  "Leather Tote",
  "Cocoa",
  "Serum",
  "Bouquet",
  "Silk Scarf",
] as const;

const MAX_RECENT_SEARCHES = 6;
const RECENT_STORAGE_KEY = "zipgrip.recent_searches";

function loadRecentSearches(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed
          .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
          .slice(0, MAX_RECENT_SEARCHES)
      : [];
  } catch {
    return [];
  }
}

function persistRecentSearches(items: string[]): string[] {
  const next = items.slice(0, MAX_RECENT_SEARCHES);
  try {
    if (next.length === 0) window.localStorage.removeItem(RECENT_STORAGE_KEY);
    else window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

function saveRecentSearch(term: string): string[] {
  const cleaned = term.trim().slice(0, 60);
  if (!cleaned) return loadRecentSearches();
  return persistRecentSearches([
    cleaned,
    ...loadRecentSearches().filter((s) => s.toLowerCase() !== cleaned.toLowerCase()),
  ]);
}

function removeRecentSearch(term: string): string[] {
  return persistRecentSearches(
    loadRecentSearches().filter((s) => s.toLowerCase() !== term.toLowerCase())
  );
}

function clearRecentSearches(): string[] {
  return persistRecentSearches([]);
}

function scoreProduct(product: Product, query: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 0;
  const craft = getProductCraftMeta(product.slug);
  const materialLabel = ARTISAN_MATERIALS.find((m) => m.id === craft.material)?.label ?? "";
  const finishLabel = GOLD_FINISHES.find((f) => f.id === craft.finish)?.label ?? "";
  const name = product.name.toLowerCase();
  const category = product.categoryId.toLowerCase();
  const sub = product.subcategory.toLowerCase();
  const tag = product.tag.toLowerCase();
  const desc = product.description.toLowerCase();
  const hay = `${name} ${category} ${sub} ${tag} ${desc} ${materialLabel.toLowerCase()} ${finishLabel.toLowerCase()}`;

  const terms = q.split(/\s+/).filter(Boolean);
  if (!terms.every((t) => hay.includes(t))) return 0;

  let score = 1;
  if (name.startsWith(q)) score += 10;
  else if (name.includes(q)) score += 6;
  if (sub.includes(q) || category.includes(q)) score += 3;
  if (tag.includes(q)) score += 2;
  if (materialLabel.toLowerCase().includes(q) || finishLabel.toLowerCase().includes(q)) score += 2;
  return score;
}

interface GlobalSearchBarProps {
  className?: string;
}

/**
 * Modern dynamic e-commerce live search bar with Cmd/Ctrl+K shortcut,
 * instant thumbnail product matches, category links, recent/trending queries,
 * keyboard navigation, one-click Add to Bag, and mobile search overlay.
 */
export function GlobalSearchBar({ className }: GlobalSearchBarProps) {
  const { tenantId, tenant } = useTenant();
  const { addItem } = useCart();
  const navigate = useNavigate();

  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [recent, setRecent] = useState<string[]>(() => loadRecentSearches());
  const [addedIds, setAddedIds] = useState<Record<number, boolean>>({});

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const desktopInputRef = useRef<HTMLInputElement | null>(null);
  const mobileInputRef = useRef<HTMLInputElement | null>(null);

  const { data: products } = useQuery({
    queryKey: productQueryKey(tenantId),
    queryFn: () => fetchProducts(tenantId),
    staleTime: 60_000,
  });

  const trendingProducts = useMemo(() => {
    const all = products ?? [];
    if (all.length === 0) return [];
    const bySlug = new Map(all.map((p) => [p.slug, p]));
    const picked: Product[] = [];
    const seen = new Set<number>();

    for (const slug of FEATURED_SLUGS) {
      const match = bySlug.get(slug);
      if (match && match.inStock !== false && !seen.has(match.id)) {
        picked.push(match);
        seen.add(match.id);
      }
      if (picked.length >= 5) return picked;
    }

    for (const product of all) {
      if (product.inStock !== false && !seen.has(product.id)) {
        picked.push(product);
        seen.add(product.id);
      }
      if (picked.length >= 5) break;
    }

    return picked;
  }, [products]);

  const matchedProducts = useMemo(() => {
    const trimmed = query.trim();
    if (!trimmed) return trendingProducts;
    return (products ?? [])
      .map((p) => ({ p, score: scoreProduct(p, trimmed) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || a.p.name.localeCompare(b.p.name))
      .map((x) => x.p);
  }, [products, query, trendingProducts]);

  const matchedCategories = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return [];
    return CATEGORIES.filter(
      (c) =>
        c.name.toLowerCase().includes(trimmed) ||
        c.shortName.toLowerCase().includes(trimmed) ||
        c.subcategories.some((s) => s.toLowerCase().includes(trimmed))
    ).slice(0, 3);
  }, [query]);

  const previewProducts = matchedProducts.slice(0, 6);

  useEffect(() => {
    const onGlobalKey = (e: globalThis.KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (window.innerWidth < 768) {
          setMobileOpen(true);
          window.setTimeout(() => mobileInputRef.current?.focus(), 40);
        } else {
          setOpen(true);
          desktopInputRef.current?.focus();
          desktopInputRef.current?.select();
        }
      } else if (e.key === "Escape") {
        setOpen(false);
        setMobileOpen(false);
        setActiveIndex(-1);
      }
    };
    window.addEventListener("keydown", onGlobalKey);
    return () => window.removeEventListener("keydown", onGlobalKey);
  }, []);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
        setActiveIndex(-1);
      }
    };
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  const commitSearch = (term: string) => {
    const trimmed = term.trim();
    if (trimmed) {
      setRecent(saveRecentSearch(trimmed));
      navigate(`/shop?q=${encodeURIComponent(trimmed)}`);
    } else {
      navigate("/shop");
    }
    setOpen(false);
    setMobileOpen(false);
    setActiveIndex(-1);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (activeIndex >= 0 && previewProducts[activeIndex]) {
      const target = previewProducts[activeIndex]!;
      if (query.trim()) setRecent(saveRecentSearch(query));
      navigate(`/product/${target.id}`);
      setOpen(false);
      setMobileOpen(false);
      return;
    }
    commitSearch(query);
  };

  const handleInputKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!open && e.key === "ArrowDown") {
      setOpen(true);
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1 < previewProducts.length ? prev + 1 : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 >= 0 ? prev - 1 : previewProducts.length - 1));
    }
  };

  const handleQuickAdd = (productId: number) => {
    addItem(productId, 1);
    setAddedIds((prev) => ({ ...prev, [productId]: true }));
    window.setTimeout(() => {
      setAddedIds((prev) => {
        const next = { ...prev };
        delete next[productId];
        return next;
      });
    }, 1500);
  };

  const handleRemoveRecent = (term: string, isMobile: boolean) => {
    setRecent(removeRecentSearch(term));
    if (isMobile) mobileInputRef.current?.focus();
    else desktopInputRef.current?.focus();
  };

  const handleClearRecent = (isMobile: boolean) => {
    setRecent(clearRecentSearches());
    if (isMobile) mobileInputRef.current?.focus();
    else desktopInputRef.current?.focus();
  };

  const renderResults = (isMobile: boolean) => {
    const trimmed = query.trim();
    return (
      <div className="divide-y divide-line">
        {/* Recent Search History Pills & Trending Search Pills when query is empty */}
        {!trimmed && (
          <div className="space-y-4 bg-cream/35 p-4">
            {recent.length > 0 && (
              <div data-testid="search-recent-section">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="inline-flex items-center gap-1.5 font-sans text-[11px] font-semibold tracking-[0.04em] text-secondary">
                    <Clock className="h-3.5 w-3.5 text-muted" strokeWidth={1.8} aria-hidden="true" />
                    Recent searches
                  </p>
                  <button
                    type="button"
                    data-testid="search-recent-clear-btn"
                    onClick={() => handleClearRecent(isMobile)}
                    className="font-sans text-[11px] font-medium text-muted transition-colors hover:text-danger focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy"
                  >
                    Clear
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5" role="list" aria-label="Recent searches">
                  {recent.map((term) => (
                    <span
                      key={term}
                      role="listitem"
                      className="inline-flex max-w-full items-center rounded-full border border-line-strong bg-surface shadow-[0_1px_2px_rgba(14,24,40,0.03)] transition-colors hover:border-[#c9a43b]/75"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setQuery(term);
                          setRecent(saveRecentSearch(term));
                          setActiveIndex(-1);
                          if (isMobile) mobileInputRef.current?.focus();
                          else desktopInputRef.current?.focus();
                        }}
                        className="inline-flex min-w-0 items-center gap-1.5 py-1.5 pl-3 pr-1.5 font-sans text-[12px] font-medium text-navy-deep transition-colors hover:text-navy focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-navy"
                      >
                        <Clock className="h-3 w-3 shrink-0 text-muted" strokeWidth={1.8} aria-hidden="true" />
                        <span className="truncate">{term}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveRecent(term, isMobile)}
                        aria-label={`Remove ${term} from recent searches`}
                        className="mr-1 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-cream hover:text-danger focus-visible:outline-2 focus-visible:outline-navy"
                      >
                        <X className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div data-testid="search-trending-queries">
              <p className="mb-2 inline-flex items-center gap-1.5 font-sans text-[11px] font-semibold tracking-[0.04em] text-secondary">
                <TrendingUp className="h-3.5 w-3.5 text-gold-text" strokeWidth={1.9} aria-hidden="true" />
                Trending searches
              </p>
              <div className="flex flex-wrap gap-1.5">
                {TRENDING_QUERIES.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => {
                      setQuery(term);
                      setRecent(saveRecentSearch(term));
                      setActiveIndex(-1);
                      if (isMobile) mobileInputRef.current?.focus();
                      else desktopInputRef.current?.focus();
                    }}
                    className="btn-ivory-luminous inline-flex items-center gap-1 rounded-full px-3 py-1.5 font-sans text-[12px] font-semibold text-navy-deep transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-[0.5px] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-navy"
                  >
                    {term}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Matching Categories */}
        {matchedCategories.length > 0 && (
          <div className="px-4 py-3">
            <p className="kicker-editorial mb-2 text-muted">Worlds</p>
            <div className="flex flex-wrap gap-1.5">
              {matchedCategories.map((cat) => (
                <Link
                  key={cat.id}
                  to={`/shop/${cat.id}`}
                  onClick={() => {
                    setOpen(false);
                    setMobileOpen(false);
                  }}
                  className="btn-ivory-luminous inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-sans text-[12px] font-semibold text-navy-deep transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-[0.5px] active:scale-[0.98]"
                >
                  {cat.name}
                  <ArrowRight className="h-3 w-3" strokeWidth={1.8} aria-hidden="true" />
                </Link>
              ))}
            </div>
          </div>
        )}

        {/* Trending or Matching Products */}
        <div className="px-3 py-3" data-testid={trimmed ? "search-matched-products" : "search-trending-products"}>
          <div className="mb-2 flex items-center justify-between px-1.5">
            <p className="kicker-editorial inline-flex items-center gap-1.5 text-muted">
              {!trimmed && (
                <TrendingUp className="h-3.5 w-3.5 text-gold-text" strokeWidth={1.9} aria-hidden="true" />
              )}
              {trimmed ? `Products (${matchedProducts.length})` : "Trending products"}
            </p>
            {!trimmed && (
              <Link
                to="/shop"
                onClick={() => {
                  setOpen(false);
                  setMobileOpen(false);
                }}
                className="font-sans text-[11px] font-semibold text-navy hover:text-gold-text hover:underline"
              >
                View all
              </Link>
            )}
          </div>
          {previewProducts.length === 0 ? (
            <div className="px-3 py-6 text-center">
              <p className="font-serif text-[17px] font-medium text-navy-deep">
                No pieces match &ldquo;{trimmed}&rdquo;
              </p>
              <p className="mt-1 font-sans text-[12.5px] text-muted">
                Try searching by material, finish, or world such as &ldquo;leather&rdquo;, &ldquo;cocoa&rdquo;, or &ldquo;gift&rdquo;.
              </p>
            </div>
          ) : (
            <ul role="listbox" aria-label={trimmed ? "Search suggestions" : "Trending products"} className="space-y-1">
              {previewProducts.map((prod, idx) => {
                const isAdded = Boolean(addedIds[prod.id]);
                const isHighlighted = idx === activeIndex;
                const available = prod.inStock !== false;
                return (
                  <li
                    key={prod.id}
                    role="option"
                    aria-selected={isHighlighted}
                    className={cn(
                      "flex items-center gap-3 rounded-xl px-2 py-2 transition-colors",
                      isHighlighted ? "bg-cream-gold/75" : "hover:bg-cream/65"
                    )}
                  >
                    <Link
                      to={`/product/${prod.id}`}
                      onClick={() => {
                        if (trimmed) setRecent(saveRecentSearch(trimmed));
                        setOpen(false);
                        setMobileOpen(false);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-3"
                    >
                      <img
                        src={resolveProductImageUrl(prod)}
                        alt={prod.name}
                        width={48}
                        height={48}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="h-12 w-12 shrink-0 rounded-lg border border-line bg-cream object-cover"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-serif text-[15px] font-medium leading-tight text-navy-deep">
                          {prod.name}
                        </p>
                        <p className="mt-0.5 truncate font-sans text-[11.5px] font-medium text-muted">
                          {prod.subcategory}
                          <span className="mx-1.5 text-line-strong" aria-hidden="true">
                            ·
                          </span>
                          <span className={available ? "text-secondary" : "text-danger"}>
                            {available ? prod.tag : "Sold out"}
                          </span>
                        </p>
                      </div>
                      <span className="tabular shrink-0 font-sans text-[13.5px] font-bold tracking-[-0.01em] text-ink">
                        {formatMoney(prod.price, tenant.currencySymbol)}
                      </span>
                    </Link>
                    <button
                      type="button"
                      disabled={!available}
                      onClick={() => handleQuickAdd(prod.id)}
                      aria-label={available ? `Add ${prod.name} to bag` : `${prod.name} is sold out`}
                      className={cn(
                        "inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-full px-3 font-sans text-[11px] font-bold uppercase tracking-[0.06em] transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-[0.5px] active:translate-y-0 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50",
                        !available
                          ? "btn-ivory-luminous text-muted"
                          : isAdded
                            ? "btn-gold-luminous ring-2 ring-[#173b82]/35 text-[#0e172a]"
                            : "btn-gold-luminous"
                      )}
                    >
                      {available &&
                        (isAdded ? (
                          <Check className="h-3 w-3" strokeWidth={2.4} aria-hidden="true" />
                        ) : (
                          <Plus className="h-3 w-3" strokeWidth={2.3} aria-hidden="true" />
                        ))}
                      <span>
                        {!available ? "Out" : isAdded ? "Added" : "Add"}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* View all footer CTA */}
        {trimmed && matchedProducts.length > 0 && (
          <div className="bg-cream/55 p-2">
            <button
              type="button"
              onClick={() => commitSearch(trimmed)}
              className="flex w-full items-center justify-center gap-2 rounded-lg py-2.5 font-sans text-[11.5px] font-bold uppercase tracking-[0.09em] text-navy transition-colors hover:bg-cream"
            >
              View all {matchedProducts.length} results for &ldquo;{trimmed}&rdquo;
              <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.9} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      {/* Desktop / Tablet inline live search bar */}
      <div ref={wrapperRef} className={cn("relative hidden md:block", className)}>
        <form onSubmit={handleSubmit} role="search" aria-label="Search catalog">
          <div className="relative flex items-center">
            <Search
              className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-muted"
              strokeWidth={1.9}
              aria-hidden="true"
            />
            <input
              ref={desktopInputRef}
              type="text"
              role="searchbox"
              enterKeyHint="search"
              value={query}
              onFocus={() => setOpen(true)}
              onChange={(e) => {
                setQuery(e.target.value);
                setOpen(true);
                setActiveIndex(-1);
              }}
              onKeyDown={handleInputKeyDown}
              placeholder="Search products…"
              aria-label="Search products, worlds, and finishes"
              data-testid="header-search-input"
              autoComplete="off"
              className={cn(
                "h-10 w-44 rounded-full border border-line-strong bg-surface pl-9 text-[13.5px] font-medium text-ink shadow-[inset_0_1px_2px_rgba(14,24,40,0.04)] transition-all duration-200 placeholder:text-muted focus:border-[#c9a43b] focus:outline-none focus:ring-2 focus:ring-[#f0c400]/20 lg:w-44 xl:w-48 xl:text-sm xl:focus:w-56 2xl:w-60 2xl:focus:w-68",
                query ? "pr-9" : "pr-3 2xl:pr-12"
              )}
            />
            {query ? (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setActiveIndex(-1);
                  desktopInputRef.current?.focus();
                }}
                aria-label="Clear search"
                className="absolute right-2 inline-flex h-6 w-6 items-center justify-center rounded-full text-muted transition-colors hover:bg-cream hover:text-navy"
              >
                <X className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
              </button>
            ) : (
              <kbd className="pointer-events-none absolute right-2.5 hidden rounded border border-line bg-cream px-1.5 py-0.5 text-[10px] font-semibold text-muted 2xl:inline-block">
                ⌘K
              </kbd>
            )}
          </div>
        </form>

        {open && (
          <div
            data-testid="header-search-dropdown"
            className="scrollbar-refined absolute right-0 top-[calc(100%+8px)] z-50 max-h-[min(560px,76dvh)] w-[min(480px,calc(100vw-2rem))] overflow-y-auto rounded-2xl border border-[#cbb062]/65 bg-surface shadow-[0_24px_64px_rgba(14,24,40,0.2)]"
          >
            {renderResults(false)}
          </div>
        )}
      </div>

      {/* Mobile compact search trigger */}
      <button
        type="button"
        onClick={() => {
          setMobileOpen(true);
          window.setTimeout(() => mobileInputRef.current?.focus(), 40);
        }}
        aria-label="Search catalog"
        data-testid="mobile-search-open-btn"
        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-ink transition-colors hover:bg-cream hover:text-navy focus-visible:outline-2 focus-visible:outline-navy sm:h-10 sm:w-10 md:hidden"
      >
        <Search className="h-[17px] w-[17px] sm:h-[18px] sm:w-[18px]" strokeWidth={1.75} aria-hidden="true" />
      </button>

      {/* Mobile live search overlay */}
      {mobileOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Search ZipGrip catalog"
          className="fixed inset-0 z-50 flex flex-col bg-overlay/50 backdrop-blur-xs md:hidden"
          onClick={() => setMobileOpen(false)}
        >
          <div
            className="scrollbar-refined max-h-[85dvh] w-full overflow-y-auto border-b border-line bg-surface shadow-[0_20px_50px_rgba(14,24,40,0.25)]"
            onClick={(e) => e.stopPropagation()}
          >
            <form
              onSubmit={handleSubmit}
              className="flex items-center gap-2 border-b border-line px-3 py-3"
            >
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
                  strokeWidth={1.8}
                  aria-hidden="true"
                />
                <input
                  ref={mobileInputRef}
                  type="text"
                  role="searchbox"
                  enterKeyHint="search"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActiveIndex(-1);
                  }}
                  placeholder="Search products, gifts, worlds…"
                  className="h-11 w-full rounded-full border border-line-strong bg-paper pl-10 pr-9 text-sm text-ink placeholder:text-muted focus:border-[#c9a43b] focus:outline-none"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-muted"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="px-2 py-2 text-xs font-bold uppercase tracking-[0.08em] text-navy"
              >
                Close
              </button>
            </form>
            {renderResults(true)}
          </div>
        </div>
      )}
    </>
  );
}
