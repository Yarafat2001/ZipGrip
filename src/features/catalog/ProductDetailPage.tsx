import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Bell,
  BellRing,
  ChevronDown,
  Minus,
  Plus,
  ArrowLeftRight,
  ScanBarcode,
} from "lucide-react";
import { fetchProduct, fetchProducts } from "@/lib/api/client";
import { fetchProductReviews } from "@/lib/api/reviews";
import type { RestockAlertConfirmationDto } from "@/lib/api/restockAlerts";
import { ApiProblemError } from "@/lib/api/problemDetails";
import {
  CATEGORIES,
  getActiveHubZones,
  getMinActiveZoneFee,
  getProductAvailableQty,
  getProductStockStatus,
  productQueryKey,
  type Product,
} from "@/lib/api/catalogMeta";
import { StockStatusPill } from "@/features/admin/StockStatusPill";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/utils";
import { resolveProductImageUrl } from "@/lib/mediaAssets";
import { findProductByScan, getProductSku } from "@/lib/barcode";
import { BarcodeLabel } from "@/components/BarcodeLabel";
import { BarcodeScannerModal } from "@/components/BarcodeScannerModal";
import { useTenant } from "@/features/tenant/TenantContext";
import { useCart } from "@/features/checkout/CartContext";
import { useCompare } from "@/features/compare/CompareContext";
import { WishlistButton } from "@/features/wishlist/WishlistButton";
import { ProductReviews, StarRow } from "./ProductReviews";
import { PriceAlertCard } from "./PriceAlertCard";
import { RestockNotifyModal } from "./RestockNotifyModal";

const MAX_QTY = 20;

