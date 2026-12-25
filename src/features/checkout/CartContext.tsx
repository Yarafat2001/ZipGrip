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
import { clearServerCart, fetchCart, fetchProducts, mergeCart, replaceCart } from "@/lib/api/client";
import { validateCouponCode, type AppliedCoupon } from "@/lib/api/coupons";
import type { CartLineDto, Product } from "@/lib/api/catalogMeta";
import { useTenant } from "@/features/tenant/TenantContext";
import { useNotifications } from "@/features/notifications/NotificationContext";
import { useAuth } from "@/features/auth/AuthContext";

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
  addLines: (
    lines: Array<{ productId: number; quantity: number }>,
    options?: { toast?: string; openDrawer?: boolean }
  ) => void;
  updateQuantity: (productId: number, delta: number) => void;
  removeItem: (productId: number) => void;
  clearCart: () => void;
  toastMessage: string | null;
  showToast: (msg: string) => void;
  cartId: string;
  isHydrating: boolean;
  cartChangeTick: number;
  appliedCoupon: AppliedCoupon | null;
  promoCode: string | null;
  promoLoading: boolean;
  promoError: string | null;
  applyPromoCode: (
    code: string,
    deliveryZone?: "inside_metro" | "outside_metro"
  ) => Promise<boolean>;
  removePromoCode: () => void;
  setPromoDeliveryZone: (zone: "inside_metro" | "outside_metro") => void;
}

const CartContext = createContext<CartContextValue | null>(null);

const cartIdKey = (tenantId: string) => `zipgrip_cart_id:${tenantId}`;
const bagKey = (tenantId: string) => `zipgrip_bag_v2:${tenantId}`;
const bagOwnerKey = (tenantId: string) => `zipgrip_bag_owner:${tenantId}`;
const promoKey = (tenantId: string) => `zipgrip_promo_v1:${tenantId}`;

function loadBagOwner(tenantId: string): string {
  try {
    return localStorage.getItem(bagOwnerKey(tenantId)) || "guest";
  } catch {
    return "guest";
  }
}

function persistBagOwner(tenantId: string, owner: string): void {
  try {
    localStorage.setItem(bagOwnerKey(tenantId), owner);
  } catch {
    // ignore storage errors
  }
}

function loadStoredPromo(tenantId: string): string | null {
  try {
    const raw = localStorage.getItem(promoKey(tenantId));
    return raw && raw.trim() ? raw.trim().toUpperCase() : null;
  } catch {
    return null;
  }
}

