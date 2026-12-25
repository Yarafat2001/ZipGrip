import { Heart } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useWishlist } from "./WishlistContext";

interface WishlistButtonProps {
  productId: number;
  productName: string;
  variant?: "icon" | "button";
  className?: string;
}

/**
 * Shared wishlist toggle button backed by WishlistContext.
 * Supports the compact overlay icon on product cards and a labeled secondary button on detail pages.
 */
export function WishlistButton({
  productId,
  productName,
  variant = "icon",
  className,
}: WishlistButtonProps) {
  const { isSaved, toggleItem } = useWishlist();
  const saved = isSaved(productId);
  const ariaLabel = saved
    ? `Remove ${productName} from wishlist`
    : `Save ${productName} to wishlist`;

  if (variant === "button") {
    return (
      <Button
        type="button"
        variant="secondary"
        size="lg"
        onClick={() => toggleItem(productId)}
        aria-label={ariaLabel}
        aria-pressed={saved}
        data-testid="wishlist-toggle-detail"
        className={cn(
          saved && "border-navy/40 bg-cream text-navy hover:border-navy hover:bg-cream",
          className
        )}
      >
        <Heart
          className={cn("h-4 w-4", saved && "fill-navy text-navy")}
          strokeWidth={1.5}
          aria-hidden="true"
        />
        {saved ? "Saved to wishlist" : "Save for later"}
      </Button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => toggleItem(productId)}
      aria-label={ariaLabel}
      aria-pressed={saved}
      title={saved ? "Saved in wishlist" : "Quick add to wishlist"}
      data-testid={`wishlist-toggle-${productId}`}
      className={cn(
        "inline-flex h-10 w-10 items-center justify-center rounded-full border backdrop-blur-md transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:scale-105 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy sm:h-9 sm:w-9",
        saved
          ? "border-[#d4ab00] bg-[#f0c400] text-[#0e172a] shadow-[0_6px_18px_rgba(217,176,0,0.3)]"
          : "border-line-strong/80 bg-surface/92 text-ink shadow-[0_6px_16px_rgba(14,24,40,0.12)] hover:border-[#d4ab00] hover:bg-[#f0c400] hover:text-[#0e172a]",
        className
      )}
    >
      <Heart
        className={cn("h-4 w-4 transition-transform duration-200", saved && "fill-[#0e172a] scale-105")}
        strokeWidth={1.75}
        aria-hidden="true"
      />
    </button>
  );
}
