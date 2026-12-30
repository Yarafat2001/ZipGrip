import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Express, Request, Response } from "express";
import {
  CHANGE_REQUEST_CATEGORIES,
  CHANGE_REQUEST_STATUSES,
  MEDIA_ROLES,
  MEDIA_STATUSES,
  PRODUCT_LIFECYCLE_STATES,
  productMasterEngine,
  type ProductChangeCategory,
  type ProductChangeStatus,
  type ProductLifecycleState,
  type ProductMasterView,
  type ProductMediaRole,
  type ProductMediaStatus,
} from "./productMasterService.ts";

export interface ProductMasterRouteDeps {
  authLimiter: (req: Request, res: Response, next: () => void) => void;
  requireBearerUser: (req: Request & { tenantId?: string }, res: Response) => { id: string; fullName: string; role: string } | null;
  requirePermission: (perm: string, req: Request & { tenantId?: string }, res: Response) => { id: string; fullName: string; role: string } | null;
  sendProblem: (res: Response, status: number, title: string, detail: string) => void;
  sendValidationProblem: (res: Response, errors: Record<string, string[]>) => void;
  stripControlChars: (val: string) => string;
  getProductById: (tenantId: string, productId: number) => ProductMasterView | undefined;
  bumpCatalogRevision: () => void;
  onProductPriceChanged: (tenantId: string, productId: number, newPrice: number) => void;
  onProductDiscontinued: (tenantId: string, productId: number) => void;
  getProductOrderStats: (
    tenantId: string,
    productId: number
  ) => { activeCampaignCount: number; draftOrderCount: number; confirmedOrderCount: number };
  recordAudit: (entry: {
    tenantId: string;
    actor: { id: string; fullName: string; role: string };
    action: string;
    targetType: "product";
    targetId: string;
    targetLabel: string;
    reason: string;
    metadata?: Record<string, unknown>;
  }) => void;
}

const UPLOAD_DIR = path.resolve(process.cwd(), "public", "uploads", "products");

