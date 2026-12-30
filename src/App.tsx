import { Suspense, lazy, useEffect } from "react";
import { BrowserRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { NotificationToastViewport } from "@/components/layout/NotificationToast";
import { ThemeProvider } from "@/features/theme/ThemeContext";
import { TenantProvider } from "@/features/tenant/TenantContext";
import { NotificationProvider } from "@/features/notifications/NotificationContext";
import { AuthProvider } from "@/features/auth/AuthContext";
import { ProfileModal } from "@/features/auth/ProfileModal";
import { AuthPage } from "@/pages/AuthPage";
import { CartProvider } from "@/features/checkout/CartContext";
import { CartDrawer } from "@/features/checkout/CartDrawer";
import { WishlistProvider } from "@/features/wishlist/WishlistContext";
import { WishlistDrawer } from "@/features/wishlist/WishlistDrawer";
import { WishlistPage } from "@/features/wishlist/WishlistPage";
import { OrderTrackingProvider } from "@/features/orders/OrderTrackingContext";
import { OrderTrackingModal } from "@/features/orders/OrderTrackingModal";
import { CompareProvider } from "@/features/compare/CompareContext";
import { ProductCompareModal, ProductCompareTray } from "@/features/compare/ProductCompareModal";
import { ConciergeChatWidget } from "@/features/concierge/ConciergeChatWidget";
import { HomePage } from "@/pages/HomePage";
import { CatalogPage } from "@/features/catalog/CatalogPage";
import { ProductDetailPage } from "@/features/catalog/ProductDetailPage";
import { CheckoutPage } from "@/features/checkout/CheckoutPage";
const AccountDashboardPage = lazy(() =>
  import("@/pages/AccountDashboardPage").then((m) => ({ default: m.AccountDashboardPage }))
);
const AdminPortalPage = lazy(() =>
  import("@/pages/AdminPortalPage").then((m) => ({ default: m.AdminPortalPage }))
);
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

function AppShell() {
  const { pathname } = useLocation();
  const isOpsRoute = pathname.startsWith("/admin");

  return (
    <>
      <ScrollToTop />
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:inline-flex focus:min-h-11 focus:items-center focus:rounded-lg focus:bg-navy focus:px-4 focus:py-2.5 focus:text-sm focus:font-medium focus:text-[#f6f4ee] focus:outline-2 focus:outline-offset-2 focus:outline-gold"
      >
        Skip to main content
      </a>
      <div className="flex min-h-screen flex-col overflow-x-clip">
        {!isOpsRoute && <Header />}
        <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
          <Suspense
            fallback={
              <div className="mx-auto max-w-md px-4 py-20 text-center font-sans text-xs text-secondary">
                Loading workspace...
              </div>
            }
          >
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/shop" element={<CatalogPage />} />
              <Route path="/shop/:categoryId" element={<CatalogPage />} />
              <Route path="/product/:productId" element={<ProductDetailPage />} />
              <Route path="/wishlist" element={<WishlistPage />} />
              <Route path="/checkout" element={<CheckoutPage />} />
              <Route path="/login" element={<AuthPage mode="login" />} />
              <Route path="/register" element={<AuthPage mode="register" />} />
              <Route path="/forgot-password" element={<AuthPage mode="forgot-password" />} />
              <Route path="/account" element={<AccountDashboardPage />} />
              <Route path="/admin" element={<AdminPortalPage />} />
              <Route path="*" element={<HomePage />} />
            </Routes>
          </Suspense>
        </main>
        {!isOpsRoute && <Footer />}
      </div>
      {!isOpsRoute && (
        <>
          <CartDrawer />
          <WishlistDrawer />
          <ProductCompareTray />
          <ProductCompareModal />
          <OrderTrackingModal />
          <ConciergeChatWidget />
        </>
      )}
      <ProfileModal />
      <NotificationToastViewport />
    </>
  );
}

export function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <QueryClientProvider client={queryClient}>
          <TenantProvider>
            <NotificationProvider>
              <AuthProvider>
                <CartProvider>
                  <WishlistProvider>
                    <CompareProvider>
                      <OrderTrackingProvider>
                        <BrowserRouter>
                          <AppShell />
                        </BrowserRouter>
                      </OrderTrackingProvider>
                    </CompareProvider>
                  </WishlistProvider>
                </CartProvider>
              </AuthProvider>
            </NotificationProvider>
          </TenantProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
