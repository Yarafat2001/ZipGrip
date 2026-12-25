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

const MAX_COMPARE_ITEMS = 4;
const compareKey = (tenantId: string) => `zipgrip_compare_v1:${tenantId}`;

interface CompareContextValue {
  items: Product[];
  productIds: number[];
  maxItems: number;
  modalOpen: boolean;
  setModalOpen: (open: boolean) => void;
  isComparing: (productId: number) => boolean;
  toggleItem: (productId: number) => void;
  addItem: (productId: number) => void;
  removeItem: (productId: number) => void;
  clearCompare: () => void;
}

const CompareContext = createContext<CompareContextValue | null>(null);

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
    if (out.length >= MAX_COMPARE_ITEMS) break;
  }
  return out;
}

function loadStoredIds(tenantId: string): number[] {
  try {
    const raw = localStorage.getItem(compareKey(tenantId));
    if (!raw) return [];
    return normalizeIds(JSON.parse(raw) as unknown);
  } catch {
    return [];
  }
}

function persistIds(tenantId: string, ids: number[]): void {
  try {
    if (ids.length === 0) localStorage.removeItem(compareKey(tenantId));
    else localStorage.setItem(compareKey(tenantId), JSON.stringify(ids));
  } catch {
    // ignore storage errors
  }
}

export function CompareProvider({ children }: { children: ReactNode }) {
  const { tenantId } = useTenant();
  const { showToast } = useCart();

  const [rawState, setRawState] = useState<{ tenantId: string; ids: number[] }>(() => ({
    tenantId,
    ids: loadStoredIds(tenantId),
  }));
  const rawIds = rawState.tenantId === tenantId ? rawState.ids : loadStoredIds(tenantId);
  const rawIdsRef = useRef<number[]>(rawIds);
  rawIdsRef.current = rawIds;

  const [modalOpen, setModalOpen] = useState(false);

  const productsQuery = useQuery({
    queryKey: productQueryKey(tenantId),
    queryFn: () => fetchProducts(tenantId),
    staleTime: 60_000,
  });
  const products = productsQuery.data;

  useEffect(() => {
    const local = loadStoredIds(tenantId);
    if (!products) {
      rawIdsRef.current = local;
      setRawState({ tenantId, ids: local });
      return;
    }
    const validSet = new Set(products.map((p) => p.id));
    const pruned = local.filter((id) => validSet.has(id));
    if (pruned.length !== local.length) persistIds(tenantId, pruned);
    rawIdsRef.current = pruned;
    setRawState({ tenantId, ids: pruned });
  }, [tenantId, products]);

  const commitIds = useCallback(
    (next: number[]) => {
      const clamped = next.slice(0, MAX_COMPARE_ITEMS);
      rawIdsRef.current = clamped;
      setRawState({ tenantId, ids: clamped });
      persistIds(tenantId, clamped);
    },
    [tenantId]
  );

  const idSet = useMemo(() => new Set(rawIds), [rawIds]);
  const isComparing = useCallback((productId: number) => idSet.has(productId), [idSet]);

  const addItem = useCallback(
    (productId: number) => {
      if (!Number.isInteger(productId) || productId <= 0) return;
      const prev = rawIdsRef.current;
      if (prev.includes(productId)) return;
      if (prev.length >= MAX_COMPARE_ITEMS) {
        showToast(`You can compare up to ${MAX_COMPARE_ITEMS} products at a time`);
        return;
      }
      commitIds([...prev, productId]);
      showToast(`Added to comparison (${prev.length + 1}/${MAX_COMPARE_ITEMS})`);
    },
    [commitIds, showToast]
  );

  const removeItem = useCallback(
    (productId: number) => {
      const prev = rawIdsRef.current;
      if (!prev.includes(productId)) return;
      const next = prev.filter((id) => id !== productId);
      commitIds(next);
      if (next.length === 0) setModalOpen(false);
    },
    [commitIds]
  );

  const toggleItem = useCallback(
    (productId: number) => {
      if (!Number.isInteger(productId) || productId <= 0) return;
      const prev = rawIdsRef.current;
      if (prev.includes(productId)) {
        const next = prev.filter((id) => id !== productId);
        commitIds(next);
        if (next.length === 0) setModalOpen(false);
        showToast("Removed from comparison");
      } else {
        if (prev.length >= MAX_COMPARE_ITEMS) {
          showToast(`You can compare up to ${MAX_COMPARE_ITEMS} products at a time`);
          return;
        }
        commitIds([...prev, productId]);
        showToast(`Added to comparison (${prev.length + 1}/${MAX_COMPARE_ITEMS})`);
      }
    },
    [commitIds, showToast]
  );

  const clearCompare = useCallback(() => {
    commitIds([]);
    setModalOpen(false);
  }, [commitIds]);

  const items = useMemo<Product[]>(() => {
    if (!products) return [];
    const byId = new Map(products.map((p) => [p.id, p]));
    return rawIds.map((id) => byId.get(id)).filter((p): p is Product => Boolean(p));
  }, [rawIds, products]);

  const value = useMemo<CompareContextValue>(
    () => ({
      items,
      productIds: rawIds,
      maxItems: MAX_COMPARE_ITEMS,
      modalOpen,
      setModalOpen,
      isComparing,
      toggleItem,
      addItem,
      removeItem,
      clearCompare,
    }),
    [items, rawIds, modalOpen, isComparing, toggleItem, addItem, removeItem, clearCompare]
  );

  return <CompareContext.Provider value={value}>{children}</CompareContext.Provider>;
}

export function useCompare(): CompareContextValue {
  const ctx = useContext(CompareContext);
  if (!ctx) throw new Error("useCompare must be used inside CompareProvider");
  return ctx;
}
