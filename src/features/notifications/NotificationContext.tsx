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

export type NotificationTone = "success" | "info" | "warning";

export interface AppNotification {
  id: string;
  title: string;
  message: string;
  tone: NotificationTone;
  createdAtIso: string;
  read: boolean;
  actionLabel?: string;
  actionType?: "open_bag" | "open_wishlist" | "open_tracker";
}

interface PushNotificationInput {
  title?: string;
  message: string;
  tone?: NotificationTone;
  actionLabel?: string;
  actionType?: "open_bag" | "open_wishlist" | "open_tracker";
}

interface NotificationContextValue {
  activeToast: AppNotification | null;
  notifications: AppNotification[];
  unreadCount: number;
  notify: (input: string | PushNotificationInput) => void;
  dismissToast: () => void;
  markAllRead: () => void;
  clearNotifications: () => void;
}

const MAX_HISTORY = 12;
const TOAST_DURATION_MS = 3400;

const NotificationContext = createContext<NotificationContextValue | null>(null);

function inferMeta(message: string): {
  title: string;
  tone: NotificationTone;
  actionLabel?: string;
  actionType?: "open_bag" | "open_wishlist" | "open_tracker";
} {
  const lower = message.toLowerCase();
  if (lower.includes("bag") || lower.includes("cart")) {
    return {
      title: "Shopping Bag",
      tone: "success",
      actionLabel: "View bag",
      actionType: "open_bag",
    };
  }
  if (lower.includes("wishlist")) {
    return {
      title: "Saved Wishlist",
      tone: lower.includes("removed") || lower.includes("cleared") ? "info" : "success",
      actionLabel: "View",
      actionType: "open_wishlist",
    };
  }
  if (lower.includes("restock") || lower.includes("back in stock") || lower.includes("alert")) {
    return { title: "Stock Alert", tone: "success" };
  }
  if (lower.includes("promo") || lower.includes("coupon") || lower.includes("discount") || lower.includes("applied")) {
    return { title: "Promo Applied", tone: "success" };
  }
  if (lower.includes("welcome") || lower.includes("signed in") || lower.includes("account") || lower.includes("signed out")) {
    return { title: "Account", tone: "info" };
  }
  if (lower.includes("out of stock") || lower.includes("couldn't") || lower.includes("no ") || lower.includes("failed")) {
    return { title: "Notice", tone: "warning" };
  }
  if (lower.includes("order")) {
    return {
      title: "Order Update",
      tone: "info",
      actionLabel: "Track",
      actionType: "open_tracker",
    };
  }
  return { title: "ZipGrip Update", tone: "info" };
}

export function NotificationProvider({ children }: { children: ReactNode }) {
  const [activeToast, setActiveToast] = useState<AppNotification | null>(null);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const timerRef = useRef<number | null>(null);

  const dismissToast = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setActiveToast(null);
  }, []);

  const notify = useCallback((input: string | PushNotificationInput) => {
    const rawMsg = typeof input === "string" ? input : input.message;
    const message = rawMsg.trim();
    if (!message) return;

    const inferred = inferMeta(message);
    const entry: AppNotification = {
      id: `ntf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      title: (typeof input === "object" && input.title) || inferred.title,
      message,
      tone: (typeof input === "object" && input.tone) || inferred.tone,
      createdAtIso: new Date().toISOString(),
      read: false,
      actionLabel: typeof input === "object" ? (input.actionLabel ?? inferred.actionLabel) : inferred.actionLabel,
      actionType: typeof input === "object" ? (input.actionType ?? inferred.actionType) : inferred.actionType,
    };

    setActiveToast(entry);
    setNotifications((prev) => [entry, ...prev].slice(0, MAX_HISTORY));

    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      setActiveToast((curr) => (curr?.id === entry.id ? null : curr));
      timerRef.current = null;
    }, TOAST_DURATION_MS);
  }, []);

  const markAllRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => (n.read ? n : { ...n, read: true })));
  }, []);

  const clearNotifications = useCallback(() => {
    setNotifications([]);
  }, []);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    []
  );

  const unreadCount = useMemo(
    () => notifications.reduce((count, n) => count + (n.read ? 0 : 1), 0),
    [notifications]
  );

  const value = useMemo<NotificationContextValue>(
    () => ({
      activeToast,
      notifications,
      unreadCount,
      notify,
      dismissToast,
      markAllRead,
      clearNotifications,
    }),
    [activeToast, notifications, unreadCount, notify, dismissToast, markAllRead, clearNotifications]
  );

  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
}

export function useNotifications(): NotificationContextValue {
  const ctx = useContext(NotificationContext);
  if (!ctx) throw new Error("useNotifications must be used inside NotificationProvider");
  return ctx;
}
