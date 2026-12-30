import crypto from "node:crypto";
import { getDepartmentForRole, opsEngine } from "./opsEngine.ts";

export const PRODUCT_LIFECYCLE_STATES = [
  "research",
  "sourcing_review",
  "draft",
  "content_incomplete",
  "commercial_review",
  "pending_approval",
  "approved",
  "published",
  "paused",
  "discontinued",
  "archived",
] as const;

export type ProductLifecycleState = (typeof PRODUCT_LIFECYCLE_STATES)[number];

export const MEDIA_ROLES = [
  "primary",
  "gallery",
  "packaging",
  "detail",
  "lifestyle",
  "variant",
  "video",
] as const;
export type ProductMediaRole = (typeof MEDIA_ROLES)[number];

export const MEDIA_STATUSES = [
  "uploaded",
  "technical_validation",
  "content_review",
  "approved",
  "published",
  "archived",
  "rejected",
] as const;
export type ProductMediaStatus = (typeof MEDIA_STATUSES)[number];

export const CHANGE_REQUEST_CATEGORIES = [
  "product_info_correction",
  "image_replacement",
  "gallery_addition",
  "description_change",
  "price_change",
  "landed_cost_change",
  "supplier_change",
  "sku_variant_change",
  "stock_discrepancy",
  "availability_change",
  "discontinuation",
] as const;
export type ProductChangeCategory = (typeof CHANGE_REQUEST_CATEGORIES)[number];

export const CHANGE_REQUEST_STATUSES = [
  "Submitted",
  "Assigned",
  "In Review",
  "Clarification Required",
  "Approved",
  "Rejected",
  "Implemented",
  "Verified",
  "Closed",
] as const;
export type ProductChangeStatus = (typeof CHANGE_REQUEST_STATUSES)[number];

export interface ProductMediaRecord {
  id: string;
  tenantId: string;
  productId: number;
  mediaRole: ProductMediaRole;
  url: string;
  altText: string;
  source: string;
  usageRightsRef: string;
  dimensions: string;
  fileSizeBytes: number;
  versionNumber: number;
  approvalStatus: ProductMediaStatus;
  isPublished: boolean;
  uploadedBy: string;
  approvedBy: string | null;
  createdAtUtc: string;
  publishedAtUtc: string | null;
}

export interface ProductVersionSnapshot {
  name: string;
  price: number;
  landedCost: number;
  description: string;
  tag: string;
  supplierName: string;
  offerReady: boolean;
  image: string;
}

export interface ProductVersionRecord {
  id: string;
  tenantId: string;
  productId: number;
  versionNumber: number;
  previousSnapshot: ProductVersionSnapshot;
  proposedSnapshot: Partial<ProductVersionSnapshot>;
  changeReason: string;
  employeeId: string;
  department: string;
  approvalStatus: "draft" | "pending_approval" | "approved" | "published" | "rejected" | "superseded";
  approverId: string | null;
  effectiveDateUtc: string | null;
  publishedAtUtc: string | null;
  createdAtUtc: string;
}

export interface ProductChangeRequestRecord {
  id: string;
  tenantId: string;
  productId: number;
  requestingEmployee: string;
  requestingDepartment: string;
  category: ProductChangeCategory;
  existingValue: Record<string, unknown>;
  proposedValue: Record<string, unknown>;
  businessReason: string;
  attachments: Array<{ name: string; url: string }>;
  assignedEmployee: string | null;
  priority: "low" | "normal" | "high" | "urgent";
  deadlineAtUtc: string;
  approvalRequired: boolean;
  status: ProductChangeStatus;
  resolutionHistory: Array<{ status: ProductChangeStatus; actorName: string; note: string; atUtc: string }>;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface ProductMasterView {
  id: number;
  name: string;
  price: number;
  landedCost?: number;
  description: string;
  tag: string;
  supplierName?: string;
  offerReady?: boolean;
  image?: string;
  imageUrl?: string;
  inStock: boolean;
  onHandQty?: number;
  reservedQty?: number;
  lifecycleState?: ProductLifecycleState;
  activeVersion?: number;
}

const VALID_LIFECYCLE_TRANSITIONS: Record<ProductLifecycleState, ProductLifecycleState[]> = {
  research: ["sourcing_review", "draft", "archived"],
  sourcing_review: ["draft", "content_incomplete", "commercial_review", "archived"],
  draft: ["content_incomplete", "commercial_review", "pending_approval", "archived"],
  content_incomplete: ["commercial_review", "draft", "archived"],
  commercial_review: ["pending_approval", "approved", "content_incomplete", "archived"],
  pending_approval: ["approved", "commercial_review", "rejected" as unknown as ProductLifecycleState, "draft"],
  approved: ["published", "paused", "commercial_review"],
  published: ["paused", "discontinued", "commercial_review"],
  paused: ["published", "discontinued", "archived"],
  discontinued: ["archived"],
  archived: [],
};

export interface ImpactDependencyItem {
  triggerEvent: string;
  sourceRecord: string;
  affectedRecord: string;
  responsibleDepartment: string;
  requiredAction: string;
  deadlineAtUtc: string;
  blocking: boolean;
  approvalRequired: boolean;
  completionCondition: string;
}

export class ProductMasterEngine {
  private mediaByTenantProd = new Map<string, ProductMediaRecord[]>();
  private versionsByTenantProd = new Map<string, ProductVersionRecord[]>();
  private changeRequestsByTenant = new Map<string, ProductChangeRequestRecord[]>();
  private lifecycleByTenantProd = new Map<string, ProductLifecycleState>();
  private activeVersionByTenantProd = new Map<string, number>();

