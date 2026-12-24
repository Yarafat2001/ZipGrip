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
import { clearServerCart, fetchCart, fetchProducts, replaceCart } from "@/lib/api/client";
import type { CartLineDto, Product } from "@/lib/api/catalogMeta";
import { useTenant } from "@/features/tenant/TenantContext";

const MAX_QUANTITY = 20;
const CART_ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const memoryCartIds = new Map<string, string>();

export interface CartItem {
  productId: number;
  quantity: number;
}

export interface HydratedCartItem extends CartItem {
  product: Product;
}

interface CartContextValue {
  items: HydratedCartItem[];
  totalCount: number;
  subtotal: number;
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  addItem: (productId: number, quantity?: number) => void;
  addMultiple: (productIds: number[]) => void;
  updateQuantity: (productId: number, delta: number) => void;
  removeItem: (productId: number) => void;
  clearCart: () => void;
  toastMessage: string | null;
  showToast: (msg: string) => void;
  cartId: string;
  isHydrating: boolean;
}

const CartContext = createContext<CartContextValue | null>(null);

const cartIdKey = (tenantId: string) => `zipgrip_cart_id:${tenantId}`;
const bagKey = (tenantId: string) => `zipgrip_bag_v2:${tenantId}`;

function generateCartId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID().replace(/-/g, "");
  }
  let value = "";
  for (let i = 0; i < 32; i += 1) value += Math.floor(Math.random() * 16).toString(16);
  return value;
}

function getOrCreateCartId(tenantId: string): string {
  try {
    const existing = localStorage.getItem(cartIdKey(tenantId));
    if (existing && CART_ID_PATTERN.test(existing)) return existing;
    const created = generateCartId();
    localStorage.setItem(cartIdKey(tenantId), created);
    return created;
  } catch {
    const fallback = memoryCartIds.get(tenantId) ?? generateCartId();
    memoryCartIds.set(tenantId, fallback);
    return fallback;
  }
}

const clampQuantity = (value: number) =>
  Math.min(MAX_QUANTITY, Math.max(1, Math.trunc(Number.isFinite(value) ? value : 1)));

function normalizeLines(lines: CartLineDto[]): CartItem[] {
  const seen = new Set<number>();
  const out: CartItem[] = [];
  for (const line of lines) {
    if (!Number.isInteger(line.productId) || line.productId <= 0 || seen.has(line.productId)) continue;
    if (!Number.isFinite(line.quantity) || line.quantity < 1) continue;
    seen.add(line.productId);
    out.push({ productId: line.productId, quantity: clampQuantity(line.quantity) });
  }
  return out;
}

