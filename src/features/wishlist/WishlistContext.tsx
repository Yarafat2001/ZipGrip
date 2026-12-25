import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchProducts } from "@/lib/api/client";
import { productQueryKey, type Product } from "@/lib/api/catalogMeta";
import { useTenant } from "@/features/tenant/TenantContext";
import { useCart } from "@/features/checkout/CartContext";

const wishlistKey = (tenantId: string) => `zipgrip_wishlist_v1:${tenantId}`;

interface WishlistContextValue {
  items: Product[];
  productIds: number[];
  totalCount: number;
  totalValue: number;
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  isSaved: (productId: number) => boolean;
  toggleItem: (productId: number) => void;
  addItem: (productId: number) => void;
  removeItem: (productId: number) => void;
  clearWishlist: () => void;
  moveToBag: (productId: number) => void;
  moveAllToBag: () => void;
  isHydrating: boolean;
}

const WishlistContext = createContext<WishlistContextValue | null>(null);

function normalizeIds(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<number>();
  const out: number[] = [];
  for (const entry of raw) {
    if (typeof entry !== "number" || !Number.isInteger(entry) || entry <= 0 || seen.has(entry)) {
      continue;
    }
    seen.add(entry);
    out.push(entry);
  }
  return out;
}

function loadStoredIds(tenantId: string): number[] {
  try {
    const raw = localStorage.getItem(wishlistKey(tenantId));
    if (!raw) return [];
    return normalizeIds(JSON.parse(raw) as unknown);
  } catch {
    return [];
  }
}

function persistIds(tenantId: string, ids: number[]): void {
  try {
    localStorage.setItem(wishlistKey(tenantId), JSON.stringify(ids));
  } catch {
    // ignore storage errors
  }
}