  private key(tenantId: string, productId: number): string {
    return `${tenantId}:${productId}`;
  }

  getLifecycleState(tenantId: string, product: ProductMasterView): ProductLifecycleState {
    return this.lifecycleByTenantProd.get(this.key(tenantId, product.id)) ?? product.lifecycleState ?? "published";
  }

  getActiveVersionNumber(tenantId: string, product: ProductMasterView): number {
    return this.activeVersionByTenantProd.get(this.key(tenantId, product.id)) ?? product.activeVersion ?? 1;
  }

  // ---- ProductLifecycleService ----
  transitionLifecycle(input: {
    tenantId: string;
    product: ProductMasterView;
    nextState: ProductLifecycleState;
    actor: { id: string; fullName: string; role: string };
    reason?: string;
    hasPrimaryMedia?: boolean;
  }): { ok: true; state: ProductLifecycleState } | { ok: false; code: 409 | 422; message: string } {
    const current = this.getLifecycleState(input.tenantId, input.product);
    if (current === input.nextState) return { ok: true, state: current };
    const allowed = VALID_LIFECYCLE_TRANSITIONS[current] ?? [];
    if (!allowed.includes(input.nextState)) {
      return {
        ok: false,
        code: 409,
        message: `Invalid product lifecycle transition from "${current}" to "${input.nextState}".`,
      };
    }

    if (input.nextState === "approved" || input.nextState === "published") {
      if (!input.product.name || input.product.price <= 0) {
        return { ok: false, code: 422, message: "Product name and positive selling price are required before approval." };
      }
      if (!input.product.description || input.product.description.trim().length < 5) {
        return { ok: false, code: 422, message: "Product description is incomplete for commercial approval." };
      }
      if (input.hasPrimaryMedia === false && !input.product.image) {
        return { ok: false, code: 422, message: "Primary product media is required before publication." };
      }
    }

    this.lifecycleByTenantProd.set(this.key(input.tenantId, input.product.id), input.nextState);
    input.product.lifecycleState = input.nextState;

    const correlationId = `prod_${input.product.id}_${input.nextState}`;
    if (input.nextState === "published") {
      input.product.offerReady = true;
      opsEngine.emitEvent({
        tenantId: input.tenantId,
        eventType: "product.published",
        correlationId,
        idempotencyKey: `product.published:${input.product.id}:v${this.getActiveVersionNumber(input.tenantId, input.product)}`,
        payload: { entityType: "product", entityId: String(input.product.id), name: input.product.name },
      });
    } else if (input.nextState === "discontinued") {
      input.product.offerReady = false;
      opsEngine.emitEvent({
        tenantId: input.tenantId,
        eventType: "product.discontinued",
        correlationId,
        idempotencyKey: `product.discontinued:${input.product.id}`,
        payload: { entityType: "product", entityId: String(input.product.id), reason: input.reason ?? "Discontinued by Commercial" },
      });
    }

    return { ok: true, state: input.nextState };
  }

