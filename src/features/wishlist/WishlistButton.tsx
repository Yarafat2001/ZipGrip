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
      data-testid={`wishlist-toggle-${productId}`}
      className={cn(
        "inline-flex h-11 w-11 items-center justify-center rounded-lg border border-line bg-surface/95 text-secondary transition-colors hover:bg-cream hover:text-ink focus-visible:outline-2 focus-visible:outline-navy sm:h-9 sm:w-9",
        saved && "border-navy/30 text-navy",
        className
      )}
    >
      <Heart
        className={cn("h-4 w-4", saved && "fill-navy text-navy")}
        strokeWidth={1.5}
        aria-hidden="true"
      />
    </button>
  );
}
