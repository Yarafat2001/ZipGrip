import { useState, type ReactNode } from "react";
import { Check, ChevronDown, RotateCcw, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ARTISAN_MATERIALS,
  GOLD_FINISHES,
  PRICE_PRESETS,
  SORT_OPTIONS,
  countActiveFilters,
  type ArtisanMaterialId,
  type CatalogFilterState,
  type CatalogSortId,
  type GoldFinishId,
  type PricePresetId,
} from "@/lib/catalogFilters";
import { cn } from "@/lib/utils";

interface CatalogFilterSidebarProps {
  filters: CatalogFilterState;
  facetCounts: {
    materials: Record<ArtisanMaterialId, number>;
    finishes: Record<GoldFinishId, number>;
  };
  currencySymbol: string;
  onToggleMaterial: (id: ArtisanMaterialId) => void;
  onToggleFinish: (id: GoldFinishId) => void;
  onSelectPricePreset: (id: PricePresetId) => void;
  onCustomPriceChange: (min: string, max: string) => void;
  onSelectSort: (id: CatalogSortId) => void;
  onReset: () => void;
  className?: string;
}

function AccordionSection({
  title,
  defaultOpen = true,
  activeCount = 0,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  activeCount?: number;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-b border-line py-5 last:border-b-0 last:pb-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy"
      >
        <span className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-navy">
          {title}
          {activeCount > 0 && (
            <span className="tabular inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-cream-gold px-1 text-[10px] font-bold text-navy-deep">
              {activeCount}
            </span>
          )}
        </span>
        <ChevronDown
          className={cn(
            "h-4 w-4 shrink-0 text-muted transition-transform duration-200 motion-reduce:transition-none",
            open && "rotate-180"
          )}
          strokeWidth={1.6}
          aria-hidden="true"
        />
      </button>
      {open && <div className="mt-3.5">{children}</div>}
    </div>
  );
}

/**
 * Luxury editorial filter & sorting rail for ZipGrip catalog pages.
 * Covers sorting, artisan materials, gold hardware/foil finishes, and price ranges.
 */
