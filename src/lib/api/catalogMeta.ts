import type { components } from "./schema";

export type TenantConfig = components["schemas"]["TenantConfigDto"];
export type FeatureFlags = components["schemas"]["FeatureFlagsDto"];
export type Product = components["schemas"]["ProductDto"];
export type Bundle = components["schemas"]["BundleDto"];
export type CartLineDto = components["schemas"]["CartLineDto"];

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
 * Bootstrap copy of tenant metadata so the shell can render before the API responds.
 * Live values are always fetched from GET /api/v1/tenants and /tenants/{id}/config.
 */
export const TENANT_BOOTSTRAP: Record<string, TenantConfig> = {
  "zipgrip-dhaka": {
    id: "zipgrip-dhaka",
    name: "ZipGrip Dhaka",
    regionLabel: "Dhaka Metro",
    currencyCode: "BDT",
    currencySymbol: "৳",
    announcement: "A LITTLE MORE LIFE, IN EVERY LITTLE THING.",
    deliveryFees: { insideMetro: 80, outsideMetro: 130 },
    features: {
      bundles_enabled: true,
      express_delivery_enabled: true,
      companion_chat_enabled: true,
    },
  },
  "zipgrip-chattogram": {
    id: "zipgrip-chattogram",
    name: "ZipGrip Chattogram",
    regionLabel: "Chattogram Hub",
    currencyCode: "BDT",
    currencySymbol: "৳",
    announcement: "A LITTLE MORE LIFE, IN EVERY LITTLE THING — CHATTOGRAM & NATIONWIDE.",
    deliveryFees: { insideMetro: 90, outsideMetro: 140 },
    features: {
      bundles_enabled: false,
      express_delivery_enabled: false,
      companion_chat_enabled: true,
    },
  },
};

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
