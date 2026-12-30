import type { components } from "./schema";

export type TenantConfig = components["schemas"]["TenantConfigDto"];
export type FeatureFlags = components["schemas"]["FeatureFlagsDto"];
export type StockStatus = "in_stock" | "low_stock" | "out_of_stock";

export type Product = components["schemas"]["ProductDto"] & {
  onHandQty?: number;
  reservedQty?: number;
  lowStockThreshold?: number;
  availableQty?: number;
  stockStatus?: StockStatus;
  landedCost?: number;
  marginPct?: number;
  supplierName?: string;
  moq?: number;
  leadTimeDays?: number;
  offerReady?: boolean;
};

export function getProductAvailableQty(product: Product): number {
  if (typeof product.availableQty === "number") return Math.max(0, product.availableQty);
  if (typeof product.onHandQty === "number") {
    return Math.max(0, product.onHandQty - (product.reservedQty ?? 0));
  }
  return product.inStock ? 10 : 0;
}

export function getProductStockStatus(product: Product): StockStatus {
  if (product.stockStatus) return product.stockStatus;
  const avail = getProductAvailableQty(product);
  if (avail <= 0 || !product.inStock) return "out_of_stock";
  if (avail <= (product.lowStockThreshold ?? 6)) return "low_stock";
  return "in_stock";
}
export type Bundle = components["schemas"]["BundleDto"];
export type CartLineDto = components["schemas"]["CartLineDto"];
export type Hub = components["schemas"]["HubDto"];
export type DeliveryZone = components["schemas"]["DeliveryZoneDto"];

export interface CategoryMeta {
  id: string;
  name: string;
  shortName: string;
  kicker: string;
  description: string;
  audience: string;
  imageUrl: string;
  subcategories: string[];
}

export const DEFAULT_TENANT_ID = "zipgrip-dhaka";

/**
 * Shared TanStack Query key for the tenant's full catalog. Every surface (catalog,
 * product detail, cart, wishlist, compare, search, admin) reads this one cache entry
 * so category/search changes filter client-side without refetching.
 */
export function productQueryKey(tenantId: string) {
  return ["products", tenantId] as const;
}

/**
 * Bootstrap copy of each tenant's city hub and special delivery zones. Live values are
 * always refreshed from GET /api/v1/tenants/{id}/config and GET /api/v1/hub.
 */
