import storyEditorialRitualImg from "@/assets/images/story_editorial_ritual_1798181000966.jpg";
import productFreshBouquetImg from "@/assets/images/product_fresh_bouquet_1798181001527.jpg";
import productLuxuryGiftBoxImg from "@/assets/images/product_luxury_gift_box_1798180997476.jpg";
import journalGourmetLifeImg from "@/assets/images/journal_gourmet_life_1798181000655.jpg";
import journalSelfCareImg from "@/assets/images/journal_self_care_1798180991055.jpg";
import journalFamilyMomentsImg from "@/assets/images/journal_family_moments_1798180997096.jpg";

export const EDITORIAL_MEDIA = {
  storyEditorial: storyEditorialRitualImg,
  journalGourmet: journalGourmetLifeImg,
  journalSelfCare: journalSelfCareImg,
  journalFamily: journalFamilyMomentsImg,
} as const;

export const PRODUCT_SHOWCASE_MEDIA = {
  freshBouquet: productFreshBouquetImg,
  luxuryGiftBox: productLuxuryGiftBoxImg,
} as const;

const PRODUCT_IMAGE_OVERRIDES: Record<string, string> = {
  "fresh-seasonal-bouquet": productFreshBouquetImg,
  "luxury-gift-box": productLuxuryGiftBoxImg,
};

export function resolveProductImageUrl(product: { slug?: string; imageUrl: string }): string {
  if (product.slug && product.slug in PRODUCT_IMAGE_OVERRIDES) {
    return PRODUCT_IMAGE_OVERRIDES[product.slug]!;
  }
  return product.imageUrl;
}