function persistPromo(tenantId: string, code: string | null): void {
  try {
    if (code) localStorage.setItem(promoKey(tenantId), code);
    else localStorage.removeItem(promoKey(tenantId));
  } catch {
    // ignore storage errors
  }
}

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
  const { activeToast, notify } = useNotifications();
  const { user, sessionVersion, getAccessToken } = useAuth();
  const cartId = useMemo(() => getOrCreateCartId(tenantId), [tenantId]);
  const hydrateKey = `${tenantId}:${cartId}`;

  const [rawState, setRawState] = useState<{ tenantId: string; items: CartItem[] }>(() => ({
    tenantId,
    items: loadStoredItems(tenantId),
  }));
  const rawItems = rawState.tenantId === tenantId ? rawState.items : loadStoredItems(tenantId);

  const [hydratedKey, setHydratedKey] = useState<string | null>(null);
  const [cartChangeTick, setCartChangeTick] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [storedPromo, setStoredPromo] = useState<{ tenantId: string; code: string | null }>(() => ({
    tenantId,
    code: loadStoredPromo(tenantId),
  }));
  const [appliedCoupon, setAppliedCoupon] = useState<AppliedCoupon | null>(null);
  const [promoLoading, setPromoLoading] = useState(false);
  const [promoError, setPromoError] = useState<string | null>(null);
  const [promoDeliveryZone, setPromoDeliveryZone] = useState<"inside_metro" | "outside_metro">(
    "inside_metro"
  );

  const activePromoCode =
    storedPromo.tenantId === tenantId ? storedPromo.code : loadStoredPromo(tenantId);

  const rawItemsRef = useRef<CartItem[]>(rawItems);
  rawItemsRef.current = rawItems;
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const syncedAuthKeyRef = useRef<string | null>(null);
  const prevUserIdRef = useRef<string | null>(user?.userId ?? null);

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

    const token = getAccessToken();

    void (async () => {
      try {
        const server = await fetchCart(tenantId, cartId, token);
        if (cancelled) return;
        if (server.length > 0) {
          const serverItems = normalizeLines(server).filter((item) => validIds.has(item.productId));
          rawItemsRef.current = serverItems;
          setRawState({ tenantId, items: serverItems });
          persistItems(tenantId, serverItems);
        } else if (validLocal.length > 0) {
          await replaceCart(tenantId, cartId, validLocal, token);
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
  }, [hydratedKey, hydrateKey, tenantId, cartId, products, productsQuery.isError, getAccessToken]);

  // Auto-merge guest bag into signed-in user's account cart once per login/register,
  // and cleanly isolate guest bag when signing out.
  useEffect(() => {
    const currentUserId = user?.userId ?? null;
    const prevUserId = prevUserIdRef.current;

    if (prevUserId && !currentUserId) {
      syncedAuthKeyRef.current = null;
      prevUserIdRef.current = null;
      rawItemsRef.current = [];
      setRawState({ tenantId, items: [] });
      persistItems(tenantId, []);
      persistBagOwner(tenantId, "guest");
      return;
    }

    prevUserIdRef.current = currentUserId;
    if (!currentUserId || !products) return;

    const token = getAccessToken();
    if (!token) return;

    const authSyncKey = `${tenantId}:${currentUserId}:${sessionVersion}`;
    if (syncedAuthKeyRef.current === authSyncKey) return;
    syncedAuthKeyRef.current = authSyncKey;

    const validIds = new Set(products.map((p) => p.id));
    const currentLocal = rawItemsRef.current.filter((item) => validIds.has(item.productId));
    const owner = loadBagOwner(tenantId);
    let cancelled = false;

    void (async () => {
      try {
        if (owner === "guest" && currentLocal.length > 0) {
          const merged = await mergeCart(tenantId, cartId, token, currentLocal);
          if (cancelled) return;
          const validMerged = normalizeLines(merged).filter((item) => validIds.has(item.productId));
          rawItemsRef.current = validMerged;
          setRawState({ tenantId, items: validMerged });
          setCartChangeTick((t) => t + 1);
          persistItems(tenantId, validMerged);
          persistBagOwner(tenantId, currentUserId);
          notify({
            title: "Bag synced",
            message: "Your guest bag items are saved to your account.",
            tone: "success",
          });
          return;
        }

        const accountCart = await fetchCart(tenantId, cartId, token);
        if (cancelled) return;
        const validServer = normalizeLines(accountCart).filter((item) => validIds.has(item.productId));
        if (validServer.length > 0) {
          rawItemsRef.current = validServer;
          setRawState({ tenantId, items: validServer });
          persistItems(tenantId, validServer);
        } else if (owner === currentUserId && currentLocal.length > 0) {
          await replaceCart(tenantId, cartId, currentLocal, token);
        } else {
          rawItemsRef.current = [];
          setRawState({ tenantId, items: [] });
          persistItems(tenantId, []);
        }
        persistBagOwner(tenantId, currentUserId);
      } catch {
        // Leave local items intact if sync fails temporarily
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [tenantId, cartId, user?.userId, sessionVersion, products, getAccessToken, notify]);

  const showToast = useCallback(
    (msg: string) => {
      notify(msg);
    },
    [notify]
  );

  const toastMessage = activeToast?.message ?? null;

  const commitItems = useCallback(
    (next: CartItem[], sync: "put" | "delete" | "none") => {
      const prev = rawItemsRef.current;
      const changed =
        prev.length !== next.length ||
        prev.some((item, idx) => item.productId !== next[idx]?.productId || item.quantity !== next[idx]?.quantity);
      rawItemsRef.current = next;
      setRawState({ tenantId, items: next });
      if (changed && sync !== "none") {
        setCartChangeTick((t) => t + 1);
      }
      persistItems(tenantId, next);
      persistBagOwner(tenantId, user?.userId ?? "guest");
      const token = getAccessToken();
      if (sync === "put") enqueue(() => replaceCart(tenantId, cartId, next, token));
      else if (sync === "delete") enqueue(() => clearServerCart(tenantId, cartId, token));
    },
    [tenantId, cartId, user?.userId, getAccessToken, enqueue]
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

  const addLines = useCallback(
    (
      lines: Array<{ productId: number; quantity: number }>,
      options?: { toast?: string; openDrawer?: boolean }
    ) => {
      const valid = lines.filter(
        (line) =>
          Number.isInteger(line.productId) &&
          line.productId > 0 &&
          Number.isFinite(line.quantity) &&
          line.quantity >= 1
      );
      if (valid.length === 0) return;
      const map = new Map<number, number>(rawItemsRef.current.map((i) => [i.productId, i.quantity]));
      for (const line of valid) {
        const qty = clampQuantity(line.quantity);
        map.set(line.productId, clampQuantity((map.get(line.productId) ?? 0) + qty));
      }
      const next = Array.from(map.entries()).map(([productId, quantity]) => ({
        productId,
        quantity,
      }));
      commitItems(next, "put");
      if (options?.openDrawer !== false) setDrawerOpen(true);
      showToast(options?.toast ?? "Previous order added to your ZipGrip bag");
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

  const removePromoCode = useCallback(() => {
    setStoredPromo({ tenantId, code: null });
    persistPromo(tenantId, null);
    setAppliedCoupon(null);
    setPromoError(null);
  }, [tenantId]);

  const clearCart = useCallback(() => {
    commitItems([], "delete");
    setStoredPromo({ tenantId, code: null });
    persistPromo(tenantId, null);
    setAppliedCoupon(null);
    setPromoError(null);
  }, [commitItems, tenantId]);

  const applyPromoCode = useCallback(
    async (code: string, deliveryZone?: "inside_metro" | "outside_metro"): Promise<boolean> => {
      const normalized = code.trim().toUpperCase();
      if (!normalized) {
        setPromoError("Enter a promo code to apply.");
        return false;
      }
      const zone = deliveryZone ?? promoDeliveryZone;
      if (deliveryZone) setPromoDeliveryZone(deliveryZone);
      setPromoLoading(true);
      setPromoError(null);
      try {
        const result = await validateCouponCode(tenantId, {
          code: normalized,
          items: rawItemsRef.current,
          deliveryZone: zone,
        });
        if (result.valid && result.coupon) {
          setStoredPromo({ tenantId, code: result.coupon.code });
          persistPromo(tenantId, result.coupon.code);
          setAppliedCoupon(result.coupon);
          setPromoError(null);
          showToast(result.message);
          return true;
        }
        setPromoError(result.message);
        if (activePromoCode === normalized) {
          setStoredPromo({ tenantId, code: null });
          persistPromo(tenantId, null);
          setAppliedCoupon(null);
        }
        return false;
      } finally {
        setPromoLoading(false);
      }
    },
    [tenantId, promoDeliveryZone, activePromoCode, showToast]
  );

  // Sync promo code when switching tenants
  useEffect(() => {
    const saved = loadStoredPromo(tenantId);
    setStoredPromo({ tenantId, code: saved });
    setAppliedCoupon(null);
    setPromoError(null);
  }, [tenantId]);

  // Auto-revalidate active promo whenever bag contents or delivery zone change
  useEffect(() => {
    if (!activePromoCode) {
      setAppliedCoupon(null);
      return;
    }
    if (rawItems.length === 0) {
      setAppliedCoupon(null);
      return;
    }
    let cancelled = false;
    void validateCouponCode(tenantId, {
      code: activePromoCode,
      items: rawItems,
      deliveryZone: promoDeliveryZone,
    }).then((result) => {
      if (cancelled) return;
      if (result.valid && result.coupon) {
        setAppliedCoupon(result.coupon);
        setPromoError(null);
      } else {
        setAppliedCoupon(null);
        setPromoError(result.message);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [tenantId, activePromoCode, rawItems, promoDeliveryZone]);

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
      addLines,
      updateQuantity,
      removeItem,
      clearCart,
      toastMessage,
      showToast,
      cartId,
      isHydrating,
      cartChangeTick,
      appliedCoupon,
      promoCode: appliedCoupon?.code ?? null,
      promoLoading,
      promoError,
      applyPromoCode,
      removePromoCode,
      setPromoDeliveryZone,
    }),
    [
      items,
      totalCount,
      subtotal,
      drawerOpen,
      addItem,
      addMultiple,
      addLines,
      updateQuantity,
      removeItem,
      clearCart,
      toastMessage,
      showToast,
      cartId,
      isHydrating,
      cartChangeTick,
      appliedCoupon,
      promoLoading,
      promoError,
      applyPromoCode,
      removePromoCode,
    ]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used inside CartProvider");
  return ctx;
}