  // ---- ProductMediaService ----
  listMedia(tenantId: string, product: ProductMasterView): ProductMediaRecord[] {
    const k = this.key(tenantId, product.id);
    let list = this.mediaByTenantProd.get(k);
    if (!list) {
      list = [
        {
          id: `med_${product.id}_v1`,
          tenantId,
          productId: product.id,
          mediaRole: "primary",
          url: product.image ?? product.imageUrl ?? "",
          altText: product.name,
          source: "catalog_master",
          usageRightsRef: "ZIPGRIP-OWNED",
          dimensions: "1200x1200",
          fileSizeBytes: 185000,
          versionNumber: 1,
          approvalStatus: "published",
          isPublished: true,
          uploadedBy: "Commercial Studio",
          approvedBy: "Commercial Manager",
          createdAtUtc: new Date().toISOString(),
          publishedAtUtc: new Date().toISOString(),
        },
      ];
      this.mediaByTenantProd.set(k, list);
    }
    return list;
  }

  uploadMedia(input: {
    tenantId: string;
    product: ProductMasterView;
    mediaRole: ProductMediaRole;
    url: string;
    altText?: string;
    source?: string;
    usageRightsRef?: string;
    dimensions?: string;
    fileSizeBytes?: number;
    actor: { id: string; fullName: string; role: string };
  }): ProductMediaRecord {
    const list = this.listMedia(input.tenantId, input.product);
    const maxVer = list.reduce((m, r) => Math.max(m, r.versionNumber), 0);
    const rec: ProductMediaRecord = {
      id: `med_${crypto.randomUUID().slice(0, 8)}`,
      tenantId: input.tenantId,
      productId: input.product.id,
      mediaRole: input.mediaRole,
      url: input.url,
      altText: input.altText?.trim() || input.product.name,
      source: input.source?.trim() || "commercial_studio",
      usageRightsRef: input.usageRightsRef?.trim() || "VERIFIED-RIGHTS",
      dimensions: input.dimensions?.trim() || "1200x1200",
      fileSizeBytes: Math.max(1024, Number(input.fileSizeBytes) || 160000),
      versionNumber: maxVer + 1,
      approvalStatus: "uploaded",
      isPublished: false,
      uploadedBy: input.actor.fullName,
      approvedBy: null,
      createdAtUtc: new Date().toISOString(),
      publishedAtUtc: null,
    };
    list.unshift(rec);
    opsEngine.emitEvent({
      tenantId: input.tenantId,
      eventType: "product.media.uploaded",
      correlationId: `media_${rec.id}`,
      idempotencyKey: `product.media.uploaded:${rec.id}`,
      payload: { entityType: "product", entityId: String(input.product.id), mediaId: rec.id },
    });
    return rec;
  }

  updateMediaLifecycle(input: {
    tenantId: string;
    product: ProductMasterView;
    mediaId: string;
    nextStatus: ProductMediaStatus;
    actor: { id: string; fullName: string; role: string };
  }): { ok: true; media: ProductMediaRecord; replacedPublished: boolean } | { ok: false; code: 404 | 409; message: string } {
    const list = this.listMedia(input.tenantId, input.product);
    const rec = list.find((m) => m.id === input.mediaId);
    if (!rec) return { ok: false, code: 404, message: "Media asset not found." };

    if (input.nextStatus === "published") {
      if (rec.approvalStatus !== "approved") {
        return {
          ok: false,
          code: 409,
          message: "Media asset must be approved before publication; existing published image remains active.",
        };
      }
      // Archive previously published primary asset and publish new version
      for (const existing of list) {
        if (existing.id !== rec.id && existing.mediaRole === rec.mediaRole && existing.isPublished) {
          existing.isPublished = false;
          existing.approvalStatus = "archived";
        }
      }
      rec.isPublished = true;
      rec.approvalStatus = "published";
      rec.publishedAtUtc = new Date().toISOString();
      if (rec.mediaRole === "primary") {
        input.product.image = rec.url;
        input.product.imageUrl = rec.url;
      }
      opsEngine.emitEvent({
        tenantId: input.tenantId,
        eventType: "product.media.published",
        correlationId: `media_${rec.id}`,
        idempotencyKey: `product.media.published:${rec.id}`,
        payload: { entityType: "product", entityId: String(input.product.id), mediaId: rec.id, url: rec.url },
      });
      return { ok: true, media: rec, replacedPublished: true };
    }

    rec.approvalStatus = input.nextStatus;
    if (input.nextStatus === "approved") {
      rec.approvedBy = input.actor.fullName;
      opsEngine.emitEvent({
        tenantId: input.tenantId,
        eventType: "product.media.approved",
        correlationId: `media_${rec.id}`,
        idempotencyKey: `product.media.approved:${rec.id}`,
        payload: { entityType: "product", entityId: String(input.product.id), mediaId: rec.id },
      });
    }
    return { ok: true, media: rec, replacedPublished: false };
  }

