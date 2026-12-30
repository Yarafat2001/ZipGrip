import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Megaphone, MessageSquare, Plus, Receipt, Search, Send, ShoppingBag, Truck } from "lucide-react";
import { usePermission } from "@/features/auth/Can";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  advanceWarehouseFulfilment,
  createAdminProduct,
  createDraftOrderFromConversation,
  createFinanceExpense,
  createMarketingCampaign,
  decideApproval,
  fetchAdminOrders,
  fetchApprovals,
  fetchCodReconciliation,
  fetchExecutiveAnalytics,
  fetchFinanceSummary,
  fetchInventoryMovements,
  fetchMarketingCampaigns,
  fetchUnifiedInbox,
  inspectInventoryReturn,
  reconcileCodOrder,
  replyUnifiedConversation,
  reserveInventoryStock,
  updateMarketingCampaignStatus,
  type CodReconciliationDto,
  type MarketingCampaignDto,
} from "@/lib/api/admin";
import { productQueryKey, type Product } from "@/lib/api/catalogMeta";
import { cn, formatMoney } from "@/lib/utils";

export function AddCommercialProductPanel({
  tenantId,
  accessToken,
  onToast,
}: {
  tenantId: string;
  accessToken: string;
  onToast: (msg: string) => void;
}) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [categoryId, setCategoryId] = useState("gifts");
  const [subcategory, setSubcategory] = useState("Curated");
  const [price, setPrice] = useState("1500");
  const [landedCost, setLandedCost] = useState("850");
  const [supplierName, setSupplierName] = useState("Dhaka Artisan Guild");
  const [moq, setMoq] = useState("10");
  const [leadTimeDays, setLeadTimeDays] = useState("5");
  const [tag, setTag] = useState("New Arrival");
  const [description, setDescription] = useState("");
  const [offerReady, setOfferReady] = useState(true);
  const [imageBase64, setImageBase64] = useState("");
  const [imageMime, setImageMime] = useState("");
  const [imageName, setImageName] = useState("");

  const parsedPrice = Number(price) || 0;
  const parsedCost = Number(landedCost) || 0;
  const marginPct = parsedPrice > 0 ? Math.round(((parsedPrice - parsedCost) / parsedPrice) * 100) : 0;

  const handleFileChange = (file: File | undefined) => {
    if (!file) return;
    setImageName(file.name);
    setImageMime(file.type);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setImageBase64(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const createMutation = useMutation({
    mutationFn: () =>
      createAdminProduct(tenantId, accessToken, {
        name: name.trim(),
        categoryId,
        subcategory: subcategory.trim() || "Curated",
        price: parsedPrice,
        landedCost: parsedCost,
        supplierName: supplierName.trim() || "Dhaka Direct Supplier",
        moq: Number(moq) || 10,
        leadTimeDays: Number(leadTimeDays) || 5,
        offerReady,
        tag: tag.trim() || "New Arrival",
        description: description.trim() || `${name.trim()} — commercial curated listing.`,
        fileDataBase64: imageBase64 || undefined,
        mimeType: imageMime || undefined,
      }),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: productQueryKey(tenantId) });
      void queryClient.invalidateQueries({ queryKey: ["admin-overview", tenantId] });
      onToast(`Listed "${created.name}" (${marginPct}% margin)`);
      setName("");
      setDescription("");
      setImageBase64("");
      setImageName("");
      setOpen(false);
    },
    onError: (err) => {
      onToast(err instanceof Error ? err.message : "Could not add product");
    },
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || parsedPrice <= 0) return;
    createMutation.mutate();
  };

  return (
    <div className="mb-5 rounded-xl border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-sans text-sm font-semibold text-navy-deep">
            Stage 1 · Commercial &amp; Sourcing Listing Desk
          </h3>
          <p className="font-sans text-xs text-secondary">
            Add new products, set supplier landed cost &amp; target margin, and approve offer readiness.
          </p>
        </div>
        <Button type="button" variant="primary" size="sm" onClick={() => setOpen((v) => !v)}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          {open ? "Close form" : "Add new product"}
        </Button>
      </div>

      {open && (
        <form onSubmit={handleSubmit} className="mt-4 grid gap-3 border-t border-line pt-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-ink">Product name</label>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Jamdani Gift Box" required minLength={2} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-ink">Category</label>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="h-10 w-full rounded-lg border border-line-strong bg-paper px-3 text-xs font-semibold text-navy-deep"
            >
              <option value="gifts">Gifts</option>
              <option value="accessories">Accessories</option>
              <option value="pantry">Pantry</option>
              <option value="home">Home &amp; Living</option>
              <option value="wellness">Wellness</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-ink">Subcategory</label>
            <Input value={subcategory} onChange={(e) => setSubcategory(e.target.value)} placeholder="Curated" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-ink">Selling Price (৳)</label>
            <Input type="number" min={1} value={price} onChange={(e) => setPrice(e.target.value)} required />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-ink">
              Landed Cost (৳) · <span className={marginPct >= 25 ? "text-emerald-700" : "text-amber-700"}>{marginPct}% margin</span>
            </label>
            <Input type="number" min={0} value={landedCost} onChange={(e) => setLandedCost(e.target.value)} required />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-ink">Supplier</label>
            <Input value={supplierName} onChange={(e) => setSupplierName(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-ink">MOQ</label>
              <Input type="number" min={1} value={moq} onChange={(e) => setMoq(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-ink">Lead (days)</label>
              <Input type="number" min={0} value={leadTimeDays} onChange={(e) => setLeadTimeDays(e.target.value)} />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-ink">Badge / Tag</label>
            <Input value={tag} onChange={(e) => setTag(e.target.value)} />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-ink">Description</label>
            <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Short product specification & sourcing summary" />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-ink">
              Primary Product Image {imageName ? `(${imageName})` : "(PNG, JPG, WEBP)"}
            </label>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              onChange={(e) => handleFileChange(e.target.files?.[0])}
              className="block w-full rounded-lg border border-line-strong bg-paper px-3 py-1.5 text-xs text-navy-deep file:mr-3 file:rounded-md file:border-0 file:bg-navy file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-white"
            />
          </div>
          <div className="flex items-end justify-between gap-3">
            <label className="flex items-center gap-2 text-xs font-semibold text-navy-deep">
              <input type="checkbox" checked={offerReady} onChange={(e) => setOfferReady(e.target.checked)} />
              Offer Ready
            </label>
            <Button type="submit" variant="primary" size="sm" disabled={createMutation.isPending}>
              {createMutation.isPending ? "Saving..." : "Publish SKU"}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

export function MarketingCampaignsPanel({
  tenantId,
  accessToken,
  products,
  onToast,
}: {
  tenantId: string;
  accessToken: string;
  products: Product[];
  onToast: (msg: string) => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [channel, setChannel] = useState<MarketingCampaignDto["channel"]>("Meta Ads");
  const [productId, setProductId] = useState<string>(products[0] ? String(products[0].id) : "");
  const [budget, setBudget] = useState("15000");
  const [statusFilter, setStatusFilter] = useState<"all" | MarketingCampaignDto["status"]>("all");

  const campaignsQuery = useQuery({
    queryKey: ["admin-campaigns", tenantId],
    queryFn: () => fetchMarketingCampaigns(tenantId, accessToken),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      createMarketingCampaign(tenantId, accessToken, {
        name: name.trim(),
        channel,
        productId: productId ? Number(productId) : null,
        budgetMinor: Number(budget) || 0,
        status: "Active",
      }),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ["admin-campaigns", tenantId] });
      setName("");
      onToast(`Campaign "${created.name}" launched`);
    },
    onError: (err) => {
      onToast(err instanceof Error ? err.message : "Commercial approval required before launching");
    },
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: MarketingCampaignDto["status"] }) =>
      updateMarketingCampaignStatus(tenantId, accessToken, id, status),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin-campaigns", tenantId] });
    },
    onError: (err) => {
      onToast(err instanceof Error ? err.message : "Could not update campaign");
    },
  });

  const campaigns = campaignsQuery.data?.campaigns ?? [];
  const activeCount = campaigns.filter((c) => c.status === "Active").length;
  const totalBudget = campaigns.reduce((sum, c) => sum + c.budgetMinor, 0);
  const totalLeads = campaigns.reduce((sum, c) => sum + c.leadsGenerated, 0);
  const totalAttributed = campaigns.reduce((sum, c) => sum + c.ordersAttributed, 0);
  const filtered = campaigns.filter((c) => statusFilter === "all" || c.status === statusFilter);

  return (
    <section className="space-y-5" data-testid="admin-campaigns-panel">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="kicker-editorial text-muted">Active Campaigns</p>
          <p className="tabular mt-1.5 text-xl font-bold text-navy-deep">{activeCount} / {campaigns.length}</p>
          <p className="mt-0.5 text-[11px] text-secondary">Commercial-gated live demand</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="kicker-editorial text-muted">Committed Budget</p>
          <p className="tabular mt-1.5 text-xl font-bold text-navy-deep">{formatMoney(totalBudget)}</p>
          <p className="mt-0.5 text-[11px] text-secondary">Across all channels</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="kicker-editorial text-muted">Captured Leads</p>
          <p className="tabular mt-1.5 text-xl font-bold text-navy-deep">{totalLeads}</p>
          <p className="mt-0.5 text-[11px] text-secondary">Routed to Stage 3 Inbox</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="kicker-editorial text-muted">Attributed Orders</p>
          <p className="tabular mt-1.5 text-xl font-bold text-emerald-700">{totalAttributed}</p>
          <p className="mt-0.5 text-[11px] text-secondary">Confirmed downstream orders</p>
        </div>
      </div>

      <div className="rounded-xl border border-line bg-surface p-5">
        <div className="flex items-center gap-2">
          <Megaphone className="h-4 w-4 text-navy" />
          <h2 className="font-sans text-base font-semibold text-navy-deep">
            Stage 2 · Demand Generation &amp; Campaign Launcher
          </h2>
        </div>
        <p className="mt-1 text-xs text-secondary">
          Commercial Gate enforced: only Offer-Ready and In-Stock products can be launched live.
        </p>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) createMutation.mutate();
          }}
          className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
        >
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Campaign name" required className="lg:col-span-2" />
          <select
            value={channel}
            onChange={(e) => setChannel(e.target.value as MarketingCampaignDto["channel"])}
            className="h-10 rounded-lg border border-line-strong bg-paper px-3 text-xs font-semibold text-navy-deep"
          >
            <option value="Meta Ads">Meta Ads</option>
            <option value="TikTok">TikTok</option>
            <option value="Google">Google</option>
            <option value="Email">Email</option>
            <option value="Influencer">Influencer</option>
          </select>
          <select
            value={productId}
            onChange={(e) => setProductId(e.target.value)}
            className="h-10 rounded-lg border border-line-strong bg-paper px-3 text-xs font-semibold text-navy-deep"
          >
            <option value="">All catalog</option>
            {products.map((p) => {
              const ready = p.inStock && p.offerReady !== false;
              return (
                <option key={p.id} value={p.id}>
                  {p.name} · {ready ? "Ready" : p.inStock ? "Offer Pending" : "Out of Stock"}
                </option>
              );
            })}
          </select>
          <div className="flex gap-2">
            <Input type="number" min={0} value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="Budget ৳" />
            <Button type="submit" variant="primary" size="sm" disabled={createMutation.isPending}>
              Launch
            </Button>
          </div>
        </form>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {(["all", "Active", "Paused", "Draft"] as const).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setStatusFilter(s)}
            className={cn(
              "rounded-full border px-3 py-1 font-sans text-xs font-semibold transition-colors",
              statusFilter === s
                ? "border-navy bg-navy text-white"
                : "border-line bg-surface text-navy-deep hover:bg-cream"
            )}
          >
            {s === "all" ? `All (${campaigns.length})` : s}
          </button>
        ))}
      </div>

      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead>Campaign</TableHead>
            <TableHead>Channel</TableHead>
            <TableHead className="text-right">Budget</TableHead>
            <TableHead className="text-right">Leads / Orders</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="text-right">Action</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {filtered.map((c) => (
            <TableRow key={c.id}>
              <TableCell className="font-semibold text-navy-deep">{c.name}</TableCell>
              <TableCell>{c.channel}</TableCell>
              <TableCell className="tabular text-right">{formatMoney(c.budgetMinor)}</TableCell>
              <TableCell className="tabular text-right">{c.leadsGenerated} / {c.ordersAttributed}</TableCell>
              <TableCell>
                <span
                  className={cn(
                    "inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold",
                    c.status === "Active"
                      ? "border-emerald-700/25 bg-emerald-50 text-emerald-900"
                      : "border-line bg-cream text-navy-deep"
                  )}
                >
                  {c.status}
                </span>
              </TableCell>
              <TableCell className="text-right">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    toggleMutation.mutate({ id: c.id, status: c.status === "Active" ? "Paused" : "Active" })
                  }
                >
                  {c.status === "Active" ? "Pause" : "Activate"}
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}

export function UnifiedInboxPanel({
  tenantId,
  accessToken,
  onToast,
}: {
  tenantId: string;
  accessToken: string;
  onToast: (msg: string) => void;
}) {
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");
  const [draftAddress, setDraftAddress] = useState("Road 11, Banani, Dhaka");

  const inboxQuery = useQuery({
    queryKey: ["admin-inbox", tenantId],
    queryFn: () => fetchUnifiedInbox(tenantId, accessToken),
  });

  const conversations = inboxQuery.data?.conversations ?? [];
  const active = conversations.find((c) => c.id === selectedId) ?? conversations[0] ?? null;

  const replyMutation = useMutation({
    mutationFn: () => replyUnifiedConversation(tenantId, accessToken, active!.id, replyText.trim()),
    onSuccess: () => {
      setReplyText("");
      void queryClient.invalidateQueries({ queryKey: ["admin-inbox", tenantId] });
      onToast("Reply sent");
    },
  });

  const draftMutation = useMutation({
    mutationFn: () =>
      createDraftOrderFromConversation(tenantId, accessToken, active!.id, {
        productId: active?.productId ?? 1,
        quantity: 1,
        address: draftAddress,
      }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["admin-inbox", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["admin-orders", tenantId] });
      onToast(`Draft order ${res.order.orderNumber} sent to Order Management (Pending Review)`);
    },
  });

  return (
    <section className="mt-6 grid gap-4 lg:grid-cols-[260px_1fr_280px]">
      <div className="rounded-xl border border-line bg-surface p-3 space-y-2">
        <div className="flex items-center gap-2 px-1 text-xs font-semibold uppercase tracking-wider text-muted">
          <MessageSquare className="h-3.5 w-3.5" />
          <span>Unified Inbox ({conversations.length})</span>
        </div>
        {conversations.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setSelectedId(c.id)}
            className={cn(
              "w-full rounded-lg border p-3 text-left transition-colors",
              active?.id === c.id ? "border-navy bg-cream" : "border-line bg-paper hover:bg-cream/50"
            )}
          >
            <div className="flex items-center justify-between text-xs font-semibold text-navy-deep">
              <span>{c.customerName}</span>
              <span className="uppercase text-[10px] text-muted">{c.channel}</span>
            </div>
            <p className="mt-1 truncate text-xs text-secondary">{c.messages[c.messages.length - 1]?.text}</p>
          </button>
        ))}
      </div>

      <div className="flex flex-col justify-between rounded-xl border border-line bg-surface p-4">
        {active ? (
          <>
            <div>
              <div className="border-b border-line pb-3">
                <h3 className="font-sans text-sm font-semibold text-navy-deep">
                  {active.customerName} · {active.customerPhone}
                </h3>
                <p className="text-xs text-secondary">
                  Channel: {active.channel} · Status: {active.status}
                  {active.linkedOrderNumber ? ` · Draft: ${active.linkedOrderNumber}` : ""}
                </p>
              </div>
              <div className="my-4 space-y-2.5">
                {active.messages.map((m) => (
                  <div
                    key={m.id}
                    className={cn(
                      "max-w-[85%] rounded-xl px-3.5 py-2 text-xs",
                      m.sender === "agent" ? "ml-auto bg-navy text-white" : "bg-cream text-navy-deep"
                    )}
                  >
                    {m.text}
                  </div>
                ))}
              </div>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (replyText.trim()) replyMutation.mutate();
              }}
              className="flex gap-2 border-t border-line pt-3"
            >
              <Input value={replyText} onChange={(e) => setReplyText(e.target.value)} placeholder="Reply with approved catalog details..." />
              <Button type="submit" variant="primary" size="sm" disabled={replyMutation.isPending}>
                <Send className="h-3.5 w-3.5" />
                Send
              </Button>
            </form>
          </>
        ) : (
          <p className="text-xs text-secondary">Select a conversation.</p>
        )}
      </div>

      <div className="rounded-xl border border-line bg-surface p-4 space-y-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-navy-deep">
          <ShoppingBag className="h-4 w-4 text-navy" />
          <span>Enquiry → Draft Order</span>
        </div>
        <p className="text-xs text-secondary">
          Captures customer intent as <strong>New / Pending Review</strong> for Stage 4 Order Management confirmation.
        </p>
        <Input value={draftAddress} onChange={(e) => setDraftAddress(e.target.value)} placeholder="Delivery address" />
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="w-full"
          disabled={!active || draftMutation.isPending}
          onClick={() => draftMutation.mutate()}
        >
          Create Draft Order
        </Button>
      </div>
    </section>
  );
}

