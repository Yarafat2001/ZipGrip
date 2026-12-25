import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Gift,
  Info,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShoppingBag,
  Sparkles,
  Truck,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  fetchConciergeKnowledge,
  sendConciergeMessage,
  type ConciergeAction,
  type ConciergeChatTurn,
  type ConciergeProductDto,
  type ConciergeRagHighlight,
  type ConciergeRagSource,
} from "@/lib/api/concierge";
import { ApiProblemError } from "@/lib/api/problemDetails";
import { useTenant } from "@/features/tenant/TenantContext";
import { useCart } from "@/features/checkout/CartContext";
import { useOrderTracking } from "@/features/orders/OrderTrackingContext";
import { cn, formatMoney } from "@/lib/utils";
import { useSpeechRecognition, type VoiceTarget } from "./useSpeechRecognition";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  excerpt?: string;
  highlights?: ConciergeRagHighlight[];
  notice?: string;
  products?: ConciergeProductDto[];
  sources?: ConciergeRagSource[];
  suggestedPrompts?: string[];
  action?: ConciergeAction;
  isError?: boolean;
  isRagOnly?: boolean;
}

interface PanelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

type ResizeDir = "n" | "s" | "e" | "w" | "nw" | "ne" | "sw" | "se";
type WidgetTab = "chat" | "knowledge";

const VIEWPORT_MARGIN = 16;
const MIN_PANEL_W = 340;
const MIN_PANEL_H = 440;
const MOBILE_BREAKPOINT = 640;

function getDefaultRect(): PanelRect {
  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const width = Math.min(420, Math.max(MIN_PANEL_W, Math.round(vw * 0.31)));
  const height = Math.min(640, Math.max(MIN_PANEL_H, Math.round(vh * 0.76)));
  return {
    x: Math.max(VIEWPORT_MARGIN, vw - width - 24),
    y: Math.max(VIEWPORT_MARGIN, vh - height - 24),
    width,
    height,
  };
}

function getExpandedRect(): PanelRect {
  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const width = Math.min(920, Math.max(MIN_PANEL_W, vw - 72));
  const height = Math.min(700, Math.max(MIN_PANEL_H, vh - 96));
  return {
    x: Math.max(VIEWPORT_MARGIN, Math.round((vw - width) / 2)),
    y: Math.max(VIEWPORT_MARGIN, Math.round((vh - height) / 2)),
    width,
    height,
  };
}

function clampRect(rect: PanelRect): PanelRect {
  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const maxW = Math.max(MIN_PANEL_W, vw - VIEWPORT_MARGIN * 2);
  const maxH = Math.max(MIN_PANEL_H, vh - VIEWPORT_MARGIN * 2);
  const width = Math.min(Math.max(rect.width, MIN_PANEL_W), maxW);
  const height = Math.min(Math.max(rect.height, MIN_PANEL_H), maxH);
  const x = Math.min(
    Math.max(rect.x, VIEWPORT_MARGIN),
    Math.max(VIEWPORT_MARGIN, vw - width - VIEWPORT_MARGIN)
  );
  const y = Math.min(
    Math.max(rect.y, VIEWPORT_MARGIN),
    Math.max(VIEWPORT_MARGIN, vh - height - VIEWPORT_MARGIN)
  );
  return { x, y, width, height };
}

const STARTER_PROMPTS = [
  "Gifts under ৳2,500",
  "Track order ZG-482190",
  "Leather tote care",
  "Gift wrap options",
];

function createWelcomeMessage(storeName: string, tenantId: string): ChatMessage {
  const sampleOrder = tenantId === "zipgrip-chattogram" ? "ZG-582114" : "ZG-482190";
  return {
    id: "welcome",
    role: "assistant",
    text: `Welcome to ${storeName}. I can help you discover gifts, check live availability, answer care & sizing questions, or track an order like ${sampleOrder}. How can I help today?`,
    suggestedPrompts: [
      "Gifts under ৳2,500",
      `Track order ${sampleOrder}`,
      "Leather tote care",
      "Gift wrap options",
    ],
  };
}

/**
 * Floating, moveable (draggable), edge/corner-resizable, and expandable
 * ZipGrip Concierge shopping assistant powered silently behind the scenes
 * by live inventory, care/sizing guides, policies, and order tracking.
 */
