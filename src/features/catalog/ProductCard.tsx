import { useState } from "react";
import { Link } from "react-router-dom";
import { Heart, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CATEGORIES, type Product } from "@/lib/api/catalogMeta";
import { formatMoney } from "@/lib/utils";
import { useTenant } from "@/features/tenant/TenantContext";
import { useCart } from "@/features/checkout/CartContext";

/**
 * Direction 1 Editorial Product Card:
 * Quiet warm surface with hairline border, nested radius (12px card / 8px controls),
 * tabular-nums pricing, and restrained secondary Add action so chrome stays calm.
 */
export function ProductCard({ product }: { product: Product }) {
  const { tenant } = useTenant();
  const { addItem } = useCart();
  const [saved, setSaved] = useState(false);

  const categoryName = CATEGORIES.find((c) => c.id === product.categoryId)?.name ?? product.categoryId;

  return (
    <article className="flex h-full flex-col overflow-hidden rounded-xl border border-line bg-surface transition-colors duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-line-strong">
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-cream">
        <Link to={`/product/${product.id}`} className="block h-full w-full" aria-label={`View ${product.name}`}>
          <img
            src={product.imageUrl}
            alt={product.name}
            width={720}
            height={540}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover"
          />
        </Link>
        <Badge variant="paper" className="pointer-events-none absolute left-3 top-3 max-w-[calc(100%-4.5rem)] truncate">
          {product.tag}
        </Badge>
        <button
          type="button"
          onClick={() => setSaved((s) => !s)}
          aria-label={saved ? `Remove ${product.name} from wishlist` : `Save ${product.name} to wishlist`}
          aria-pressed={saved}
          className="absolute right-2 top-2 inline-flex h-11 w-11 items-center justify-center rounded-lg border border-line bg-surface/95 text-secondary transition-colors hover:bg-cream hover:text-ink focus-visible:outline-2 focus-visible:outline-navy sm:right-3 sm:top-3 sm:h-9 sm:w-9"
        >
          <Heart
            className={saved ? "h-4 w-4 fill-navy text-navy" : "h-4 w-4"}
            strokeWidth={1.5}
            aria-hidden="true"
          />
        </button>
      </div>

      <div className="flex flex-1 flex-col p-4">
        <p className="text-xs font-medium text-muted">{categoryName}</p>
        <h3 className="mt-1 font-serif text-lg font-normal leading-snug text-ink">
          <Link to={`/product/${product.id}`} className="hover:text-navy hover:underline">
            {product.name}
          </Link>
        </h3>
        <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-secondary sm:text-sm">
          {product.description}
        </p>

        <div className="mt-auto flex items-center justify-between gap-2 border-t border-line pt-4">
          <span className="tabular text-sm font-medium text-ink sm:text-base">
            {formatMoney(product.price, tenant.currencySymbol)}
          </span>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="h-11 px-4 sm:h-9"
            onClick={() => addItem(product.id, 1)}
            aria-label={`Add ${product.name} to bag`}
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            Add
          </Button>
        </div>
      </div>
    </article>
  );
}
