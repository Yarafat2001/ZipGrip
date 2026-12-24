import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { readRecentOrderNumbers, saveRecentOrderNumber } from "@/lib/api/tracking";
import { useTenant } from "@/features/tenant/TenantContext";

interface OrderTrackingContextValue {
  open: boolean;
  selectedOrderNumber: string;
  recentOrderNumbers: string[];
  openTracker: (orderNumber?: string) => void;
  closeTracker: () => void;
  setOpen: (open: boolean) => void;
  setSelectedOrderNumber: (orderNumber: string) => void;
  recordRecentOrder: (orderNumber: string) => void;
}

const OrderTrackingContext = createContext<OrderTrackingContextValue | null>(null);

export function OrderTrackingProvider({ children }: { children: ReactNode }) {
  const { tenantId } = useTenant();
  const [open, setOpen] = useState(false);
  const [selectedOrderNumber, setSelectedOrderNumber] = useState("");
  const [recentOrderNumbers, setRecentOrderNumbers] = useState<string[]>(() =>
    readRecentOrderNumbers(tenantId)
  );

  useEffect(() => {
    setRecentOrderNumbers(readRecentOrderNumbers(tenantId));
    setSelectedOrderNumber("");
  }, [tenantId]);

  const openTracker = useCallback((orderNumber?: string) => {
    if (orderNumber) {
      setSelectedOrderNumber(orderNumber.trim().toUpperCase());
    }
    setOpen(true);
  }, []);

  const closeTracker = useCallback(() => {
    setOpen(false);
  }, []);

  const recordRecentOrder = useCallback(
    (orderNumber: string) => {
      const next = saveRecentOrderNumber(tenantId, orderNumber);
      setRecentOrderNumbers(next);
    },
    [tenantId]
  );

  const value = useMemo<OrderTrackingContextValue>(
    () => ({
      open,
      selectedOrderNumber,
      recentOrderNumbers,
      openTracker,
      closeTracker,
      setOpen,
      setSelectedOrderNumber,
      recordRecentOrder,
    }),
    [open, selectedOrderNumber, recentOrderNumbers, openTracker, closeTracker, recordRecentOrder]
  );

  return (
    <OrderTrackingContext.Provider value={value}>{children}</OrderTrackingContext.Provider>
  );
}

export function useOrderTracking(): OrderTrackingContextValue {
  const ctx = useContext(OrderTrackingContext);
  if (!ctx) throw new Error("useOrderTracking must be used inside OrderTrackingProvider");
  return ctx;
}