export const HUB_BOOTSTRAP: Record<string, Hub> = {
  "zipgrip-dhaka": {
    id: "hub_dhaka_central",
    name: "Dhaka Central Hub",
    city: "Dhaka",
    regionLabel: "Dhaka City",
    address: "House 12, Road 5, Gulshan 1, Dhaka 1212",
    timezone: "Asia/Dhaka",
    operatingHours: "8:00 AM – 10:00 PM",
    sameDayCutoff: "18:00",
    active: true,
    revision: 1,
    zones: [
      {
        id: "dhaka-gulshan-banani",
        name: "Gulshan · Banani · Baridhara",
        areas: ["Gulshan", "Banani", "Baridhara", "Niketan"],
        deliveryFee: 80,
        etaMinMinutes: 45,
        etaMaxMinutes: 90,
        sameDayCutoff: "18:00",
        active: true,
        special: true,
      },
      {
        id: "dhaka-dhanmondi",
        name: "Dhanmondi · Mohammadpur",
        areas: ["Dhanmondi", "Lalmatia", "Mohammadpur", "Jigatola"],
        deliveryFee: 80,
        etaMinMinutes: 60,
        etaMaxMinutes: 120,
        sameDayCutoff: "18:00",
        active: true,
        special: true,
      },
      {
        id: "dhaka-mirpur",
        name: "Mirpur · Kafrul",
        areas: ["Mirpur", "Pallabi", "Kafrul", "Shewrapara"],
        deliveryFee: 90,
        etaMinMinutes: 90,
        etaMaxMinutes: 150,
        sameDayCutoff: "17:00",
        active: true,
        special: true,
      },
      {
        id: "dhaka-uttara",
        name: "Uttara · Airport",
        areas: ["Uttara", "Airport", "Khilkhet", "Nikunja"],
        deliveryFee: 100,
        etaMinMinutes: 90,
        etaMaxMinutes: 150,
        sameDayCutoff: "17:00",
        active: true,
        special: true,
      },
      {
        id: "dhaka-motijheel",
        name: "Motijheel · Old Dhaka",
        areas: ["Motijheel", "Dilkusha", "Wari", "Old Dhaka"],
        deliveryFee: 90,
        etaMinMinutes: 90,
        etaMaxMinutes: 150,
        sameDayCutoff: "16:30",
        active: true,
        special: true,
      },
      {
        id: "dhaka-badda",
        name: "Badda · Rampura",
        areas: ["Badda", "Rampura", "Khilgaon", "Hatirjheel"],
        deliveryFee: 90,
        etaMinMinutes: 60,
        etaMaxMinutes: 120,
        sameDayCutoff: "18:00",
        active: true,
        special: true,
      },
    ],
  },
  "zipgrip-chattogram": {
    id: "hub_chattogram_central",
    name: "Chattogram Central Hub",
    city: "Chattogram",
    regionLabel: "Chattogram City",
    address: "Plot 7, CDA Avenue, Nasirabad, Chattogram 4000",
    timezone: "Asia/Dhaka",
    operatingHours: "9:00 AM – 9:00 PM",
    sameDayCutoff: "17:00",
    active: true,
    revision: 1,
    zones: [
      {
        id: "ctg-khulshi",
        name: "Khulshi · Nasirabad",
        areas: ["Khulshi", "Nasirabad", "Panchlaish"],
        deliveryFee: 90,
        etaMinMinutes: 60,
        etaMaxMinutes: 120,
        sameDayCutoff: "17:00",
        active: true,
        special: true,
      },
      {
        id: "ctg-agrabad",
        name: "Agrabad · Halishahar",
        areas: ["Agrabad", "GEC", "Halishahar"],
        deliveryFee: 90,
        etaMinMinutes: 90,
        etaMaxMinutes: 150,
        sameDayCutoff: "16:30",
        active: true,
        special: true,
      },
      {
        id: "ctg-akbarshah",
        name: "Akbarshah · Chandgaon",
        areas: ["Akbarshah", "Chandgaon", "Bahaddarhat"],
        deliveryFee: 100,
        etaMinMinutes: 90,
        etaMaxMinutes: 150,
        sameDayCutoff: "16:30",
        active: true,
        special: true,
      },
    ],
  },
};

/**
 * Bootstrap copy of tenant metadata so the shell can render before the API responds.
 * Live values are always fetched from GET /api/v1/tenants and /tenants/{id}/config.
 */
export const TENANT_BOOTSTRAP: Record<string, TenantConfig> = {
  "zipgrip-dhaka": {
    id: "zipgrip-dhaka",
    name: "ZipGrip Dhaka",
    regionLabel: "Dhaka City",
    currencyCode: "BDT",
    currencySymbol: "৳",
    announcement: "A LITTLE MORE LIFE, IN EVERY LITTLE THING.",
    deliveryFees: { insideMetro: 80, outsideMetro: 130 },
    features: {
      bundles_enabled: true,
      express_delivery_enabled: true,
      companion_chat_enabled: true,
      multi_hub_enabled: false,
    },
    hub: HUB_BOOTSTRAP["zipgrip-dhaka"]!,
  },
  "zipgrip-chattogram": {
    id: "zipgrip-chattogram",
    name: "ZipGrip Chattogram",
    regionLabel: "Chattogram City",
    currencyCode: "BDT",
    currencySymbol: "৳",
    announcement: "A LITTLE MORE LIFE, IN EVERY LITTLE THING — CHATTOGRAM & NATIONWIDE.",
    deliveryFees: { insideMetro: 90, outsideMetro: 140 },
    features: {
      bundles_enabled: false,
      express_delivery_enabled: false,
      companion_chat_enabled: true,
      multi_hub_enabled: false,
    },
    hub: HUB_BOOTSTRAP["zipgrip-chattogram"]!,
  },
};

export function getActiveHubZones(tenant: TenantConfig): DeliveryZone[] {
  return tenant.hub?.zones.filter((zone) => zone.active) ?? [];
}