  // ---- ProductVersionService ----
  listVersions(tenantId: string, product: ProductMasterView): ProductVersionRecord[] {
    const k = this.key(tenantId, product.id);
    let list = this.versionsByTenantProd.get(k);
    if (!list) {
      list = [
        {
          id: `ver_${product.id}_1`,
          tenantId,
          productId: product.id,
          versionNumber: 1,
          previousSnapshot: this.snapshot(product),
          proposedSnapshot: this.snapshot(product),
          changeReason: "Initial published product master",
          employeeId: "commercial_seed",
          department: "commercial",
          approvalStatus: "published",
          approverId: "commercial_manager",
          effectiveDateUtc: new Date().toISOString(),
          publishedAtUtc: new Date().toISOString(),
          createdAtUtc: new Date().toISOString(),
        },
      ];
      this.versionsByTenantProd.set(k, list);
    }
    return list;
  }

  private snapshot(product: ProductMasterView): ProductVersionSnapshot {
    return {
      name: product.name,
      price: product.price,
      landedCost: product.landedCost ?? Math.round(product.price * 0.58),
      description: product.description,
      tag: product.tag,
      supplierName: product.supplierName ?? "Dhaka Artisan Guild",
      offerReady: product.offerReady !== false,
      image: product.image ?? product.imageUrl ?? "",
    };
  }

  proposeVersion(input: {
    tenantId: string;
    product: ProductMasterView;
    proposed: Partial<ProductVersionSnapshot>;
    changeReason: string;
    actor: { id: string; fullName: string; role: string };
  }): ProductVersionRecord {
    const list = this.listVersions(input.tenantId, input.product);
    const maxVer = list.reduce((m, v) => Math.max(m, v.versionNumber), 0);
    const ver: ProductVersionRecord = {
      id: `ver_${crypto.randomUUID().slice(0, 8)}`,
      tenantId: input.tenantId,
      productId: input.product.id,
      versionNumber: maxVer + 1,
      previousSnapshot: this.snapshot(input.product),
      proposedSnapshot: input.proposed,
      changeReason: input.changeReason,
      employeeId: input.actor.id,
      department: getDepartmentForRole(input.actor.role),
      approvalStatus: "pending_approval",
      approverId: null,
      effectiveDateUtc: null,
      publishedAtUtc: null,
      createdAtUtc: new Date().toISOString(),
    };
    list.unshift(ver);
    opsEngine.emitEvent({
      tenantId: input.tenantId,
      eventType: "product.version.proposed",
      correlationId: `prod_${input.product.id}_v${ver.versionNumber}`,
      idempotencyKey: `product.version.proposed:${ver.id}`,
      payload: { entityType: "product", entityId: String(input.product.id), versionNumber: ver.versionNumber },
    });
    return ver;
  }

  approveAndPublishVersion(input: {
    tenantId: string;
    product: ProductMasterView;
    versionId: string;
    actor: { id: string; fullName: string; role: string };
    onAfterPublish?: (priceChanged: boolean) => void;
  }): { ok: true; version: ProductVersionRecord; priceChanged: boolean } | { ok: false; code: 403 | 404 | 409; message: string } {
    const list = this.listVersions(input.tenantId, input.product);
    const ver = list.find((v) => v.id === input.versionId);
    if (!ver) return { ok: false, code: 404, message: "Product version not found." };
    if (ver.approvalStatus === "published") {
      return { ok: false, code: 409, message: "Version is already published." };
    }
    if (ver.employeeId === input.actor.id && input.actor.role !== "owner") {
      return {
        ok: false,
        code: 403,
        message: "Separation of duties: proposer cannot self-approve this product version.",
      };
    }

    const oldPrice = input.product.price;
    const p = ver.proposedSnapshot;
    if (typeof p.name === "string" && p.name.trim()) input.product.name = p.name.trim();
    if (typeof p.price === "number" && p.price > 0) input.product.price = Math.round(p.price);
    if (typeof p.landedCost === "number" && p.landedCost >= 0) input.product.landedCost = Math.round(p.landedCost);
    if (typeof p.description === "string" && p.description.trim()) input.product.description = p.description.trim();
    if (typeof p.tag === "string") input.product.tag = p.tag;
    if (typeof p.supplierName === "string") input.product.supplierName = p.supplierName;
    if (typeof p.offerReady === "boolean") input.product.offerReady = p.offerReady;
    if (typeof p.image === "string" && p.image.trim()) {
      input.product.image = p.image.trim();
      input.product.imageUrl = p.image.trim();
    }

    for (const prev of list) {
      if (prev.id !== ver.id && prev.approvalStatus === "published") {
        prev.approvalStatus = "superseded";
      }
    }

    const now = new Date().toISOString();
    ver.approvalStatus = "published";
    ver.approverId = input.actor.id;
    ver.effectiveDateUtc = now;
    ver.publishedAtUtc = now;
    this.activeVersionByTenantProd.set(this.key(input.tenantId, input.product.id), ver.versionNumber);
    input.product.activeVersion = ver.versionNumber;

    const priceChanged = input.product.price !== oldPrice;
    input.onAfterPublish?.(priceChanged);

    opsEngine.emitEvent({
      tenantId: input.tenantId,
      eventType: priceChanged ? "product.price.changed" : "product.version.approved",
      correlationId: `prod_${input.product.id}_v${ver.versionNumber}`,
      idempotencyKey: `product.version.published:${ver.id}`,
      payload: {
        entityType: "product",
        entityId: String(input.product.id),
        versionNumber: ver.versionNumber,
        oldPrice,
        newPrice: input.product.price,
      },
    });

    return { ok: true, version: ver, priceChanged };
  }