export function WishlistProvider({ children }: { children: ReactNode }) {
  const { tenantId } = useTenant();
  const { addItem: addToBag, addMultiple: addMultipleToBag, setDrawerOpen: setBagDrawerOpen, showToast } =
    useCart();

  const [rawState, setRawState] = useState<{ tenantId: string; ids: number[] }>(() => ({
    tenantId,
    ids: loadStoredIds(tenantId),
  }));
  const rawIds = rawState.tenantId === tenantId ? rawState.ids : loadStoredIds(tenantId);
  const rawIdsRef = useRef<number[]>(rawIds);
  rawIdsRef.current = rawIds;

  const [drawerOpen, setDrawerOpen] = useState(false);

  // Share the same React Query cache key as CartContext and HomePage so products load once per tenant.
  const productsQuery = useQuery({
    queryKey: productQueryKey(tenantId),
    queryFn: () => fetchProducts(tenantId),
    staleTime: 60_000,
  });
  const products = productsQuery.data;

  // Reload tenant-scoped saved ids when switching storefronts and prune any removed product ids.
  useEffect(() => {
    const local = loadStoredIds(tenantId);
    if (!products) {
      rawIdsRef.current = local;
      setRawState({ tenantId, ids: local });
      return;
    }
    const validSet = new Set(products.map((p) => p.id));
    const pruned = local.filter((id) => validSet.has(id));
    if (pruned.length !== local.length) {
      persistIds(tenantId, pruned);
    }
    rawIdsRef.current = pruned;
    setRawState({ tenantId, ids: pruned });
  }, [tenantId, products]);

  // Keep open tabs in sync when the user edits their wishlist in another tab.
  useEffect(() => {
    const key = wishlistKey(tenantId);
    const onStorage = (event: StorageEvent) => {
      if (event.key !== key) return;
      const next = loadStoredIds(tenantId);
      rawIdsRef.current = next;
      setRawState({ tenantId, ids: next });
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [tenantId]);

  const commitIds = useCallback(
    (next: number[]) => {
      rawIdsRef.current = next;
      setRawState({ tenantId, ids: next });
      persistIds(tenantId, next);
    },
    [tenantId]
  );

  const savedSet = useMemo(() => new Set(rawIds), [rawIds]);

  const isSaved = useCallback((productId: number) => savedSet.has(productId), [savedSet]);

  const addItem = useCallback(
    (productId: number) => {
      if (!Number.isInteger(productId) || productId <= 0) return;
      const prev = rawIdsRef.current;
      if (prev.includes(productId)) return;
      commitIds([productId, ...prev]);
      showToast("Saved to your wishlist");
    },
    [commitIds, showToast]
  );

  const removeItem = useCallback(
    (productId: number) => {
      const prev = rawIdsRef.current;
      if (!prev.includes(productId)) return;
      commitIds(prev.filter((id) => id !== productId));
      showToast("Removed from your wishlist");
    },
    [commitIds, showToast]
  );

  const toggleItem = useCallback(
    (productId: number) => {
      if (!Number.isInteger(productId) || productId <= 0) return;
      const prev = rawIdsRef.current;
      if (prev.includes(productId)) {
        commitIds(prev.filter((id) => id !== productId));
        showToast("Removed from your wishlist");
      } else {
        commitIds([productId, ...prev]);
        showToast("Saved to your wishlist");
      }
    },
    [commitIds, showToast]
  );

  const clearWishlist = useCallback(() => {
    if (rawIdsRef.current.length === 0) return;
    commitIds([]);
    showToast("Wishlist cleared");
  }, [commitIds, showToast]);

  const moveToBag = useCallback(
    (productId: number) => {
      addToBag(productId, 1);
      const prev = rawIdsRef.current;
      if (prev.includes(productId)) {
        commitIds(prev.filter((id) => id !== productId));
      }
      showToast("Moved to your ZipGrip bag");
    },
    [addToBag, commitIds, showToast]
  );

  const items = useMemo<Product[]>(() => {
    if (!products) return [];
    const byId = new Map(products.map((p) => [p.id, p]));
    const hydrated: Product[] = [];
    for (const id of rawIds) {
      const product = byId.get(id);
      if (product) hydrated.push(product);
    }
    return hydrated;
  }, [rawIds, products]);

  const moveAllToBag = useCallback(() => {
    const inStockItems = items.filter((p) => p.inStock !== false);
    const ids = inStockItems.map((p) => p.id);
    if (ids.length === 0) {
      showToast("All saved items are currently out of stock");
      return;
    }
    const movedSet = new Set(ids);
    addMultipleToBag(ids);
    commitIds(rawIdsRef.current.filter((id) => !movedSet.has(id)));
    setDrawerOpen(false);
    setBagDrawerOpen(true);
    const skippedCount = items.length - ids.length;
    if (skippedCount > 0) {
      showToast(
        `Moved ${ids.length} in-stock ${ids.length === 1 ? "item" : "items"} (${skippedCount} sold out kept saved)`
      );
    } else {
      showToast(
        ids.length === 1
          ? "Moved 1 saved item to your bag"
          : `Moved ${ids.length} saved items to your bag`
      );
    }
  }, [items, addMultipleToBag, commitIds, setBagDrawerOpen, showToast]);

  const totalCount = items.length;
  const totalValue = useMemo(() => items.reduce((sum, p) => sum + p.price, 0), [items]);
  const isHydrating = productsQuery.isLoading && !products;

  const value = useMemo<WishlistContextValue>(
    () => ({
      items,
      productIds: rawIds,
      totalCount,
      totalValue,
      drawerOpen,
      setDrawerOpen,
      isSaved,
      toggleItem,
      addItem,
      removeItem,
      clearWishlist,
      moveToBag,
      moveAllToBag,
      isHydrating,
    }),
    [
      items,
      rawIds,
      totalCount,
      totalValue,
      drawerOpen,
      isSaved,
      toggleItem,
      addItem,
      removeItem,
      clearWishlist,
      moveToBag,
      moveAllToBag,
      isHydrating,
    ]
  );

  return <WishlistContext.Provider value={value}>{children}</WishlistContext.Provider>;
}

export function useWishlist(): WishlistContextValue {
  const ctx = useContext(WishlistContext);
  if (!ctx) throw new Error("useWishlist must be used inside WishlistProvider");
  return ctx;
}
