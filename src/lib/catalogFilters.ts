import type { Product } from "@/lib/api/catalogMeta";

export type ArtisanMaterialId =
  | "leather"
  | "silk_linen"
  | "ceramic_wax"
  | "organic_wood"
  | "botanicals"
  | "single_origin";

export type GoldFinishId =
  | "champagne_gold"
  | "burnished_gold"
  | "antique_brass"
  | "rose_gold"
  | "natural_matte";

export type PricePresetId = "all" | "under_1200" | "1200_2000" | "2000_3500" | "over_3500";

export type CatalogSortId = "featured" | "price_asc" | "price_desc" | "name_asc" | "name_desc";

export interface ArtisanMaterialMeta {
  id: ArtisanMaterialId;
  label: string;
  description: string;
}

export interface GoldFinishMeta {
  id: GoldFinishId;
  label: string;
  description: string;
  swatchClass: string;
}

export interface PricePresetMeta {
  id: PricePresetId;
  label: string;
  min: number | null;
  max: number | null;
}

export interface CatalogFilterState {
  materials: ArtisanMaterialId[];
  finishes: GoldFinishId[];
  pricePreset: PricePresetId;
  customMin: string;
  customMax: string;
  sort: CatalogSortId;
  inStockOnly: boolean;
}

export const ARTISAN_MATERIALS: ReadonlyArray<ArtisanMaterialMeta> = [
  {
    id: "leather",
    label: "Full-Grain Leather",
    description: "Supple carryalls & vegetable-tanned goods",
  },
  {
    id: "silk_linen",
    label: "Silk & Flax Linen",
    description: "Mulberry silk, European flax & linen bindings",
  },
  {
    id: "ceramic_wax",
    label: "Ceramic & Soy Wax",
    description: "Hand-glazed stoneware & botanical wax pours",
  },
  {
    id: "organic_wood",
    label: "Organic Cotton & Wood",
    description: "GOTS muslin, beechwood & beeswax crafts",
  },
  {
    id: "botanicals",
    label: "Botanicals & Glass",
    description: "Skincare serums, parfum & morning blooms",
  },
  {
    id: "single_origin",
    label: "Single-Origin Pantry",
    description: "Small-batch cacao, matcha & vanilla",
  },
];

export const GOLD_FINISHES: ReadonlyArray<GoldFinishMeta> = [
  {
    id: "champagne_gold",
    label: "Champagne Gold",
    description: "Soft pale sheen on glass, caps & clasps",
    swatchClass: "bg-[linear-gradient(135deg,#f7e9be_0%,#d4b668_55%,#b89643_100%)]",
  },
  {
    id: "burnished_gold",
    label: "Burnished Marigold",
    description: "Warm signature gold foil & gift trim",
    swatchClass: "bg-[linear-gradient(135deg,#fce068_0%,#d9aa00_55%,#9f7700_100%)]",
  },
  {
    id: "antique_brass",
    label: "Antique Brass",
    description: "Aged heritage brass hardware & tins",
    swatchClass: "bg-[linear-gradient(135deg,#cbb276_0%,#8f7236_60%,#634d20_100%)]",
  },
  {
    id: "rose_gold",
    label: "Rose Gold Foil",
    description: "Blush metallic foil stamping & silk accents",
    swatchClass: "bg-[linear-gradient(135deg,#eccac0_0%,#c79383_58%,#9c6a5b_100%)]",
  },
  {
    id: "natural_matte",
    label: "Unplated Natural",
    description: "Raw matte ceramic, linen & wood finish",
    swatchClass: "bg-[linear-gradient(135deg,#eae4d8_0%,#ccc3b2_60%,#a89d8a_100%)]",
  },
];

export const PRICE_PRESETS: ReadonlyArray<PricePresetMeta> = [
  { id: "all", label: "All prices", min: null, max: null },
  { id: "under_1200", label: "Under ৳1,200", min: null, max: 1199 },
  { id: "1200_2000", label: "৳1,200 – ৳2,000", min: 1200, max: 2000 },
  { id: "2000_3500", label: "৳2,000 – ৳3,500", min: 2000, max: 3500 },
  { id: "over_3500", label: "Above ৳3,500", min: 3501, max: null },
];

