import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { GitBranch, Image as ImageIcon, Layers, ShieldAlert, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { productQueryKey, type Product } from "@/lib/api/catalogMeta";
import { cn, formatMoney } from "@/lib/utils";

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, "") ?? "";

function authHeaders(tenantId: string, accessToken: string): Record<string, string> {
  return {
    Authorization: `Bearer ${accessToken}`,
    "X-Tenant-Id": tenantId,
  };
}

interface MediaItem {
  id: string;
  mediaRole: string;
  url: string;
  altText: string;
  dimensions: string;
  fileSizeBytes: number;
  versionNumber: number;
  approvalStatus: string;
  isPublished: boolean;
  uploadedBy: string;
}

interface VersionItem {
  id: string;
  versionNumber: number;
  changeReason: string;
  approvalStatus: string;
  proposedSnapshot: { price?: number; name?: string };
  previousSnapshot: { price?: number; name?: string };
}

interface ChangeRequestItem {
  id: string;
  category: string;
  requestingEmployee: string;
  requestingDepartment: string;
  businessReason: string;
  status: string;
}

export function ProductMasterStudioPanel({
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
  const [open, setOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<number>(products[0]?.id ?? 1);
  const [subTab, setSubTab] = useState<"media" | "versions" | "cr">("media");

  const [mediaUrl, setMediaUrl] = useState("");
  const [mediaRole, setMediaRole] = useState("primary");
  const [mediaAlt, setMediaAlt] = useState("");
  const [fileBase64, setFileBase64] = useState("");
  const [fileMime, setFileMime] = useState("");
  const [fileName, setFileName] = useState("");
  const [fileSize, setFileSize] = useState(0);

  const [proposedPrice, setProposedPrice] = useState("");
  const [versionReason, setVersionReason] = useState("");
  const [nextLifecycle, setNextLifecycle] = useState("published");

  const [crCategory, setCrCategory] = useState("image_replacement");
  const [crReason, setCrReason] = useState("");

  const activeProduct = products.find((p) => p.id === selectedId) ?? products[0];
  const pid = activeProduct?.id ?? 1;

  const handleImageSelect = (file: File | undefined) => {
    if (!file) return;
    setFileName(file.name);
    setFileMime(file.type);
    setFileSize(file.size);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setFileBase64(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const mediaQuery = useQuery({
    queryKey: ["prod-media", tenantId, pid],
    enabled: open && Boolean(pid),
    queryFn: async () => {
      const res = await fetch(`${API_BASE_URL}/api/v1/admin/products/${pid}/media`, {
        credentials: "include",
        headers: authHeaders(tenantId, accessToken),
      });
      if (!res.ok) throw new Error("Failed to load media");
      return (await res.json()) as { media: MediaItem[] };
    },
  });

  const versionsQuery = useQuery({
    queryKey: ["prod-versions", tenantId, pid],
    enabled: open && subTab === "versions" && Boolean(pid),
    queryFn: async () => {
      const res = await fetch(`${API_BASE_URL}/api/v1/admin/products/${pid}/versions`, {
        credentials: "include",
        headers: authHeaders(tenantId, accessToken),
      });
      if (!res.ok) throw new Error("Failed to load versions");
      return (await res.json()) as { lifecycleState: string; activeVersion: number; versions: VersionItem[] };
    },
  });

  const crQuery = useQuery({
    queryKey: ["prod-cr", tenantId, pid],
    enabled: open && subTab === "cr" && Boolean(pid),
    queryFn: async () => {
      const res = await fetch(`${API_BASE_URL}/api/v1/admin/products/${pid}/change-requests`, {
        credentials: "include",
        headers: authHeaders(tenantId, accessToken),
      });
      if (!res.ok) throw new Error("Failed to load change requests");
      return (await res.json()) as { requests: ChangeRequestItem[] };
    },
  });

  const uploadMediaMut = useMutation({
    mutationFn: async () => {
      const res = await fetch(`${API_BASE_URL}/api/v1/admin/products/${pid}/media`, {
        method: "POST",
        credentials: "include",
        headers: { ...authHeaders(tenantId, accessToken), "Content-Type": "application/json" },
        body: JSON.stringify({
          url: mediaUrl.trim() || undefined,
          fileDataBase64: fileBase64 || undefined,
          mimeType: fileMime || undefined,
          fileSizeBytes: fileSize || undefined,
          mediaRole,
          altText: mediaAlt.trim() || activeProduct?.name,
        }),
      });
      if (!res.ok) {
        const d = (await res.json().catch(() => ({}))) as { detail?: string };
        throw new Error(d.detail || "Could not upload media");
      }
    },
    onSuccess: () => {
      setMediaUrl("");
      setMediaAlt("");
      setFileBase64("");
      setFileName("");
      setFileSize(0);
      void queryClient.invalidateQueries({ queryKey: ["prod-media", tenantId, pid] });
      onToast("New media version uploaded (existing published image preserved)");
    },
    onError: (err) => onToast(err instanceof Error ? err.message : "Upload failed"),
  });

  const mediaActionMut = useMutation({
    mutationFn: async ({ mediaId, action }: { mediaId: string; action: "approve" | "publish" }) => {
      const res = await fetch(`${API_BASE_URL}/api/v1/admin/products/${pid}/media/${mediaId}/${action}`, {
        method: "POST",
        credentials: "include",
        headers: authHeaders(tenantId, accessToken),
      });
      if (!res.ok) {
        const d = (await res.json().catch(() => ({}))) as { detail?: string };
        throw new Error(d.detail || `Could not ${action} media`);
      }
    },
    onSuccess: (_d, vars) => {
      void queryClient.invalidateQueries({ queryKey: ["prod-media", tenantId, pid] });
      void queryClient.invalidateQueries({ queryKey: productQueryKey(tenantId) });
      onToast(`Media ${vars.action}d`);
    },
    onError: (err) => onToast(err instanceof Error ? err.message : "Media action failed"),
  });

  const proposeVerMut = useMutation({
    mutationFn: async () => {
      const res = await fetch(`${API_BASE_URL}/api/v1/admin/products/${pid}/versions`, {
        method: "POST",
        credentials: "include",
        headers: { ...authHeaders(tenantId, accessToken), "Content-Type": "application/json" },
        body: JSON.stringify({
          price: Number(proposedPrice) || undefined,
          changeReason: versionReason.trim(),
        }),
      });
      if (!res.ok) throw new Error("Could not propose version");
    },
    onSuccess: () => {
      setProposedPrice("");
      setVersionReason("");
      void queryClient.invalidateQueries({ queryKey: ["prod-versions", tenantId, pid] });
      onToast("Product version proposed for approval");
    },
    onError: (err) => onToast(err instanceof Error ? err.message : "Proposal failed"),
  });

  const approveVerMut = useMutation({
    mutationFn: async (versionId: string) => {
      const res = await fetch(`${API_BASE_URL}/api/v1/admin/products/${pid}/versions/${versionId}/approve`, {
        method: "POST",
        credentials: "include",
        headers: authHeaders(tenantId, accessToken),
      });
      if (!res.ok) {
        const d = (await res.json().catch(() => ({}))) as { detail?: string };
        throw new Error(d.detail || "Could not approve version");
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["prod-versions", tenantId, pid] });
      void queryClient.invalidateQueries({ queryKey: productQueryKey(tenantId) });
      onToast("Version approved & published (confirmed orders price-locked)");
    },
    onError: (err) => onToast(err instanceof Error ? err.message : "Approval failed"),
  });

  const lifecycleMut = useMutation({
    mutationFn: async () => {
      const res = await fetch(`${API_BASE_URL}/api/v1/admin/products/${pid}/lifecycle`, {
        method: "POST",
        credentials: "include",
        headers: { ...authHeaders(tenantId, accessToken), "Content-Type": "application/json" },
        body: JSON.stringify({ state: nextLifecycle }),
      });
      if (!res.ok) {
        const d = (await res.json().catch(() => ({}))) as { detail?: string };
        throw new Error(d.detail || "Lifecycle transition failed");
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["prod-versions", tenantId, pid] });
      void queryClient.invalidateQueries({ queryKey: productQueryKey(tenantId) });
      onToast(`Lifecycle updated to ${nextLifecycle}`);
    },
    onError: (err) => onToast(err instanceof Error ? err.message : "Lifecycle error"),
  });

  const submitCrMut = useMutation({
    mutationFn: async () => {
      const res = await fetch(`${API_BASE_URL}/api/v1/admin/products/${pid}/change-requests`, {
        method: "POST",
        credentials: "include",
        headers: { ...authHeaders(tenantId, accessToken), "Content-Type": "application/json" },
        body: JSON.stringify({ category: crCategory, businessReason: crReason.trim() }),
      });
      if (!res.ok) throw new Error("Could not submit change request");
    },
    onSuccess: () => {
      setCrReason("");
      void queryClient.invalidateQueries({ queryKey: ["prod-cr", tenantId, pid] });
      onToast("Product Change Request submitted");
    },
    onError: (err) => onToast(err instanceof Error ? err.message : "Change request failed"),
  });

  const transitionCrMut = useMutation({
    mutationFn: async ({ requestId, status }: { requestId: string; status: string }) => {
      const res = await fetch(`${API_BASE_URL}/api/v1/admin/products/${pid}/change-requests/${requestId}`, {
        method: "PATCH",
        credentials: "include",
        headers: { ...authHeaders(tenantId, accessToken), "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error("Could not update change request");
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["prod-cr", tenantId, pid] });
      onToast("Change request updated");
    },
  });

  return (
    <div className="rounded-xl border border-line bg-surface p-4" data-testid="product-master-studio">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Layers className="h-4 w-4 text-navy" />
          <div>
            <h3 className="font-sans text-sm font-semibold text-navy-deep">
              Product Media Studio, Version Control &amp; Change Requests
            </h3>
            <p className="text-xs text-secondary">
              Direct image file upload, multi-version approval, lifecycle state control, and cross-dept change requests.
            </p>
          </div>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => setOpen((v) => !v)}>
          {open ? "Hide Studio" : "Open Media & Version Studio"}
        </Button>
      </div>

      {open && activeProduct && (
        <div className="mt-4 space-y-4 border-t border-line pt-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <select
              value={pid}
              onChange={(e) => setSelectedId(Number(e.target.value))}
              className="h-9 rounded-lg border border-line-strong bg-paper px-3 text-xs font-semibold text-navy-deep"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  #{p.id} · {p.name} ({formatMoney(p.price)})
                </option>
              ))}
            </select>

            <div className="flex gap-2">
              {(
                [
                  { id: "media", label: "Media Studio", icon: ImageIcon },
                  { id: "versions", label: "Versions & Lifecycle", icon: GitBranch },
                  { id: "cr", label: "Change Requests", icon: ShieldAlert },
                ] as const
              ).map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSubTab(t.id)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold",
                      subTab === t.id ? "border-navy bg-navy text-white" : "border-line bg-paper text-navy-deep"
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>

          {subTab === "media" && (
            <div className="space-y-3">
              <form
                onSubmit={(e: FormEvent) => {
                  e.preventDefault();
                  if (fileBase64 || mediaUrl.trim()) uploadMediaMut.mutate();
                }}
                className="grid gap-3 rounded-lg border border-line bg-paper p-3 sm:grid-cols-4"
              >
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] font-semibold text-ink">
                    Direct Image File Upload {fileName ? `(${fileName})` : "(PNG, JPG, WEBP ≤ 5MB)"}
                  </label>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={(e) => handleImageSelect(e.target.files?.[0])}
                    className="block w-full rounded-lg border border-line-strong bg-surface px-2.5 py-1.5 text-xs text-navy-deep file:mr-2.5 file:rounded-md file:border-0 file:bg-navy file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-ink">Or Image/Video URL</label>
                  <Input value={mediaUrl} onChange={(e) => setMediaUrl(e.target.value)} placeholder="https://... or /assets/..." />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-ink">Media Role</label>
                  <div className="flex gap-2">
                    <select
                      value={mediaRole}
                      onChange={(e) => setMediaRole(e.target.value)}
                      className="h-10 flex-1 rounded-lg border border-line-strong bg-surface px-2 text-xs font-semibold text-navy-deep"
                    >
                      <option value="primary">Primary</option>
                      <option value="gallery">Gallery</option>
                      <option value="packaging">Packaging</option>
                      <option value="detail">Detail</option>
                      <option value="lifestyle">Lifestyle</option>
                      <option value="video">Video</option>
                    </select>
                    <Button type="submit" variant="primary" size="sm" disabled={uploadMediaMut.isPending}>
                      <Upload className="h-3.5 w-3.5" />
                      Upload
                    </Button>
                  </div>
                </div>
              </form>

              <div className="grid gap-2.5 sm:grid-cols-2">
                {(mediaQuery.data?.media ?? []).map((m) => (
                  <div key={m.id} className="flex items-center justify-between gap-3 rounded-lg border border-line bg-paper p-3 text-xs">
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={m.url}
                        alt={m.altText}
                        className="h-11 w-11 shrink-0 rounded-md border border-line bg-cream object-cover"
                      />
                      <div className="min-w-0">
                        <div className="font-semibold text-navy-deep">
                          v{m.versionNumber} · {m.mediaRole} ({m.approvalStatus})
                        </div>
                        <div className="truncate text-secondary max-w-[200px]">{m.url}</div>
                      </div>
                    </div>
                    <div className="flex shrink-0 gap-1.5">
                      {m.approvalStatus === "uploaded" && (
                        <Button type="button" size="sm" variant="outline" onClick={() => mediaActionMut.mutate({ mediaId: m.id, action: "approve" })}>
                          Approve
                        </Button>
                      )}
                      {m.approvalStatus === "approved" && (
                        <Button type="button" size="sm" variant="primary" onClick={() => mediaActionMut.mutate({ mediaId: m.id, action: "publish" })}>
                          Publish
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {subTab === "versions" && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-paper p-3 text-xs">
                <div>
                  <span className="font-semibold text-navy-deep">Lifecycle:</span>{" "}
                  <span className="rounded-full border border-line bg-cream px-2 py-0.5 font-semibold">
                    {versionsQuery.data?.lifecycleState ?? "published"}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={nextLifecycle}
                    onChange={(e) => setNextLifecycle(e.target.value)}
                    className="h-8 rounded-lg border border-line-strong bg-surface px-2 text-xs font-semibold text-navy-deep"
                  >
                    <option value="commercial_review">Commercial Review</option>
                    <option value="approved">Approved</option>
                    <option value="published">Published</option>
                    <option value="paused">Paused</option>
                    <option value="discontinued">Discontinued</option>
                  </select>
                  <Button type="button" size="sm" variant="outline" onClick={() => lifecycleMut.mutate()}>
                    Update State
                  </Button>
                </div>
              </div>

              <form
                onSubmit={(e: FormEvent) => {
                  e.preventDefault();
                  if (versionReason.trim().length >= 3) proposeVerMut.mutate();
                }}
                className="grid gap-2 sm:grid-cols-4"
              >
                <Input type="number" min={1} value={proposedPrice} onChange={(e) => setProposedPrice(e.target.value)} placeholder="Proposed price (৳)" />
                <Input value={versionReason} onChange={(e) => setVersionReason(e.target.value)} placeholder="Change reason..." required className="sm:col-span-2" />
                <Button type="submit" variant="primary" size="sm">Propose Version</Button>
              </form>

              <div className="space-y-2">
                {(versionsQuery.data?.versions ?? []).map((v) => (
                  <div key={v.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-paper p-3 text-xs">
                    <div>
                      <span className="font-semibold text-navy-deep">v{v.versionNumber}</span> · {v.approvalStatus} — {v.changeReason}
                      {v.proposedSnapshot.price ? ` (Proposed ৳${v.proposedSnapshot.price})` : ""}
                    </div>
                    {v.approvalStatus === "pending_approval" && (
                      <Button type="button" size="sm" variant="primary" onClick={() => approveVerMut.mutate(v.id)}>
                        Approve &amp; Publish
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {subTab === "cr" && (
            <div className="space-y-3">
              <form
                onSubmit={(e: FormEvent) => {
                  e.preventDefault();
                  if (crReason.trim().length >= 4) submitCrMut.mutate();
                }}
                className="grid gap-2 sm:grid-cols-4"
              >
                <select
                  value={crCategory}
                  onChange={(e) => setCrCategory(e.target.value)}
                  className="h-10 rounded-lg border border-line-strong bg-paper px-3 text-xs font-semibold text-navy-deep"
                >
                  <option value="image_replacement">Image Replacement</option>
                  <option value="price_change">Price Change</option>
                  <option value="description_change">Description Change</option>
                  <option value="supplier_change">Supplier Change</option>
                  <option value="discontinuation">Discontinuation</option>
                </select>
                <Input value={crReason} onChange={(e) => setCrReason(e.target.value)} placeholder="Business reason..." required className="sm:col-span-2" />
                <Button type="submit" variant="primary" size="sm">Submit Request</Button>
              </form>
              <div className="space-y-2">
                {(crQuery.data?.requests ?? []).map((r) => (
                  <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-paper p-3 text-xs">
                    <div>
                      <span className="font-semibold text-navy-deep">{r.category.replace(/_/g, " ")}</span> · {r.status} by {r.requestingEmployee} ({r.requestingDepartment}) — {r.businessReason}
                    </div>
                    {r.status !== "Closed" && (
                      <div className="flex gap-1.5">
                        {r.status === "Submitted" && (
                          <Button type="button" size="sm" variant="outline" onClick={() => transitionCrMut.mutate({ requestId: r.id, status: "In Review" })}>
                            Review
                          </Button>
                        )}
                        {r.status === "In Review" && (
                          <Button type="button" size="sm" variant="primary" onClick={() => transitionCrMut.mutate({ requestId: r.id, status: "Approved" })}>
                            Approve
                          </Button>
                        )}
                        {r.status === "Approved" && (
                          <Button type="button" size="sm" variant="primary" onClick={() => transitionCrMut.mutate({ requestId: r.id, status: "Implemented" })}>
                            Mark Implemented
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
