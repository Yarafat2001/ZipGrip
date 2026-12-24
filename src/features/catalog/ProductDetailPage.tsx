import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Minus, Plus } from "lucide-react";
import { fetchProduct } from "@/lib/api/client";
import { ApiProblemError } from "@/lib/api/problemDetails";
import { CATEGORIES } from "@/lib/api/catalogMeta";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatMoney } from "@/lib/utils";
import { useTenant } from "@/features/tenant/TenantContext";
import { useCart } from "@/features/checkout/CartContext";

const MAX_QTY = 20;

export function ProductDetailPage() {
  const { productId } = useParams<{ productId: string }>();
  const { tenantId, tenant } = useTenant();
  const { addItem, setDrawerOpen } = useCart();
  const [qty, setQty] = useState(1);

  const numericId = Number(productId);
  const validId = Number.isInteger(numericId) && numericId > 0;

  const { data: product, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["product", tenantId, numericId],
    queryFn: () => fetchProduct(tenantId, numericId),
    enabled: validId,
    retry: false,
  });

  if (!validId || (isError && error instanceof ApiProblemError && error.status === 404)) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center">
        <h1 className="font-serif text-3xl font-normal text-ink">Product not found</h1>
        <p className="mt-2 text-sm text-secondary">
          This find may have moved or is not stocked in this storefront.
        </p>
        <Button asChild variant="primary" className="mt-6">
          <Link to="/shop">Back to collection</Link>
        </Button>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="mx-auto max-w-[1160px] px-4 py-8 sm:px-6 sm:py-12" role="status" aria-live="polite">
        <div className="h-10 w-40 animate-pulse rounded-lg bg-cream" />
        <div className="mt-8 grid gap-8 md:grid-cols-2 lg:gap-12">
          <div className="aspect-[4/3] w-full animate-pulse rounded-2xl bg-cream md:aspect-square" />
          <div className="space-y-4">
            <div className="h-4 w-28 animate-pulse rounded bg-cream" />
            <div className="h-10 w-3/4 animate-pulse rounded bg-cream" />
            <div className="h-6 w-24 animate-pulse rounded bg-cream" />
            <div className="h-16 w-full animate-pulse rounded bg-cream" />
            <span className="sr-only">Loading product details…</span>
          </div>
        </div>
      </div>
    );
  }

  if (isError || !product) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center" role="alert">
        <h1 className="font-serif text-3xl font-normal text-ink">We couldn&apos;t load this product</h1>
        <p className="mt-2 text-sm text-secondary">Please try again in a moment.</p>
        <div className="mt-6 flex justify-center gap-3">
          <Button variant="primary" onClick={() => void refetch()}>
            Try again
          </Button>
          <Button asChild variant="secondary">
            <Link to="/shop">Back to collection</Link>
          </Button>
        </div>
      </div>
    );
  }

  const category = CATEGORIES.find((c) => c.id === product.categoryId);

  return (
    <div className="mx-auto max-w-[1160px] px-4 py-8 sm:px-6 sm:py-12">
      <Link
        to={category ? `/shop/${category.id}` : "/shop"}
        className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-line-strong bg-surface px-3.5 py-2 text-xs font-medium text-secondary transition-colors hover:bg-cream hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy"
      >
        <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
        Back to {category?.name ?? "collection"}
      </Link>

      <div className="mt-8 grid gap-8 md:grid-cols-2 lg:gap-12">
        <div className="overflow-hidden rounded-2xl border border-line bg-cream">
          <img
            src={product.imageUrl}
            alt={product.name}
            width={720}
            height={540}
            decoding="async"
            className="aspect-[4/3] h-full w-full object-cover md:aspect-square"
          />
        </div>

        <div className="flex flex-col justify-center">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-gold-text">{category?.name ?? product.categoryId}</span>
            <Badge variant="outline">{product.tag}</Badge>
          </div>

          <h1 className="mt-3 font-serif text-3xl font-normal tracking-[-0.015em] text-ink sm:text-4xl">
            {product.name}
          </h1>
          <p className="tabular mt-3 text-2xl font-medium text-ink">
            {formatMoney(product.price, tenant.currencySymbol)}
          </p>
          <p className="mt-4 text-sm leading-relaxed text-secondary sm:text-base">
            {product.description}
          </p>

          <div className="mt-6 flex items-center gap-4">
            <span className="text-xs font-medium text-secondary">Quantity</span>
            <div className="inline-flex items-center rounded-lg border border-line-strong bg-surface">
              <button
                type="button"
                onClick={() => setQty((q) => Math.max(1, q - 1))}
                aria-label="Decrease quantity"
                disabled={qty <= 1}
                className="inline-flex h-11 w-11 items-center justify-center rounded-l-lg text-secondary hover:text-ink focus-visible:outline-2 focus-visible:outline-navy disabled:opacity-40"
              >
                <Minus className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              </button>
              <span className="tabular min-w-8 text-center text-sm font-medium" aria-live="polite">
                {qty}
              </span>
              <button
                type="button"
                onClick={() => setQty((q) => Math.min(MAX_QTY, q + 1))}
                aria-label="Increase quantity"
                disabled={qty >= MAX_QTY}
                className="inline-flex h-11 w-11 items-center justify-center rounded-r-lg text-secondary hover:text-ink focus-visible:outline-2 focus-visible:outline-navy disabled:opacity-40"
              >
                <Plus className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              </button>
            </div>
          </div>

          <Button
            type="button"
            variant="primary"
            size="lg"
            className="tabular mt-6 w-full sm:max-w-sm"
            onClick={() => {
              addItem(product.id, qty);
              setDrawerOpen(true);
            }}
          >
            Add to bag · {formatMoney(product.price * qty, tenant.currencySymbol)}
          </Button>

          <p className="tabular mt-4 text-xs text-muted">
            Fulfilled by {tenant.name}. Standard delivery from{" "}
            {formatMoney(tenant.deliveryFees.insideMetro, tenant.currencySymbol)}.
          </p>
        </div>
      </div>
    </div>
  );
}