export const SORT_OPTIONS: ReadonlyArray<{ id: CatalogSortId; label: string }> = [
  { id: "featured", label: "Featured edit" },
  { id: "price_asc", label: "Price: Low to High" },
  { id: "price_desc", label: "Price: High to Low" },
  { id: "name_asc", label: "Name: A to Z" },
  { id: "name_desc", label: "Name: Z to A" },
];

const MATERIAL_SET = new Set<string>(ARTISAN_MATERIALS.map((m) => m.id));
const FINISH_SET = new Set<string>(GOLD_FINISHES.map((f) => f.id));
const PRESET_SET = new Set<string>(PRICE_PRESETS.map((p) => p.id));
const SORT_SET = new Set<string>(SORT_OPTIONS.map((s) => s.id));

/**
 * Curated material & hardware/accent finish metadata mapped to every catalog slug.
 */
const PRODUCT_CRAFT_MAP: Record<
  string,
  { material: ArtisanMaterialId; finish: GoldFinishId }
> = {
  "dutch-process-cocoa-powder": { material: "single_origin", finish: "antique_brass" },
  "dark-chocolate-chips": { material: "single_origin", finish: "burnished_gold" },
  "madagascar-vanilla-extract": { material: "single_origin", finish: "champagne_gold" },
  "ceremonial-matcha-green-tea": { material: "single_origin", finish: "antique_brass" },
  "hydrating-face-serum": { material: "botanicals", finish: "champagne_gold" },
  "nourishing-face-cream": { material: "botanicals", finish: "rose_gold" },
  "signature-eau-de-parfum": { material: "botanicals", finish: "burnished_gold" },
  "everyday-leather-tote": { material: "leather", finish: "antique_brass" },
  "leather-card-holder": { material: "leather", finish: "champagne_gold" },
  "mulberry-silk-scarf": { material: "silk_linen", finish: "rose_gold" },
  "botanical-scented-candle": { material: "ceramic_wax", finish: "burnished_gold" },
  "ceramic-serving-bowl": { material: "ceramic_wax", finish: "natural_matte" },
  "washed-linen-table-runner": { material: "silk_linen", finish: "natural_matte" },
  "newborn-organic-cotton-set": { material: "organic_wood", finish: "natural_matte" },
  "moms-organiser-tote": { material: "leather", finish: "champagne_gold" },
  "wooden-learning-blocks": { material: "organic_wood", finish: "natural_matte" },
  "kids-creative-activity-set": { material: "organic_wood", finish: "burnished_gold" },
  "family-memory-journal": { material: "silk_linen", finish: "rose_gold" },
  "fresh-seasonal-bouquet": { material: "botanicals", finish: "rose_gold" },
  "luxury-gift-box": { material: "ceramic_wax", finish: "burnished_gold" },
  "celebration-hamper": { material: "single_origin", finish: "champagne_gold" },
};

export function getProductCraftMeta(slug: string): {
  material: ArtisanMaterialId;
  finish: GoldFinishId;
} {
  return PRODUCT_CRAFT_MAP[slug] ?? { material: "ceramic_wax", finish: "champagne_gold" };
}

export function isArtisanMaterialId(value: string): value is ArtisanMaterialId {
  return MATERIAL_SET.has(value);
}

export function isGoldFinishId(value: string): value is GoldFinishId {
  return FINISH_SET.has(value);
}

export function isPricePresetId(value: string): value is PricePresetId {
  return PRESET_SET.has(value);
}

export function isCatalogSortId(value: string): value is CatalogSortId {
  return SORT_SET.has(value);
}

export const DEFAULT_FILTER_STATE: CatalogFilterState = {
  materials: [],
  finishes: [],
  pricePreset: "all",
  customMin: "",
  customMax: "",
  sort: "featured",
  inStockOnly: false,
};