  // ---- ProductChangeRequestService ----
  listChangeRequests(tenantId: string, productId?: number): ProductChangeRequestRecord[] {
    const list = this.changeRequestsByTenant.get(tenantId) ?? [];
    return productId !== undefined ? list.filter((r) => r.productId === productId) : list;
  }

  createChangeRequest(input: {
    tenantId: string;
    product: ProductMasterView;
    category: ProductChangeCategory;
    proposedValue: Record<string, unknown>;
    businessReason: string;
    priority?: "low" | "normal" | "high" | "urgent";
    actor: { id: string; fullName: string; role: string };
  }): ProductChangeRequestRecord {
    const now = new Date().toISOString();
    const cr: ProductChangeRequestRecord = {
      id: `pcr_${crypto.randomUUID().slice(0, 8)}`,
      tenantId: input.tenantId,
      productId: input.product.id,
      requestingEmployee: input.actor.fullName,
      requestingDepartment: getDepartmentForRole(input.actor.role),
      category: input.category,
      existingValue: { price: input.product.price, image: input.product.image ?? input.product.imageUrl ?? "", name: input.product.name },
      proposedValue: input.proposedValue,
      businessReason: input.businessReason,
      attachments: [],
      assignedEmployee: null,
      priority: input.priority ?? "normal",
      deadlineAtUtc: new Date(Date.now() + 24 * 3600_000).toISOString(),
      approvalRequired: true,
      status: "Submitted",
      resolutionHistory: [
        { status: "Submitted", actorName: input.actor.fullName, note: input.businessReason, atUtc: now },
      ],
      createdAtUtc: now,
      updatedAtUtc: now,
    };
    const list = this.changeRequestsByTenant.get(input.tenantId) ?? [];
    list.unshift(cr);
    this.changeRequestsByTenant.set(input.tenantId, list);

    opsEngine.createTask({
      tenantId: input.tenantId,
      correlationId: cr.id,
      title: `Product Change Request (${cr.category.replace(/_/g, " ")}): ${input.product.name}`,
      description: cr.businessReason,
      departmentId: "commercial",
      assignedRole: "commercial_sourcing",
      createdById: input.actor.id,
      createdByName: input.actor.fullName,
      createdByRole: input.actor.role,
      entityType: "product_change_request",
      entityId: cr.id,
      priority: cr.priority,
      approvalRequired: true,
    });

    return cr;
  }

  transitionChangeRequest(input: {
    tenantId: string;
    requestId: string;
    nextStatus: ProductChangeStatus;
    note?: string;
    actor: { id: string; fullName: string; role: string };
  }): { ok: true; request: ProductChangeRequestRecord } | { ok: false; code: 404; message: string } {
    const list = this.changeRequestsByTenant.get(input.tenantId) ?? [];
    const cr = list.find((r) => r.id === input.requestId);
    if (!cr) return { ok: false, code: 404, message: "Product Change Request not found." };
    const now = new Date().toISOString();
    cr.status = input.nextStatus;
    cr.updatedAtUtc = now;
    if (input.nextStatus === "Assigned" && !cr.assignedEmployee) {
      cr.assignedEmployee = input.actor.fullName;
    }
    cr.resolutionHistory.push({
      status: input.nextStatus,
      actorName: input.actor.fullName,
      note: input.note?.trim() || `Transitioned to ${input.nextStatus}`,
      atUtc: now,
    });
    return { ok: true, request: cr };
  }