export function CatalogFilterSidebar({
  filters,
  facetCounts,
  currencySymbol,
  onToggleMaterial,
  onToggleFinish,
  onSelectPricePreset,
  onCustomPriceChange,
  onSelectSort,
  onReset,
  className,
}: CatalogFilterSidebarProps) {
  const activeCount = countActiveFilters(filters);
  const priceActive =
    filters.pricePreset !== "all" || filters.customMin !== "" || filters.customMax !== "";

  return (
    <div className={cn("bg-surface", className)} data-testid="catalog-filter-sidebar">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-line pb-4">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-gold-text" strokeWidth={1.6} aria-hidden="true" />
          <h2 className="font-sans text-xl font-semibold text-navy">Refine edit</h2>
        </div>
        {activeCount > 0 && (
          <button
            type="button"
            onClick={onReset}
            data-testid="filter-reset-btn"
            className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-secondary transition-colors hover:text-navy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy"
          >
            <RotateCcw className="h-3 w-3" strokeWidth={1.7} aria-hidden="true" />
            Clear ({activeCount})
          </button>
        )}
      </div>

      {/* Sort Order */}
      <AccordionSection title="Sort by" defaultOpen>
        <div className="space-y-1.5" role="radiogroup" aria-label="Sort products">
          {SORT_OPTIONS.map((option) => {
            const active = filters.sort === option.id;
            return (
              <label
                key={option.id}
                className={cn(
                  "flex min-h-9 cursor-pointer items-center justify-between border px-3 py-1.5 text-xs transition-colors",
                  active
                    ? "border-navy bg-cream font-semibold text-navy"
                    : "border-transparent text-secondary hover:bg-cream/60 hover:text-navy"
                )}
              >
                <span className="inline-flex items-center gap-2.5">
                  <input
                    type="radio"
                    name="catalog-sort"
                    value={option.id}
                    checked={active}
                    onChange={() => onSelectSort(option.id)}
                    className="sr-only"
                  />
                  <span
                    aria-hidden="true"
                    className={cn(
                      "flex h-3.5 w-3.5 items-center justify-center rounded-full border",
                      active ? "border-navy bg-navy" : "border-line-strong bg-surface"
                    )}
                  >
                    {active && <span className="h-1.5 w-1.5 rounded-full bg-gold" />}
                  </span>
                  {option.label}
                </span>
              </label>
            );
          })}
        </div>
      </AccordionSection>

      {/* Artisan Materials */}
      <AccordionSection
        title="Artisan materials"
        defaultOpen
        activeCount={filters.materials.length}
      >
        <ul className="space-y-2" role="group" aria-label="Filter by artisan material">
          {ARTISAN_MATERIALS.map((mat) => {
            const checked = filters.materials.includes(mat.id);
            const count = facetCounts.materials[mat.id] ?? 0;
            const disabled = count === 0 && !checked;
            return (
              <li key={mat.id}>
                <label
                  className={cn(
                    "flex items-start justify-between gap-2 text-xs transition-colors",
                    disabled
                      ? "cursor-not-allowed opacity-45"
                      : "cursor-pointer hover:text-navy"
                  )}
                >
                  <span className="flex items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={disabled}
                      onChange={() => onToggleMaterial(mat.id)}
                      data-testid={`filter-material-${mat.id}`}
                      className="sr-only"
                    />
                    <span
                      aria-hidden="true"
                      className={cn(
                        "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center border transition-colors",
                        checked
                          ? "border-navy bg-navy text-surface"
                          : "border-line-strong bg-surface"
                      )}
                    >
                      {checked && <Check className="h-3 w-3" strokeWidth={2.5} />}
                    </span>
                    <span className="leading-snug">
                      <span
                        className={cn(
                          "block",
                          checked ? "font-semibold text-navy" : "font-medium text-ink"
                        )}
                      >
                        {mat.label}
                      </span>
                      <span className="block text-[11px] text-muted">{mat.description}</span>
                    </span>
                  </span>
                  <span className="tabular mt-0.5 shrink-0 text-[11px] text-muted">
                    {count}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </AccordionSection>

      {/* Gold Finishes */}
      <AccordionSection
        title="Gold finishes"
        defaultOpen
        activeCount={filters.finishes.length}
      >
        <p className="mb-3 text-[11.5px] leading-snug text-secondary">
          Hardware, foil &amp; packaging accent tone. Items marked <span className="tabular font-semibold">0</span> aren&apos;t in this view.
        </p>
        <div className="space-y-2" role="group" aria-label="Filter by gold finish">
          {GOLD_FINISHES.map((finish) => {
            const checked = filters.finishes.includes(finish.id);
            const count = facetCounts.finishes[finish.id] ?? 0;
            const disabled = count === 0 && !checked;
            return (
              <button
                key={finish.id}
                type="button"
                disabled={disabled}
                aria-pressed={checked}
                title={disabled ? "No matching items in the current category or search" : undefined}
                data-testid={`filter-finish-${finish.id}`}
                onClick={() => onToggleFinish(finish.id)}
                className={cn(
                  "flex min-h-11 w-full items-center justify-between gap-2.5 border px-3 py-2 text-left text-xs transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy",
                  checked
                    ? "border-[#b88f14] bg-cream shadow-[inset_0_1px_0_rgba(255,255,255,0.9)] text-navy"
                    : "border-line bg-surface text-ink hover:border-[#c9a43b]/60 hover:bg-cream/55",
                  disabled && "cursor-not-allowed opacity-45 hover:border-line hover:bg-surface"
                )}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "h-5 w-5 shrink-0 rounded-full border border-navy/15 shadow-[inset_0_1px_1px_rgba(255,255,255,0.6),0_1px_2px_rgba(14,24,40,0.12)]",
                      finish.swatchClass
                    )}
                  />
                  <span className="min-w-0 leading-snug">
                    <span className={cn("block truncate", checked ? "font-semibold text-navy" : "font-semibold text-ink")}>
                      {finish.label}
                    </span>
                    <span className="block text-[10.5px] leading-tight text-muted">
                      {finish.description}
                    </span>
                  </span>
                </span>
                <span className="tabular inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-muted">
                  {checked && <Check className="h-3 w-3 text-navy" strokeWidth={2.5} aria-hidden="true" />}
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </AccordionSection>

      {/* Price Range */}
      <AccordionSection title="Price range" defaultOpen activeCount={priceActive ? 1 : 0}>
        <div className="space-y-1.5" role="radiogroup" aria-label="Filter by price range">
          {PRICE_PRESETS.map((preset) => {
            const active =
              filters.customMin === "" &&
              filters.customMax === "" &&
              filters.pricePreset === preset.id;
            return (
              <label
                key={preset.id}
                className={cn(
                  "tabular flex min-h-9 cursor-pointer items-center gap-2.5 border px-3 py-1.5 text-xs transition-colors",
                  active
                    ? "border-navy bg-cream font-semibold text-navy"
                    : "border-transparent text-secondary hover:bg-cream/60 hover:text-navy"
                )}
              >
                <input
                  type="radio"
                  name="catalog-price-preset"
                  value={preset.id}
                  checked={active}
                  onChange={() => onSelectPricePreset(preset.id)}
                  data-testid={`filter-price-${preset.id}`}
                  className="sr-only"
                />
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex h-3.5 w-3.5 items-center justify-center rounded-full border",
                    active ? "border-navy bg-navy" : "border-line-strong bg-surface"
                  )}
                >
                  {active && <span className="h-1.5 w-1.5 rounded-full bg-gold" />}
                </span>
                {preset.label}
              </label>
            );
          })}
        </div>

        <div className="mt-4 border-t border-line pt-3.5">
          <p className="text-[11px] font-medium text-muted">Custom range ({currencySymbol})</p>
          <div className="mt-2 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
            <div>
              <label htmlFor="filter-min-price" className="sr-only">
                Minimum price
              </label>
              <Input
                id="filter-min-price"
                data-testid="filter-price-min"
                type="text"
                inputMode="numeric"
                placeholder="Min"
                maxLength={6}
                value={filters.customMin}
                onChange={(e) =>
                  onCustomPriceChange(e.target.value.replace(/[^\d]/g, ""), filters.customMax)
                }
                className="tabular h-9 rounded-none border-line-strong bg-surface px-2.5 text-xs"
              />
            </div>
            <span className="text-xs text-muted" aria-hidden="true">
              –
            </span>
            <div>
              <label htmlFor="filter-max-price" className="sr-only">
                Maximum price
              </label>
              <Input
                id="filter-max-price"
                data-testid="filter-price-max"
                type="text"
                inputMode="numeric"
                placeholder="Max"
                maxLength={6}
                value={filters.customMax}
                onChange={(e) =>
                  onCustomPriceChange(filters.customMin, e.target.value.replace(/[^\d]/g, ""))
                }
                className="tabular h-9 rounded-none border-line-strong bg-surface px-2.5 text-xs"
              />
            </div>
          </div>
          {(filters.customMin !== "" || filters.customMax !== "") && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="mt-2 h-8 px-2 text-[11px]"
              onClick={() => onCustomPriceChange("", "")}
            >
              Reset custom range
            </Button>
          )}
        </div>
      </AccordionSection>
    </div>
  );
}