export function ConciergeChatWidget() {
  const { tenantId, tenant } = useTenant();
  const { items, addItem, setDrawerOpen } = useCart();
  const { openTracker } = useOrderTracking();
  const navigate = useNavigate();

  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<WidgetTab>("chat");
  const [expanded, setExpanded] = useState(false);
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth < MOBILE_BREAKPOINT : false
  );
  const [panelRect, setPanelRect] = useState<PanelRect>(() => getDefaultRect());
  const prevCompactRectRef = useRef<PanelRect>(panelRect);

  // Knowledge base UI state
  const [kbQuery, setKbQuery] = useState("");
  const [expandedManualId, setExpandedManualId] = useState<string | null>("manual-materials-care");
  const [pinnedContext, setPinnedContext] = useState<{ id: string; label: string } | null>(null);

  const [launcherPos, setLauncherPos] = useState<{ x: number; y: number } | null>(null);
  const launcherDragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);

  const panelDragRef = useRef<{
    startX: number;
    startY: number;
    origRect: PanelRect;
  } | null>(null);

  const resizeRef = useRef<{
    dir: ResizeDir;
    startX: number;
    startY: number;
    origRect: PanelRect;
  } | null>(null);

  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [ragOnlyMode, setRagOnlyMode] = useState(false);
  const [addedIds, setAddedIds] = useState<Record<number, boolean>>({});
  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    createWelcomeMessage(tenant.name, tenantId),
  ]);

  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const launcherRef = useRef<HTMLButtonElement | null>(null);
  const prevTenantRef = useRef(tenantId);

  const handleVoiceTranscript = useCallback((target: VoiceTarget, text: string) => {
    if (target === "chat") {
      setInput(text.slice(0, 600));
    } else {
      setKbQuery(text.slice(0, 120));
    }
  }, []);

  const speech = useSpeechRecognition({ onTranscript: handleVoiceTranscript });
  const isListeningChat = speech.activeTarget === "chat";
  const isListeningSearch = speech.activeTarget === "search";

  const {
    data: knowledge,
    isLoading: kbLoading,
    isError: kbError,
    isFetching: kbFetching,
    refetch: refetchKnowledge,
  } = useQuery({
    queryKey: ["concierge-knowledge", tenantId],
    queryFn: () => fetchConciergeKnowledge(tenantId),
    enabled: open,
    staleTime: 60_000,
  });

  const filteredManuals = useMemo(() => {
    const q = kbQuery.trim().toLowerCase();
    const list = knowledge?.manuals ?? [];
    if (!q) return list;
    return list.filter(
      (m) =>
        m.title.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q) ||
        m.summary.toLowerCase().includes(q) ||
        m.sections.some(
          (s) =>
            s.heading.toLowerCase().includes(q) ||
            s.body.toLowerCase().includes(q) ||
            s.keywords.some((k) => k.toLowerCase().includes(q))
        )
    );
  }, [knowledge, kbQuery]);

  const filteredInventory = useMemo(() => {
    const q = kbQuery.trim().toLowerCase();
    const list = knowledge?.inventory ?? [];
    if (!q) return list;
    return list.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.sku.toLowerCase().includes(q) ||
        item.categoryId.toLowerCase().includes(q) ||
        item.subcategory.toLowerCase().includes(q) ||
        item.materialLabel.toLowerCase().includes(q) ||
        item.finishLabel.toLowerCase().includes(q) ||
        item.stockStatus.replace("_", " ").includes(q)
    );
  }, [knowledge, kbQuery]);

  useEffect(() => {
    const onResize = () => {
      const mobile = window.innerWidth < MOBILE_BREAKPOINT;
      setIsMobile(mobile);
      setPanelRect((prev) => clampRect(expanded ? getExpandedRect() : prev));
      setLauncherPos((prev) => {
        if (!prev) return null;
        const maxX = Math.max(VIEWPORT_MARGIN, window.innerWidth - 180);
        const maxY = Math.max(VIEWPORT_MARGIN, window.innerHeight - 64);
        return {
          x: Math.min(Math.max(prev.x, VIEWPORT_MARGIN), maxX),
          y: Math.min(Math.max(prev.y, VIEWPORT_MARGIN), maxY),
        };
      });
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [expanded]);

  useEffect(() => {
    if (prevTenantRef.current !== tenantId) {
      prevTenantRef.current = tenantId;
      setMessages([createWelcomeMessage(tenant.name, tenantId)]);
      setRagOnlyMode(false);
      setPinnedContext(null);
    }
  }, [tenantId, tenant.name]);

  useEffect(() => {
    if (!open || activeTab !== "chat") return;
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, sending, open, activeTab]);

  useEffect(() => {
    if (!open) {
      speech.abort();
      speech.clearError();
    }
  }, [open, speech.abort, speech.clearError]);

  useEffect(() => {
    speech.abort();
    speech.clearError();
  }, [activeTab, speech.abort, speech.clearError]);

  useEffect(() => {
    if (open && activeTab === "chat") {
      const id = window.setTimeout(() => inputRef.current?.focus(), 60);
      return () => window.clearTimeout(id);
    }
  }, [open, activeTab]);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      if (launcherDragRef.current && launcherRef.current) {
        const d = launcherDragRef.current;
        const dx = e.clientX - d.startX;
        const dy = e.clientY - d.startY;
        if (!d.moved && Math.hypot(dx, dy) > 5) {
          d.moved = true;
        }
        if (d.moved) {
          const btnRect = launcherRef.current.getBoundingClientRect();
          const maxX = Math.max(VIEWPORT_MARGIN, window.innerWidth - btnRect.width - VIEWPORT_MARGIN);
          const maxY = Math.max(VIEWPORT_MARGIN, window.innerHeight - btnRect.height - VIEWPORT_MARGIN);
          setLauncherPos({
            x: Math.min(Math.max(d.origX + dx, VIEWPORT_MARGIN), maxX),
            y: Math.min(Math.max(d.origY + dy, VIEWPORT_MARGIN), maxY),
          });
        }
        return;
      }

      if (panelDragRef.current) {
        const d = panelDragRef.current;
        setPanelRect(
          clampRect({
            ...d.origRect,
            x: d.origRect.x + (e.clientX - d.startX),
            y: d.origRect.y + (e.clientY - d.startY),
          })
        );
        return;
      }

      if (resizeRef.current) {
        const r = resizeRef.current;
        const dx = e.clientX - r.startX;
        const dy = e.clientY - r.startY;
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        let { x, y, width, height } = r.origRect;

        if (r.dir.includes("e")) {
          width = Math.min(Math.max(r.origRect.width + dx, MIN_PANEL_W), vw - x - VIEWPORT_MARGIN);
        }
        if (r.dir.includes("s")) {
          height = Math.min(Math.max(r.origRect.height + dy, MIN_PANEL_H), vh - y - VIEWPORT_MARGIN);
        }
        if (r.dir.includes("w")) {
          const right = r.origRect.x + r.origRect.width;
          const nextX = Math.min(
            Math.max(r.origRect.x + dx, VIEWPORT_MARGIN),
            right - MIN_PANEL_W
          );
          x = nextX;
          width = right - nextX;
        }
        if (r.dir.includes("n")) {
          const bottom = r.origRect.y + r.origRect.height;
          const nextY = Math.min(
            Math.max(r.origRect.y + dy, VIEWPORT_MARGIN),
            bottom - MIN_PANEL_H
          );
          y = nextY;
          height = bottom - nextY;
        }

        setPanelRect({ x, y, width, height });
        if (expanded) setExpanded(false);
      }
    };

    const onPointerUp = () => {
      if (launcherDragRef.current) {
        const wasMoved = launcherDragRef.current.moved;
        launcherDragRef.current = null;
        if (!wasMoved) {
          setPanelRect((prev) => clampRect(prev));
          setOpen(true);
        }
      }
      panelDragRef.current = null;
      resizeRef.current = null;
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };
  }, [expanded]);

  const handleLauncherPointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || isMobile) return;
    const rect = e.currentTarget.getBoundingClientRect();
    launcherDragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: rect.left,
      origY: rect.top,
      moved: false,
    };
  };

  const handleHeaderPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || isMobile || expanded) return;
    const target = e.target as HTMLElement;
    if (target.closest("button")) return;
    panelDragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origRect: panelRect,
    };
  };

  const startResize = useCallback(
    (dir: ResizeDir) => (e: ReactPointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 || isMobile) return;
      e.preventDefault();
      e.stopPropagation();
      resizeRef.current = {
        dir,
        startX: e.clientX,
        startY: e.clientY,
        origRect: panelRect,
      };
    },
    [isMobile, panelRect]
  );

  const handleToggleExpand = () => {
    if (isMobile) return;
    if (!expanded) {
      prevCompactRectRef.current = panelRect;
      setPanelRect(getExpandedRect());
      setExpanded(true);
    } else {
      setPanelRect(clampRect(prevCompactRectRef.current));
      setExpanded(false);
    }
  };

  const handleHeaderDoubleClick = () => {
    if (isMobile) return;
    if (expanded) {
      setExpanded(false);
      setPanelRect(getDefaultRect());
    } else {
      handleToggleExpand();
    }
  };

  const handleAddRecommended = (productId: number) => {
    addItem(productId, 1);
    setAddedIds((prev) => ({ ...prev, [productId]: true }));
    window.setTimeout(() => {
      setAddedIds((prev) => {
        const next = { ...prev };
        delete next[productId];
        return next;
      });
    }, 1600);
  };

  const sendMessage = async (rawText: string, overrideFocusId?: string) => {
    const text = rawText.trim();
    if (!text || sending) return;

    const effectiveFocusId = overrideFocusId ?? pinnedContext?.id;

    const history: ConciergeChatTurn[] = messages
      .filter((m) => m.id !== "welcome" && !m.isError)
      .slice(-8)
      .map((m) => ({ role: m.role, text: m.text }));

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      text,
    };

    setActiveTab("chat");
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setSending(true);

    try {
      const result = await sendConciergeMessage(tenantId, {
        message: text,
        history,
        cartItems: items.map((line) => ({
          productId: line.productId,
          quantity: line.quantity,
        })),
        ...(effectiveFocusId ? { focusSourceId: effectiveFocusId } : {}),
      });

      if (result.ok) {
        setRagOnlyMode(false);
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: "assistant",
            text: result.data.reply,
            products: result.data.recommendedProducts,
            sources: result.data.sources,
            suggestedPrompts: result.data.suggestedPrompts,
            action: result.data.action,
          },
        ]);
      } else {
        setRagOnlyMode(true);
        const rag = result.ragFallback;
        const hasProducts = (rag?.recommendedProducts?.length ?? 0) > 0;
        const hasHighlights = (rag?.highlights?.length ?? 0) > 0;
        const hasExcerpt = Boolean(rag?.excerpt);
        const summaryText = rag?.summary?.trim();

        setMessages((prev) => [
          ...prev,
          {
            id: `r-${Date.now()}`,
            role: "assistant",
            isRagOnly: true,
            notice: result.detail,
            excerpt: rag?.excerpt,
            highlights: rag?.highlights,
            text:
              summaryText ||
              (hasHighlights || hasExcerpt
                ? "Here are the relevant details from our store guide:"
                : hasProducts
                  ? "Here are the closest in-stock picks for you:"
                  : "I couldn't find an exact match. Try asking about a product, budget, care tip, or order number."),
            products: rag?.recommendedProducts,
            sources: rag?.sources,
            suggestedPrompts: rag?.suggestedPrompts ?? STARTER_PROMPTS.slice(0, 3),
            action: rag?.action,
          },
        ]);
      }
    } catch (err) {
      const fallback =
        err instanceof ApiProblemError
          ? err.message
          : "I couldn't connect right now. Please try again in a moment.";
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: "assistant",
          text: fallback,
          isError: true,
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const handleAskFromKnowledge = (sourceId: string, label: string, prompt: string) => {
    setPinnedContext({ id: sourceId, label });
    void sendMessage(prompt, sourceId);
  };

  const handleOpenManualCitation = (manualId: string) => {
    setExpandedManualId(manualId);
    setKbQuery("");
    setActiveTab("knowledge");
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (speech.isListening) speech.stop();
    void sendMessage(input);
  };

  const handleAction = (action: ConciergeAction) => {
    if (action === "open_cart") {
      setDrawerOpen(true);
    } else if (action === "open_tracker") {
      openTracker();
    } else if (action === "open_gift_checkout") {
      setOpen(false);
      navigate("/checkout");
    }
  };

  const handleReset = () => {
    speech.abort();
    speech.clearError();
    setMessages([createWelcomeMessage(tenant.name, tenantId)]);
    setPinnedContext(null);
    setInput("");
  };

  const isWideLayout = !isMobile && panelRect.width >= 620;

  return (
    <>
      {open && expanded && !isMobile && (
        <div
          aria-hidden="true"
          onClick={handleToggleExpand}
          className="fixed inset-0 z-40 bg-overlay/35 backdrop-blur-[2px]"
        />
      )}

      {/* Floating Draggable ZipGrip Concierge Launcher — compact 44px icon button on mobile, labeled pill on sm+ */}
      {!open && (
        <button
          ref={launcherRef}
          type="button"
          onPointerDown={handleLauncherPointerDown}
          onClick={(e) => {
            if (isMobile || e.detail === 0) {
              setPanelRect((prev) => clampRect(prev));
              setOpen(true);
            }
          }}
          data-testid="concierge-open-btn"
          aria-label="Open ZipGrip Concierge"
          title="Click to open ZipGrip Concierge · Drag to move"
          style={
            !isMobile && launcherPos
              ? { left: `${launcherPos.x}px`, top: `${launcherPos.y}px` }
              : undefined
          }
          className={cn(
            "btn-navy-luminous group fixed z-40 inline-flex h-11 w-11 touch-none select-none items-center justify-center rounded-full border-[#d8b75a]/55 p-0 text-surface shadow-[0_10px_24px_rgba(12,26,56,0.34)] transition-shadow duration-200 hover:shadow-[0_14px_30px_rgba(12,26,56,0.44)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy sm:h-9 sm:w-auto sm:gap-1.5 sm:pl-1 sm:pr-3",
            !isMobile && launcherPos
              ? "cursor-grab active:cursor-grabbing"
              : "bottom-3.5 right-3.5 sm:bottom-5 sm:right-5 md:cursor-grab md:active:cursor-grabbing"
          )}
        >
          <span className="badge-gold-luminous flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-navy-deep sm:h-7 sm:w-7">
            <Sparkles
              className="h-4 w-4 transition-transform duration-300 group-hover:rotate-12 group-hover:scale-105 sm:h-3.5 sm:w-3.5"
              strokeWidth={2}
              aria-hidden="true"
            />
          </span>
          <span className="hidden text-[12px] font-bold tracking-[0.02em] text-surface whitespace-nowrap sm:inline">
            Concierge
          </span>
          <span
            aria-hidden="true"
            className={cn(
              "hidden ml-0.5 h-1.5 w-1.5 shrink-0 rounded-full sm:inline-block",
              ragOnlyMode ? "bg-amber-400" : "bg-emerald-400"
            )}
          />
        </button>
      )}

      {/* Moveable, Resizable & Expandable ZipGrip Concierge Window */}
      {open && (
        <section
          role="dialog"
          aria-label="ZipGrip Concierge"
          data-testid="concierge-panel"
          style={
            !isMobile
              ? {
                  left: `${panelRect.x}px`,
                  top: `${panelRect.y}px`,
                  width: `${panelRect.width}px`,
                  height: `${panelRect.height}px`,
                }
              : undefined
          }
          className={cn(
            "fixed z-50 flex flex-col overflow-hidden border border-[#c9ad63]/60 bg-paper shadow-[0_28px_80px_rgba(14,24,40,0.34)]",
            isMobile
              ? "inset-2 h-[calc(100dvh-1rem)] w-[calc(100vw-1rem)] rounded-lg"
              : "rounded-xl"
          )}
        >
          {/* Edge & Corner Resize Handles */}
          {!isMobile && (
            <>
              <div onPointerDown={startResize("n")} aria-hidden="true" className="absolute inset-x-3 top-0 z-20 h-1.5 cursor-ns-resize" />
              <div onPointerDown={startResize("s")} aria-hidden="true" className="absolute inset-x-3 bottom-0 z-20 h-1.5 cursor-ns-resize" />
              <div onPointerDown={startResize("w")} aria-hidden="true" className="absolute inset-y-3 left-0 z-20 w-1.5 cursor-ew-resize" />
              <div onPointerDown={startResize("e")} aria-hidden="true" className="absolute inset-y-3 right-0 z-20 w-1.5 cursor-ew-resize" />
              <div onPointerDown={startResize("nw")} aria-hidden="true" className="absolute left-0 top-0 z-30 h-3.5 w-3.5 cursor-nwse-resize" />
              <div onPointerDown={startResize("ne")} aria-hidden="true" className="absolute right-0 top-0 z-30 h-3.5 w-3.5 cursor-nesw-resize" />
              <div onPointerDown={startResize("sw")} aria-hidden="true" className="absolute bottom-0 left-0 z-30 h-3.5 w-3.5 cursor-nesw-resize" />
              <div
                onPointerDown={startResize("se")}
                aria-hidden="true"
                className="group/se absolute bottom-0 right-0 z-30 flex h-4 w-4 cursor-nwse-resize items-end justify-end p-0.5"
              >
                <span className="h-2 w-2 border-b-2 border-r-2 border-[#b8973e]/60 transition-colors group-hover/se:border-navy" />
              </div>
            </>
          )}

          {/* Draggable Header Bar */}
          <div
            onPointerDown={handleHeaderPointerDown}
            onDoubleClick={handleHeaderDoubleClick}
            className={cn(
              "btn-navy-luminous flex select-none items-center justify-between gap-2 px-4 py-3 text-surface sm:px-5",
              !isMobile && !expanded && "cursor-move"
            )}
          >
            <div className="flex min-w-0 items-center gap-3">
              <span
                className="badge-gold-luminous relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-navy-deep"
                aria-hidden="true"
              >
                <Sparkles className="h-[18px] w-[18px]" strokeWidth={1.9} />
                <span
                  className={cn(
                    "absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-navy-deep",
                    ragOnlyMode ? "bg-amber-400" : "bg-emerald-400"
                  )}
                />
              </span>
              <div className="min-w-0">
                <h2 className="truncate font-sans text-[15px] font-semibold leading-tight tracking-[-0.01em] text-surface">
                  ZipGrip Concierge
                </h2>
                <p className="truncate text-[11.5px] font-normal text-on-dark/90">
                  Personal shopper · {tenant.name}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-0.5">
              {!isMobile && (
                <button
                  type="button"
                  onClick={handleToggleExpand}
                  aria-label={expanded ? "Restore compact window" : "Expand concierge window"}
                  title={expanded ? "Restore compact window" : "Expand window ratio"}
                  data-testid="concierge-expand-btn"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full text-on-dark transition-colors hover:bg-surface/15 hover:text-surface focus-visible:outline-2 focus-visible:outline-gold"
                >
                  {expanded ? (
                    <Minimize2 className="h-4 w-4" strokeWidth={1.7} aria-hidden="true" />
                  ) : (
                    <Maximize2 className="h-4 w-4" strokeWidth={1.7} aria-hidden="true" />
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={handleReset}
                aria-label="Start new conversation"
                title="Start new conversation"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full text-on-dark transition-colors hover:bg-surface/15 hover:text-surface focus-visible:outline-2 focus-visible:outline-gold"
              >
                <RotateCcw className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close ZipGrip Concierge"
                data-testid="concierge-close-btn"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full text-on-dark transition-colors hover:bg-surface/15 hover:text-surface focus-visible:outline-2 focus-visible:outline-gold"
              >
                <X className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Chat / Store Guides Mode Switcher */}
          <div
            role="tablist"
            aria-label="Concierge mode"
            className="flex border-b border-line bg-cream/90 px-4 sm:px-5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "chat"}
              data-testid="concierge-tab-chat"
              onClick={() => setActiveTab("chat")}
              className={cn(
                "inline-flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-[11.5px] font-bold uppercase tracking-[0.1em] transition-colors",
                activeTab === "chat"
                  ? "border-gold text-navy-deep"
                  : "border-transparent text-muted hover:text-navy"
              )}
            >
              <MessageSquare className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
              Chat
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "knowledge"}
              data-testid="concierge-tab-knowledge"
              onClick={() => setActiveTab("knowledge")}
              className={cn(
                "inline-flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-[11.5px] font-bold uppercase tracking-[0.1em] transition-colors",
                activeTab === "knowledge"
                  ? "border-gold text-navy-deep"
                  : "border-transparent text-muted hover:text-navy"
              )}
            >
              <BookOpen className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
              Guides &amp; Stock
            </button>
          </div>

          {/* CHAT TAB */}
          {activeTab === "chat" && (
            <>
              <div
                className="scrollbar-refined flex-1 overflow-y-auto px-4 py-5 sm:px-6"
                aria-live="polite"
                data-testid="concierge-messages"
              >
                <div className={cn("space-y-4", isWideLayout && "mx-auto w-full max-w-[720px]")}>
                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={cn(
                      "flex flex-col gap-2.5",
                      msg.role === "user" ? "items-end" : "items-start"
                    )}
                  >
                    {msg.notice && (
                      <div
                        role="status"
                        className="flex w-full items-start gap-2 rounded-lg border border-gold/45 bg-cream-gold/75 px-3.5 py-2.5 text-[12px] leading-relaxed text-ink"
                      >
                        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gold-text" strokeWidth={2} aria-hidden="true" />
                        <span>{msg.notice}</span>
                      </div>
                    )}

                    {msg.highlights && msg.highlights.length > 0 ? (
                      <div
                        data-testid="concierge-guide-highlight"
                        className={cn(
                          "w-full overflow-hidden rounded-xl border border-[#d4ab00]/55 border-l-4 border-l-[#f0c400] bg-gradient-to-br from-cream-gold via-surface to-cream p-3.5 shadow-[0_6px_20px_rgba(217,176,0,0.12)]",
                          isWideLayout ? "max-w-[84%]" : "max-w-[95%]"
                        )}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="badge-gold-luminous inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-sans text-[10px] font-bold uppercase tracking-[0.11em] text-[#0e172a]">
                            <Sparkles className="h-3 w-3" strokeWidth={2.2} aria-hidden="true" />
                            RAG Summary
                          </span>
                          {msg.highlights[0]?.guideTitle && (
                            <span className="font-sans text-[11px] font-semibold text-navy">
                              {msg.highlights[0].guideTitle}
                            </span>
                          )}
                        </div>

                        <p className="mt-2 font-sans text-[13px] font-medium leading-[1.55] text-navy-deep">
                          {msg.text}
                        </p>

                        <ul className="mt-2.5 space-y-1.5 rounded-lg border border-[#d4ab00]/30 bg-surface/95 px-3 py-2.5 text-[12px] leading-[1.5] text-ink">
                          {msg.highlights.slice(0, 3).map((item, idx) => (
                            <li key={`${item.heading}-${idx}`} className="flex items-start gap-2">
                              <span
                                className="mt-[0.42em] h-1.5 w-1.5 shrink-0 rounded-full bg-[#f0c400] ring-2 ring-[#f0c400]/25"
                                aria-hidden="true"
                              />
                              <span>
                                <strong className="font-semibold text-navy-deep">
                                  {item.heading}:
                                </strong>{" "}
                                {item.body}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : (
                      <div
                        className={cn(
                          "rounded-xl px-4 py-3 text-[13.5px] leading-[1.68]",
                          isWideLayout ? "max-w-[76%] text-[14px]" : "max-w-[92%]",
                          msg.role === "user"
                            ? "btn-navy-luminous text-[#fdfbf7]"
                            : msg.isError
                              ? "border border-danger/30 bg-danger-bg text-danger"
                              : "border border-line bg-cream text-ink"
                        )}
                      >
                        <p>{msg.text}</p>
                        {msg.excerpt && (
                          <blockquote className="mt-2.5 rounded-lg border border-[#d4ab00]/45 border-l-[3.5px] border-l-[#f0c400] bg-cream-gold/70 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-navy-deep">
                            {msg.excerpt}
                          </blockquote>
                        )}
                      </div>
                    )}

                    {msg.products && msg.products.length > 0 && (
                      <div
                        className={cn(
                          "w-full gap-2.5",
                          isWideLayout ? "grid grid-cols-2 lg:grid-cols-3" : "space-y-2"
                        )}
                        data-testid="concierge-recommendations"
                      >
                        {msg.products.map((prod) => {
                          const isAdded = Boolean(addedIds[prod.id]);
                          return (
                            <div
                              key={prod.id}
                              className={cn(
                                "flex rounded-xl border border-line bg-surface p-2.5 transition-colors hover:border-line-strong",
                                isWideLayout ? "flex-col gap-2" : "items-center gap-3"
                              )}
                            >
                              <Link
                                to={`/product/${prod.id}`}
                                onClick={() => setOpen(false)}
                                className={cn(
                                  "shrink-0 overflow-hidden rounded-lg bg-cream",
                                  isWideLayout ? "aspect-[4/3] w-full" : ""
                                )}
                              >
                                <img
                                  src={prod.imageUrl}
                                  alt={prod.name}
                                  width={isWideLayout ? 320 : 56}
                                  height={isWideLayout ? 240 : 56}
                                  loading="lazy"
                                  decoding="async"
                                  referrerPolicy="no-referrer"
                                  className={isWideLayout ? "h-full w-full object-cover" : "h-14 w-14 object-cover"}
                                />
                              </Link>
                              <div className="min-w-0 flex-1">
                                <Link
                                  to={`/product/${prod.id}`}
                                  onClick={() => setOpen(false)}
                                  className="block truncate font-serif text-[15px] font-medium leading-tight text-navy hover:underline"
                                >
                                  {prod.name}
                                </Link>
                                <p className="tabular mt-0.5 text-xs font-bold text-ink">
                                  {formatMoney(prod.price, tenant.currencySymbol)}
                                  <span className="ml-1.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-gold-text">
                                    {prod.tag}
                                  </span>
                                </p>
                              </div>
                              <Button
                                type="button"
                                variant={isAdded ? "secondary" : "gold"}
                                size="sm"
                                className={cn(
                                  "h-8 shrink-0 px-3 text-[10.5px] uppercase tracking-[0.06em]",
                                  isWideLayout && "w-full"
                                )}
                                aria-label={`Add ${prod.name} to bag`}
                                onClick={() => handleAddRecommended(prod.id)}
                              >
                                {isAdded ? (
                                  <>
                                    <Check className="h-3 w-3" strokeWidth={2.4} aria-hidden="true" />
                                    Added
                                  </>
                                ) : (
                                  <>
                                    <Plus className="h-3 w-3" strokeWidth={2.2} aria-hidden="true" />
                                    Add
                                  </>
                                )}
                              </Button>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Contextual Action Bar (modern commerce actions instead of raw source dumps) */}
                    {(() => {
                      const matchedManual = msg.sources?.find(
                        (src) => src.type === "manual" && Boolean(src.manualId)
                      );
                      const hasAction = Boolean(msg.action && msg.action !== "none");
                      if (!hasAction && !matchedManual) return null;
                      return (
                        <div className="flex flex-wrap items-center gap-2">
                          {hasAction && (
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              onClick={() => handleAction(msg.action!)}
                            >
                              {msg.action === "open_cart" && (
                                <>
                                  <ShoppingBag className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                                  Open shopping bag
                                </>
                              )}
                              {msg.action === "open_tracker" && (
                                <>
                                  <Truck className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                                  Track my order
                                </>
                              )}
                              {msg.action === "open_gift_checkout" && (
                                <>
                                  <Gift className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                                  Continue to gift checkout
                                </>
                              )}
                            </Button>
                          )}
                          {matchedManual && matchedManual.manualId && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => handleOpenManualCitation(matchedManual.manualId!)}
                              className="h-8 gap-1.5 border-line-strong bg-surface text-[11.5px] font-semibold text-navy hover:bg-cream"
                            >
                              <BookOpen className="h-3.5 w-3.5 text-gold-text" strokeWidth={1.7} aria-hidden="true" />
                              View care guide
                            </Button>
                          )}
                        </div>
                      );
                    })()}

                    {msg.suggestedPrompts &&
                      msg.suggestedPrompts.length > 0 &&
                      msg.id === messages[messages.length - 1]?.id &&
                      !sending && (
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {msg.suggestedPrompts.map((prompt) => (
                            <button
                              key={prompt}
                              type="button"
                              onClick={() => void sendMessage(prompt)}
                              className="rounded-full border border-[#cbb26b]/60 bg-surface px-3 py-1.5 text-left text-[11.5px] font-medium text-navy shadow-[inset_0_1px_0_rgba(255,255,255,0.9)] transition-colors hover:border-[#b58b12] hover:bg-cream focus-visible:outline-2 focus-visible:outline-navy"
                            >
                              {prompt}
                            </button>
                          ))}
                        </div>
                      )}
                  </div>
                ))}

                {sending && (
                  <div
                    className="inline-flex items-center gap-2 border border-line bg-cream px-4 py-2.5 text-xs font-medium text-secondary"
                    role="status"
                    aria-live="polite"
                  >
                    <Sparkles className="h-3.5 w-3.5 animate-pulse text-gold-text" strokeWidth={2} aria-hidden="true" />
                    Finding the best options for you…
                  </div>
                )}

                <div ref={scrollEndRef} />
                </div>
              </div>

              {/* Optional Selected Item/Guide Chip */}
              {pinnedContext && (
                <div className="border-t border-line bg-cream-gold/70 px-4 py-1.5 sm:px-6">
                  <div className={cn("flex items-center justify-between gap-2 text-[11px] font-medium text-navy", isWideLayout && "mx-auto max-w-[720px]")}>
                    <span className="truncate">
                      About: <strong>{pinnedContext.label}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => setPinnedContext(null)}
                      aria-label="Clear selected item"
                      className="rounded-full p-0.5 text-navy hover:bg-surface/60"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}

              {/* Live Voice Status or Error Banner for Chat */}
              {isListeningChat && (
                <div
                  role="status"
                  aria-live="polite"
                  data-testid="concierge-voice-status"
                  className="border-t border-danger/20 bg-danger-bg px-4 py-2 sm:px-6"
                >
                  <div className={cn("flex items-center justify-between gap-2 text-[11.5px] font-medium text-danger", isWideLayout && "mx-auto max-w-[720px]")}>
                    <span className="inline-flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-danger animate-pulse" aria-hidden="true" />
                      Listening… speak your question
                    </span>
                    <button
                      type="button"
                      onClick={speech.stop}
                      className="rounded-full border border-danger/30 bg-surface px-2.5 py-0.5 text-[10.5px] font-bold uppercase tracking-[0.06em] text-danger hover:bg-danger/5"
                    >
                      Done
                    </button>
                  </div>
                </div>
              )}

              {speech.error && activeTab === "chat" && !isListeningChat && (
                <div
                  role="alert"
                  data-testid="concierge-voice-error"
                  className="border-t border-amber-300/70 bg-amber-50 px-4 py-2 sm:px-6"
                >
                  <div className={cn("flex items-center justify-between gap-2 text-[11.5px] text-amber-950", isWideLayout && "mx-auto max-w-[720px]")}>
                    <span>{speech.error}</span>
                    <button
                      type="button"
                      onClick={speech.clearError}
                      aria-label="Dismiss voice message"
                      className="rounded-full p-0.5 text-amber-900 hover:bg-amber-100"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}

              <form
                onSubmit={handleSubmit}
                className="border-t border-line bg-cream/70 p-3 sm:px-6"
              >
                <div className={cn("flex items-center gap-2", isWideLayout && "mx-auto max-w-[720px]")}>
                  <label htmlFor="concierge-input" className="sr-only">
                    Ask ZipGrip Concierge
                  </label>
                  <input
                    ref={inputRef}
                    id="concierge-input"
                    data-testid="concierge-input"
                    type="text"
                    value={input}
                    onChange={(e) => {
                      if (speech.error) speech.clearError();
                      setInput(e.target.value);
                    }}
                    placeholder={
                      isListeningChat
                        ? "Listening…"
                        : "Ask about gifts, sizing, stock, or orders…"
                    }
                    maxLength={600}
                    disabled={sending}
                    autoComplete="off"
                    className={cn(
                      "h-10 min-w-0 flex-1 rounded-full border bg-surface px-4 text-[13px] text-ink placeholder:text-muted focus-visible:outline-2 focus-visible:outline-navy disabled:opacity-60",
                      isListeningChat
                        ? "border-danger/60 ring-2 ring-danger/15"
                        : "border-line-strong"
                    )}
                  />
                  {speech.isSupported && (
                    <button
                      type="button"
                      disabled={sending}
                      aria-label={isListeningChat ? "Stop voice input" : "Start voice input"}
                      aria-pressed={isListeningChat}
                      title={isListeningChat ? "Stop listening" : "Ask with voice"}
                      data-testid="concierge-mic-btn"
                      onClick={() =>
                        isListeningChat ? speech.stop() : speech.start("chat", input)
                      }
                      className={cn(
                        "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-navy disabled:opacity-50",
                        isListeningChat
                          ? "voice-listening-ring border-danger bg-danger text-surface hover:bg-danger/90"
                          : "border-line-strong bg-surface text-navy hover:border-[#c9a43b] hover:bg-cream"
                      )}
                    >
                      {isListeningChat ? (
                        <MicOff className="h-4 w-4" strokeWidth={1.9} aria-hidden="true" />
                      ) : (
                        <Mic className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
                      )}
                    </button>
                  )}
                  <Button
                    type="submit"
                    variant="primary"
                    size="icon"
                    disabled={sending || !input.trim()}
                    aria-label="Send message"
                    data-testid="concierge-send-btn"
                    className="h-10 w-10 shrink-0"
                  >
                    <Send className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
                  </Button>
                </div>
              </form>
            </>
          )}

          {/* GUIDES & STOCK TAB */}
          {activeTab === "knowledge" && (
            <div
              className="flex flex-1 flex-col overflow-hidden"
              data-testid="concierge-knowledge-panel"
            >
              {/* Availability Summary & Filter Strip */}
              <div className="border-b border-line bg-cream/60 px-4 py-3.5 sm:px-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-gold-text">
                      Product Guides &amp; Availability
                    </p>
                    <p className="mt-0.5 text-[12px] text-secondary">
                      Care tips, sizing &amp; live stock for {tenant.name}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {knowledge?.stats && isWideLayout && (
                      <div className="tabular flex items-center divide-x divide-line rounded-lg border border-line bg-surface text-[11px]">
                        <span className="px-2.5 py-1.5 text-secondary">
                          <strong className="font-semibold text-navy">
                            {knowledge.stats.inStockCount}/{knowledge.stats.productCount}
                          </strong>{" "}
                          in stock
                        </span>
                        <span className="px-2.5 py-1.5 text-secondary">
                          <strong className="font-semibold text-navy">
                            {knowledge.stats.lowStockCount}
                          </strong>{" "}
                          low
                        </span>
                        <span className="px-2.5 py-1.5 text-secondary">
                          <strong className="font-semibold text-navy">
                            {knowledge.stats.manualCount}
                          </strong>{" "}
                          guides
                        </span>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => void refetchKnowledge()}
                      disabled={kbFetching}
                      aria-label="Refresh availability"
                      className="inline-flex h-8 items-center gap-1 rounded-full border border-line-strong bg-surface px-3 text-[10.5px] font-bold uppercase tracking-[0.06em] text-navy hover:bg-cream disabled:opacity-60"
                    >
                      <RefreshCw
                        className={cn("h-3 w-3", kbFetching && "animate-spin")}
                        strokeWidth={2}
                        aria-hidden="true"
                      />
                      Refresh
                    </button>
                  </div>
                </div>

                {knowledge?.stats && !isWideLayout && (
                  <div className="mt-2.5 grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-lg border border-line bg-surface px-2 py-2">
                      <p className="tabular font-sans text-[17px] font-bold leading-none tracking-[-0.02em] text-navy">
                        {knowledge.stats.inStockCount}/{knowledge.stats.productCount}
                      </p>
                      <p className="mt-1.5 font-sans text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
                        In stock
                      </p>
                    </div>
                    <div className="rounded-lg border border-line bg-surface px-2 py-2">
                      <p className="tabular font-sans text-[17px] font-bold leading-none tracking-[-0.02em] text-navy">
                        {knowledge.stats.lowStockCount}
                      </p>
                      <p className="mt-1.5 font-sans text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
                        Low stock
                      </p>
                    </div>
                    <div className="rounded-lg border border-line bg-surface px-2 py-2">
                      <p className="tabular font-sans text-[17px] font-bold leading-none tracking-[-0.02em] text-navy">
                        {knowledge.stats.manualCount}
                      </p>
                      <p className="mt-1.5 font-sans text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
                        Care guides
                      </p>
                    </div>
                  </div>
                )}

                <div className={cn("relative mt-3", isWideLayout && "max-w-md")}>
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted"
                    strokeWidth={1.8}
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    role="searchbox"
                    data-testid="concierge-guide-search-input"
                    value={kbQuery}
                    onChange={(e) => {
                      if (speech.error) speech.clearError();
                      setKbQuery(e.target.value);
                    }}
                    placeholder={
                      isListeningSearch
                        ? "Listening for search…"
                        : "Filter guides, care tips, or products…"
                    }
                    aria-label="Filter guides, care tips, or products"
                    className={cn(
                      "h-9 w-full rounded-full border bg-surface pl-8.5 font-sans text-[12.5px] text-ink placeholder:text-muted focus:outline-none focus:ring-2",
                      kbQuery && speech.isSupported ? "pr-16" : speech.isSupported || kbQuery ? "pr-9" : "pr-4",
                      isListeningSearch
                        ? "border-danger/60 ring-2 ring-danger/15"
                        : "border-line-strong focus:border-[#c9a43b] focus:ring-gold/20"
                    )}
                  />
                  <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center gap-0.5">
                    {kbQuery && (
                      <button
                        type="button"
                        onClick={() => setKbQuery("")}
                        aria-label="Clear filter"
                        className="inline-flex h-6 w-6 items-center justify-center rounded-full text-muted hover:bg-cream hover:text-navy"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                    {speech.isSupported && (
                      <button
                        type="button"
                        aria-label={
                          isListeningSearch ? "Stop voice search" : "Dictate search query"
                        }
                        aria-pressed={isListeningSearch}
                        title={isListeningSearch ? "Stop listening" : "Search by voice"}
                        data-testid="concierge-search-mic-btn"
                        onClick={() =>
                          isListeningSearch ? speech.stop() : speech.start("search", kbQuery)
                        }
                        className={cn(
                          "inline-flex h-6.5 w-6.5 items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-navy",
                          isListeningSearch
                            ? "voice-listening-ring bg-danger text-surface"
                            : "text-navy hover:bg-cream"
                        )}
                      >
                        {isListeningSearch ? (
                          <MicOff className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                        ) : (
                          <Mic className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                        )}
                      </button>
                    )}
                  </div>
                </div>
                {isListeningSearch && (
                  <p role="status" aria-live="polite" className="mt-1.5 flex items-center gap-1.5 text-[11px] font-medium text-danger">
                    <span className="h-1.5 w-1.5 rounded-full bg-danger animate-pulse" aria-hidden="true" />
                    Listening… dictate a care guide or product name.
                  </p>
                )}
                {speech.error && activeTab === "knowledge" && !isListeningSearch && (
                  <p role="alert" className="mt-1.5 text-[11px] font-medium text-amber-900">
                    {speech.error}
                  </p>
                )}
              </div>

              {/* Scrollable Guides & Stock List */}
              <div className="scrollbar-refined flex-1 overflow-y-auto px-4 py-5 sm:px-6">
                {kbLoading ? (
                  <div className="space-y-3 py-4" role="status" aria-live="polite">
                    <div className="h-20 animate-pulse rounded-lg bg-cream" />
                    <div className="h-16 animate-pulse rounded-lg bg-cream" />
                    <div className="h-16 animate-pulse rounded-lg bg-cream" />
                    <span className="sr-only">Loading guides and availability…</span>
                  </div>
                ) : kbError ? (
                  <div
                    role="alert"
                    className="rounded-lg border border-line bg-cream px-4 py-6 text-center"
                  >
                    <p className="font-sans text-[13px] font-semibold text-navy">
                      Unable to load guides &amp; stock
                    </p>
                    <p className="mt-1 text-[12px] text-secondary">
                      Please try again in a moment to view live availability.
                    </p>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => void refetchKnowledge()}
                      className="mt-3"
                    >
                      <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                      Retry
                    </Button>
                  </div>
                ) : (
                  <div
                    className={cn(
                      isWideLayout
                        ? "grid items-start gap-6 grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]"
                        : "space-y-5"
                    )}
                  >
                    {/* Care & Sizing Guides */}
                    <section aria-labelledby="kb-manuals-heading">
                      <h3
                        id="kb-manuals-heading"
                        className="mb-2.5 flex items-center gap-1.5 font-sans text-[11px] font-bold uppercase tracking-[0.12em] text-navy"
                      >
                        <BookOpen className="h-3.5 w-3.5 text-gold-text" strokeWidth={1.8} aria-hidden="true" />
                        Care &amp; Sizing Guides ({filteredManuals.length})
                      </h3>
                      {filteredManuals.length === 0 ? (
                        <p className="rounded-lg border border-line bg-cream/60 px-3 py-3 text-xs text-muted">
                          No guides match &ldquo;{kbQuery}&rdquo;.
                        </p>
                      ) : (
                        <div className="space-y-2.5">
                          {filteredManuals.map((manual) => {
                            const isOpen = expandedManualId === manual.id;
                            const panelId = `guide-panel-${manual.id}`;
                            return (
                              <div key={manual.id} className="overflow-hidden rounded-lg border border-line bg-surface">
                                <button
                                  type="button"
                                  aria-expanded={isOpen}
                                  aria-controls={panelId}
                                  onClick={() => setExpandedManualId(isOpen ? null : manual.id)}
                                  className="flex w-full items-start justify-between gap-2 px-3.5 py-3 text-left transition-colors hover:bg-cream/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-navy"
                                >
                                  <div className="min-w-0">
                                    <p className="font-sans text-[10px] font-bold uppercase tracking-[0.12em] text-gold-text">
                                      {manual.category}
                                    </p>
                                    <p className="mt-0.5 font-sans text-[16px] font-medium leading-snug text-navy">
                                      {manual.title}
                                    </p>
                                    <p className="mt-1 font-sans text-[12.5px] leading-[1.5] text-secondary">
                                      {manual.summary}
                                    </p>
                                  </div>
                                  {isOpen ? (
                                    <ChevronDown className="mt-1 h-4 w-4 shrink-0 text-navy" aria-hidden="true" />
                                  ) : (
                                    <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                                  )}
                                </button>
                                {isOpen && (
                                  <div
                                    id={panelId}
                                    className="space-y-3 border-t border-line bg-cream/40 px-3.5 py-3.5"
                                  >
                                    {manual.sections.map((section) => (
                                      <div key={section.id} className="space-y-1">
                                        <p className="font-sans text-[12.5px] font-semibold tracking-[-0.005em] text-navy-deep">
                                          {section.heading}
                                        </p>
                                        <p className="font-sans text-[12.5px] leading-[1.68] text-secondary">
                                          {section.body}
                                        </p>
                                      </div>
                                    ))}
                                    <Button
                                      type="button"
                                      variant="secondary"
                                      size="sm"
                                      className="h-8 font-sans text-[10.5px] uppercase tracking-[0.07em]"
                                      onClick={() =>
                                        handleAskFromKnowledge(
                                          manual.id,
                                          manual.title,
                                          `Summarize key highlights from the ${manual.title}.`
                                        )
                                      }
                                    >
                                      <Sparkles className="h-3 w-3" strokeWidth={1.8} aria-hidden="true" />
                                      Ask about this guide
                                    </Button>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>

                    {/* Availability & Quick Add */}
                    <section aria-labelledby="kb-inventory-heading">
                      <h3
                        id="kb-inventory-heading"
                        className="mb-2.5 flex items-center gap-1.5 font-sans text-[11px] font-bold uppercase tracking-[0.12em] text-navy"
                      >
                        <Package className="h-3.5 w-3.5 text-gold-text" strokeWidth={1.8} aria-hidden="true" />
                        Availability &amp; Quick Add ({filteredInventory.length})
                      </h3>
                      {filteredInventory.length === 0 ? (
                        <p className="rounded-lg border border-line bg-cream/60 px-3 py-3 text-xs text-muted">
                          No products match &ldquo;{kbQuery}&rdquo;.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {filteredInventory.map((item) => {
                            const isAdded = Boolean(addedIds[item.productId]);
                            const isOutOfStock = item.stockStatus === "out_of_stock";
                            return (
                              <div
                                key={item.productId}
                                className="flex items-center gap-2.5 rounded-lg border border-line bg-surface p-2.5"
                              >
                                <Link
                                  to={`/product/${item.productId}`}
                                  onClick={() => setOpen(false)}
                                  className="shrink-0 overflow-hidden rounded bg-cream"
                                >
                                  <img
                                    src={item.imageUrl}
                                    alt={item.name}
                                    width={44}
                                    height={44}
                                    loading="lazy"
                                    decoding="async"
                                    className="h-11 w-11 object-cover"
                                  />
                                </Link>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5">
                                    <span className="truncate font-sans text-[13px] font-semibold tracking-[-0.01em] text-navy">
                                      {item.name}
                                    </span>
                                  </div>
                                  <p className="tabular truncate font-sans text-[11px] text-muted">
                                    {formatMoney(item.price, tenant.currencySymbol)} · {item.finishLabel}
                                  </p>
                                  <span
                                    className={cn(
                                      "mt-1 inline-flex items-center rounded-full px-1.5 py-0.5 font-sans text-[9.5px] font-bold uppercase tracking-[0.05em]",
                                      item.stockStatus === "low_stock"
                                        ? "bg-amber-100 text-amber-900"
                                        : isOutOfStock
                                          ? "bg-danger-bg text-danger"
                                          : "bg-emerald-50 text-emerald-800"
                                    )}
                                  >
                                    {item.stockStatus === "low_stock"
                                      ? `Low stock (${item.stockQty})`
                                      : isOutOfStock
                                        ? "Out of stock"
                                        : `In stock (${item.stockQty})`}
                                  </span>
                                </div>
                                <div className="flex shrink-0 flex-col gap-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleAskFromKnowledge(
                                        `product-${item.productId}`,
                                        item.name,
                                        `Is ${item.name} in stock, and how should I care for it?`
                                      )
                                    }
                                    className="rounded border border-line-strong bg-cream px-2 py-1 font-sans text-[9.5px] font-bold uppercase tracking-[0.06em] text-navy hover:bg-cream-gold"
                                  >
                                    Ask
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isOutOfStock}
                                    onClick={() => handleAddRecommended(item.productId)}
                                    className={cn(
                                      "rounded px-2 py-1 font-sans text-[9.5px] font-bold uppercase tracking-[0.06em] disabled:cursor-not-allowed disabled:opacity-50",
                                      isOutOfStock
                                        ? "border border-line bg-cream text-muted"
                                        : isAdded
                                          ? "border border-line bg-surface text-navy"
                                          : "border border-navy bg-navy text-[#fdfbf7] hover:bg-navy-deep"
                                    )}
                                  >
                                    {isOutOfStock ? "Sold out" : isAdded ? "Added" : "Add"}
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      )}
    </>
  );
}