export function saveValidatedProductImage(
  fileDataBase64: string,
  mimeType: string
): { ok: true; url: string; fileSizeBytes: number } | { ok: false; message: string } {
  const cleaned = fileDataBase64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, "").trim();
  const buf = Buffer.from(cleaned, "base64");
  if (buf.length < 8 || buf.length > 5 * 1024 * 1024) {
    return { ok: false, message: "Image file must be between 8 bytes and 5 MB." };
  }
  const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  const isJpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isGif = buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38;
  const isWebp = buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP";

  let ext = "";
  if (isPng && (!mimeType || mimeType.includes("png"))) ext = "png";
  else if (isJpg && (!mimeType || mimeType.includes("jpeg") || mimeType.includes("jpg"))) ext = "jpg";
  else if (isWebp && (!mimeType || mimeType.includes("webp"))) ext = "webp";
  else if (isGif && (!mimeType || mimeType.includes("gif"))) ext = "gif";

  if (!ext) {
    return { ok: false, message: "Invalid image file signature. Only valid PNG, JPG, WEBP, or GIF files are accepted." };
  }

  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const fileName = `prod-${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, fileName), buf);
  return { ok: true, url: `/uploads/products/${fileName}`, fileSizeBytes: buf.length };
}

export function registerProductMasterRoutes(app: Express, deps: ProductMasterRouteDeps): void {
  const resolveProduct = (req: Request & { tenantId?: string }, res: Response): ProductMasterView | null => {
    const prodId = Number(req.params.id);
    if (!Number.isFinite(prodId)) {
      deps.sendValidationProblem(res, { ProductId: ["Valid numeric product ID is required."] });
      return null;
    }
    const prod = deps.getProductById(req.tenantId!, prodId);
    if (!prod) {
      deps.sendProblem(res, 404, "Product not found", "No product matches that ID.");
      return null;
    }
    return prod;
  };

  // Lifecycle transition
  app.post("/api/v1/admin/products/:id/lifecycle", deps.authLimiter, (req: Request & { tenantId?: string }, res: Response) => {
    const user = deps.requirePermission("products.update", req, res);
    if (!user) return;
    const prod = resolveProduct(req, res);
    if (!prod) return;
    const nextState = String(req.body?.state ?? "") as ProductLifecycleState;
    if (!PRODUCT_LIFECYCLE_STATES.includes(nextState)) {
      deps.sendValidationProblem(res, { State: ["Invalid product lifecycle state."] });
      return;
    }
    const mediaList = productMasterEngine.listMedia(req.tenantId!, prod);
    const hasPrimaryMedia = mediaList.some((m) => m.mediaRole === "primary" && m.isPublished);
    const result = productMasterEngine.transitionLifecycle({
      tenantId: req.tenantId!,
      product: prod,
      nextState,
      actor: user,
      reason: typeof req.body?.reason === "string" ? deps.stripControlChars(req.body.reason) : "",
      hasPrimaryMedia,
    });
    if (!result.ok) {
      deps.sendProblem(res, result.code, "Lifecycle Transition Blocked", result.message);
      return;
    }
    if (nextState === "discontinued") {
      deps.onProductDiscontinued(req.tenantId!, prod.id);
    }
    deps.bumpCatalogRevision();
    deps.recordAudit({
      tenantId: req.tenantId!,
      actor: user,
      action: `product.lifecycle.${nextState}`,
      targetType: "product",
      targetId: String(prod.id),
      targetLabel: prod.name,
      reason: `Lifecycle moved to ${nextState}`,
    });
    res.json({ productId: prod.id, lifecycleState: result.state });
  });

  // Media Studio: GET / POST / PATCH / approve / publish
  app.get("/api/v1/admin/products/:id/media", deps.authLimiter, (req: Request & { tenantId?: string }, res: Response) => {
    const user = deps.requireBearerUser(req, res);
    if (!user) return;
    if (user.role === "customer") {
      deps.sendProblem(res, 403, "Forbidden", "Operational staff access required.");
      return;
    }
    const prod = resolveProduct(req, res);
    if (!prod) return;
    res.json({ media: productMasterEngine.listMedia(req.tenantId!, prod) });
  });

  app.post("/api/v1/admin/products/:id/media", deps.authLimiter, (req: Request & { tenantId?: string }, res: Response) => {
    const user = deps.requirePermission("products.update", req, res);
    if (!user) return;
    const prod = resolveProduct(req, res);
    if (!prod) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const mediaRole = (MEDIA_ROLES.includes(String(body.mediaRole) as ProductMediaRole)
      ? String(body.mediaRole)
      : "gallery") as ProductMediaRole;

    let url = typeof body.url === "string" ? deps.stripControlChars(body.url) : "";
    let fileSizeBytes = Number(body.fileSizeBytes) || 180000;

    if (typeof body.fileDataBase64 === "string" && body.fileDataBase64.trim().length > 0) {
      const saved = saveValidatedProductImage(
        body.fileDataBase64,
        typeof body.mimeType === "string" ? body.mimeType : ""
      );
      if (!saved.ok) {
        deps.sendValidationProblem(res, { File: [saved.message] });
        return;
      }
      url = saved.url;
      fileSizeBytes = saved.fileSizeBytes;
    }

    if (url.length < 4) {
      deps.sendValidationProblem(res, { Url: ["Upload an image file or provide a valid media URL."] });
      return;
    }
    const created = productMasterEngine.uploadMedia({
      tenantId: req.tenantId!,
      product: prod,
      mediaRole,
      url,
      altText: typeof body.altText === "string" ? deps.stripControlChars(body.altText) : prod.name,
      source: typeof body.source === "string" ? deps.stripControlChars(body.source) : "commercial_studio_upload",
      usageRightsRef: typeof body.usageRightsRef === "string" ? deps.stripControlChars(body.usageRightsRef) : "ZIPGRIP-COMMERCIAL",
      dimensions: typeof body.dimensions === "string" ? deps.stripControlChars(body.dimensions) : "1200x1200",
      fileSizeBytes,
      actor: user,
    });
    deps.recordAudit({
      tenantId: req.tenantId!,
      actor: user,
      action: "product.media.uploaded",
      targetType: "product",
      targetId: String(prod.id),
      targetLabel: prod.name,
      reason: `Uploaded ${mediaRole} media v${created.versionNumber}`,
      metadata: { mediaId: created.id },
    });
    res.status(201).json(created);
  });

  app.patch("/api/v1/admin/products/:id/media/:mediaId", deps.authLimiter, (req: Request & { tenantId?: string }, res: Response) => {
    const user = deps.requirePermission("products.update", req, res);
    if (!user) return;
    const prod = resolveProduct(req, res);
    if (!prod) return;
    const nextStatus = String(req.body?.approvalStatus ?? "technical_validation") as ProductMediaStatus;
    if (!MEDIA_STATUSES.includes(nextStatus) || nextStatus === "published") {
      deps.sendValidationProblem(res, { ApprovalStatus: ["Use /approve or /publish for final media publication."] });
      return;
    }
    const result = productMasterEngine.updateMediaLifecycle({
      tenantId: req.tenantId!,
      product: prod,
      mediaId: String(req.params.mediaId ?? ""),
      nextStatus,
      actor: user,
    });
    if (!result.ok) {
      deps.sendProblem(res, result.code, "Media Update Error", result.message);
      return;
    }
    res.json(result.media);
  });

  app.post("/api/v1/admin/products/:id/media/:mediaId/approve", deps.authLimiter, (req: Request & { tenantId?: string }, res: Response) => {
    const user = deps.requirePermission("pricing.approve", req, res);
    if (!user) return;
    const prod = resolveProduct(req, res);
    if (!prod) return;
    const result = productMasterEngine.updateMediaLifecycle({
      tenantId: req.tenantId!,
      product: prod,
      mediaId: String(req.params.mediaId ?? ""),
      nextStatus: "approved",
      actor: user,
    });
    if (!result.ok) {
      deps.sendProblem(res, result.code, "Media Approval Error", result.message);
      return;
    }
    deps.recordAudit({
      tenantId: req.tenantId!,
      actor: user,
      action: "product.media.approved",
      targetType: "product",
      targetId: String(prod.id),
      targetLabel: prod.name,
      reason: `Approved media v${result.media.versionNumber}`,
      metadata: { mediaId: result.media.id },
    });
    res.json(result.media);
  });

  app.post("/api/v1/admin/products/:id/media/:mediaId/publish", deps.authLimiter, (req: Request & { tenantId?: string }, res: Response) => {
    const user = deps.requirePermission("pricing.approve", req, res);
    if (!user) return;
    const prod = resolveProduct(req, res);
    if (!prod) return;
    const result = productMasterEngine.updateMediaLifecycle({
      tenantId: req.tenantId!,
      product: prod,
      mediaId: String(req.params.mediaId ?? ""),
      nextStatus: "published",
      actor: user,
    });
    if (!result.ok) {
      deps.sendProblem(res, result.code, "Media Publish Blocked", result.message);
      return;
    }
    deps.bumpCatalogRevision();
    deps.recordAudit({
      tenantId: req.tenantId!,
      actor: user,
      action: "product.media.published",
      targetType: "product",
      targetId: String(prod.id),
      targetLabel: prod.name,
      reason: `Published media v${result.media.versionNumber}`,
      metadata: { mediaId: result.media.id, url: result.media.url },
    });
    res.json({ media: result.media, publishedProductImage: prod.image });
  });

  // Version Control: GET / POST / approve
  app.get("/api/v1/admin/products/:id/versions", deps.authLimiter, (req: Request & { tenantId?: string }, res: Response) => {
    const user = deps.requireBearerUser(req, res);
    if (!user) return;
    if (user.role === "customer") {
      deps.sendProblem(res, 403, "Forbidden", "Operational staff access required.");
      return;
    }
    const prod = resolveProduct(req, res);
    if (!prod) return;
    res.json({
      lifecycleState: productMasterEngine.getLifecycleState(req.tenantId!, prod),
      activeVersion: productMasterEngine.getActiveVersionNumber(req.tenantId!, prod),
      versions: productMasterEngine.listVersions(req.tenantId!, prod),
    });
  });

  app.post("/api/v1/admin/products/:id/versions", deps.authLimiter, (req: Request & { tenantId?: string }, res: Response) => {
    const user = deps.requirePermission("products.update", req, res);
    if (!user) return;
    const prod = resolveProduct(req, res);
    if (!prod) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const changeReason = typeof body.changeReason === "string" ? deps.stripControlChars(body.changeReason) : "";
    if (changeReason.length < 3) {
      deps.sendValidationProblem(res, { ChangeReason: ["Change reason is required when proposing a product version."] });
      return;
    }
    const proposed: Record<string, unknown> = {};
    if (typeof body.price === "number" && body.price > 0) proposed.price = Math.round(body.price);
    if (typeof body.landedCost === "number" && body.landedCost >= 0) proposed.landedCost = Math.round(body.landedCost);
    if (typeof body.name === "string" && body.name.trim()) proposed.name = deps.stripControlChars(body.name);
    if (typeof body.description === "string" && body.description.trim()) proposed.description = deps.stripControlChars(body.description);
    if (typeof body.tag === "string") proposed.tag = deps.stripControlChars(body.tag);
    if (typeof body.offerReady === "boolean") proposed.offerReady = body.offerReady;

    const ver = productMasterEngine.proposeVersion({
      tenantId: req.tenantId!,
      product: prod,
      proposed,
      changeReason,
      actor: user,
    });
    deps.recordAudit({
      tenantId: req.tenantId!,
      actor: user,
      action: "product.version.proposed",
      targetType: "product",
      targetId: String(prod.id),
      targetLabel: prod.name,
      reason: changeReason,
      metadata: { versionId: ver.id, versionNumber: ver.versionNumber },
    });
    res.status(201).json(ver);
  });

  app.post("/api/v1/admin/products/:id/versions/:versionId/approve", deps.authLimiter, (req: Request & { tenantId?: string }, res: Response) => {
    const user = deps.requirePermission("pricing.approve", req, res);
    if (!user) return;
    const prod = resolveProduct(req, res);
    if (!prod) return;
    const result = productMasterEngine.approveAndPublishVersion({
      tenantId: req.tenantId!,
      product: prod,
      versionId: String(req.params.versionId ?? ""),
      actor: user,
      onAfterPublish: (priceChanged) => {
        deps.bumpCatalogRevision();
        if (priceChanged) {
          deps.onProductPriceChanged(req.tenantId!, prod.id, prod.price);
        }
      },
    });
    if (!result.ok) {
      deps.sendProblem(res, result.code, "Version Approval Blocked", result.message);
      return;
    }
    deps.recordAudit({
      tenantId: req.tenantId!,
      actor: user,
      action: "product.version.published",
      targetType: "product",
      targetId: String(prod.id),
      targetLabel: prod.name,
      reason: `Approved & published version v${result.version.versionNumber}`,
      metadata: { versionId: result.version.id, priceChanged: result.priceChanged, newPrice: prod.price },
    });
    res.json({ version: result.version, priceChanged: result.priceChanged, activePrice: prod.price });
  });

  // Product Change Requests (Any staff can submit; Commercial reviews & transitions)
  app.get("/api/v1/admin/products/:id/change-requests", deps.authLimiter, (req: Request & { tenantId?: string }, res: Response) => {
    const user = deps.requireBearerUser(req, res);
    if (!user) return;
    if (user.role === "customer") {
      deps.sendProblem(res, 403, "Forbidden", "Operational staff access required.");
      return;
    }
    const prod = resolveProduct(req, res);
    if (!prod) return;
    res.json({ requests: productMasterEngine.listChangeRequests(req.tenantId!, prod.id) });
  });

  app.post("/api/v1/admin/products/:id/change-requests", deps.authLimiter, (req: Request & { tenantId?: string }, res: Response) => {
    const user = deps.requireBearerUser(req, res);
    if (!user) return;
    if (user.role === "customer") {
      deps.sendProblem(res, 403, "Forbidden", "Only operational team members can submit Product Change Requests.");
      return;
    }
    const prod = resolveProduct(req, res);
    if (!prod) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const category = String(body.category ?? "image_replacement") as ProductChangeCategory;
    if (!CHANGE_REQUEST_CATEGORIES.includes(category)) {
      deps.sendValidationProblem(res, { Category: ["Invalid change request category."] });
      return;
    }
    const businessReason = typeof body.businessReason === "string" ? deps.stripControlChars(body.businessReason) : "";
    if (businessReason.length < 4) {
      deps.sendValidationProblem(res, { BusinessReason: ["Business reason is required."] });
      return;
    }
    const cr = productMasterEngine.createChangeRequest({
      tenantId: req.tenantId!,
      product: prod,
      category,
      proposedValue: (typeof body.proposedValue === "object" && body.proposedValue ? body.proposedValue : {}) as Record<string, unknown>,
      businessReason,
      priority: (["low", "normal", "high", "urgent"].includes(String(body.priority))
        ? String(body.priority)
        : "normal") as "low" | "normal" | "high" | "urgent",
      actor: user,
    });
    deps.recordAudit({
      tenantId: req.tenantId!,
      actor: user,
      action: "product.change_request.created",
      targetType: "product",
      targetId: String(prod.id),
      targetLabel: prod.name,
      reason: businessReason,
      metadata: { requestId: cr.id, category },
    });
    res.status(201).json(cr);
  });

  app.patch("/api/v1/admin/products/:id/change-requests/:requestId", deps.authLimiter, (req: Request & { tenantId?: string }, res: Response) => {
    const user = deps.requirePermission("products.update", req, res);
    if (!user) return;
    const prod = resolveProduct(req, res);
    if (!prod) return;
    const nextStatus = String(req.body?.status ?? "In Review") as ProductChangeStatus;
    if (!CHANGE_REQUEST_STATUSES.includes(nextStatus)) {
      deps.sendValidationProblem(res, { Status: ["Invalid change request status."] });
      return;
    }
    const result = productMasterEngine.transitionChangeRequest({
      tenantId: req.tenantId!,
      requestId: String(req.params.requestId ?? ""),
      nextStatus,
      note: typeof req.body?.note === "string" ? deps.stripControlChars(req.body.note) : "",
      actor: user,
    });
    if (!result.ok) {
      deps.sendProblem(res, result.code, "Not found", result.message);
      return;
    }
    res.json(result.request);
  });

  // Impact Preview
  app.post("/api/v1/admin/products/:id/impact-preview", deps.authLimiter, (req: Request & { tenantId?: string }, res: Response) => {
    const user = deps.requireBearerUser(req, res);
    if (!user) return;
    if (user.role === "customer") {
      deps.sendProblem(res, 403, "Forbidden", "Operational staff access required.");
      return;
    }
    const prod = resolveProduct(req, res);
    if (!prod) return;
    const rawType = String(req.body?.changeType ?? "price");
    const changeType = (["image", "price", "stock", "supplier", "discontinuation"].includes(rawType)
      ? rawType
      : "price") as "image" | "price" | "stock" | "supplier" | "discontinuation";
    const stats = deps.getProductOrderStats(req.tenantId!, prod.id);
    res.json(
      productMasterEngine.previewImpact({
        product: prod,
        changeType,
        ...stats,
      })
    );
  });
}