export function ProductDetailPage() {
  const { productId } = useParams<{ productId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { tenantId, tenant } = useTenant();
  const { addItem, setDrawerOpen, showToast } = useCart();
  const { isComparing, toggleItem: toggleCompare } = useCompare();
  const [qty, setQty] = useState(1);
  const [showBarcode, setShowBarcode] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [restockModalOpen, setRestockModalOpen] = useState(false);
  const [restockConfirmation, setRestockConfirmation] =
    useState<RestockAlertConfirmationDto | null>(null);

  const numericId = Number(productId);
  const validId = Number.isInteger(numericId) && numericId > 0;

  const { data: product, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["product", tenantId, numericId],
    queryFn: () => fetchProduct(tenantId, numericId),
    enabled: validId,
    retry: false,
    placeholderData: () =>
      queryClient
        .getQueryData<Product[]>(productQueryKey(tenantId))
        ?.find((p) => p.id === numericId),
  });

  const { data: reviewsData } = useQuery({
    queryKey: ["reviews", tenantId, numericId],
    queryFn: () => fetchProductReviews(tenantId, numericId),
    enabled: validId && Boolean(product),
    staleTime: 30_000,
  });

  const { data: catalogProducts = [] } = useQuery({
    queryKey: productQueryKey(tenantId),
    queryFn: () => fetchProducts(tenantId),
    staleTime: 60_000,
    enabled: scannerOpen,
  });

  if (!validId || (isError && error instanceof ApiProblemError && error.status === 404)) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center">
        <h1 className="font-sans text-3xl font-semibold text-navy">Product not found</h1>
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
        <div className="h-10 w-40 animate-pulse rounded-full bg-cream" />
        <div className="mt-8 grid gap-8 md:grid-cols-2 lg:gap-12">
          <div className="aspect-[4/3] w-full animate-pulse bg-cream md:aspect-square" />
          <div className="space-y-4">
            <div className="h-4 w-28 animate-pulse bg-cream" />
            <div className="h-10 w-3/4 animate-pulse bg-cream" />
            <div className="h-6 w-24 animate-pulse bg-cream" />
            <div className="h-16 w-full animate-pulse bg-cream" />
            <span className="sr-only">Loading product details…</span>
          </div>
        </div>
      </div>
    );
  }

  if (isError || !product) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center" role="alert">
        <h1 className="font-sans text-3xl font-semibold text-navy">We couldn&apos;t load this product</h1>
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
  const reviewSummary = reviewsData?.summary;
  const sku = getProductSku(tenantId, product.id);

  const handleBarcodeScan = (code: string) => {
    const match = findProductByScan(code, catalogProducts.length ? catalogProducts : [product], tenantId);
    if (!match) {
      showToast(`No product found for "${code}"`);
      return;
    }
    if (match.id === product.id) {
      showToast(`SKU verified — matches ${product.name}`);
      return;
    }
    showToast(`Opening ${match.name}`);
    navigate(`/product/${match.id}`);
  };

  return (
    <div className="mx-auto max-w-[1180px] px-4 py-8 sm:px-6 sm:py-12">
      <Link
        to={category ? `/shop/${category.id}` : "/shop"}
        className="inline-flex min-h-10 items-center gap-2 rounded-full border border-line-strong bg-surface px-4 py-2 text-xs font-semibold text-navy-deep transition-colors hover:bg-cream focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy"
      >
        <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
        Back to {category?.name ?? "collection"}
      </Link>

      <div className="mt-8 grid gap-8 md:grid-cols-2 lg:gap-14">
        <div className="self-start overflow-hidden bg-cream md:sticky md:top-24">
          <img
            src={resolveProductImageUrl(product)}
            alt={product.name}
            width={720}
            height={720}
            decoding="async"
            referrerPolicy="no-referrer"
            className="aspect-[4/3] h-full w-full object-cover md:aspect-square"
          />
        </div>

        <div className="flex flex-col justify-center">
          <p className="kicker-editorial text-gold-text">
            {category?.name ?? product.categoryId} · {product.tag}
          </p>

          <h1 className="mt-3 font-sans text-[clamp(2.15rem,4.2vw,3rem)] font-medium leading-[1.08] tracking-[-0.022em] text-navy-deep">
            {product.name}
          </h1>

          {reviewSummary && reviewSummary.totalCount > 0 && (
            <a
              href="#reviews"
              className="mt-3 inline-flex w-fit items-center gap-2 text-xs text-secondary transition-colors hover:text-navy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy"
            >
              <StarRow rating={reviewSummary.averageRating} />
              <span className="tabular font-semibold text-navy">
                {reviewSummary.averageRating.toFixed(1)}
              </span>
              <span className="tabular underline underline-offset-4">
                {reviewSummary.totalCount}{" "}
                {reviewSummary.totalCount === 1 ? "review" : "reviews"}
              </span>
            </a>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <p className="tabular text-[26px] font-bold tracking-[-0.015em] text-ink">
              {formatMoney(product.price, tenant.currencySymbol)}
            </p>
            <StockStatusPill
              status={getProductStockStatus(product)}
              availableQty={getProductAvailableQty(product)}
              showCount={getProductAvailableQty(product) > 0}
              testId={
                !product.inStock ? "product-out-of-stock-badge" : "product-stock-status-pill"
              }
            />
          </div>
          <p className="mt-4 text-[15.5px] leading-[1.82] text-secondary">
            {product.description}
          </p>

          {product.inStock ? (
            <div className="mt-7 flex items-center gap-4">
              <span className="text-xs font-semibold uppercase tracking-[0.1em] text-navy">
                Quantity
              </span>
              <div className="inline-flex items-center rounded-full border border-line-strong bg-surface">
                <button
                  type="button"
                  onClick={() => setQty((q) => Math.max(1, q - 1))}
                  aria-label="Decrease quantity"
                  disabled={qty <= 1}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-l-full text-secondary hover:text-navy focus-visible:outline-2 focus-visible:outline-navy disabled:opacity-40"
                >
                  <Minus className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
                </button>
                <span className="tabular min-w-8 text-center text-sm font-semibold text-navy" aria-live="polite">
                  {qty}
                </span>
                <button
                  type="button"
                  onClick={() => setQty((q) => Math.min(MAX_QTY, q + 1))}
                  aria-label="Increase quantity"
                  disabled={qty >= MAX_QTY}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-r-full text-secondary hover:text-navy focus-visible:outline-2 focus-visible:outline-navy disabled:opacity-40"
                >
                  <Plus className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-6 rounded-xl border border-line bg-cream/65 px-4 py-3 font-sans text-xs leading-relaxed text-secondary">
              {restockConfirmation ? (
                <span>
                  Priority alert active for{" "}
                  <strong className="text-navy-deep">{restockConfirmation.maskedContact}</strong> ·{" "}
                  {restockConfirmation.estimatedRestockWindow}.
                </span>
              ) : (
                <span>
                  Currently sold out at {tenant.name}. Join the priority list and we&apos;ll message
                  you the moment fresh inventory arrives.
                </span>
              )}
            </div>
          )}

          <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            {product.inStock ? (
              <Button
                type="button"
                variant="primary"
                size="lg"
                className="tabular w-full sm:w-auto sm:min-w-64"
                onClick={() => {
                  addItem(product.id, qty);
                  setDrawerOpen(true);
                }}
              >
                Add to bag · {formatMoney(product.price * qty, tenant.currencySymbol)}
              </Button>
            ) : (
              <Button
                type="button"
                variant={restockConfirmation ? "outline" : "primary"}
                size="lg"
                data-testid="notify-restock-btn"
                className="w-full sm:w-auto sm:min-w-64"
                onClick={() => setRestockModalOpen(true)}
              >
                {restockConfirmation ? (
                  <>
                    <BellRing className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
                    Restock alert set · Edit
                  </>
                ) : (
                  <>
                    <Bell className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
                    Notify me when back in stock
                  </>
                )}
              </Button>
            )}
            <WishlistButton
              productId={product.id}
              productName={product.name}
              variant="button"
              className="w-full sm:w-auto"
            />
            <Button
              type="button"
              variant={isComparing(product.id) ? "primary" : "outline"}
              size="lg"
              aria-pressed={isComparing(product.id)}
              className="w-full sm:w-auto"
              onClick={() => toggleCompare(product.id)}
            >
              <ArrowLeftRight className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
              {isComparing(product.id) ? "Comparing" : "Compare"}
            </Button>
          </div>

          <PriceAlertCard
            productId={product.id}
            productName={product.name}
            currentPrice={product.price}
          />

          <p
            data-testid="pdp-hub-fulfillment"
            className="tabular mt-5 border-t border-line pt-4 text-xs leading-relaxed text-muted"
          >
            Dispatched from {tenant.hub.name} across {getActiveHubZones(tenant).length} active{" "}
            {getActiveHubZones(tenant).length === 1 ? "special zone" : "special zones"} from{" "}
            {formatMoney(getMinActiveZoneFee(tenant), tenant.currencySymbol)} · Same-day cutoff{" "}
            {tenant.hub.sameDayCutoff}.
          </p>

          <div className="mt-4 rounded-xl border border-line bg-surface/80 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-sans text-[11px] font-bold uppercase tracking-[0.12em] text-muted">
                  SKU &amp; Barcode
                </p>
                <p className="tabular mt-0.5 font-sans text-sm font-bold tracking-[0.06em] text-navy-deep">
                  {sku}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid="product-toggle-barcode-btn"
                  aria-expanded={showBarcode}
                  onClick={() => setShowBarcode((prev) => !prev)}
                  className="h-9 px-3 font-sans text-xs"
                >
                  {showBarcode ? "Hide label" : "Show label"}
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform ${showBarcode ? "rotate-180" : ""}`}
                    aria-hidden="true"
                  />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid="product-scan-barcode-btn"
                  onClick={() => setScannerOpen(true)}
                  className="h-9 px-3 font-sans text-xs"
                >
                  <ScanBarcode className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                  Scan barcode
                </Button>
              </div>
            </div>

            {showBarcode && (
              <div className="mt-3">
                <BarcodeLabel
                  value={sku}
                  title={product.name}
                  subtitle={`${tenant.name} · ${formatMoney(product.price, tenant.currencySymbol)}`}
                  compact={false}
                />
              </div>
            )}
          </div>
        </div>
      </div>

      <ProductReviews productId={product.id} productName={product.name} />

      <BarcodeScannerModal
        open={scannerOpen}
        onOpenChange={setScannerOpen}
        onScan={handleBarcodeScan}
        title="Scan product barcode"
        description={`Verify ${sku} or scan another item to jump straight to its page.`}
        placeholder={`e.g. ${sku}`}
      />

      <RestockNotifyModal
        product={product}
        open={restockModalOpen}
        onOpenChange={setRestockModalOpen}
        onSubscribed={setRestockConfirmation}
      />
    </div>
  );
}