export function findActiveHubZone(
  tenant: TenantConfig,
  zoneId: string | null | undefined
): DeliveryZone | null {
  if (!zoneId) return null;
  return tenant.hub?.zones.find((zone) => zone.id === zoneId && zone.active) ?? null;
}

export function getMinActiveZoneFee(tenant: TenantConfig): number {
  const fees = getActiveHubZones(tenant).map((zone) => zone.deliveryFee);
  return fees.length > 0 ? Math.min(...fees) : tenant.deliveryFees.insideMetro;
}

export function formatZoneEta(zone: DeliveryZone): string {
  return `${zone.etaMinMinutes}–${zone.etaMaxMinutes} min`;
}

export const CATEGORIES: CategoryMeta[] = [
  {
    id: "gourmet",
    name: "Gourmet Kitchen",
    shortName: "Gourmet",
    kicker: "For the love of making",
    description:
      "For the home bakers, curious cooks and people who find joy in making something delicious.",
    audience:
      "For the ones who believe a little flour, a little chocolate and a little love can make a day.",
    imageUrl: "/assets/categories/gourmet.webp",
    subcategories: ["Baking", "Ingredients", "Tea & Drinks"],
  },
  {
    id: "beauty",
    name: "Beauty & Care",
    shortName: "Beauty",
    kicker: "Your everyday ritual",
    description:
      "A little time for yourself. Thoughtful discoveries for beauty, personal care and everyday wellbeing.",
    audience: "For every version of you. Your pace, your ritual, your kind of beautiful.",
    imageUrl: "/assets/categories/beauty.webp",
    subcategories: ["Skincare", "Body Care", "Fragrance"],
  },
  {
    id: "style",
    name: "Personal Style",
    shortName: "Style",
    kicker: "The details that feel like you",
    description:
      "Accessories and personal finds for the woman who makes her own rules about style.",
    audience: "For the woman who dresses for herself and finds beauty in the little details.",
    imageUrl: "/assets/categories/style.webp",
    subcategories: ["Bags", "Accessories", "Leather Goods"],
  },
  {
    id: "living",
    name: "Home & Living",
    shortName: "Living",
    kicker: "Make a space your own",
    description:
      "Small details, thoughtful objects and little comforts that make a house feel like home.",
    audience:
      "For the homemakers, dreamers, hosts and home lovers who create a feeling—not just a space.",
    imageUrl: "/assets/categories/living.webp",
    subcategories: ["Home Decor", "Table & Kitchen", "Wellbeing"],
  },
  {
    id: "momkids",
    name: "Mom & Kids",
    shortName: "Mom & Kids",
    kicker: "For the love that grows",
    description:
      "For motherhood in all its forms, little milestones, growing minds and the everyday magic of family life.",
    audience:
      "For the mothers doing a hundred things, the little ones discovering the world and the families growing together.",
    imageUrl: "/assets/categories/momkids.webp",
    subcategories: ["Baby Care", "Mom's Corner", "Kids & Play", "Learning", "Family Gifts"],
  },
  {
    id: "gifting",
    name: "Gifts & Flowers",
    shortName: "Gifting",
    kicker: "Make someone feel remembered",
    description:
      "Thoughtful gestures, beautiful flowers and curated surprises for the people who make life special.",
    audience:
      "For the thoughtful ones who remember birthdays, celebrate little wins and make ordinary days memorable.",
    imageUrl: "/assets/categories/gifting.webp",
    subcategories: ["Flowers", "Gift Boxes", "Celebrations"],
  },
];

export const HERO_MEDIA = {
  mainHero: "/assets/editorial/hero-main.webp",
  shopAllHero: "/assets/editorial/shop-all.webp",
  storyEditorial: "/assets/editorial/story-bouquet.webp",
  journalFamily: "/assets/editorial/journal-family.webp",
};

/** Featured products are chosen by slug so every tenant's catalog ids render correctly. */
export const FEATURED_SLUGS = [
  "dutch-process-cocoa-powder",
  "hydrating-face-serum",
  "everyday-leather-tote",
  "botanical-scented-candle",
  "newborn-organic-cotton-set",
  "fresh-seasonal-bouquet",
  "wooden-learning-blocks",
  "luxury-gift-box",
] as const;
