import { useEffect } from "react";
import { BrowserRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { TenantProvider } from "@/features/tenant/TenantContext";
import { AuthProvider } from "@/features/auth/AuthContext";
import { AuthModal } from "@/features/auth/AuthModal";
import { CartProvider, useCart } from "@/features/checkout/CartContext";
import { CartDrawer } from "@/features/checkout/CartDrawer";
import { HomePage } from "@/pages/HomePage";
import { CatalogPage } from "@/features/catalog/CatalogPage";
import { ProductDetailPage } from "@/features/catalog/ProductDetailPage";
import { CheckoutPage } from "@/features/checkout/CheckoutPage";
import { ApiProblemError } from "@/lib/api/problemDetails";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      retry: (failureCount, error) => {
        // Client errors (400/401/403/404/409/429) are deterministic; do not hammer the API.
        if (error instanceof ApiProblemError && error.status >= 400 && error.status < 500) {
          return false;
        }
        return failureCount < 1;
      },
    },
  },
});

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, [pathname]);
  return null;
}

function ToastRegion() {
  const { toastMessage } = useCart();
  if (!toastMessage) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed bottom-5 left-1/2 z-50 max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-full bg-charcoal px-5 py-2.5 text-center text-xs font-semibold text-surface shadow-lg"
    >
      {toastMessage}
    </div>
  );
}

export function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <TenantProvider>
          <AuthProvider>
            <CartProvider>
              <BrowserRouter>
                <ScrollToTop />
                <a
                  href="#main-content"
                  className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:inline-flex focus:min-h-11 focus:items-center focus:rounded-lg focus:bg-navy focus:px-4 focus:py-2.5 focus:text-sm focus:font-medium focus:text-surface focus:outline-2 focus:outline-offset-2 focus:outline-gold"
                >
                  Skip to main content
                </a>
                <div className="flex min-h-screen flex-col">
                  <Header />
                  <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
                    <Routes>
                      <Route path="/" element={<HomePage />} />
                      <Route path="/shop" element={<CatalogPage />} />
                      <Route path="/shop/:categoryId" element={<CatalogPage />} />
                      <Route path="/product/:productId" element={<ProductDetailPage />} />
                      <Route path="/checkout" element={<CheckoutPage />} />
                      <Route path="*" element={<HomePage />} />
                    </Routes>
                  </main>
                  <Footer />
                </div>
                <CartDrawer />
                <AuthModal />
                <ToastRegion />
              </BrowserRouter>
            </CartProvider>
          </AuthProvider>
        </TenantProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