export function CodReconciliationPanel({
  tenantId,
  accessToken,
  onToast,
}: {
  tenantId: string;
  accessToken: string;
  onToast: (msg: string) => void;
}) {
  const queryClient = useQueryClient();
  const canCollectCod = usePermission("cod.collection.record");
  const canBankReconcile = usePermission("finance.reconcile");
  const [bankRefs, setBankRefs] = useState<Record<string, string>>({});
  const [statusFilter, setStatusFilter] = useState<"all" | CodReconciliationDto["codStatus"]>("all");
  const [search, setSearch] = useState("");

  const codQuery = useQuery({
    queryKey: ["admin-cod", tenantId],
    queryFn: () => fetchCodReconciliation(tenantId, accessToken),
  });

  const codMutation = useMutation({
    mutationFn: ({
      rec,
      nextStatus,
    }: {
      rec: CodReconciliationDto;
      nextStatus: CodReconciliationDto["codStatus"];
    }) =>
      reconcileCodOrder(tenantId, accessToken, rec.orderNumber, {
        codStatus: nextStatus,
        courierFee: rec.courierFee,
        netSettled: nextStatus === "bank_reconciled" ? Math.max(0, rec.total - rec.courierFee) : 0,
        bankRef:
          nextStatus === "bank_reconciled"
            ? bankRefs[rec.orderNumber]?.trim() || `STL-${rec.orderNumber}`
            : "",
      }),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ["admin-cod", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["admin-finance", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["admin-executive", tenantId] });
      onToast(
        updated.codStatus === "bank_reconciled"
          ? `Bank reconciled ${updated.orderNumber} (${updated.bankRef})`
          : `Recorded courier COD collection for ${updated.orderNumber}`
      );
    },
    onError: (err) => {
      onToast(err instanceof Error ? err.message : "Could not update COD status");
    },
  });

  const records = codQuery.data?.records ?? [];

  const summary = useMemo(() => {
    let pendingAmount = 0;
    let collectedAmount = 0;
    let reconciledAmount = 0;
    let courierFees = 0;
    let pendingCount = 0;
    let collectedCount = 0;
    let reconciledCount = 0;
    for (const r of records) {
      courierFees += r.courierFee;
      if (r.codStatus === "pending_collection") {
        pendingAmount += r.total;
        pendingCount += 1;
      } else if (r.codStatus === "collected_pending_remittance") {
        collectedAmount += r.total;
        collectedCount += 1;
      } else {
        reconciledAmount += r.netSettled || Math.max(0, r.total - r.courierFee);
        reconciledCount += 1;
      }
    }
    return {
      pendingAmount,
      collectedAmount,
      reconciledAmount,
      courierFees,
      pendingCount,
      collectedCount,
      reconciledCount,
    };
  }, [records]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((r) => {
      if (statusFilter !== "all" && r.codStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        r.orderNumber.toLowerCase().includes(q) ||
        r.customerName.toLowerCase().includes(q) ||
        r.bankRef.toLowerCase().includes(q)
      );
    });
  }, [records, statusFilter, search]);

  const badgeClass = (status: CodReconciliationDto["codStatus"]) => {
    if (status === "bank_reconciled") {
      return "border-emerald-700/25 bg-emerald-50 text-emerald-900";
    }
    if (status === "collected_pending_remittance") {
      return "border-sky-700/25 bg-sky-50 text-sky-900";
    }
    return "border-amber-700/25 bg-amber-50 text-amber-900";
  };

  const badgeLabel = (status: CodReconciliationDto["codStatus"]) => {
    if (status === "bank_reconciled") return "Bank Reconciled";
    if (status === "collected_pending_remittance") return "Collected · Pending Remittance";
    return "Pending Collection";
  };

  return (
    <section className="mt-6 space-y-5" data-testid="admin-cod-panel">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Receipt className="h-4 w-4 text-navy" />
            <h2 className="font-sans text-lg font-semibold text-navy-deep">
              Stage 6 · COD Collection &amp; Bank Settlement Reconciliation
            </h2>
          </div>
          <p className="mt-0.5 font-sans text-xs text-secondary">
            Logistics records courier cash collection; Finance verifies bank remittance and settles net proceeds.
          </p>
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search order, customer, ref..."
            className="h-9 pl-8 text-xs"
          />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="kicker-editorial text-muted">Pending Collection ({summary.pendingCount})</p>
          <p className="tabular mt-1.5 text-xl font-bold text-amber-800">{formatMoney(summary.pendingAmount)}</p>
          <p className="mt-0.5 text-[11px] text-secondary">Awaiting courier cash handover</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="kicker-editorial text-muted">Pending Remittance ({summary.collectedCount})</p>
          <p className="tabular mt-1.5 text-xl font-bold text-sky-800">{formatMoney(summary.collectedAmount)}</p>
          <p className="mt-0.5 text-[11px] text-secondary">Collected by courier · awaiting bank</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="kicker-editorial text-muted">Bank Reconciled ({summary.reconciledCount})</p>
          <p className="tabular mt-1.5 text-xl font-bold text-emerald-700">{formatMoney(summary.reconciledAmount)}</p>
          <p className="mt-0.5 text-[11px] text-secondary">Net settled after courier fees</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="kicker-editorial text-muted">Courier Fees</p>
          <p className="tabular mt-1.5 text-xl font-bold text-navy-deep">{formatMoney(summary.courierFees)}</p>
          <p className="mt-0.5 text-[11px] text-secondary">{records.length} total orders tracked</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            { id: "all", label: `All (${records.length})` },
            { id: "pending_collection", label: `Pending Collection (${summary.pendingCount})` },
            { id: "collected_pending_remittance", label: `Pending Remittance (${summary.collectedCount})` },
            { id: "bank_reconciled", label: `Bank Reconciled (${summary.reconciledCount})` },
          ] as const
        ).map((pill) => (
          <button
            key={pill.id}
            type="button"
            onClick={() => setStatusFilter(pill.id)}
            className={cn(
              "rounded-full border px-3 py-1 font-sans text-xs font-semibold transition-colors",
              statusFilter === pill.id
                ? "border-navy bg-navy text-white"
                : "border-line bg-surface text-navy-deep hover:bg-cream"
            )}
          >
            {pill.label}
          </button>
        ))}
      </div>

      {codQuery.isLoading ? (
        <div className="rounded-xl border border-line bg-surface p-8 text-center text-xs text-secondary">
          Loading COD settlement ledger...
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-line bg-surface p-8 text-center text-xs text-secondary">
          No orders match the selected COD filter.
        </div>
      ) : (
        <Table className="min-w-[820px]">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Order</TableHead>
              <TableHead>Customer</TableHead>
              <TableHead className="text-right">Order Total</TableHead>
              <TableHead className="text-right">Courier Fee</TableHead>
              <TableHead className="text-right">Net Settled</TableHead>
              <TableHead>COD State</TableHead>
              <TableHead>Bank Ref</TableHead>
              <TableHead className="text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.map((r) => {
              const expectedNet = Math.max(0, r.total - r.courierFee);
              return (
                <TableRow key={r.orderNumber}>
                  <TableCell>
                    <div className="font-semibold text-navy-deep">{r.orderNumber}</div>
                    <div className="text-[11px] text-muted">{r.orderStatus}</div>
                  </TableCell>
                  <TableCell>{r.customerName}</TableCell>
                  <TableCell className="tabular text-right font-medium">{formatMoney(r.total)}</TableCell>
                  <TableCell className="tabular text-right text-secondary">{formatMoney(r.courierFee)}</TableCell>
                  <TableCell className="tabular text-right font-semibold text-navy-deep">
                    {r.codStatus === "bank_reconciled" ? formatMoney(r.netSettled || expectedNet) : formatMoney(expectedNet)}
                  </TableCell>
                  <TableCell>
                    <span className={cn("inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold", badgeClass(r.codStatus))}>
                      {badgeLabel(r.codStatus)}
                    </span>
                  </TableCell>
                  <TableCell>
                    {r.codStatus === "bank_reconciled" ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {r.bankRef || "Prepaid"}
                      </span>
                    ) : canBankReconcile ? (
                      <Input
                        value={bankRefs[r.orderNumber] ?? ""}
                        onChange={(e) => setBankRefs((p) => ({ ...p, [r.orderNumber]: e.target.value }))}
                        placeholder={`STL-${r.orderNumber}`}
                        className="h-8 w-36 text-xs"
                      />
                    ) : (
                      <span className="text-xs text-muted">Awaiting Finance</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-2">
                      {r.codStatus === "pending_collection" && canCollectCod && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => codMutation.mutate({ rec: r, nextStatus: "collected_pending_remittance" })}
                          disabled={codMutation.isPending}
                        >
                          <Truck className="h-3.5 w-3.5" />
                          Mark Collected
                        </Button>
                      )}
                      {r.codStatus !== "bank_reconciled" && canBankReconcile && (
                        <Button
                          type="button"
                          size="sm"
                          variant="primary"
                          onClick={() => codMutation.mutate({ rec: r, nextStatus: "bank_reconciled" })}
                          disabled={codMutation.isPending}
                        >
                          Reconcile
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </section>
  );
}

export function FinanceWorkspacePanel({
  tenantId,
  accessToken,
  onToast,
}: {
  tenantId: string;
  accessToken: string;
  onToast: (msg: string) => void;
}) {
  const queryClient = useQueryClient();
  const [category, setCategory] = useState("Courier & Packaging");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");

  const finQuery = useQuery({
    queryKey: ["admin-finance", tenantId],
    queryFn: () => fetchFinanceSummary(tenantId, accessToken),
  });

  const expMutation = useMutation({
    mutationFn: () =>
      createFinanceExpense(tenantId, accessToken, {
        category,
        description: description.trim(),
        amount: Number(amount) || 0,
      }),
    onSuccess: () => {
      setDescription("");
      setAmount("");
      void queryClient.invalidateQueries({ queryKey: ["admin-finance", tenantId] });
      onToast("Operating expense recorded");
    },
    onError: (err) => onToast(err instanceof Error ? err.message : "Could not record expense"),
  });

  const d = finQuery.data;
  const expenses = d?.expenses ?? [];

  return (
    <section className="space-y-5" data-testid="admin-finance-panel">
      <div>
        <h2 className="font-sans text-lg font-semibold text-navy-deep">
          Stage 6 · Finance P&amp;L &amp; Operating Expense Ledger
        </h2>
        <p className="mt-0.5 font-sans text-xs text-secondary">
          Track store revenue, COGS, operating expenses, and bank-reconciled COD cash flow.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="kicker-editorial text-muted">Revenue</p>
          <p className="tabular mt-1.5 text-xl font-bold text-navy-deep">{formatMoney(d?.revenue ?? 0)}</p>
          <p className="mt-0.5 text-[11px] text-secondary">COD Reconciled: {formatMoney(d?.codReconciled ?? 0)}</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="kicker-editorial text-muted">COGS</p>
          <p className="tabular mt-1.5 text-xl font-bold text-navy-deep">{formatMoney(d?.cogs ?? 0)}</p>
          <p className="mt-0.5 text-[11px] text-secondary">Landed product cost</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="kicker-editorial text-muted">Gross Profit</p>
          <p className="tabular mt-1.5 text-xl font-bold text-emerald-700">{formatMoney(d?.grossProfit ?? 0)}</p>
          <p className="mt-0.5 text-[11px] text-secondary">Expenses: {formatMoney(d?.operatingExpenses ?? 0)}</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="kicker-editorial text-muted">Net Profit</p>
          <p className={cn("tabular mt-1.5 text-xl font-bold", (d?.netProfit ?? 0) >= 0 ? "text-emerald-700" : "text-danger")}>
            {formatMoney(d?.netProfit ?? 0)}
          </p>
          <p className="mt-0.5 text-[11px] text-secondary">After operating expenses</p>
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (description.trim() && Number(amount) > 0) expMutation.mutate();
        }}
        className="grid gap-3 rounded-xl border border-line bg-surface p-4 sm:grid-cols-4"
      >
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="h-10 rounded-lg border border-line-strong bg-paper px-3 text-xs font-semibold text-navy-deep"
        >
          <option value="Courier & Packaging">Courier &amp; Packaging</option>
          <option value="Marketing Spend">Marketing Spend</option>
          <option value="Warehouse & Ops">Warehouse &amp; Ops</option>
          <option value="Other Operating">Other Operating</option>
        </select>
        <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Expense description" required className="sm:col-span-2" />
        <div className="flex gap-2">
          <Input type="number" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Amount (৳)" required />
          <Button type="submit" variant="primary" size="sm" disabled={expMutation.isPending}>Record</Button>
        </div>
      </form>

      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead>Category</TableHead>
            <TableHead>Description</TableHead>
            <TableHead>Recorded By</TableHead>
            <TableHead className="text-right">Amount</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {expenses.length === 0 ? (
            <TableRow>
              <TableCell colSpan={4} className="py-6 text-center text-xs text-secondary">
                No operating expenses recorded yet.
              </TableCell>
            </TableRow>
          ) : (
            expenses.map((ex) => (
              <TableRow key={ex.id}>
                <TableCell className="font-semibold text-navy-deep">{ex.category}</TableCell>
                <TableCell>{ex.description}</TableCell>
                <TableCell className="text-xs text-secondary">{ex.recordedBy}</TableCell>
                <TableCell className="tabular text-right font-semibold text-navy-deep">{formatMoney(ex.amount)}</TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </section>
  );
}

export function OwnerExecutivePanel({
  tenantId,
  accessToken,
  onToast,
}: {
  tenantId: string;
  accessToken: string;
  onToast: (msg: string) => void;
}) {
  const queryClient = useQueryClient();
  const [approvalFilter, setApprovalFilter] = useState<"pending" | "all">("pending");
  const execQuery = useQuery({
    queryKey: ["admin-executive", tenantId],
    queryFn: () => fetchExecutiveAnalytics(tenantId, accessToken),
  });
  const approvalsQuery = useQuery({
    queryKey: ["admin-approvals", tenantId],
    queryFn: () => fetchApprovals(tenantId, accessToken),
  });

  const decideMutation = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: "approved" | "rejected" }) =>
      decideApproval(tenantId, accessToken, id, decision),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ["admin-approvals", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["admin-executive", tenantId] });
      onToast(`Approval ${updated.status}`);
    },
    onError: (err) => onToast(err instanceof Error ? err.message : "Approval decision failed"),
  });

  const e = execQuery.data;
  const requests = approvalsQuery.data?.requests ?? [];
  const filteredRequests = approvalFilter === "pending" ? requests.filter((r) => r.status === "pending") : requests;

  return (
    <section className="space-y-6" data-testid="admin-executive-panel">
      <div>
        <h2 className="font-sans text-lg font-semibold text-navy-deep">
          Stage 7 · Owner Executive Intelligence
        </h2>
        <p className="mt-0.5 font-sans text-xs text-secondary">
          Cross-department performance pulse across Commercial, Marketing, Customer Service, Orders, Ops &amp; Finance.
        </p>
      </div>

      {e && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-xl border border-line bg-surface p-4">
            <p className="kicker-editorial text-muted">1. Commercial &amp; Sourcing</p>
            <p className="mt-1.5 text-lg font-bold text-navy-deep">{e.commercial.offerReadyCount} / {e.commercial.totalProducts} offer-ready</p>
            <p className="mt-0.5 text-xs text-secondary">{e.commercial.researchPipeline} products in research pipeline</p>
          </div>
          <div className="rounded-xl border border-line bg-surface p-4">
            <p className="kicker-editorial text-muted">2. Marketing &amp; Demand</p>
            <p className="mt-1.5 text-lg font-bold text-navy-deep">{e.marketing.activeCampaigns} active campaigns</p>
            <p className="mt-0.5 text-xs text-secondary">Committed budget: {formatMoney(e.marketing.totalBudget)}</p>
          </div>
          <div className="rounded-xl border border-line bg-surface p-4">
            <p className="kicker-editorial text-muted">3. Customer Service</p>
            <p className="mt-1.5 text-lg font-bold text-navy-deep">{e.customerService.openConversations} open inbox</p>
            <p className="mt-0.5 text-xs text-secondary">{e.customerService.draftOrdersCreated} draft orders created</p>
          </div>
          <div className="rounded-xl border border-line bg-surface p-4">
            <p className="kicker-editorial text-muted">4. Sales &amp; Orders</p>
            <p className="tabular mt-1.5 text-lg font-bold text-navy-deep">{formatMoney(e.sales.revenue)}</p>
            <p className="mt-0.5 text-xs text-secondary">{e.sales.totalOrders} orders · AOV {formatMoney(e.sales.averageOrderValue)}</p>
          </div>
          <div className="rounded-xl border border-line bg-surface p-4">
            <p className="kicker-editorial text-muted">5. Operations &amp; Stock</p>
            <p className="mt-1.5 text-lg font-bold text-navy-deep">{e.operations.lowStockCount} low stock</p>
            <p className="mt-0.5 text-xs text-secondary">{e.operations.outOfStockCount} out of stock SKUs</p>
          </div>
          <div className="rounded-xl border border-line bg-surface p-4">
            <p className="kicker-editorial text-muted">6. Finance &amp; Governance</p>
            <p className="mt-1.5 text-lg font-bold text-emerald-700">{e.finance.reconciledOrders} bank-reconciled</p>
            <p className="mt-0.5 text-xs text-secondary">{e.finance.pendingApprovals} pending approval requests</p>
          </div>
        </div>
      )}

      <div className="space-y-3 rounded-xl border border-line bg-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-sans text-sm font-semibold text-navy-deep">
            Separation-of-Duties Approval Queue ({filteredRequests.length})
          </h3>
          <div className="flex gap-2">
            {(["pending", "all"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setApprovalFilter(f)}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-semibold",
                  approvalFilter === f ? "border-navy bg-navy text-white" : "border-line bg-paper text-navy-deep"
                )}
              >
                {f === "pending" ? "Pending" : `All (${requests.length})`}
              </button>
            ))}
          </div>
        </div>

        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Target</TableHead>
              <TableHead>Action Type</TableHead>
              <TableHead>Initiator</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Decision</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredRequests.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="py-6 text-center text-xs text-secondary">
                  No approval requests in this queue.
                </TableCell>
              </TableRow>
            ) : (
              filteredRequests.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="font-semibold text-navy-deep">{r.targetLabel}</TableCell>
                  <TableCell className="text-xs">{r.actionType}</TableCell>
                  <TableCell className="text-xs text-secondary">{r.initiatorName}</TableCell>
                  <TableCell>
                    <span className="rounded-full border border-line bg-cream px-2.5 py-0.5 text-xs font-semibold">
                      {r.status}
                    </span>
                  </TableCell>
                  <TableCell className="text-right">
                    {r.status === "pending" && (
                      <div className="flex justify-end gap-2">
                        <Button type="button" size="sm" variant="primary" onClick={() => decideMutation.mutate({ id: r.id, decision: "approved" })}>Approve</Button>
                        <Button type="button" size="sm" variant="outline" onClick={() => decideMutation.mutate({ id: r.id, decision: "rejected" })}>Reject</Button>
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}

export function WarehouseFulfilmentPanel({
  tenantId,
  accessToken,
  products,
  onToast,
}: {
  tenantId: string;
  accessToken: string;
  products: Product[];
  onToast: (msg: string) => void;
}) {
  const queryClient = useQueryClient();
  const [subView, setSubView] = useState<"queue" | "ledger" | "returns">("queue");
  const [retProductId, setRetProductId] = useState<string>(products[0] ? String(products[0].id) : "1");
  const [retQty, setRetQty] = useState("1");
  const [retGrade, setRetGrade] = useState<"sellable" | "damaged" | "quarantine" | "write_off">("sellable");

  const ordersQuery = useQuery({
    queryKey: ["admin-orders", tenantId, "warehouse-queue"],
    queryFn: () => fetchAdminOrders(tenantId, accessToken),
  });

  const movementsQuery = useQuery({
    queryKey: ["admin-inventory-movements", tenantId],
    queryFn: () => fetchInventoryMovements(tenantId, accessToken),
    enabled: subView === "ledger",
  });

  const reserveMut = useMutation({
    mutationFn: (vars: { orderNumber: string; productId: number; quantity: number }) =>
      reserveInventoryStock(tenantId, accessToken, vars),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: productQueryKey(tenantId) });
      void queryClient.invalidateQueries({ queryKey: ["admin-inventory-movements", tenantId] });
      onToast(`Reserved stock for ${res.orderNumber} (${res.availableQty} left)`);
    },
    onError: (err) => onToast(err instanceof Error ? err.message : "Could not reserve stock"),
  });

  const stageMut = useMutation({
    mutationFn: ({
      orderNumber,
      stage,
    }: {
      orderNumber: string;
      stage: "picked" | "quality_checked" | "packed" | "handed_over";
    }) => advanceWarehouseFulfilment(tenantId, accessToken, orderNumber, stage),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["admin-orders", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["wc-tasks", tenantId] });
      onToast(`Order ${res.orderNumber} → ${res.stage.replace(/_/g, " ")}`);
    },
    onError: (err) => onToast(err instanceof Error ? err.message : "Could not advance warehouse stage"),
  });

  const returnMut = useMutation({
    mutationFn: () =>
      inspectInventoryReturn(tenantId, accessToken, {
        productId: Number(retProductId),
        quantity: Math.max(1, Number(retQty) || 1),
        grade: retGrade,
      }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: productQueryKey(tenantId) });
      void queryClient.invalidateQueries({ queryKey: ["admin-inventory-movements", tenantId] });
      onToast(`Return inspected (${res.grade}) · Available: ${res.availableQty}`);
    },
    onError: (err) => onToast(err instanceof Error ? err.message : "Return inspection failed"),
  });

  const queueOrders = (ordersQuery.data?.orders ?? []).filter(
    (o) => o.status !== "New / Pending Review" && o.status !== "On Hold (Order Mgmt)"
  );

  return (
    <div className="rounded-xl border border-line bg-surface p-4 space-y-4" data-testid="warehouse-fulfilment-panel">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Truck className="h-4 w-4 text-navy" />
          <div>
            <h3 className="font-sans text-sm font-semibold text-navy-deep">
              Stage 5 · Warehouse Fulfilment, Stock Ledger &amp; Return Inspection
            </h3>
            <p className="text-xs text-secondary">
              Reserve stock for verified orders, progress Pick → QC → Pack → Courier Handover, and inspect returns.
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          {(
            [
              { id: "queue", label: `Fulfilment Queue (${queueOrders.length})` },
              { id: "ledger", label: "Stock Ledger" },
              { id: "returns", label: "Return Inspection" },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubView(t.id)}
              className={cn(
                "rounded-full border px-3 py-1 text-xs font-semibold",
                subView === t.id ? "border-navy bg-navy text-white" : "border-line bg-paper text-navy-deep"
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {subView === "queue" && (
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Order</TableHead>
              <TableHead>Items</TableHead>
              <TableHead>Current Status</TableHead>
              <TableHead className="text-right">Warehouse Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {queueOrders.length === 0 ? (
              <TableRow>
                <TableCell colSpan={4} className="py-6 text-center text-xs text-secondary">
                  No verified orders waiting in warehouse queue.
                </TableCell>
              </TableRow>
            ) : (
              queueOrders.map((o) => {
                const firstItem = o.items[0];
                return (
                  <TableRow key={o.orderNumber}>
                    <TableCell className="font-semibold text-navy-deep">{o.orderNumber}</TableCell>
                    <TableCell className="text-xs text-secondary">
                      {o.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")}
                    </TableCell>
                    <TableCell>
                      <span className="rounded-full border border-line bg-cream px-2.5 py-0.5 text-xs font-semibold">
                        {o.status}
                      </span>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {firstItem && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              reserveMut.mutate({
                                orderNumber: o.orderNumber,
                                productId: firstItem.productId,
                                quantity: firstItem.quantity,
                              })
                            }
                          >
                            Reserve
                          </Button>
                        )}
                        <Button type="button" size="sm" variant="outline" onClick={() => stageMut.mutate({ orderNumber: o.orderNumber, stage: "picked" })}>
                          Pick
                        </Button>
                        <Button type="button" size="sm" variant="outline" onClick={() => stageMut.mutate({ orderNumber: o.orderNumber, stage: "quality_checked" })}>
                          QC
                        </Button>
                        <Button type="button" size="sm" variant="outline" onClick={() => stageMut.mutate({ orderNumber: o.orderNumber, stage: "packed" })}>
                          Pack
                        </Button>
                        <Button type="button" size="sm" variant="primary" onClick={() => stageMut.mutate({ orderNumber: o.orderNumber, stage: "handed_over" })}>
                          Handover
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      )}

      {subView === "ledger" && (
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Product</TableHead>
              <TableHead>Type</TableHead>
              <TableHead className="text-right">Delta</TableHead>
              <TableHead className="text-right">Balance</TableHead>
              <TableHead>Reason / Actor</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(movementsQuery.data?.movements ?? []).length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="py-6 text-center text-xs text-secondary">
                  No stock movements recorded in this session yet.
                </TableCell>
              </TableRow>
            ) : (
              (movementsQuery.data?.movements ?? []).slice(0, 20).map((m) => (
                <TableRow key={m.id}>
                  <TableCell className="font-semibold text-navy-deep">{m.productName}</TableCell>
                  <TableCell className="text-xs uppercase">{m.movementType}</TableCell>
                  <TableCell className={cn("tabular text-right font-semibold", m.deltaQty >= 0 ? "text-emerald-700" : "text-danger")}>
                    {m.deltaQty > 0 ? `+${m.deltaQty}` : m.deltaQty}
                  </TableCell>
                  <TableCell className="tabular text-right">{m.balanceAfter}</TableCell>
                  <TableCell className="text-xs text-secondary">{m.reason} · {m.actorName}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      )}

      {subView === "returns" && (
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            returnMut.mutate();
          }}
          className="grid gap-3 rounded-lg border border-line bg-paper p-3 sm:grid-cols-4"
        >
          <select
            value={retProductId}
            onChange={(e) => setRetProductId(e.target.value)}
            className="h-10 rounded-lg border border-line-strong bg-surface px-3 text-xs font-semibold text-navy-deep sm:col-span-2"
          >
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            value={retGrade}
            onChange={(e) => setRetGrade(e.target.value as "sellable" | "damaged" | "quarantine" | "write_off")}
            className="h-10 rounded-lg border border-line-strong bg-surface px-3 text-xs font-semibold text-navy-deep"
          >
            <option value="sellable">Sellable (Restock)</option>
            <option value="damaged">Damaged</option>
            <option value="quarantine">Quarantine</option>
            <option value="write_off">Write Off</option>
          </select>
          <div className="flex gap-2">
            <Input type="number" min={1} value={retQty} onChange={(e) => setRetQty(e.target.value)} />
            <Button type="submit" variant="primary" size="sm" disabled={returnMut.isPending}>
              Inspect
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