export function parseFilterStateFromParams(params: URLSearchParams): CatalogFilterState {
  const materials = (params.get("mat") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(isArtisanMaterialId);
  const finishes = (params.get("fin") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(isGoldFinishId);
  const rawPrice = params.get("price") ?? "all";
  const pricePreset: PricePresetId = isPricePresetId(rawPrice) ? rawPrice : "all";
  const rawMin = (params.get("min") ?? "").replace(/[^\d]/g, "").slice(0, 6);
  const rawMax = (params.get("max") ?? "").replace(/[^\d]/g, "").slice(0, 6);
  const rawSort = params.get("sort") ?? "featured";
  const sort: CatalogSortId = isCatalogSortId(rawSort) ? rawSort : "featured";
  const inStockOnly = params.get("stock") === "1";

  return {
    materials: [...new Set(materials)],
    finishes: [...new Set(finishes)],
    pricePreset,
    customMin: rawMin,
    customMax: rawMax,
    sort,
    inStockOnly,
  };
}

export function countActiveFilters(state: CatalogFilterState): number {
  let count = state.materials.length + state.finishes.length + (state.inStockOnly ? 1 : 0);
  if (state.pricePreset !== "all") count += 1;
  else if (state.customMin !== "" || state.customMax !== "") count += 1;
  return count;
}

export function applyCatalogFilters(
  products: Product[],
  state: CatalogFilterState
): Product[] {
  const preset = PRICE_PRESETS.find((p) => p.id === state.pricePreset);
  const parsedMin = state.customMin !== "" ? Number.parseInt(state.customMin, 10) : null;
  const parsedMax = state.customMax !== "" ? Number.parseInt(state.customMax, 10) : null;

  const minBound =
    parsedMin !== null && Number.isFinite(parsedMin) ? parsedMin : (preset?.min ?? null);
  const maxBound =
    parsedMax !== null && Number.isFinite(parsedMax) ? parsedMax : (preset?.max ?? null);

  const filtered = products.filter((product) => {
    if (state.inStockOnly && !product.inStock) {
      return false;
    }
    const craft = getProductCraftMeta(product.slug);
    if (state.materials.length > 0 && !state.materials.includes(craft.material)) {
      return false;
    }
    if (state.finishes.length > 0 && !state.finishes.includes(craft.finish)) {
      return false;
    }
    if (minBound !== null && product.price < minBound) {
      return false;
    }
    if (maxBound !== null && product.price > maxBound) {
      return false;
    }
    return true;
  });

  const sorted = [...filtered];
  switch (state.sort) {
    case "price_asc":
      sorted.sort((a, b) => a.price - b.price || a.name.localeCompare(b.name));
      break;
    case "price_desc":
      sorted.sort((a, b) => b.price - a.price || a.name.localeCompare(b.name));
      break;
    case "name_asc":
      sorted.sort((a, b) => a.name.localeCompare(b.name));
      break;
    case "name_desc":
      sorted.sort((a, b) => b.name.localeCompare(a.name));
      break;
    case "featured":
    default:
      break;
  }

  return sorted;
}

export function countFacetOptions(products: Product[]): {
  materials: Record<ArtisanMaterialId, number>;
  finishes: Record<GoldFinishId, number>;
} {
  const materials: Record<ArtisanMaterialId, number> = {
    leather: 0,
    silk_linen: 0,
    ceramic_wax: 0,
    organic_wood: 0,
    botanicals: 0,
    single_origin: 0,
  };
  const finishes: Record<GoldFinishId, number> = {
    champagne_gold: 0,
    burnished_gold: 0,
    antique_brass: 0,
    rose_gold: 0,
    natural_matte: 0,
  };

  for (const product of products) {
    const craft = getProductCraftMeta(product.slug);
    materials[craft.material] += 1;
    finishes[craft.finish] += 1;
  }

  return { materials, finishes };
}