  // ---- ProductImpactService ----
  previewImpact(input: {
    product: ProductMasterView;
    changeType: "image" | "price" | "stock" | "supplier" | "discontinuation";
    activeCampaignCount: number;
    draftOrderCount: number;
    confirmedOrderCount: number;
  }): {
    changeType: string;
    summary: string;
    dependencies: ImpactDependencyItem[];
    confirmedOrdersProtected: boolean;
  } {
    const deadline = new Date(Date.now() + 4 * 3600_000).toISOString();
    const deps: ImpactDependencyItem[] = [];

    if (input.changeType === "image") {
      deps.push(
        {
          triggerEvent: "product.media.published",
          sourceRecord: `SKU-${input.product.id}`,
          affectedRecord: "Storefront Catalog & Media Cache",
          responsibleDepartment: "commercial",
          requiredAction: "Invalidate catalog cache & publish approved primary image",
          deadlineAtUtc: deadline,
          blocking: true,
          approvalRequired: true,
          completionCondition: "Media status = published",
        },
        {
          triggerEvent: "product.media.published",
          sourceRecord: `SKU-${input.product.id}`,
          affectedRecord: `${input.activeCampaignCount} active campaign(s)`,
          responsibleDepartment: "marketing",
          requiredAction: "Refresh campaign creative references if using product master image",
          deadlineAtUtc: deadline,
          blocking: false,
          approvalRequired: false,
          completionCondition: "Campaign creative verified",
        }
      );
    } else if (input.changeType === "price") {
      deps.push(
        {
          triggerEvent: "product.price.changed",
          sourceRecord: `SKU-${input.product.id}`,
          affectedRecord: `${input.draftOrderCount} draft / unverified order(s)`,
          responsibleDepartment: "order_management",
          requiredAction: "Revalidate draft order pricing and obtain customer confirmation",
          deadlineAtUtc: deadline,
          blocking: input.draftOrderCount > 0,
          approvalRequired: true,
          completionCondition: "Draft orders revalidated",
        },
        {
          triggerEvent: "product.price.changed",
          sourceRecord: `SKU-${input.product.id}`,
          affectedRecord: `${input.activeCampaignCount} active campaign(s)`,
          responsibleDepartment: "marketing",
          requiredAction: "Update offer copy & ROAS assumptions",
          deadlineAtUtc: deadline,
          blocking: false,
          approvalRequired: false,
          completionCondition: "Marketing copy aligned",
        }
      );
    } else if (input.changeType === "discontinuation") {
      deps.push(
        {
          triggerEvent: "product.discontinued",
          sourceRecord: `SKU-${input.product.id}`,
          affectedRecord: `${input.activeCampaignCount} active campaign(s)`,
          responsibleDepartment: "marketing",
          requiredAction: "Pause active campaigns immediately",
          deadlineAtUtc: deadline,
          blocking: true,
          approvalRequired: true,
          completionCondition: "All campaigns paused",
        },
        {
          triggerEvent: "product.discontinued",
          sourceRecord: `SKU-${input.product.id}`,
          affectedRecord: `${input.confirmedOrderCount} confirmed order(s) protected`,
          responsibleDepartment: "customer_service",
          requiredAction: "Fulfil or notify customers for existing confirmed obligations",
          deadlineAtUtc: deadline,
          blocking: false,
          approvalRequired: false,
          completionCondition: "Obligations resolved",
        }
      );
    } else {
      deps.push({
        triggerEvent: `product.${input.changeType}.changed`,
        sourceRecord: `SKU-${input.product.id}`,
        affectedRecord: "Downstream Commercial / Inventory / Marketing",
        responsibleDepartment: input.changeType === "stock" ? "operations" : "commercial",
        requiredAction: `Review ${input.changeType} impact across active queues`,
        deadlineAtUtc: deadline,
        blocking: false,
        approvalRequired: false,
        completionCondition: "Downstream review completed",
      });
    }

    return {
      changeType: input.changeType,
      summary: `${deps.length} downstream dependency check(s) identified; ${input.confirmedOrderCount} confirmed order(s) remain price-locked & protected.`,
      dependencies: deps,
      confirmedOrdersProtected: true,
    };
  }
}

export const productMasterEngine = new ProductMasterEngine();