function loadStoredItems(tenantId: string): CartItem[] {
  try {
    const raw = localStorage.getItem(bagKey(tenantId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return normalizeLines(parsed as CartLineDto[]);
  } catch {
    return [];
  }
}

function persistItems(tenantId: string, items: CartItem[]): void {
  try {
    localStorage.setItem(bagKey(tenantId), JSON.stringify(items));
  } catch {
    // ignore storage errors
  }
}

export function CartProvider({ children }: { children: ReactNode }) {
  const { tenantId } = useTenant();
  const cartId = useMemo(() => getOrCreateCartId(tenantId), [tenantId]);
  const hydrateKey = `${tenantId}:${cartId}`;

  const [rawState, setRawState] = useState<{ tenantId: string; items: CartItem[] }>(() => ({
    tenantId,
    items: loadStoredItems(tenantId),
  }));
  const rawItems = rawState.tenantId === tenantId ? rawState.items : loadStoredItems(tenantId);

  const [hydratedKey, setHydratedKey] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const rawItemsRef = useRef<CartItem[]>(rawItems);
  rawItemsRef.current = rawItems;
  const timerRef = useRef<number | null>(null);
  const queueRef = useRef<Promise<void>>(Promise.resolve());

  // Shared catalog query: HomePage requests the same key so products load once per tenant.
  const productsQuery = useQuery({
    queryKey: ["products", tenantId, "all"],
    queryFn: () => fetchProducts(tenantId),
    staleTime: 60_000,
  });
  const products = productsQuery.data;

  const enqueue = useCallback((task: () => Promise<unknown>) => {
    queueRef.current = queueRef.current
      .catch(() => undefined)
      .then(async () => {
        try {
          await task();
        } catch {
          // Keep the optimistic local bag; the next mutation retries the full PUT snapshot.
        }
      });
  }, []);

  // Hydrate the bag from the server once per tenant/cart id. A non-empty server bag wins;
  // otherwise a local bag is pushed so reloads and devices converge.
  useEffect(() => {
    if (hydratedKey === hydrateKey) return;
    let cancelled = false;
    const local = loadStoredItems(tenantId);
    rawItemsRef.current = local;
    setRawState({ tenantId, items: local });

    if (!products) {
      if (productsQuery.isError) setHydratedKey(hydrateKey);
      return () => {
        cancelled = true;
      };
    }

    const validIds = new Set(products.map((p) => p.id));
    const validLocal = local.filter((item) => validIds.has(item.productId));
    if (validLocal.length !== local.length) persistItems(tenantId, validLocal);

    void (async () => {
      try {
        const server = await fetchCart(tenantId, cartId);
        if (cancelled) return;
        if (server.length > 0) {
          const serverItems = normalizeLines(server).filter((item) => validIds.has(item.productId));
          rawItemsRef.current = serverItems;
          setRawState({ tenantId, items: serverItems });
          persistItems(tenantId, serverItems);
        } else if (validLocal.length > 0) {
          await replaceCart(tenantId, cartId, validLocal);
          if (cancelled) return;
          rawItemsRef.current = validLocal;
          setRawState({ tenantId, items: validLocal });
          persistItems(tenantId, validLocal);
        } else {
          rawItemsRef.current = [];
          setRawState({ tenantId, items: [] });
        }
      } catch {
        if (!cancelled) {
          rawItemsRef.current = validLocal;
          setRawState({ tenantId, items: validLocal });
        }
      } finally {
        if (!cancelled) setHydratedKey(hydrateKey);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [hydratedKey, hydrateKey, tenantId, cartId, products, productsQuery.isError]);

  const showToast = useCallback((msg: string) => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    setToastMessage(msg);
    timerRef.current = window.setTimeout(() => setToastMessage(null), 2600);
  }, []);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    []
  );

  const commitItems = useCallback(
    (next: CartItem[], sync: "put" | "delete" | "none") => {
      rawItemsRef.current = next;
      setRawState({ tenantId, items: next });
      persistItems(tenantId, next);
      if (sync === "put") enqueue(() => replaceCart(tenantId, cartId, next));
      else if (sync === "delete") enqueue(() => clearServerCart(tenantId, cartId));
    },
    [tenantId, cartId, enqueue]
  );

  const addItem = useCallback(
    (productId: number, quantity = 1) => {
      const addQty = clampQuantity(quantity);
      const prev = rawItemsRef.current;
      const existing = prev.find((i) => i.productId === productId);
      const next = existing
        ? prev.map((i) =>
            i.productId === productId ? { ...i, quantity: clampQuantity(i.quantity + addQty) } : i
          )
        : [...prev, { productId, quantity: addQty }];
      commitItems(next, "put");
      showToast("Added to your ZipGrip bag");
    },
    [commitItems, showToast]
  );

  const addMultiple = useCallback(
    (productIds: number[]) => {
      const map = new Map<number, number>(rawItemsRef.current.map((i) => [i.productId, i.quantity]));
      for (const id of productIds) {
        map.set(id, clampQuantity((map.get(id) ?? 0) + 1));
      }
      const next = Array.from(map.entries()).map(([productId, quantity]) => ({ productId, quantity }));
      commitItems(next, "put");
      setDrawerOpen(true);
      showToast("Bundle added to your ZipGrip bag");
    },
    [commitItems, showToast]
  );

  const updateQuantity = useCallback(
    (productId: number, delta: number) => {
      const next = rawItemsRef.current.flatMap((i) => {
        if (i.productId !== productId) return [i];
        const quantity = i.quantity + delta;
        return quantity <= 0 ? [] : [{ ...i, quantity: Math.min(MAX_QUANTITY, quantity) }];
      });
      commitItems(next, "put");
    },
    [commitItems]
  );

  const removeItem = useCallback(
    (productId: number) => {
      const next = rawItemsRef.current.filter((i) => i.productId !== productId);
      commitItems(next, "put");
    },
    [commitItems]
  );

  const clearCart = useCallback(() => {
    commitItems([], "delete");
  }, [commitItems]);

  const items = useMemo<HydratedCartItem[]>(() => {
    if (!products) return [];
    const byId = new Map(products.map((p) => [p.id, p]));
    const hydrated: HydratedCartItem[] = [];
    for (const item of rawItems) {
      const product = byId.get(item.productId);
      if (product) hydrated.push({ ...item, product });
    }
    return hydrated;
  }, [rawItems, products]);

  const totalCount = useMemo(() => items.reduce((sum, i) => sum + i.quantity, 0), [items]);
  const subtotal = useMemo(
    () => items.reduce((sum, i) => sum + i.product.price * i.quantity, 0),
    [items]
  );
  const isHydrating = hydratedKey !== hydrateKey;

  const value = useMemo<CartContextValue>(
    () => ({
      items,
      totalCount,
      subtotal,
      drawerOpen,
      setDrawerOpen,
      addItem,
      addMultiple,
      updateQuantity,
      removeItem,
      clearCart,
      toastMessage,
      showToast,
      cartId,
      isHydrating,
    }),
    [
      items,
      totalCount,
      subtotal,
      drawerOpen,
      addItem,
      addMultiple,
      updateQuantity,
      removeItem,
      clearCart,
      toastMessage,
      showToast,
      cartId,
      isHydrating,
    ]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used inside CartProvider");
  return ctx;
}
