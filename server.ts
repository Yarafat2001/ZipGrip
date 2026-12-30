import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import compression from "compression";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { GoogleGenAI } from "@google/genai";
import {
  PostgresStore,
  type DatabaseHealthStatus,
  type HydratedPgState,
  type PgAuditLogRecord,
  type PgStateSnapshot,
} from "./db/postgres.ts";
import { opsEngine } from "./src/server/opsEngine.ts";
import { registerOpsRoutes } from "./src/server/opsRoutes.ts";
import { registerProductMasterRoutes, saveValidatedProductImage } from "./src/server/productMasterRoutes.ts";

// Load local environment variables from `.env` (Node's built-in loader, no extra dependency).
// Variables already present in the process environment always take precedence.
try {
  if (typeof process.loadEnvFile === "function") {
    const envPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".env");
    if (fs.existsSync(envPath)) process.loadEnvFile(envPath);
  }
} catch (err) {
  console.warn("Could not load .env file:", err instanceof Error ? err.message : err);
}

const IS_PRODUCTION = process.env.NODE_ENV === "production" || process.argv.includes("--prod");

// Only trust X-Forwarded-* headers when explicitly deployed behind a reverse proxy.
const TRUST_PROXY_HOPS = Math.max(
  0,
  Number.parseInt(process.env.TRUST_PROXY ?? "0", 10) || 0
);

// Operational rollout flag: ZipGrip starts with Dhaka City special-zone delivery only.
// Set ENABLE_MULTI_HUB=true when additional city hubs launch in future phases.
const MULTI_HUB_ENABLED = process.env.ENABLE_MULTI_HUB === "true";

// Instance identifier surfaced for multi-node load-balancer tracing & diagnostics.
const INSTANCE_ID =
  process.env.INSTANCE_ID?.trim() ||
  process.env.HOSTNAME?.trim() ||
  `zipgrip-${process.pid}`;

let serverReady = true;
let serverShuttingDown = false;

// ---------------------------------------------------------------------------
// Types (matching openapi/zipgrip.openapi.json & src/lib/api/schema.d.ts)
// ---------------------------------------------------------------------------

interface FeatureFlagsDto {
  bundles_enabled: boolean;
  express_delivery_enabled: boolean;
  companion_chat_enabled: boolean;
  multi_hub_enabled: boolean;
}

interface DeliveryFeesDto {
  insideMetro: number;
  outsideMetro: number;
}

interface DeliveryZoneDto {
  id: string;
  name: string;
  areas: string[];
  deliveryFee: number;
  etaMinMinutes: number;
  etaMaxMinutes: number;
  sameDayCutoff: string;
  active: boolean;
  special: boolean;
}

interface HubDto {
  id: string;
  name: string;
  city: string;
  regionLabel: string;
  address: string;
  timezone: string;
  operatingHours: string;
  sameDayCutoff: string;
  active: boolean;
  revision: number;
  zones: DeliveryZoneDto[];
}

interface TenantConfigDto {
  id: string;
  name: string;
  regionLabel: string;
  currencyCode: string;
  currencySymbol: string;
  announcement: string;
  deliveryFees: DeliveryFeesDto;
  features: FeatureFlagsDto;
  hub: HubDto;
}

interface ProductRecord {
  id: number;
  tenantId: string;
  slug: string;
  name: string;
  categoryId: string;
  subcategory: string;
  price: number;
  landedCost?: number;
  supplierName?: string;
  moq?: number;
  leadTimeDays?: number;
  offerReady?: boolean;
  tag: string;
  imageUrl: string;
  description: string;
  inStock: boolean;
  onHandQty: number;
  reservedQty: number;
  lowStockThreshold: number;
}

interface BundleRecord {
  tenantId: string;
  id: string;
  name: string;
  subtitle: string;
  description: string;
  imageUrl: string;
  productIds: number[];
  bundlePrice: number;
  compareAtPrice: number;
  badge: string;
}

interface CartLineDto {
  productId: number;
  quantity: number;
}

type UserRole =
  | "customer"
  | "commercial_sourcing"
  | "bd_marketing"
  | "marketing"
  | "customer_service"
  | "order_management"
  | "operations_inventory"
  | "logistics"
  | "logistics_finance"
  | "finance"
  | "owner";

type Permission =
  | "orders:read:all"
  | "orders:update_status"
  | "subscribers:read"
  | "catalog:write"
  | "analytics:read"
  | "users:read"
  | "users:update_role"
  | "orders.read"
  | "orders.note"
  | "tickets.manage"
  | "customers.read"
  | "refunds.request"
  | "catalog.write"
  | "inventory.write"
  | "orders.fulfill"
  | "bundles.manage"
  | "staff.view"
  | "users.manage"
  | "roles.manage"
  | "settings.write"
  | "audit.read"
  | "products.view"
  | "products.create"
  | "products.update"
  | "suppliers.manage"
  | "costing.calculate"
  | "pricing.propose"
  | "pricing.approve"
  | "offers.manage"
  | "campaigns.create"
  | "campaigns.update"
  | "campaigns.activate"
  | "campaigns.pause"
  | "marketing.analytics.view"
  | "inbox.view_assigned"
  | "inbox.reply"
  | "customers.view_assigned"
  | "leads.create"
  | "draft_orders.create"
  | "orders.verify"
  | "orders.confirm"
  | "orders.hold"
  | "orders.release_for_fulfilment"
  | "inventory.view"
  | "inventory.receive"
  | "inventory.count"
  | "inventory.reserve"
  | "inventory.adjust_request"
  | "warehouse.pick"
  | "warehouse.qc"
  | "warehouse.pack"
  | "dispatch.handover.record"
  | "shipments.book"
  | "shipments.track"
  | "shipments.update"
  | "shipments.exceptions.manage"
  | "cod.collection.record"
  | "finance.transactions.view"
  | "finance.reconciliation.prepare"
  | "finance.reconcile"
  | "finance.expenses.manage"
  | "finance.refunds.approve"
  | "finance.profitability.view"
  | "analytics.executive.view"
  | "approvals.view"
  | "approvals.authorise"
  | "business.reports.view";

type UserStatus = "active" | "invited" | "suspended";

const VALID_ROLES: readonly UserRole[] = [
  "customer",
  "commercial_sourcing",
  "bd_marketing",
  "marketing",
  "customer_service",
  "order_management",
  "operations_inventory",
  "logistics",
  "logistics_finance",
  "finance",
  "owner",
];
const VALID_USER_STATUSES: readonly UserStatus[] = ["active", "invited", "suspended"];
const STOCK_ADJUST_REASONS = ["Restock", "Damage", "Correction", "Return"] as const;
type StockAdjustReason = (typeof STOCK_ADJUST_REASONS)[number];

interface CapabilityDefinition {
  id: Permission;
  label: string;
  group: "Support" | "Store Operations" | "Administration";
  description: string;
}

const CAPABILITY_CATALOG: readonly CapabilityDefinition[] = [
  { id: "orders.read", label: "View orders", group: "Support", description: "View all storefront orders and delivery tracking." },
  { id: "orders.note", label: "Order notes", group: "Support", description: "Update order status notes and delivery follow-ups." },
  { id: "tickets.manage", label: "Manage support tickets", group: "Support", description: "Handle customer inquiries and delivery issues." },
  { id: "customers.read", label: "View customers", group: "Support", description: "Inspect customer profiles and Circle subscribers." },
  { id: "refunds.request", label: "Request refunds", group: "Support", description: "Initiate threshold-capped refund requests." },
  { id: "catalog.write", label: "Edit catalog", group: "Store Operations", description: "Adjust product pricing, tags, and availability." },
  { id: "inventory.write", label: "Adjust inventory", group: "Store Operations", description: "Update on-hand stock quantities and thresholds." },
  { id: "orders.fulfill", label: "Fulfill & dispatch", group: "Store Operations", description: "Advance orders through packing and Dhaka courier dispatch." },
  { id: "bundles.manage", label: "Manage bundles", group: "Store Operations", description: "Curate storefront sets and Dhaka delivery zones." },
  { id: "staff.view", label: "View store performance", group: "Store Operations", description: "Access revenue, fulfillment SLA, and shift metrics." },
  { id: "users.manage", label: "Manage team members", group: "Administration", description: "Invite, edit, suspend, and remove staff accounts." },
  { id: "roles.manage", label: "Assign roles & overrides", group: "Administration", description: "Change role presets and custom capability grants." },
  { id: "settings.write", label: "System settings", group: "Administration", description: "Configure storefront settings and operational defaults." },
  { id: "audit.read", label: "Read audit trail", group: "Administration", description: "Inspect immutable logs of access and stock changes." },
];

const VALID_CAPABILITY_IDS = new Set<string>(CAPABILITY_CATALOG.map((c) => c.id));

const CAPABILITY_ALIASES: Record<string, Permission[]> = {
  "orders:read:all": ["orders.read"],
  "orders.read": ["orders:read:all"],
  "orders:update_status": ["orders.fulfill"],
  "orders.fulfill": ["orders:update_status"],
  "subscribers:read": ["customers.read"],
  "customers.read": ["subscribers:read"],
  "catalog:write": ["catalog.write"],
  "catalog.write": ["catalog:write"],
  "analytics:read": ["staff.view"],
  "staff.view": ["analytics:read"],
  "users:read": ["users.manage"],
  "users:update_role": ["users.manage", "roles.manage"],
  "users.manage": ["users:read", "users:update_role"],
  "roles.manage": ["users:update_role"],
};

const COMMERCIAL_SOURCING_CAPABILITIES: Permission[] = [
  "catalog.write",
  "catalog:write",
  "staff.view",
  "analytics:read",
  "products.view",
  "products.create",
  "products.update",
  "suppliers.manage",
  "costing.calculate",
  "pricing.propose",
  "offers.manage",
  "approvals.view",
];

const BD_MARKETING_CAPABILITIES: Permission[] = [
  "staff.view",
  "analytics:read",
  "customers.read",
  "subscribers:read",
  "bundles.manage",
  "campaigns.create",
  "campaigns.update",
  "campaigns.activate",
  "campaigns.pause",
  "marketing.analytics.view",
];

const CUSTOMER_SERVICE_CAPABILITIES: Permission[] = [
  "orders.read",
  "orders:read:all",
  "orders.note",
  "tickets.manage",
  "customers.read",
  "subscribers:read",
  "refunds.request",
  "inbox.view_assigned",
  "inbox.reply",
  "customers.view_assigned",
  "leads.create",
  "draft_orders.create",
];

const ORDER_MANAGEMENT_CAPABILITIES: Permission[] = [
  "orders.read",
  "orders:read:all",
  "orders:update_status",
  "orders.note",
  "customers.read",
  "subscribers:read",
  "orders.verify",
  "orders.confirm",
  "orders.hold",
  "orders.release_for_fulfilment",
];

const OPERATIONS_INVENTORY_CAPABILITIES: Permission[] = [
  "orders.read",
  "orders:read:all",
  "orders:update_status",
  "orders.fulfill",
  "inventory.write",
  "inventory.view",
  "inventory.receive",
  "inventory.count",
  "inventory.reserve",
  "inventory.adjust_request",
  "warehouse.pick",
  "warehouse.qc",
  "warehouse.pack",
  "dispatch.handover.record",
];

const LOGISTICS_CAPABILITIES: Permission[] = [
  "orders.read",
  "orders:read:all",
  "orders:update_status",
  "bundles.manage",
  "staff.view",
  "analytics:read",
  "shipments.book",
  "shipments.track",
  "shipments.update",
  "shipments.exceptions.manage",
  "cod.collection.record",
];

const FINANCE_CAPABILITIES: Permission[] = [
  "orders.read",
  "orders:read:all",
  "staff.view",
  "analytics:read",
  "refunds.request",
  "finance.transactions.view",
  "finance.reconciliation.prepare",
  "finance.reconcile",
  "finance.expenses.manage",
  "finance.refunds.approve",
  "finance.profitability.view",
  "approvals.view",
];

const LOGISTICS_FINANCE_CAPABILITIES: Permission[] = [
  ...LOGISTICS_CAPABILITIES,
  ...FINANCE_CAPABILITIES,
];

const OWNER_CAPABILITIES: Permission[] = [
  ...COMMERCIAL_SOURCING_CAPABILITIES,
  ...BD_MARKETING_CAPABILITIES,
  ...CUSTOMER_SERVICE_CAPABILITIES,
  ...ORDER_MANAGEMENT_CAPABILITIES,
  ...OPERATIONS_INVENTORY_CAPABILITIES,
  ...LOGISTICS_CAPABILITIES,
  ...FINANCE_CAPABILITIES,
  "pricing.approve",
  "analytics.executive.view",
  "approvals.view",
  "approvals.authorise",
  "business.reports.view",
  "audit.read",
];

const ROLE_METADATA: Record<
  UserRole,
  { label: string; departmentId: string | null; hierarchyLevel: 1 | 2 | 3 | 4; description: string; permissions: Permission[] }
> = {
  customer: {
    label: "Customer",
    departmentId: null,
    hierarchyLevel: 4,
    description: "Storefront shopper: bag, wishlist, checkout, orders, and reviews.",
    permissions: [],
  },
  commercial_sourcing: {
    label: "Commercial / Sourcing",
    departmentId: "commercial",
    hierarchyLevel: 2,
    description: "Stage 1: Product research, supplier management, landed cost, pricing & offer readiness.",
    permissions: COMMERCIAL_SOURCING_CAPABILITIES,
  },
  bd_marketing: {
    label: "Business Development / Marketing",
    departmentId: "marketing",
    hierarchyLevel: 2,
    description: "Stage 2: Campaigns, content, channel activity, traffic & demand signals.",
    permissions: BD_MARKETING_CAPABILITIES,
  },
  marketing: {
    label: "Marketing",
    departmentId: "marketing",
    hierarchyLevel: 2,
    description: "Stage 2: Campaigns, content calendar, advertising budget & attribution.",
    permissions: BD_MARKETING_CAPABILITIES,
  },
  customer_service: {
    label: "Customer Service / Social Commerce",
    departmentId: "customer_service",
    hierarchyLevel: 3,
    description: "Stage 3: Unified inbox, product answers, catalog sharing, leads & draft orders.",
    permissions: CUSTOMER_SERVICE_CAPABILITIES,
  },
  order_management: {
    label: "Sales / Order Management",
    departmentId: "order_management",
    hierarchyLevel: 2,
    description: "Stage 4: Order verification, confirmation gate, holds & fulfilment release.",
    permissions: ORDER_MANAGEMENT_CAPABILITIES,
  },
  operations_inventory: {
    label: "Operations / Inventory / Warehouse",
    departmentId: "operations",
    hierarchyLevel: 2,
    description: "Stage 5: Stock ledger, reservation, picking, QC, packing & courier handover.",
    permissions: OPERATIONS_INVENTORY_CAPABILITIES,
  },
  logistics: {
    label: "Logistics & Delivery",
    departmentId: "logistics",
    hierarchyLevel: 2,
    description: "Stage 6A: Delivery zones, courier booking, shipment tracking, RTO & COD collection.",
    permissions: LOGISTICS_CAPABILITIES,
  },
  logistics_finance: {
    label: "Logistics / Finance",
    departmentId: "logistics",
    hierarchyLevel: 2,
    description: "Stage 6: Delivery outcome, COD collection & financial settlement.",
    permissions: LOGISTICS_FINANCE_CAPABILITIES,
  },
  finance: {
    label: "Finance & Accounts",
    departmentId: "finance",
    hierarchyLevel: 2,
    description: "Stage 6B: Transactions, COD & bank reconciliation, expenses, refunds & profitability.",
    permissions: FINANCE_CAPABILITIES,
  },
  owner: {
    label: "Merchant Owner / CEO",
    departmentId: "executive",
    hierarchyLevel: 1,
    description: "Level 1 Executive: Company-wide intelligence, approvals & cross-department governance.",
    permissions: OWNER_CAPABILITIES,
  },
};

function isUserRole(value: unknown): value is UserRole {
  return typeof value === "string" && (VALID_ROLES as readonly string[]).includes(value);
}

function isUserStatus(value: unknown): value is UserStatus {
  return typeof value === "string" && (VALID_USER_STATUSES as readonly string[]).includes(value);
}

function isStockAdjustReason(value: unknown): value is StockAdjustReason {
  return typeof value === "string" && (STOCK_ADJUST_REASONS as readonly string[]).includes(value);
}

function getEffectivePermissions(user: UserRecord): Permission[] {
  if (user.status === "suspended") return [];
  const granted = new Set<Permission>(ROLE_METADATA[user.role]?.permissions ?? []);
  for (const extraRole of user.additionalRoles ?? []) {
    for (const p of ROLE_METADATA[extraRole]?.permissions ?? []) {
      granted.add(p);
    }
  }
  for (const cap of user.capabilityOverrides ?? []) {
    granted.add(cap);
    for (const alias of CAPABILITY_ALIASES[cap] ?? []) {
      granted.add(alias);
    }
  }
  return [...granted];
}

function userHasPermission(user: UserRecord, permission: Permission): boolean {
  if (user.status === "suspended") return false;
  const effective = getEffectivePermissions(user);
  if (effective.includes(permission)) return true;
  const aliases = CAPABILITY_ALIASES[permission] ?? [];
  return aliases.some((alias) => effective.includes(alias));
}

function sanitizeCapabilityOverrides(raw: unknown): Permission[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<Permission>();
  for (const item of raw) {
    if (typeof item === "string" && VALID_CAPABILITY_IDS.has(item)) {
      seen.add(item as Permission);
    }
  }
  return [...seen];
}

interface UserRecord {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  additionalRoles?: UserRole[];
  status: UserStatus;
  capabilityOverrides: Permission[];
  passwordHash: string;
  createdAtUtc: string;
}

interface RefreshTokenRecord {
  userId: string;
  tokenHash: string;
  createdAtMs: number;
  expiresAtMs: number;
  revokedAtMs: number | null;
}

interface GiftWrapDetails {
  style: "signature_ribbon" | "velvet_keepsake";
  label: string;
  fee: number;
  recipientName: string;
  senderName: string;
  message: string;
  hidePrices: boolean;
}

interface LoyaltyBreakdownRow {
  label: string;
  points: number;
}

interface UserLoyaltyState {
  purchasePoints: number;
  welcomePoints: number;
  reviewPoints: number;
}

type LoyaltyTierId = "circle_member" | "atelier_gold" | "maison_prive";

interface OrderItemSummary {
  productId: number;
  name: string;
  quantity: number;
  imageUrl: string;
  unitPrice: number;
}

interface OrderRecord {
  orderNumber: string;
  tenantId: string;
  userId: string | null;
  customerName?: string;
  paymentMethod?: string;
  status: string;
  stageIndex: number;
  deliveryArea: string;
  deliveryZone: "inside_metro" | "outside_metro";
  deliveryZoneId?: string | null;
  deliveryZoneName?: string | null;
  hubName?: string | null;
  estimatedWindow: string;
  courierName: string;
  items: OrderItemSummary[];
  subtotal: number;
  deliveryFee: number;
  giftWrapFee: number;
  discountAmount?: number;
  promoCode?: string | null;
  promoLabel?: string | null;
  total: number;
  giftWrap: GiftWrapDetails | null;
  createdAtUtc: string;
}

const GIFT_WRAP_OPTIONS: Record<
  "none" | "signature_ribbon" | "velvet_keepsake",
  { label: string; fee: number }
> = {
  none: { label: "Standard kraft packing", fee: 0 },
  signature_ribbon: { label: "Signature Ribbon Box", fee: 180 },
  velvet_keepsake: { label: "Velvet Keepsake Chest", fee: 350 },
};

type PromoDiscountType = "percent" | "fixed" | "free_shipping";

interface PromoCodeDefinition {
  code: string;
  label: string;
  description: string;
  discountType: PromoDiscountType;
  discountValue: number;
  maxDiscount: number | null;
  minSubtotal: number;
}

const PROMO_CODE_PATTERN = /^[A-Z0-9_-]{3,24}$/;

const PROMO_CODES: readonly PromoCodeDefinition[] = [
  {
    code: "WELCOME10",
    label: "10% off welcome offer",
    description: "Save 10% (up to ৳500) on orders of ৳500 or more.",
    discountType: "percent",
    discountValue: 10,
    maxDiscount: 500,
    minSubtotal: 500,
  },
  {
    code: "SAVE250",
    label: "৳250 instant savings",
    description: "Flat ৳250 off on orders of ৳1,500 or more.",
    discountType: "fixed",
    discountValue: 250,
    maxDiscount: null,
    minSubtotal: 1500,
  },
  {
    code: "ZIPGRIP15",
    label: "15% off collection edit",
    description: "Save 15% (up to ৳1,000) on orders of ৳2,000 or more.",
    discountType: "percent",
    discountValue: 15,
    maxDiscount: 1000,
    minSubtotal: 2000,
  },
  {
    code: "FREESHIP",
    label: "Free standard delivery",
    description: "Complimentary delivery on orders of ৳1,000 or more.",
    discountType: "free_shipping",
    discountValue: 0,
    maxDiscount: null,
    minSubtotal: 1000,
  },
  {
    code: "GIFT200",
    label: "৳200 gifting privilege",
    description: "Flat ৳200 off orders of ৳1,200 or more.",
    discountType: "fixed",
    discountValue: 200,
    maxDiscount: null,
    minSubtotal: 1200,
  },
];

const PROMO_CODES_BY_CODE = new Map(PROMO_CODES.map((c) => [c.code, c]));

function evaluatePromoCode(
  rawCode: string,
  subtotal: number,
  deliveryFee: number,
  currencySymbol: string
):
  | {
      valid: true;
      code: string;
      message: string;
      coupon: PromoCodeDefinition & { discountAmount: number; deliveryWaived: boolean };
    }
  | {
      valid: false;
      code: string;
      message: string;
      coupon: null;
      minSubtotal?: number;
      shortfall?: number;
    } {
  const normalized = rawCode.trim().toUpperCase();
  if (!normalized || !PROMO_CODE_PATTERN.test(normalized)) {
    return {
      valid: false,
      code: normalized,
      message: "Enter a valid promo code (letters or numbers).",
      coupon: null,
    };
  }

  const def = PROMO_CODES_BY_CODE.get(normalized);
  if (!def) {
    return {
      valid: false,
      code: normalized,
      message: `"${normalized}" is not an active promo code.`,
      coupon: null,
    };
  }

  const safeSubtotal = Math.max(0, Math.round(subtotal));
  if (safeSubtotal < def.minSubtotal) {
    const shortfall = def.minSubtotal - safeSubtotal;
    return {
      valid: false,
      code: normalized,
      message: `Add ${currencySymbol}${shortfall.toLocaleString("en-US")} more to unlock ${def.code}.`,
      coupon: null,
      minSubtotal: def.minSubtotal,
      shortfall,
    };
  }

  let discountAmount = 0;
  let deliveryWaived = false;

  if (def.discountType === "percent") {
    const rawDiscount = Math.round((safeSubtotal * def.discountValue) / 100);
    discountAmount =
      def.maxDiscount !== null ? Math.min(rawDiscount, def.maxDiscount) : rawDiscount;
    discountAmount = Math.min(discountAmount, safeSubtotal);
  } else if (def.discountType === "fixed") {
    discountAmount = Math.min(def.discountValue, safeSubtotal);
  } else if (def.discountType === "free_shipping") {
    discountAmount = Math.max(0, Math.round(deliveryFee));
    deliveryWaived = true;
  }

  const message = deliveryWaived
    ? `${def.code} applied — free standard delivery!`
    : `${def.code} applied — you save ${currencySymbol}${discountAmount.toLocaleString("en-US")}.`;

  return {
    valid: true,
    code: def.code,
    message,
    coupon: {
      ...def,
      discountAmount,
      deliveryWaived,
    },
  };
}

interface ReviewRecord {
  id: string;
  tenantId: string;
  productId: number;
  authorName: string;
  rating: number;
  title: string;
  comment: string;
  verifiedPurchase: boolean;
  createdAtUtc: string;
}

type PriceAlertChannel = "email" | "sms" | "concierge";

interface PriceAlertRecord {
  id: string;
  userId: string;
  tenantId: string;
  productId: number;
  targetPrice: number;
  channel: PriceAlertChannel;
  createdAtUtc: string;
  updatedAtUtc: string;
}

type RestockAlertChannel = "email" | "sms";

interface RestockAlertRecord {
  id: string;
  tenantId: string;
  productId: number;
  userId: string | null;
  channel: RestockAlertChannel;
  contact: string;
  maskedContact: string;
  quantity: number;
  createdAtUtc: string;
}

interface TenantScopedRequest extends Request {
  tenantId?: string;
}

// ---------------------------------------------------------------------------
// Seed Data (mirrors backend/ZipGrip.Api/Data/SeedData.cs)
// ---------------------------------------------------------------------------

const DHAKA_HUB: HubDto = {
  id: "hub_dhaka_central",
  name: "Dhaka Central Hub",
  city: "Dhaka",
  regionLabel: "Dhaka City",
  address: "House 12, Road 5, Gulshan 1, Dhaka 1212",
  timezone: "Asia/Dhaka",
  operatingHours: "8:00 AM – 10:00 PM",
  sameDayCutoff: "18:00",
  active: true,
  revision: 1,
  zones: [
    {
      id: "dhaka-gulshan-banani",
      name: "Gulshan · Banani · Baridhara",
      areas: ["Gulshan", "Banani", "Baridhara", "Niketan"],
      deliveryFee: 80,
      etaMinMinutes: 45,
      etaMaxMinutes: 90,
      sameDayCutoff: "18:00",
      active: true,
      special: true,
    },
    {
      id: "dhaka-dhanmondi",
      name: "Dhanmondi · Mohammadpur",
      areas: ["Dhanmondi", "Lalmatia", "Mohammadpur", "Jigatola"],
      deliveryFee: 80,
      etaMinMinutes: 60,
      etaMaxMinutes: 120,
      sameDayCutoff: "18:00",
      active: true,
      special: true,
    },
    {
      id: "dhaka-mirpur",
      name: "Mirpur · Kafrul",
      areas: ["Mirpur", "Pallabi", "Kafrul", "Shewrapara"],
      deliveryFee: 90,
      etaMinMinutes: 90,
      etaMaxMinutes: 150,
      sameDayCutoff: "17:00",
      active: true,
      special: true,
    },
    {
      id: "dhaka-uttara",
      name: "Uttara · Airport",
      areas: ["Uttara", "Airport", "Khilkhet", "Nikunja"],
      deliveryFee: 100,
      etaMinMinutes: 90,
      etaMaxMinutes: 150,
      sameDayCutoff: "17:00",
      active: true,
      special: true,
    },
    {
      id: "dhaka-motijheel",
      name: "Motijheel · Old Dhaka",
      areas: ["Motijheel", "Dilkusha", "Wari", "Old Dhaka"],
      deliveryFee: 90,
      etaMinMinutes: 90,
      etaMaxMinutes: 150,
      sameDayCutoff: "16:30",
      active: true,
      special: true,
    },
    {
      id: "dhaka-badda",
      name: "Badda · Rampura",
      areas: ["Badda", "Rampura", "Khilgaon", "Hatirjheel"],
      deliveryFee: 90,
      etaMinMinutes: 60,
      etaMaxMinutes: 120,
      sameDayCutoff: "18:00",
      active: true,
      special: true,
    },
  ],
};

const CHATTOGRAM_HUB: HubDto = {
  id: "hub_chattogram_central",
  name: "Chattogram Central Hub",
  city: "Chattogram",
  regionLabel: "Chattogram City",
  address: "Plot 7, CDA Avenue, Nasirabad, Chattogram 4000",
  timezone: "Asia/Dhaka",
  operatingHours: "9:00 AM – 9:00 PM",
  sameDayCutoff: "17:00",
  active: true,
  revision: 1,
  zones: [
    {
      id: "ctg-khulshi",
      name: "Khulshi · Nasirabad",
      areas: ["Khulshi", "Nasirabad", "Panchlaish"],
      deliveryFee: 90,
      etaMinMinutes: 60,
      etaMaxMinutes: 120,
      sameDayCutoff: "17:00",
      active: true,
      special: true,
    },
    {
      id: "ctg-agrabad",
      name: "Agrabad · Halishahar",
      areas: ["Agrabad", "GEC", "Halishahar"],
      deliveryFee: 90,
      etaMinMinutes: 90,
      etaMaxMinutes: 150,
      sameDayCutoff: "16:30",
      active: true,
      special: true,
    },
    {
      id: "ctg-akbarshah",
      name: "Akbarshah · Chandgaon",
      areas: ["Akbarshah", "Chandgaon", "Bahaddarhat"],
      deliveryFee: 100,
      etaMinMinutes: 90,
      etaMaxMinutes: 150,
      sameDayCutoff: "16:30",
      active: true,
      special: true,
    },
  ],
};

const TENANTS: TenantConfigDto[] = [
  {
    id: "zipgrip-dhaka",
    name: "ZipGrip Dhaka",
    regionLabel: "Dhaka City",
    currencyCode: "BDT",
    currencySymbol: "৳",
    announcement: "A LITTLE MORE LIFE, IN EVERY LITTLE THING.",
    deliveryFees: { insideMetro: 80, outsideMetro: 130 },
    features: {
      bundles_enabled: true,
      express_delivery_enabled: true,
      companion_chat_enabled: true,
      multi_hub_enabled: MULTI_HUB_ENABLED,
    },
    hub: DHAKA_HUB,
  },
  {
    id: "zipgrip-chattogram",
    name: "ZipGrip Chattogram",
    regionLabel: "Chattogram City",
    currencyCode: "BDT",
    currencySymbol: "৳",
    announcement: "A LITTLE MORE LIFE, IN EVERY LITTLE THING — CHATTOGRAM & NATIONWIDE.",
    deliveryFees: { insideMetro: 90, outsideMetro: 140 },
    features: {
      bundles_enabled: false,
      express_delivery_enabled: false,
      companion_chat_enabled: true,
      multi_hub_enabled: MULTI_HUB_ENABLED,
    },
    hub: CHATTOGRAM_HUB,
  },
];

const TENANTS_BY_ID = new Map<string, TenantConfigDto>(TENANTS.map((t) => [t.id, t]));

function findActiveHubZone(tenantId: string, zoneId: string): DeliveryZoneDto | null {
  const hub = TENANTS_BY_ID.get(tenantId)?.hub;
  if (!hub || !hub.active) return null;
  return hub.zones.find((zone) => zone.id === zoneId && zone.active) ?? null;
}

function formatZoneEtaWindow(zone: DeliveryZoneDto): string {
  return `${zone.etaMinMinutes}–${zone.etaMaxMinutes} minutes (same-day)`;
}

const CATALOG_ROWS: ReadonlyArray<
  readonly [string, string, string, string, number, string, string]
> = [
  [
    "dutch-process-cocoa-powder",
    "Dutch Process Cocoa Powder",
    "gourmet",
    "Baking",
    850,
    "Baker's favourite",
    "Velvety, deeply roasted cocoa powder ideal for fudge brownies, layer cakes and hot chocolate.",
  ],
  [
    "dark-chocolate-chips",
    "Dark Chocolate Chips",
    "gourmet",
    "Baking",
    1250,
    "Kitchen essential",
    "60% single-origin dark chocolate baking chips with a clean, balanced melt.",
  ],
  [
    "madagascar-vanilla-extract",
    "Madagascar Vanilla Extract",
    "gourmet",
    "Ingredients",
    950,
    "Baking pick",
    "Small-batch pure vanilla extract steeped for warm, aromatic cakes and custards.",
  ],
  [
    "ceremonial-matcha-green-tea",
    "Ceremonial Matcha Green Tea",
    "gourmet",
    "Tea & Drinks",
    1100,
    "Daily ritual",
    "Stone-ground shade-grown matcha for smooth morning lattes and whisked tea.",
  ],
  [
    "hydrating-face-serum",
    "Hydrating Face Serum",
    "beauty",
    "Skincare",
    1850,
    "Daily care",
    "Lightweight hyaluronic and botanical serum formulated for lasting daily hydration.",
  ],
  [
    "nourishing-face-cream",
    "Nourishing Face Cream",
    "beauty",
    "Skincare",
    2200,
    "Self-care",
    "Rich ceramide barrier cream that restores softness through every season.",
  ],
  [
    "signature-eau-de-parfum",
    "Signature Eau de Parfum",
    "beauty",
    "Fragrance",
    4200,
    "A little luxury",
    "Warm bergamot, white jasmine and cedarwood notes crafted for day-to-evening wear.",
  ],
  [
    "everyday-leather-tote",
    "Everyday Leather Tote",
    "style",
    "Bags",
    4800,
    "Timeless",
    "Supple full-grain carryall with interior laptop sleeve for workdays and weekends.",
  ],
  [
    "leather-card-holder",
    "Leather Card Holder",
    "style",
    "Leather Goods",
    1450,
    "Little detail",
    "Slim vegetable-tanned card sleeve with four quick-access slots and centre pocket.",
  ],
  [
    "mulberry-silk-scarf",
    "Mulberry Silk Scarf",
    "style",
    "Accessories",
    1950,
    "Style note",
    "Hand-rolled pure silk square designed to drape effortlessly with any outfit.",
  ],
  [
    "botanical-scented-candle",
    "Botanical Scented Candle",
    "living",
    "Wellbeing",
    1350,
    "Home ritual",
    "Hand-poured soy wax candle infused with fig leaf and warm amber (45-hour burn).",
  ],
  [
    "ceramic-serving-bowl",
    "Ceramic Serving Bowl",
    "living",
    "Table & Kitchen",
    1750,
    "Thoughtful detail",
    "Speckled stoneware bowl glazed by hand for family-style salads and warm pastas.",
  ],
  [
    "washed-linen-table-runner",
    "Washed Linen Table Runner",
    "living",
    "Home Decor",
    2250,
    "Home edit",
    "Soft European flax linen runner pre-washed for a relaxed, inviting dining table.",
  ],
  [
    "newborn-organic-cotton-set",
    "Newborn Organic Cotton Set",
    "momkids",
    "Baby Care",
    1950,
    "Little beginnings",
    "Breathable GOTS-certified muslin swaddle, cap and mittens tailored for ages 0–6 months.",
  ],
  [
    "moms-organiser-tote",
    "Mom's Organiser Tote",
    "momkids",
    "Mom's Corner",
    2650,
    "Made for busy days",
    "Spacious structured carryall with wipe-clean lining and insulated bottle pockets.",
  ],
  [
    "wooden-learning-blocks",
    "Wooden Learning Blocks",
    "momkids",
    "Learning",
    1250,
    "Curious little minds",
    "Smooth beechwood stacking blocks finished with child-safe water-based paints (ages 18m+).",
  ],
  [
    "kids-creative-activity-set",
    "Kids Creative Activity Set",
    "momkids",
    "Kids & Play",
    1450,
    "Play & discover",
    "Screen-free drawing, craft paper and washable beeswax crayon kit for ages 3+.",
  ],
  [
    "family-memory-journal",
    "Family Memory Journal",
    "momkids",
    "Family Gifts",
    950,
    "Keep the moments",
    "Linen-bound archival journal with guided prompts for milestones and family letters.",
  ],
  [
    "fresh-seasonal-bouquet",
    "Fresh Seasonal Bouquet",
    "gifting",
    "Flowers",
    1850,
    "Make it special",
    "Hand-tied morning harvest stems wrapped in kraft paper with a handwritten note card.",
  ],
  [
    "luxury-gift-box",
    "Luxury Gift Box",
    "gifting",
    "Gift Boxes",
    2500,
    "Gift favourite",
    "Ribbon-tied keepsake box pairing a soy candle, artisanal chocolate and custom greeting.",
  ],
  [
    "celebration-hamper",
    "Celebration Hamper",
    "gifting",
    "Celebrations",
    3500,
    "Share the joy",
    "Festive woven hamper curated with gourmet treats, tea and home fragrance accents.",
  ],
];

const DEFAULT_OUT_OF_STOCK_SLUGS = new Set([
  "mulberry-silk-scarf",
  "washed-linen-table-runner",
]);

const DEFAULT_LOW_STOCK_SLUGS: Record<string, { onHandQty: number; reservedQty: number; threshold: number }> = {
  "artisanal-honey-jar": { onHandQty: 5, reservedQty: 1, threshold: 6 },
  "hydrating-face-serum": { onHandQty: 4, reservedQty: 1, threshold: 6 },
  "ceramic-serving-bowl": { onHandQty: 6, reservedQty: 2, threshold: 6 },
  "luxury-gift-box": { onHandQty: 5, reservedQty: 0, threshold: 6 },
};

function computeAvailableQty(product: Pick<ProductRecord, "onHandQty" | "reservedQty">): number {
  return Math.max(0, product.onHandQty - product.reservedQty);
}

function computeStockStatus(
  product: Pick<ProductRecord, "onHandQty" | "reservedQty" | "lowStockThreshold">
): "in_stock" | "low_stock" | "out_of_stock" {
  const available = computeAvailableQty(product);
  if (available <= 0) return "out_of_stock";
  if (available <= product.lowStockThreshold) return "low_stock";
  return "in_stock";
}

function buildCatalog(idOffset: number, tenantId: string): ProductRecord[] {
  return CATALOG_ROWS.map(([slug, name, categoryId, subcategory, price, tag, description], i) => {
    const isOut = DEFAULT_OUT_OF_STOCK_SLUGS.has(slug);
    const lowPreset = DEFAULT_LOW_STOCK_SLUGS[slug];
    const hash = [...`${tenantId}:${slug}`].reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) % 997, 7);
    const onHandQty = isOut ? 0 : lowPreset ? lowPreset.onHandQty : 14 + (hash % 28);
    const reservedQty = isOut ? 0 : lowPreset ? lowPreset.reservedQty : hash % 4;
    const lowStockThreshold = lowPreset ? lowPreset.threshold : 6;
    const available = Math.max(0, onHandQty - reservedQty);
    return {
      id: idOffset + i + 1,
      tenantId,
      slug,
      name,
      categoryId,
      subcategory,
      price,
      tag,
      imageUrl: `/assets/products/${slug}.webp`,
      description,
      inStock: available > 0,
      onHandQty,
      reservedQty,
      lowStockThreshold,
    };
  });
}

const PRODUCTS: ProductRecord[] = [
  ...buildCatalog(0, "zipgrip-dhaka"),
  ...buildCatalog(100, "zipgrip-chattogram"),
];

const BUNDLES: BundleRecord[] = [
  {
    tenantId: "zipgrip-dhaka",
    id: "bundle-weekend-baker",
    name: "The Weekend Baker Trio",
    subtitle: "Cocoa Powder + Dark Chocolate Chips + Madagascar Vanilla",
    description:
      "Everything you need for bakery-grade brownies and celebration cakes at home.",
    imageUrl: "/assets/bundles/weekend-baker.webp",
    productIds: [1, 2, 3],
    bundlePrice: 2650,
    compareAtPrice: 3050,
    badge: "Save 13%",
  },
  {
    tenantId: "zipgrip-dhaka",
    id: "bundle-evening-ritual",
    name: "Evening Unwind Ritual",
    subtitle: "Hydrating Face Serum + Nourishing Cream + Botanical Candle",
    description:
      "A restorative skincare and ambient fragrance pairing curated for quiet nights in.",
    imageUrl: "/assets/bundles/evening-ritual.webp",
    productIds: [5, 6, 11],
    bundlePrice: 4650,
    compareAtPrice: 5400,
    badge: "Save 14%",
  },
  {
    tenantId: "zipgrip-dhaka",
    id: "bundle-new-arrival",
    name: "New Arrival Welcome Gift",
    subtitle: "Organic Cotton Set + Family Memory Journal + Seasonal Bouquet",
    description: "Thoughtfully wrapped keepsakes for welcoming a little one home.",
    imageUrl: "/assets/bundles/new-arrival.webp",
    productIds: [14, 18, 19],
    bundlePrice: 4150,
    compareAtPrice: 4750,
    badge: "Save 13%",
  },
];

// ---------------------------------------------------------------------------
// Crypto & Auth Helpers
// ---------------------------------------------------------------------------

const configuredJwtKey = process.env.JWT_SIGNING_KEY?.trim() ?? "";
if (IS_PRODUCTION && configuredJwtKey.length < 32) {
  console.warn(
    "[security] JWT_SIGNING_KEY is missing or shorter than 32 characters. Using an ephemeral key: " +
      "sessions will be invalidated on every restart and will not work across replicas."
  );
}
const JWT_SECRET =
  configuredJwtKey.length >= 32 ? Buffer.from(configuredJwtKey, "utf-8") : crypto.randomBytes(32);

const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const REFRESH_COOKIE_NAME = "zipgrip_refresh";
const REFRESH_COOKIE_PATH = "/api/v1/auth";

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(password, salt, 32);
  return `scrypt$${salt.toString("base64url")}$${derived.toString("base64url")}`;
}

const DUMMY_PASSWORD_HASH = hashPassword(crypto.randomBytes(24).toString("base64url"));

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const saltPart = parts[1];
  const hashPart = parts[2];
  if (!saltPart || !hashPart) return false;
  const salt = Buffer.from(saltPart, "base64url");
  const expected = Buffer.from(hashPart, "base64url");
  const derived = crypto.scryptSync(password, salt, expected.length);
  return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
}

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token, "utf-8").digest("hex");
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input).toString("base64url");
}

function createJwt(user: UserRecord): { token: string; expiresAtUtc: string } {
  const nowSec = Math.floor(Date.now() / 1000);
  const expSec = nowSec + ACCESS_TOKEN_TTL_SECONDS;
  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = base64UrlEncode(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      name: user.fullName,
      role: user.role,
      iss: "zipgrip-api",
      aud: "zipgrip-web",
      iat: nowSec,
      exp: expSec,
    })
  );
  const signingInput = `${header}.${payload}`;
  const sig = crypto.createHmac("sha256", JWT_SECRET).update(signingInput).digest("base64url");
  return {
    token: `${signingInput}.${sig}`,
    expiresAtUtc: new Date(expSec * 1000).toISOString(),
  };
}

function verifyJwt(token: string): { sub: string } | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts;
  if (!header || !payload || !signature) return null;
  const expectedSig = crypto
    .createHmac("sha256", JWT_SECRET)
    .update(`${header}.${payload}`)
    .digest();
  const actualSig = Buffer.from(signature, "base64url");
  if (actualSig.length !== expectedSig.length || !crypto.timingSafeEqual(actualSig, expectedSig)) {
    return null;
  }
  try {
    const decodedHeader = JSON.parse(Buffer.from(header, "base64url").toString("utf-8")) as {
      alg?: unknown;
    };
    if (decodedHeader.alg !== "HS256") return null;
  } catch {
    return null;
  }
  try {
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf-8")) as {
      sub?: unknown;
      exp?: unknown;
      iss?: unknown;
      aud?: unknown;
    };
    if (typeof decoded.sub !== "string" || typeof decoded.exp !== "number") return null;
    if (decoded.iss !== "zipgrip-api" || decoded.aud !== "zipgrip-web") return null;
    if (decoded.exp * 1000 <= Date.now()) return null;
    return { sub: decoded.sub };
  } catch {
    return null;
  }
}

function parseCookies(req: Request): Record<string, string> {
  const raw = req.headers.cookie;
  if (!raw) return {};
  const result: Record<string, string> = {};
  for (const pair of raw.split(";")) {
    const idx = pair.indexOf("=");
    if (idx <= 0) continue;
    const key = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      // Ignore malformed percent-encoding instead of failing the request.
      result[key] = val;
    }
  }
  return result;
}

function isSecureRequest(req: Request): boolean {
  if (TRUST_PROXY_HOPS > 0) {
    const forwardedProto = req.headers["x-forwarded-proto"];
    if (typeof forwardedProto === "string" && forwardedProto.split(",")[0]?.trim() === "https") {
      return true;
    }
  }
  return req.secure || req.protocol === "https";
}

function getAppUrl(req?: Request): string {
  const configured = process.env.APP_URL?.trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, "");
  }
  if (req) {
    const rawHost =
      (TRUST_PROXY_HOPS > 0 && typeof req.headers["x-forwarded-host"] === "string"
        ? req.headers["x-forwarded-host"].split(",")[0]?.trim()
        : undefined) ?? req.headers.host;
    if (rawHost && /^[A-Za-z0-9.\-:[\]]+$/.test(rawHost)) {
      const proto = isSecureRequest(req) ? "https" : "http";
      return `${proto}://${rawHost}`;
    }
  }
  return "http://localhost:3000";
}

function getOAuthCallbackUrl(req?: Request): string {
  return `${getAppUrl(req)}/auth/callback`;
}

function setRefreshCookie(req: Request, res: Response, token: string, expiresAtMs: number): void {
  const secure = isSecureRequest(req);
  const parts = [
    `${REFRESH_COOKIE_NAME}=${encodeURIComponent(token)}`,
    `Path=${REFRESH_COOKIE_PATH}`,
    `Expires=${new Date(expiresAtMs).toUTCString()}`,
    "HttpOnly",
  ];
  if (secure) {
    parts.push("Secure", "SameSite=None");
  } else {
    parts.push("SameSite=Lax");
  }
  res.append("Set-Cookie", parts.join("; "));
}

function clearRefreshCookie(req: Request, res: Response): void {
  const secure = isSecureRequest(req);
  const parts = [
    `${REFRESH_COOKIE_NAME}=`,
    `Path=${REFRESH_COOKIE_PATH}`,
    "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
    "Max-Age=0",
    "HttpOnly",
  ];
  if (secure) {
    parts.push("Secure", "SameSite=None");
  } else {
    parts.push("SameSite=Lax");
  }
  res.append("Set-Cookie", parts.join("; "));
}

function verifySameOriginForCookiePost(req: Request): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  const host =
    (TRUST_PROXY_HOPS > 0
      ? (req.headers["x-forwarded-host"] as string | undefined)
      : undefined) ?? req.headers.host;
  try {
    const parsedOrigin = new URL(origin);
    const configuredAppUrl = process.env.APP_URL?.trim();
    if (configuredAppUrl && /^https?:\/\//i.test(configuredAppUrl)) {
      const configuredOrigin = new URL(configuredAppUrl).origin;
      if (parsedOrigin.origin === configuredOrigin) return true;
    }
    if (!host) return false;
    const expectedHost = host.split(",")[0]?.trim();
    return parsedOrigin.host === expectedHost;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// In-Memory State (seeded cleanly on startup)
// ---------------------------------------------------------------------------

const usersById = new Map<string, UserRecord>();
const usersByEmail = new Map<string, UserRecord>();
const oauthIdentities = new Map<string, string>();
const refreshTokensByHash = new Map<string, RefreshTokenRecord>();
const cartsByKey = new Map<string, CartLineDto[]>();
const userCartsByKey = new Map<string, CartLineDto[]>();
const passwordResetTokensByHash = new Map<
  string,
  { userId: string; expiresAtMs: number }
>();
const ordersByNumber = new Map<string, OrderRecord>();
const reviewsByKey = new Map<string, ReviewRecord[]>();
const loyaltyByUserId = new Map<string, UserLoyaltyState>();
const priceAlertsByKey = new Map<string, PriceAlertRecord>();
const restockAlertsByKey = new Map<string, RestockAlertRecord>();
const circleSubscribers = new Map<string, { email: string; tenantId: string; subscribedAtUtc: string }>();
const reviewRewardKeys = new Set<string>();
const auditLogs: PgAuditLogRecord[] = [];

function recordAuditLog(entry: {
  tenantId: string;
  actor: UserRecord;
  action: string;
  targetType: PgAuditLogRecord["targetType"];
  targetId: string;
  targetLabel: string;
  reason?: string;
  metadata?: Record<string, unknown>;
}): PgAuditLogRecord {
  const record: PgAuditLogRecord = {
    id: `aud_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`,
    tenantId: entry.tenantId,
    actorId: entry.actor.id,
    actorName: entry.actor.fullName,
    actorRole: entry.actor.role,
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId,
    targetLabel: entry.targetLabel,
    reason: (entry.reason ?? "").trim().slice(0, 240),
    metadata: entry.metadata ?? {},
    createdAtUtc: new Date().toISOString(),
  };
  auditLogs.unshift(record);
  if (auditLogs.length > 2000) auditLogs.length = 2000;
  return record;
}

// ---------------------------------------------------------------------------
// Secondary In-Memory Indexes (avoid repeated linear scans on hot routes)
// ---------------------------------------------------------------------------

const productsByTenant = new Map<string, ProductRecord[]>();
const productsById = new Map<string, ProductRecord>();
const productsBySlug = new Map<string, ProductRecord>();
const bundlesByTenant = new Map<string, BundleRecord[]>();
const inStockProductIdsByTenant = new Map<string, Set<number>>();
const ordersByTenant = new Map<string, OrderRecord[]>();
const ordersByUser = new Map<string, OrderRecord[]>();
const orderCountByUser = new Map<string, number>();
const purchasedProductKeys = new Set<string>();
const priceAlertsByUserTenant = new Map<string, PriceAlertRecord[]>();
const restockAlertsByProduct = new Map<string, RestockAlertRecord[]>();
const circleSubscribersByTenant = new Map<string, Set<string>>();
const reviewSummaryCache = new Map<string, ReturnType<typeof buildReviewSummary>>();

function getTenantProducts(tenantId: string): ProductRecord[] {
  return productsByTenant.get(tenantId) ?? [];
}

function getTenantBundles(tenantId: string): BundleRecord[] {
  return bundlesByTenant.get(tenantId) ?? [];
}

function getProductById(tenantId: string, productId: number): ProductRecord | undefined {
  return productsById.get(`${tenantId}:${productId}`);
}

function getProductBySlug(tenantId: string, slug: string): ProductRecord | undefined {
  return productsBySlug.get(`${tenantId}:${slug}`);
}

function getTenantOrders(tenantId: string): OrderRecord[] {
  return ordersByTenant.get(tenantId) ?? [];
}

function hasUserPurchasedProduct(tenantId: string, userId: string, productId: number): boolean {
  return purchasedProductKeys.has(`${tenantId}:${userId}:${productId}`);
}

function indexOrderCreated(order: OrderRecord): void {
  const tenantOrders = ordersByTenant.get(order.tenantId) ?? [];
  tenantOrders.unshift(order);
  ordersByTenant.set(order.tenantId, tenantOrders);

  if (!order.userId) return;
  const userKey = `${order.tenantId}:${order.userId}`;
  const userOrders = ordersByUser.get(userKey) ?? [];
  userOrders.unshift(order);
  ordersByUser.set(userKey, userOrders);
  orderCountByUser.set(order.userId, (orderCountByUser.get(order.userId) ?? 0) + 1);
  for (const item of order.items) {
    purchasedProductKeys.add(`${order.tenantId}:${order.userId}:${item.productId}`);
  }
}

function indexPriceAlert(record: PriceAlertRecord): void {
  const bucketKey = `${record.userId}:${record.tenantId}`;
  const bucket = priceAlertsByUserTenant.get(bucketKey) ?? [];
  const idx = bucket.findIndex((entry) => entry.id === record.id);
  if (idx >= 0) bucket[idx] = record;
  else bucket.push(record);
  priceAlertsByUserTenant.set(bucketKey, bucket);
}

function removePriceAlertFromIndex(record: PriceAlertRecord): void {
  const bucketKey = `${record.userId}:${record.tenantId}`;
  const bucket = priceAlertsByUserTenant.get(bucketKey);
  if (!bucket) return;
  const next = bucket.filter((entry) => entry.id !== record.id);
  if (next.length > 0) priceAlertsByUserTenant.set(bucketKey, next);
  else priceAlertsByUserTenant.delete(bucketKey);
}

function indexRestockAlert(record: RestockAlertRecord): void {
  const bucketKey = `${record.tenantId}:${record.productId}`;
  const bucket = restockAlertsByProduct.get(bucketKey) ?? [];
  const idx = bucket.findIndex((entry) => entry.id === record.id);
  if (idx >= 0) bucket[idx] = record;
  else bucket.push(record);
  restockAlertsByProduct.set(bucketKey, bucket);
}

function getReviewSummary(key: string) {
  let summary = reviewSummaryCache.get(key);
  if (!summary) {
    summary = buildReviewSummary(reviewsByKey.get(key) ?? []);
    reviewSummaryCache.set(key, summary);
  }
  return summary;
}

function rebuildSecondaryIndexes(): void {
  productsByTenant.clear();
  productsById.clear();
  productsBySlug.clear();
  bundlesByTenant.clear();
  inStockProductIdsByTenant.clear();
  for (const product of PRODUCTS) {
    const list = productsByTenant.get(product.tenantId) ?? [];
    list.push(product);
    productsByTenant.set(product.tenantId, list);
    productsById.set(`${product.tenantId}:${product.id}`, product);
    productsBySlug.set(`${product.tenantId}:${product.slug}`, product);
    if (product.inStock) {
      const ids = inStockProductIdsByTenant.get(product.tenantId) ?? new Set<number>();
      ids.add(product.id);
      inStockProductIdsByTenant.set(product.tenantId, ids);
    }
  }
  for (const list of productsByTenant.values()) {
    list.sort((a, b) => a.id - b.id);
  }
  for (const bundle of BUNDLES) {
    const list = bundlesByTenant.get(bundle.tenantId) ?? [];
    list.push(bundle);
    bundlesByTenant.set(bundle.tenantId, list);
  }
  for (const list of bundlesByTenant.values()) {
    list.sort((a, b) => a.id.localeCompare(b.id));
  }

  ordersByTenant.clear();
  ordersByUser.clear();
  orderCountByUser.clear();
  purchasedProductKeys.clear();
  const allOrders = [...ordersByNumber.values()].sort((a, b) =>
    b.createdAtUtc.localeCompare(a.createdAtUtc)
  );
  for (const order of allOrders) {
    const list = ordersByTenant.get(order.tenantId) ?? [];
    list.push(order);
    ordersByTenant.set(order.tenantId, list);
    if (order.userId) {
      const userKey = `${order.tenantId}:${order.userId}`;
      const userList = ordersByUser.get(userKey) ?? [];
      userList.push(order);
      ordersByUser.set(userKey, userList);
      orderCountByUser.set(order.userId, (orderCountByUser.get(order.userId) ?? 0) + 1);
      for (const item of order.items) {
        purchasedProductKeys.add(`${order.tenantId}:${order.userId}:${item.productId}`);
      }
    }
  }

  priceAlertsByUserTenant.clear();
  for (const record of priceAlertsByKey.values()) indexPriceAlert(record);

  restockAlertsByProduct.clear();
  for (const record of restockAlertsByKey.values()) indexRestockAlert(record);

  circleSubscribersByTenant.clear();
  for (const record of circleSubscribers.values()) {
    const emails = circleSubscribersByTenant.get(record.tenantId) ?? new Set<string>();
    emails.add(record.email);
    circleSubscribersByTenant.set(record.tenantId, emails);
  }

  reviewSummaryCache.clear();
}

// ---------------------------------------------------------------------------
// Durable idempotency records (replayed for repeated Idempotency-Key headers)
// ---------------------------------------------------------------------------

interface IdempotencyEntry {
  fingerprint: string;
  state: "pending" | "complete";
  statusCode?: number;
  body?: string;
  contentType?: string;
  location?: string;
  createdAtMs: number;
}

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_.:-]{8,128}$/;
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
const idempotencyStore = new Map<string, IdempotencyEntry>();

// Revision counters invalidate cached public responses immediately after mutations.
let catalogRevision = 1;
let reviewRevision = 1;
let orderRevision = 1;
let hubRevision = 1;

// ---------------------------------------------------------------------------
// Permanent PostgreSQL Persistence (with optional DATA_FILE JSON compatibility)
// ---------------------------------------------------------------------------

const DATA_FILE = process.env.DATA_FILE?.trim() ?? "";
let pgStore: PostgresStore | null = null;
let pgPersistInFlight: Promise<void> | null = null;
let pgPersistQueued = false;

interface PersistedState {
  version: 1;
  savedAtUtc: string;
  users: UserRecord[];
  oauthIdentities: Array<[string, string]>;
  refreshTokens: RefreshTokenRecord[];
  carts: Array<[string, CartLineDto[]]>;
  userCarts: Array<[string, CartLineDto[]]>;
  passwordResetTokens: Array<[string, { userId: string; expiresAtMs: number }]>;
  orders: OrderRecord[];
  reviews: Array<[string, ReviewRecord[]]>;
  loyalty: Array<[string, UserLoyaltyState]>;
  priceAlerts: Array<[string, PriceAlertRecord]>;
  restockAlerts: Array<[string, RestockAlertRecord]>;
  circleSubscribers: Array<[string, { email: string; tenantId: string; subscribedAtUtc: string }]>;
  reviewRewardKeys: string[];
  hubOverrides?: Array<{
    tenantId: string;
    zoneId: string;
    active?: boolean;
    deliveryFee?: number;
  }>;
  idempotency?: Array<[string, IdempotencyEntry]>;
  auditLogs?: PgAuditLogRecord[];
  productOverrides: Array<{
    id: number;
    tenantId: string;
    price: number;
    tag: string;
    inStock: boolean;
    onHandQty?: number;
    reservedQty?: number;
    lowStockThreshold?: number;
  }>;
}

function applyHydratedState(state: Partial<PersistedState> | HydratedPgState): void {
  const productsLookup = new Map<string, ProductRecord>(
    PRODUCTS.map((p) => [`${p.tenantId}:${p.id}`, p])
  );

  for (const rawUser of Array.isArray(state.users) ? state.users : []) {
    if (!rawUser || typeof rawUser.id !== "string" || typeof rawUser.email !== "string") continue;
    const u: UserRecord = {
      id: rawUser.id,
      fullName: rawUser.fullName,
      email: rawUser.email,
      role: isUserRole(rawUser.role) ? rawUser.role : "customer",
      status: isUserStatus((rawUser as Partial<UserRecord>).status)
        ? ((rawUser as Partial<UserRecord>).status as UserStatus)
        : "active",
      capabilityOverrides: sanitizeCapabilityOverrides(
        (rawUser as Partial<UserRecord>).capabilityOverrides
      ),
      passwordHash: rawUser.passwordHash,
      createdAtUtc: rawUser.createdAtUtc,
    };
    usersById.set(u.id, u);
    usersByEmail.set(u.email.toLowerCase(), u);
  }
  for (const [k, v] of Array.isArray(state.oauthIdentities) ? state.oauthIdentities : []) {
    if (typeof k === "string" && typeof v === "string") oauthIdentities.set(k, v);
  }
  for (const t of Array.isArray(state.refreshTokens) ? state.refreshTokens : []) {
    if (t && typeof t.tokenHash === "string") refreshTokensByHash.set(t.tokenHash, t);
  }
  for (const [k, v] of Array.isArray(state.carts) ? state.carts : []) {
    if (typeof k === "string" && Array.isArray(v)) cartsByKey.set(k, v);
  }
  for (const [k, v] of Array.isArray(state.userCarts) ? state.userCarts : []) {
    if (typeof k === "string" && Array.isArray(v)) userCartsByKey.set(k, v);
  }
  for (const [k, v] of Array.isArray(state.passwordResetTokens) ? state.passwordResetTokens : []) {
    if (typeof k === "string" && v && typeof v.userId === "string") {
      passwordResetTokensByHash.set(k, v);
    }
  }
  for (const o of Array.isArray(state.orders) ? state.orders : []) {
    if (o && typeof o.orderNumber === "string") ordersByNumber.set(o.orderNumber, o);
  }
  for (const [k, v] of Array.isArray(state.reviews) ? state.reviews : []) {
    if (typeof k === "string" && Array.isArray(v)) reviewsByKey.set(k, v);
  }
  for (const [k, v] of Array.isArray(state.loyalty) ? state.loyalty : []) {
    if (typeof k === "string" && v) loyaltyByUserId.set(k, v);
  }
  for (const [k, v] of Array.isArray(state.priceAlerts) ? state.priceAlerts : []) {
    if (typeof k === "string" && v) priceAlertsByKey.set(k, v);
  }
  for (const [k, v] of Array.isArray(state.restockAlerts) ? state.restockAlerts : []) {
    if (typeof k === "string" && v) restockAlertsByKey.set(k, v);
  }
  for (const [k, v] of Array.isArray(state.circleSubscribers) ? state.circleSubscribers : []) {
    if (typeof k === "string" && v) circleSubscribers.set(k, v);
  }
  for (const k of Array.isArray(state.reviewRewardKeys) ? state.reviewRewardKeys : []) {
    if (typeof k === "string") reviewRewardKeys.add(k);
  }
  for (const o of Array.isArray(state.productOverrides) ? state.productOverrides : []) {
    const product = productsLookup.get(`${o.tenantId}:${o.id}`);
    if (!product) continue;
    if (Number.isFinite(o.price) && o.price > 0) product.price = Math.round(o.price);
    if (typeof o.tag === "string" && o.tag.trim()) product.tag = o.tag.trim();
    if (typeof o.onHandQty === "number" && Number.isFinite(o.onHandQty) && o.onHandQty >= 0) {
      product.onHandQty = Math.round(o.onHandQty);
    }
    if (typeof o.reservedQty === "number" && Number.isFinite(o.reservedQty) && o.reservedQty >= 0) {
      product.reservedQty = Math.round(o.reservedQty);
    }
    if (
      typeof o.lowStockThreshold === "number" &&
      Number.isFinite(o.lowStockThreshold) &&
      o.lowStockThreshold >= 0
    ) {
      product.lowStockThreshold = Math.round(o.lowStockThreshold);
    }
    if (typeof o.inStock === "boolean") {
      product.inStock = o.inStock;
      if (!o.inStock && computeAvailableQty(product) > 0 && o.onHandQty === undefined) {
        product.onHandQty = product.reservedQty;
      }
    } else {
      product.inStock = computeAvailableQty(product) > 0;
    }
  }
  if (Array.isArray(state.auditLogs)) {
    const existingIds = new Set(auditLogs.map((a) => a.id));
    for (const row of state.auditLogs) {
      if (!row || typeof row.id !== "string" || existingIds.has(row.id)) continue;
      auditLogs.push(row);
      existingIds.add(row.id);
    }
    auditLogs.sort((a, b) => b.createdAtUtc.localeCompare(a.createdAtUtc));
    if (auditLogs.length > 2000) auditLogs.length = 2000;
  }
  for (const override of Array.isArray(state.hubOverrides) ? state.hubOverrides : []) {
    const hub = override && TENANTS_BY_ID.get(override.tenantId)?.hub;
    const zone = hub?.zones.find((z) => z.id === override.zoneId);
    if (!hub || !zone) continue;
    let changed = false;
    if (typeof override.active === "boolean" && zone.active !== override.active) {
      zone.active = override.active;
      changed = true;
    }
    if (
      Number.isFinite(override.deliveryFee) &&
      (override.deliveryFee as number) > 0 &&
      zone.deliveryFee !== Math.round(override.deliveryFee as number)
    ) {
      zone.deliveryFee = Math.round(override.deliveryFee as number);
      changed = true;
    }
    if (changed) {
      hub.revision += 1;
      hubRevision = Math.max(hubRevision, hub.revision);
    }
  }
  const nowMs = Date.now();
  for (const entry of Array.isArray(state.idempotency) ? state.idempotency : []) {
    if (!Array.isArray(entry) || entry.length !== 2) continue;
    const [key, record] = entry;
    if (typeof key !== "string" || !record || typeof record !== "object") continue;
    if (record.state !== "complete" || typeof record.body !== "string") continue;
    if (!Number.isFinite(record.createdAtMs) || nowMs - record.createdAtMs > IDEMPOTENCY_TTL_MS) {
      continue;
    }
    idempotencyStore.set(key, record);
  }
}

function loadPersistedState(): void {
  if (!DATA_FILE || !fs.existsSync(DATA_FILE)) return;
  try {
    const raw = fs.readFileSync(DATA_FILE, "utf-8");
    const state = JSON.parse(raw) as Partial<PersistedState>;
    if (!state || typeof state !== "object") return;
    applyHydratedState(state);
    console.log(
      `Loaded persisted state from ${DATA_FILE} (${usersById.size} users, ${ordersByNumber.size} orders).`
    );
  } catch (err) {
    console.warn(
      `Could not read DATA_FILE '${DATA_FILE}': ${err instanceof Error ? err.message : String(err)}. Starting with seed data.`
    );
  }
}

function buildPgSnapshot(): PgStateSnapshot {
  const nowMs = Date.now();
  return {
    tenants: TENANTS,
    products: PRODUCTS,
    bundles: BUNDLES,
    users: [...usersById.values()],
    oauthIdentities: [...oauthIdentities.entries()],
    refreshTokens: [...refreshTokensByHash.values()],
    passwordResetTokens: [...passwordResetTokensByHash.entries()],
    carts: [...cartsByKey.entries()],
    userCarts: [...userCartsByKey.entries()],
    orders: [...ordersByNumber.values()],
    reviews: [...reviewsByKey.entries()],
    loyalty: [...loyaltyByUserId.entries()].filter(([userId]) => usersById.has(userId)),
    reviewRewardKeys: [...reviewRewardKeys],
    priceAlerts: [...priceAlertsByKey.entries()].filter(([, alert]) => usersById.has(alert.userId)),
    restockAlerts: [...restockAlertsByKey.entries()],
    circleSubscribers: [...circleSubscribers.entries()],
    auditLogs: [...auditLogs],
    idempotency: [...idempotencyStore.entries()].filter(
      ([, entry]) =>
        entry.state === "complete" &&
        nowMs - entry.createdAtMs <= IDEMPOTENCY_TTL_MS
    ),
  };
}

let persistTimer: NodeJS.Timeout | null = null;
let persistDirty = false;
let lastPersistError = "";

async function flushPostgresNow(): Promise<void> {
  if (!pgStore) return;
  if (pgPersistInFlight) {
    pgPersistQueued = true;
    await pgPersistInFlight;
    if (!pgPersistQueued) return;
  }
  do {
    pgPersistQueued = false;
    const run = pgStore
      .saveState(buildPgSnapshot())
      .catch((err) => {
        const message = err instanceof Error ? err.message : String(err);
        if (message !== lastPersistError) {
          lastPersistError = message;
          console.error(`Failed to persist state to PostgreSQL: ${message}`);
        }
      });
    pgPersistInFlight = run;
    await run;
    pgPersistInFlight = null;
  } while (pgPersistQueued && pgStore);
}

function persistStateNow(): void {
  persistTimer = null;
  persistDirty = false;
  if (pgStore) {
    void flushPostgresNow();
  }
  if (!DATA_FILE) return;
  try {
    const state: PersistedState = {
      version: 1,
      savedAtUtc: new Date().toISOString(),
      users: [...usersById.values()],
      oauthIdentities: [...oauthIdentities.entries()],
      refreshTokens: [...refreshTokensByHash.values()],
      carts: [...cartsByKey.entries()],
      userCarts: [...userCartsByKey.entries()],
      passwordResetTokens: [...passwordResetTokensByHash.entries()],
      orders: [...ordersByNumber.values()],
      reviews: [...reviewsByKey.entries()],
      loyalty: [...loyaltyByUserId.entries()],
      priceAlerts: [...priceAlertsByKey.entries()],
      restockAlerts: [...restockAlertsByKey.entries()],
      circleSubscribers: [...circleSubscribers.entries()],
      reviewRewardKeys: [...reviewRewardKeys],
      hubOverrides: TENANTS.flatMap((tenant) =>
        tenant.hub.zones.map((zone) => ({
          tenantId: tenant.id,
          zoneId: zone.id,
          active: zone.active,
          deliveryFee: zone.deliveryFee,
        }))
      ),
      idempotency: [...idempotencyStore.entries()].filter(
        ([, entry]) =>
          entry.state === "complete" &&
          Date.now() - entry.createdAtMs <= IDEMPOTENCY_TTL_MS
      ),
      auditLogs: [...auditLogs],
      productOverrides: PRODUCTS.map((p) => ({
        id: p.id,
        tenantId: p.tenantId,
        price: p.price,
        tag: p.tag,
        inStock: p.inStock,
        onHandQty: p.onHandQty,
        reservedQty: p.reservedQty,
        lowStockThreshold: p.lowStockThreshold,
      })),
    };
    const dir = path.dirname(path.resolve(DATA_FILE));
    fs.mkdirSync(dir, { recursive: true });
    const tmpFile = `${DATA_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(state), { encoding: "utf-8", mode: 0o600 });
    fs.renameSync(tmpFile, DATA_FILE);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message !== lastPersistError) {
      lastPersistError = message;
      console.error(`Failed to persist state to ${DATA_FILE}: ${message}`);
    }
  }
}

function schedulePersistState(): void {
  if (!DATA_FILE && !pgStore) return;
  persistDirty = true;
  if (persistTimer) return;
  persistTimer = setTimeout(persistStateNow, 150);
  persistTimer.unref?.();
}

// ---------------------------------------------------------------------------
// OAuth 2.0 State & Provider Configuration
// ---------------------------------------------------------------------------

type OAuthProviderId = "google" | "facebook" | "github";

interface PendingOAuthState {
  provider: OAuthProviderId;
  tenantId: string;
  nonceHashHex: string;
  codeVerifier: string;
  redirectUri: string;
  expiresAtMs: number;
}

const OAUTH_STATE_COOKIE_NAME = "zipgrip_oauth_state";
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const OAUTH_STATE_MAX_ENTRIES = 1000;
const VALID_OAUTH_PROVIDERS: readonly OAuthProviderId[] = ["google", "facebook", "github"];

const oauthStateGlobal = globalThis as typeof globalThis & {
  __zipgripOAuthStates?: Map<string, PendingOAuthState>;
};
const pendingOAuthStates: Map<string, PendingOAuthState> =
  oauthStateGlobal.__zipgripOAuthStates ?? new Map<string, PendingOAuthState>();
oauthStateGlobal.__zipgripOAuthStates = pendingOAuthStates;

function isOAuthProvider(value: unknown): value is OAuthProviderId {
  return typeof value === "string" && (VALID_OAUTH_PROVIDERS as readonly string[]).includes(value);
}

interface OAuthProviderCredentials {
  id: OAuthProviderId;
  name: string;
  clientIdEnv: string;
  clientSecretEnv: string;
  clientId: string;
  clientSecret: string;
}

function getOAuthProviderCredentials(provider: OAuthProviderId): OAuthProviderCredentials {
  switch (provider) {
    case "google":
      return {
        id: "google",
        name: "Google",
        clientIdEnv: "GOOGLE_CLIENT_ID",
        clientSecretEnv: "GOOGLE_CLIENT_SECRET",
        clientId: process.env.GOOGLE_CLIENT_ID?.trim() ?? "",
        clientSecret: process.env.GOOGLE_CLIENT_SECRET?.trim() ?? "",
      };
    case "facebook":
      return {
        id: "facebook",
        name: "Facebook",
        clientIdEnv: "FACEBOOK_APP_ID",
        clientSecretEnv: "FACEBOOK_APP_SECRET",
        clientId: process.env.FACEBOOK_APP_ID?.trim() ?? "",
        clientSecret: process.env.FACEBOOK_APP_SECRET?.trim() ?? "",
      };
    case "github":
      return {
        id: "github",
        name: "GitHub",
        clientIdEnv: "GITHUB_CLIENT_ID",
        clientSecretEnv: "GITHUB_CLIENT_SECRET",
        clientId: process.env.GITHUB_CLIENT_ID?.trim() ?? "",
        clientSecret: process.env.GITHUB_CLIENT_SECRET?.trim() ?? "",
      };
  }
}

function listMissingOAuthEnvKeys(creds: OAuthProviderCredentials): string[] {
  const missing: string[] = [];
  if (!creds.clientId) missing.push(creds.clientIdEnv);
  if (!creds.clientSecret) missing.push(creds.clientSecretEnv);
  return missing;
}

function setOAuthStateCookie(req: Request, res: Response, nonce: string, expiresAtMs: number): void {
  const secure = isSecureRequest(req);
  const parts = [
    `${OAUTH_STATE_COOKIE_NAME}=${encodeURIComponent(nonce)}`,
    "Path=/auth/callback",
    `Expires=${new Date(expiresAtMs).toUTCString()}`,
    "HttpOnly",
  ];
  if (secure) {
    parts.push("Secure", "SameSite=None");
  } else {
    parts.push("SameSite=Lax");
  }
  res.append("Set-Cookie", parts.join("; "));
}

function clearOAuthStateCookie(req: Request, res: Response): void {
  const secure = isSecureRequest(req);
  const parts = [
    `${OAUTH_STATE_COOKIE_NAME}=`,
    "Path=/auth/callback",
    "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
    "Max-Age=0",
    "HttpOnly",
  ];
  if (secure) {
    parts.push("Secure", "SameSite=None");
  } else {
    parts.push("SameSite=Lax");
  }
  res.append("Set-Cookie", parts.join("; "));
}

function pruneExpiredOAuthStates(nowMs = Date.now()): void {
  for (const [key, entry] of pendingOAuthStates.entries()) {
    if (entry.expiresAtMs <= nowMs) {
      pendingOAuthStates.delete(key);
    }
  }
  while (pendingOAuthStates.size >= OAUTH_STATE_MAX_ENTRIES) {
    const oldestKey = pendingOAuthStates.keys().next().value;
    if (!oldestKey) break;
    pendingOAuthStates.delete(oldestKey);
  }
}

function createOAuthTransaction(
  provider: OAuthProviderId,
  tenantId: string,
  redirectUri: string
): { state: string; nonce: string; codeVerifier: string; codeChallenge: string; expiresAtMs: number } {
  const nowMs = Date.now();
  pruneExpiredOAuthStates(nowMs);
  const state = crypto.randomBytes(32).toString("hex");
  const nonce = crypto.randomBytes(32).toString("hex");
  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = crypto.createHash("sha256").update(codeVerifier).digest("base64url");
  const expiresAtMs = nowMs + OAUTH_STATE_TTL_MS;

  pendingOAuthStates.set(state, {
    provider,
    tenantId,
    nonceHashHex: hashToken(nonce),
    codeVerifier,
    redirectUri,
    expiresAtMs,
  });

  return { state, nonce, codeVerifier, codeChallenge, expiresAtMs };
}

function consumeOAuthTransaction(state: string, nonceCookie: string | undefined): PendingOAuthState | null {
  const entry = pendingOAuthStates.get(state);
  if (!entry) return null;
  // Single-use state consumption
  pendingOAuthStates.delete(state);

  if (entry.expiresAtMs <= Date.now() || !nonceCookie) {
    return null;
  }

  const providedHash = Buffer.from(hashToken(nonceCookie), "hex");
  const expectedHash = Buffer.from(entry.nonceHashHex, "hex");
  if (
    providedHash.length !== expectedHash.length ||
    !crypto.timingSafeEqual(providedHash, expectedHash)
  ) {
    return null;
  }
  return entry;
}

function buildOAuthAuthorizeUrl(
  creds: OAuthProviderCredentials,
  redirectUri: string,
  state: string,
  codeChallenge: string
): string {
  switch (creds.id) {
    case "google": {
      const params = new URLSearchParams({
        client_id: creds.clientId,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: "openid email profile",
        state,
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
        prompt: "select_account",
      });
      return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
    }
    case "facebook": {
      const params = new URLSearchParams({
        client_id: creds.clientId,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: "email,public_profile",
        state,
      });
      return `https://www.facebook.com/v20.0/dialog/oauth?${params.toString()}`;
    }
    case "github": {
      const params = new URLSearchParams({
        client_id: creds.clientId,
        redirect_uri: redirectUri,
        scope: "read:user user:email",
        state,
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
      });
      return `https://github.com/login/oauth/authorize?${params.toString()}`;
    }
  }
}

interface VerifiedOAuthProfile {
  externalId: string;
  email: string;
  fullName: string;
}

async function exchangeOAuthCodeForProfile(
  creds: OAuthProviderCredentials,
  code: string,
  pending: PendingOAuthState
): Promise<VerifiedOAuthProfile> {
  if (creds.id === "google") {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({
        code,
        client_id: creds.clientId,
        client_secret: creds.clientSecret,
        redirect_uri: pending.redirectUri,
        grant_type: "authorization_code",
        code_verifier: pending.codeVerifier,
      }),
    });
    const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
      access_token?: string;
      error?: string;
      error_description?: string;
    };
    if (!tokenRes.ok || !tokenJson.access_token) {
      throw new Error(tokenJson.error_description || tokenJson.error || "Google token exchange failed.");
    }

    const userRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${tokenJson.access_token}`, Accept: "application/json" },
    });
    const profile = (await userRes.json().catch(() => ({}))) as {
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
    };
    if (!userRes.ok || !profile.sub || !profile.email || profile.email_verified !== true) {
      throw new Error("Google account must have a verified email address.");
    }
    return {
      externalId: profile.sub,
      email: profile.email.trim().toLowerCase(),
      fullName: (profile.name?.trim() || profile.email.split("@")[0] || "ZipGrip Member").slice(0, 120),
    };
  }

  if (creds.id === "facebook") {
    const tokenParams = new URLSearchParams({
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      redirect_uri: pending.redirectUri,
      code,
    });
    const tokenRes = await fetch(
      `https://graph.facebook.com/v20.0/oauth/access_token?${tokenParams.toString()}`,
      { headers: { Accept: "application/json" } }
    );
    const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
      access_token?: string;
      error?: { message?: string };
    };
    if (!tokenRes.ok || !tokenJson.access_token) {
      throw new Error(tokenJson.error?.message || "Facebook token exchange failed.");
    }

    const meParams = new URLSearchParams({
      fields: "id,name,email",
      access_token: tokenJson.access_token,
    });
    const userRes = await fetch(`https://graph.facebook.com/v20.0/me?${meParams.toString()}`, {
      headers: { Accept: "application/json" },
    });
    const profile = (await userRes.json().catch(() => ({}))) as {
      id?: string;
      name?: string;
      email?: string;
      error?: { message?: string };
    };
    if (!userRes.ok || !profile.id || !profile.email || !EMAIL_PATTERN.test(profile.email.trim())) {
      throw new Error(
        "Facebook did not return a verified email address. Please allow email access or sign in with email."
      );
    }
    return {
      externalId: profile.id,
      email: profile.email.trim().toLowerCase(),
      fullName: (profile.name?.trim() || profile.email.split("@")[0] || "ZipGrip Member").slice(0, 120),
    };
  }

  // GitHub
  const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      code,
      redirect_uri: pending.redirectUri,
      code_verifier: pending.codeVerifier,
    }),
  });
  const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
    access_token?: string;
    error_description?: string;
    error?: string;
  };
  if (!tokenRes.ok || !tokenJson.access_token) {
    throw new Error(tokenJson.error_description || tokenJson.error || "GitHub token exchange failed.");
  }

  const ghHeaders = {
    Authorization: `Bearer ${tokenJson.access_token}`,
    Accept: "application/vnd.github+json",
    "User-Agent": "ZipGrip-Storefront",
  };
  const [userRes, emailsRes] = await Promise.all([
    fetch("https://api.github.com/user", { headers: ghHeaders }),
    fetch("https://api.github.com/user/emails", { headers: ghHeaders }),
  ]);

  const userProfile = (await userRes.json().catch(() => ({}))) as {
    id?: number | string;
    name?: string | null;
    login?: string;
  };
  const emailList = (await emailsRes.json().catch(() => [])) as Array<{
    email?: string;
    primary?: boolean;
    verified?: boolean;
  }>;

  const verifiedEmail =
    (Array.isArray(emailList)
      ? emailList.find((e) => e.verified && e.primary && typeof e.email === "string") ??
        emailList.find((e) => e.verified && typeof e.email === "string")
      : undefined)?.email ?? "";

  if (!userRes.ok || userProfile.id === undefined || !verifiedEmail || !EMAIL_PATTERN.test(verifiedEmail)) {
    throw new Error("GitHub account must have a verified email address.");
  }

  return {
    externalId: String(userProfile.id),
    email: verifiedEmail.trim().toLowerCase(),
    fullName: (
      userProfile.name?.trim() ||
      userProfile.login?.trim() ||
      verifiedEmail.split("@")[0] ||
      "ZipGrip Member"
    ).slice(0, 120),
  };
}

function findOrCreateOAuthUser(provider: OAuthProviderId, profile: VerifiedOAuthProfile): UserRecord {
  const identityKey = `${provider}:${profile.externalId}`;
  const linkedId = oauthIdentities.get(identityKey);
  if (linkedId) {
    const existingById = usersById.get(linkedId);
    if (existingById) return existingById;
  }

  const existingByEmail = usersByEmail.get(profile.email);
  if (existingByEmail) {
    oauthIdentities.set(identityKey, existingByEmail.id);
    return existingByEmail;
  }

  const created: UserRecord = {
    id: `usr_${crypto.randomUUID().replace(/-/g, "")}`,
    fullName: profile.fullName.length >= 2 ? profile.fullName : "ZipGrip Member",
    email: profile.email,
    role: "customer",
    status: "active",
    capabilityOverrides: [],
    passwordHash: hashPassword(crypto.randomBytes(32).toString("base64url")),
    createdAtUtc: new Date().toISOString(),
  };
  usersById.set(created.id, created);
  usersByEmail.set(created.email, created);
  oauthIdentities.set(identityKey, created.id);
  return created;
}

function renderOAuthCallbackHtml(options: {
  ok: boolean;
  provider?: OAuthProviderId | string;
  message: string;
}): string {
  const payload = JSON.stringify({
    type: options.ok ? "OAUTH_AUTH_SUCCESS" : "OAUTH_AUTH_ERROR",
    provider: options.provider ?? null,
    message: options.message,
  }).replace(/</g, "\\u003c");

  const safeTitle = options.ok ? "Signed in to ZipGrip" : "Sign-in could not complete";
  const escapedMessage = options.message
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>${safeTitle}</title>
    <style>
      body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#FBF9F5;color:#111D33;font-family:system-ui,-apple-system,sans-serif;padding:24px;}
      .card{max-width:380px;width:100%;background:#FFFFFF;border:1px solid #E2DCCE;border-radius:16px;padding:24px;text-align:center;box-shadow:0 12px 32px rgba(14,24,40,0.08);}
      h1{margin:0 0 8px;font-size:18px;font-weight:600;}
      p{margin:0 0 18px;font-size:13px;line-height:1.5;color:#515D72;}
      button{appearance:none;border:0;border-radius:999px;background:#111D33;color:#FBF9F5;font-size:13px;font-weight:600;padding:10px 20px;cursor:pointer;}
    </style>
  </head>
  <body>
    <div class="card">
      <h1>${safeTitle}</h1>
      <p>${escapedMessage}</p>
      <button type="button" onclick="window.close()">Close window</button>
    </div>
    <script>
      (function () {
        var payload = ${payload};
        try {
          if (window.opener && !window.opener.closed) {
            window.opener.postMessage(payload, window.location.origin);
          }
        } catch (e) {}
        if (payload.type === "OAUTH_AUTH_SUCCESS") {
          setTimeout(function () {
            try { window.close(); } catch (e) {}
          }, 250);
        }
      })();
    </script>
  </body>
</html>`;
}

function requireBearerUser(req: Request, res: Response): UserRecord | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    sendProblem(
      res,
      401,
      "Unauthorized",
      "A valid bearer access token is required.",
      "https://tools.ietf.org/html/rfc9110#section-15.5.2"
    );
    return null;
  }
  const verified = verifyJwt(authHeader.slice(7).trim());
  const user = verified ? usersById.get(verified.sub) : undefined;
  if (!user) {
    sendProblem(
      res,
      401,
      "Unauthorized",
      "Your session is no longer valid. Please sign in again.",
      "https://tools.ietf.org/html/rfc9110#section-15.5.2"
    );
    return null;
  }
  if (user.status === "suspended") {
    sendProblem(
      res,
      403,
      "Account suspended",
      "Your account has been suspended. Please contact an administrator for assistance.",
      "https://tools.ietf.org/html/rfc9110#section-15.5.4"
    );
    return null;
  }
  return user;
}

function requirePermission(permission: Permission, req: Request, res: Response): UserRecord | null {
  const user = requireBearerUser(req, res);
  if (!user) return null;
  if (!userHasPermission(user, permission)) {
    sendProblem(
      res,
      403,
      "Forbidden",
      `Your account does not have the required access (${permission}) for this action.`,
      "https://tools.ietf.org/html/rfc9110#section-15.5.4"
    );
    return null;
  }
  return user;
}

function countAdmins(): number {
  let count = 0;
  for (const u of usersById.values()) {
    if (u.status === "active" && userHasPermission(u, "users.manage")) count += 1;
  }
  return count;
}

function buildPriceAlertDto(record: PriceAlertRecord, product: ProductRecord) {
  const discountAmount = Math.max(0, product.price - record.targetPrice);
  const percentOff =
    product.price > 0 ? Math.max(1, Math.round((discountAmount / product.price) * 100)) : 0;
  return {
    id: record.id,
    productId: record.productId,
    productName: product.name,
    productImageUrl: product.imageUrl,
    currentPrice: product.price,
    targetPrice: record.targetPrice,
    percentOff,
    channel: record.channel,
    createdAtUtc: record.createdAtUtc,
    updatedAtUtc: record.updatedAtUtc,
  };
}

function getOrInitLoyalty(userId: string): UserLoyaltyState {
  let state = loyaltyByUserId.get(userId);
  if (!state) {
    // New members start with a welcoming Circle Member bonus; seeded demo member showcases Atelier Gold.
    state =
      userId === "usr_amina"
        ? { purchasePoints: 1950, welcomePoints: 250, reviewPoints: 250 }
        : { purchasePoints: 0, welcomePoints: 250, reviewPoints: 0 };
    loyaltyByUserId.set(userId, state);
  }
  return state;
}

interface LoyaltyTierDefinition {
  id: LoyaltyTierId;
  label: string;
  threshold: number;
  multiplier: number;
  perks: string[];
}

const LOYALTY_TIERS: ReadonlyArray<LoyaltyTierDefinition> = [
  {
    id: "circle_member",
    label: "Circle Member",
    threshold: 0,
    multiplier: 1,
    perks: [
      "1 point per ৳10 spent across all six worlds",
      "Saved wishlist synced across your browser",
      "Early notes on seasonal restocks and journal edits",
    ],
  },
  {
    id: "atelier_gold",
    label: "Atelier Gold",
    threshold: 1000,
    multiplier: 1.5,
    perks: [
      "1.5× points multiplier on every order",
      "Priority same-day dispatch window",
      "Complimentary Signature Ribbon Box twice a year",
      "Birthday celebration credit in your account",
    ],
  },
  {
    id: "maison_prive",
    label: "Maison Privé",
    threshold: 4000,
    multiplier: 2,
    perks: [
      "2× points multiplier on all orders and gift sets",
      "Unlimited complimentary luxury gift wrapping",
      "Dedicated concierge assistance via hello@zipgrip.com",
      "Private preview access to limited seasonal drops",
    ],
  },
];

function getLoyaltyTierInfo(pointsBalance: number): {
  activeTier: LoyaltyTierDefinition;
  nextTierDef: LoyaltyTierDefinition | null;
} {
  let activeIdx = 0;
  for (let i = LOYALTY_TIERS.length - 1; i >= 0; i -= 1) {
    if (pointsBalance >= LOYALTY_TIERS[i]!.threshold) {
      activeIdx = i;
      break;
    }
  }
  return {
    activeTier: LOYALTY_TIERS[activeIdx]!,
    nextTierDef: activeIdx < LOYALTY_TIERS.length - 1 ? LOYALTY_TIERS[activeIdx + 1]! : null,
  };
}

function buildLoyaltyDto(user: UserRecord) {
  const state = getOrInitLoyalty(user.id);
  const pointsBalance = state.purchasePoints + state.welcomePoints + state.reviewPoints;
  const { activeTier, nextTierDef } = getLoyaltyTierInfo(pointsBalance);
  const progressPercent = nextTierDef
    ? Math.max(
        0,
        Math.min(
          100,
          Math.round(
            ((pointsBalance - activeTier.threshold) /
              (nextTierDef.threshold - activeTier.threshold)) *
              100
          )
        )
      )
    : 100;

  const breakdown: LoyaltyBreakdownRow[] = [
    { label: "Purchases & curated sets", points: state.purchasePoints },
    { label: "Circle welcome bonus", points: state.welcomePoints },
    { label: "Community reviews", points: state.reviewPoints },
  ];

  return {
    userId: user.id,
    tier: activeTier.id,
    tierLabel: activeTier.label,
    pointsBalance,
    lifetimePoints: pointsBalance,
    multiplier: activeTier.multiplier,
    creditValueBdt: Math.floor(pointsBalance / 10),
    progressPercent,
    nextTier: nextTierDef
      ? {
          tier: nextTierDef.id,
          label: nextTierDef.label,
          thresholdPoints: nextTierDef.threshold,
          pointsRemaining: Math.max(0, nextTierDef.threshold - pointsBalance),
        }
      : null,
    perks: activeTier.perks,
    breakdown,
    memberSince: user.createdAtUtc,
  };
}

const ORDER_NUMBER_PATTERN = /^ZG-\d{6}(?:-\d{3})?$/;

function buildOrderTrackingDto(order: OrderRecord) {
  const createdMs = new Date(order.createdAtUtc).getTime();
  const baseMs = Number.isFinite(createdMs) ? createdMs : Date.now();
  const giftNote = order.giftWrap
    ? `Packed inside your ${order.giftWrap.label}${order.giftWrap.hidePrices ? " with prices hidden on slip" : ""}.`
    : "Wrapped neatly in unbleached kraft paper at our local hub.";
  const hubName =
    order.hubName ?? TENANTS_BY_ID.get(order.tenantId)?.hub.name ?? "ZipGrip city hub";
  const zoneLabel = order.deliveryZoneName ? `${order.deliveryZoneName} special zone` : null;

  const STAGES: ReadonlyArray<{
    key: string;
    label: string;
    description: string;
    detail: string;
    offsetMinutes: number;
  }> = [
    {
      key: "confirmed",
      label: "Confirmed",
      description: "Order received & reserved",
      detail: zoneLabel
        ? `Your parcel was reserved at ${hubName} for the ${zoneLabel}.`
        : `Your parcel was reserved at ${hubName}.`,
      offsetMinutes: 0,
    },
    {
      key: "preparing",
      label: "Curating & packing",
      description: "Inspected & wrapped with care",
      detail: giftNote,
      offsetMinutes: 45,
    },
    {
      key: "out_for_delivery",
      label: "Out for delivery",
      description: `With ${order.courierName}`,
      detail: `Dispatched from ${hubName} toward ${order.deliveryArea}. Estimated arrival: ${order.estimatedWindow}.`,
      offsetMinutes: 150,
    },
    {
      key: "delivered",
      label: "Delivered",
      description: "Received at doorstep",
      detail: `Delivered safely in ${order.deliveryArea}. Thank you for shopping with ZipGrip.`,
      offsetMinutes: 255,
    },
  ];

  const timeline = STAGES.map((stage, idx) => {
    const status: "completed" | "current" | "upcoming" =
      idx < order.stageIndex
        ? "completed"
        : idx === order.stageIndex
          ? "current"
          : "upcoming";
    const timestampUtc =
      status === "upcoming"
        ? null
        : new Date(baseMs + stage.offsetMinutes * 60_000).toISOString();
    return {
      key: stage.key,
      label: stage.label,
      description: stage.description,
      detail: stage.detail,
      status,
      timestampUtc,
    };
  });

  const currentLabel =
    order.status === "New / Pending Review" || order.status === "On Hold (Order Mgmt)"
      ? order.status
      : STAGES[Math.min(order.stageIndex, STAGES.length - 1)]!.label;

  return {
    orderNumber: order.orderNumber,
    tenantId: order.tenantId,
    status: currentLabel,
    stageIndex: order.stageIndex,
    deliveryArea: order.deliveryArea,
    deliveryZone: order.deliveryZone,
    deliveryZoneId: order.deliveryZoneId ?? null,
    deliveryZoneName: order.deliveryZoneName ?? null,
    hubName,
    estimatedWindow: order.estimatedWindow,
    courierName: order.courierName,
    items: order.items,
    subtotal: order.subtotal,
    deliveryFee: order.deliveryFee,
    giftWrapFee: order.giftWrapFee,
    discountAmount: order.discountAmount ?? 0,
    promoCode: order.promoCode ?? null,
    promoLabel: order.promoLabel ?? null,
    total: order.total,
    giftWrap: order.giftWrap,
    createdAtUtc: order.createdAtUtc,
    timeline,
  };
}

function seedRecentOrders(): void {
  // Never overwrite live/persisted orders with demo seeds.
  if (ordersByNumber.size > 0) return;
  const now = Date.now();
  const findProduct = (tenantId: string, id: number): OrderItemSummary | null => {
    const p = PRODUCTS.find((item) => item.tenantId === tenantId && item.id === id);
    if (!p) return null;
    return {
      productId: p.id,
      name: p.name,
      quantity: 1,
      imageUrl: p.imageUrl,
      unitPrice: p.price,
    };
  };

  const demoUserId = usersById.has("usr_amina") ? "usr_amina" : null;
  const dhakaItems1 = [findProduct("zipgrip-dhaka", 5), findProduct("zipgrip-dhaka", 11)].filter(
    (x): x is OrderItemSummary => Boolean(x)
  );
  const dhakaSub1 = dhakaItems1.reduce((acc, i) => acc + i.unitPrice * i.quantity, 0);
  ordersByNumber.set("ZG-482190", {
    orderNumber: "ZG-482190",
    tenantId: "zipgrip-dhaka",
    userId: demoUserId,
    status: "Out for delivery",
    stageIndex: 2,
    deliveryArea: "Gulshan, Dhaka",
    deliveryZone: "inside_metro",
    deliveryZoneId: "dhaka-gulshan-banani",
    deliveryZoneName: "Gulshan · Banani · Baridhara",
    hubName: DHAKA_HUB.name,
    estimatedWindow: "Today by 6:00 PM",
    courierName: "ZipGrip Atelier Courier",
    items: dhakaItems1,
    subtotal: dhakaSub1,
    deliveryFee: 80,
    giftWrapFee: 180,
    total: dhakaSub1 + 80 + 180,
    giftWrap: {
      style: "signature_ribbon",
      label: "Signature Ribbon Box",
      fee: 180,
      recipientName: "Farhana",
      senderName: "Amina",
      message: "For calm evenings and soft mornings.",
      hidePrices: true,
    },
    createdAtUtc: new Date(now - 3 * 3_600_000).toISOString(),
  });

  const dhakaItems2 = [findProduct("zipgrip-dhaka", 1), findProduct("zipgrip-dhaka", 3)].filter(
    (x): x is OrderItemSummary => Boolean(x)
  );
  const dhakaSub2 = dhakaItems2.reduce((acc, i) => acc + i.unitPrice * i.quantity, 0);
  ordersByNumber.set("ZG-481042", {
    orderNumber: "ZG-481042",
    tenantId: "zipgrip-dhaka",
    userId: demoUserId,
    status: "Delivered",
    stageIndex: 3,
    deliveryArea: "Banani, Dhaka",
    deliveryZone: "inside_metro",
    deliveryZoneId: "dhaka-gulshan-banani",
    deliveryZoneName: "Gulshan · Banani · Baridhara",
    hubName: DHAKA_HUB.name,
    estimatedWindow: "Delivered",
    courierName: "ZipGrip Atelier Courier",
    items: dhakaItems2,
    subtotal: dhakaSub2,
    deliveryFee: 80,
    giftWrapFee: 0,
    total: dhakaSub2 + 80,
    giftWrap: null,
    createdAtUtc: new Date(now - 5 * 86_400_000).toISOString(),
  });

  const ctgItems1 = [findProduct("zipgrip-chattogram", 108)].filter(
    (x): x is OrderItemSummary => Boolean(x)
  );
  const ctgSub1 = ctgItems1.reduce((acc, i) => acc + i.unitPrice * i.quantity, 0);
  ordersByNumber.set("ZG-582114", {
    orderNumber: "ZG-582114",
    tenantId: "zipgrip-chattogram",
    userId: demoUserId,
    status: "Curating & packing",
    stageIndex: 1,
    deliveryArea: "Khulshi, Chattogram",
    deliveryZone: "inside_metro",
    deliveryZoneId: "ctg-khulshi",
    deliveryZoneName: "Khulshi · Nasirabad",
    hubName: CHATTOGRAM_HUB.name,
    estimatedWindow: "Tomorrow by 4:00 PM",
    courierName: "ZipGrip Chattogram Dispatch",
    items: ctgItems1,
    subtotal: ctgSub1,
    deliveryFee: 90,
    giftWrapFee: 350,
    total: ctgSub1 + 90 + 350,
    giftWrap: {
      style: "velvet_keepsake",
      label: "Velvet Keepsake Chest",
      fee: 350,
      recipientName: "Samira",
      senderName: "Amina",
      message: "Congratulations on the new studio.",
      hidePrices: true,
    },
    createdAtUtc: new Date(now - 90 * 60_000).toISOString(),
  });
}

function seedProductReviews(): void {
  const SEED_REVIEWS: ReadonlyArray<{
    slug: string;
    reviews: ReadonlyArray<{
      authorName: string;
      rating: number;
      title: string;
      comment: string;
      daysAgo: number;
      verifiedPurchase: boolean;
    }>;
  }> = [
    {
      slug: "dutch-process-cocoa-powder",
      reviews: [
        {
          authorName: "Farhana H.",
          rating: 5,
          title: "Rich depth for weekend brownies",
          comment: "Deep colour and smooth roast without bitterness. Sifts cleanly straight into batter and makes wonderful hot chocolate too.",
          daysAgo: 6,
          verifiedPurchase: true,
        },
        {
          authorName: "Nusrat J.",
          rating: 5,
          title: "Bakery-level flavour at home",
          comment: "Used this in a two-layer birthday cake and everyone asked which bakery made it. Sealed tightly when it arrived.",
          daysAgo: 18,
          verifiedPurchase: true,
        },
        {
          authorName: "Sadia R.",
          rating: 4,
          title: "Very good, slightly intense",
          comment: "A little goes a long way so my tin is lasting months. Arrived the same afternoon nicely wrapped.",
          daysAgo: 31,
          verifiedPurchase: true,
        },
      ],
    },
    {
      slug: "hydrating-face-serum",
      reviews: [
        {
          authorName: "Tasnim K.",
          rating: 5,
          title: "Absorbs softly under sunscreen",
          comment: "No sticky residue at all even on humid mornings. My skin feels comfortable and hydrated well into the evening.",
          daysAgo: 4,
          verifiedPurchase: true,
        },
        {
          authorName: "Zarin T.",
          rating: 5,
          title: "Gentle everyday staple",
          comment: "Zero strong fragrance and plays nicely with my ceramide moisturiser. Already on my second bottle.",
          daysAgo: 15,
          verifiedPurchase: true,
        },
        {
          authorName: "Maliha N.",
          rating: 4,
          title: "Light and calming",
          comment: "Takes two drops for the whole face. Wish there were a larger refill size, but the dropper works cleanly.",
          daysAgo: 28,
          verifiedPurchase: false,
        },
      ],
    },
    {
      slug: "everyday-leather-tote",
      reviews: [
        {
          authorName: "Samira A.",
          rating: 5,
          title: "Holds my laptop without losing shape",
          comment: "The leather feels supple yet structured right out of the dust bag. Straps sit comfortably on the shoulder during commutes.",
          daysAgo: 9,
          verifiedPurchase: true,
        },
        {
          authorName: "Nabila C.",
          rating: 4,
          title: "Clean minimal silhouette",
          comment: "Pairs easily with both office wear and casual linen. An extra zipped pouch inside would make it even better.",
          daysAgo: 24,
          verifiedPurchase: true,
        },
      ],
    },
    {
      slug: "botanical-scented-candle",
      reviews: [
        {
          authorName: "Rifah M.",
          rating: 5,
          title: "Subtle fig and warm amber",
          comment: "Fills the living room gently without feeling overwhelming. Burns evenly right to the edge of the glass.",
          daysAgo: 5,
          verifiedPurchase: true,
        },
        {
          authorName: "Tanvir A.",
          rating: 5,
          title: "Lovely housewarming gift",
          comment: "Ordered two — one for a friend and one for our dining table. The kraft wrapping felt genuinely thoughtful.",
          daysAgo: 19,
          verifiedPurchase: true,
        },
        {
          authorName: "Fariha S.",
          rating: 3,
          title: "Pleasant but light throw",
          comment: "Works best in a smaller bedroom or study. Beautiful jar that I plan to reuse afterward.",
          daysAgo: 35,
          verifiedPurchase: true,
        },
      ],
    },
    {
      slug: "newborn-organic-cotton-set",
      reviews: [
        {
          authorName: "Afsana K.",
          rating: 5,
          title: "Softest muslin after washing",
          comment: "We washed the swaddle several times and it only gets softer. Breathable enough for warm afternoons.",
          daysAgo: 8,
          verifiedPurchase: true,
        },
        {
          authorName: "Lubna R.",
          rating: 5,
          title: "Thoughtful gift for new parents",
          comment: "Sent this to my sister at the hospital — neat packaging and gentle neutral finish.",
          daysAgo: 22,
          verifiedPurchase: true,
        },
      ],
    },
    {
      slug: "fresh-seasonal-bouquet",
      reviews: [
        {
          authorName: "Humaira B.",
          rating: 5,
          title: "Crisp stems and beautiful wrapping",
          comment: "Delivered right on time for my mother's birthday. Every bloom stayed fresh for nearly a week in fresh water.",
          daysAgo: 3,
          verifiedPurchase: true,
        },
        {
          authorName: "Rafiul I.",
          rating: 4,
          title: "Arrived looking like the photo",
          comment: "Handwritten note card was a lovely touch. Would happily order again for anniversaries.",
          daysAgo: 14,
          verifiedPurchase: true,
        },
      ],
    },
    {
      slug: "luxury-gift-box",
      reviews: [
        {
          authorName: "Anika Z.",
          rating: 5,
          title: "Saved me an entire afternoon",
          comment: "Everything inside felt cohesive and genuinely curated rather than filler items. Ribbon and presentation were spotless.",
          daysAgo: 7,
          verifiedPurchase: true,
        },
        {
          authorName: "Mehedi S.",
          rating: 5,
          title: "Well-received anniversary surprise",
          comment: "Arrived intact with zero crushed corners. Easy experience from selection to doorstep.",
          daysAgo: 20,
          verifiedPurchase: true,
        },
      ],
    },
  ];

  const now = Date.now();
  if (reviewsByKey.size > 0) return;
  for (const product of PRODUCTS) {
    const seed = SEED_REVIEWS.find((s) => s.slug === product.slug);
    const items: ReviewRecord[] = seed
      ? seed.reviews.map((r, idx) => ({
          id: `rev_${product.tenantId}_${product.id}_${idx + 1}`,
          tenantId: product.tenantId,
          productId: product.id,
          authorName: r.authorName,
          rating: r.rating,
          title: r.title,
          comment: r.comment,
          verifiedPurchase: r.verifiedPurchase,
          createdAtUtc: new Date(now - r.daysAgo * 86_400_000).toISOString(),
        }))
      : [
          {
            id: `rev_${product.tenantId}_${product.id}_1`,
            tenantId: product.tenantId,
            productId: product.id,
            authorName: "Nusrat J.",
            rating: 5,
            title: "Thoughtfully packed and reliable",
            comment: "Exactly as described and carefully wrapped on arrival. Fits effortlessly into our everyday routine.",
            verifiedPurchase: true,
            createdAtUtc: new Date(now - (10 + (product.id % 15)) * 86_400_000).toISOString(),
          },
        ];
    reviewsByKey.set(`${product.tenantId}:${product.id}`, items);
  }
}

const TENANT_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const CART_ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Seed the demo customer account. Locally (non-production) the documented demo credentials always
// work; in production the account is only seeded when DEMO_USER_PASSWORD or ENABLE_TEST_ACCOUNTS=true
// is explicitly provided.
const ENABLE_TEST_ACCOUNTS = process.env.ENABLE_TEST_ACCOUNTS === "true";

const demoSeedPassword =
  process.env.DEMO_USER_PASSWORD?.trim() && (process.env.DEMO_USER_PASSWORD?.trim().length ?? 0) >= 8
    ? process.env.DEMO_USER_PASSWORD.trim()
    : IS_PRODUCTION
      ? ""
      : "StrongPass123!";

const testAccountsPassword =
  process.env.TEST_USERS_PASSWORD?.trim() && (process.env.TEST_USERS_PASSWORD?.trim().length ?? 0) >= 8
    ? process.env.TEST_USERS_PASSWORD.trim()
    : demoSeedPassword || "ZipGripDemo2026!";

const TEST_ACCOUNT_PROFILES: ReadonlyArray<{
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  roleLabel: string;
  summary: string;
}> = [
  {
    id: "usr_amina",
    fullName: "Amina Rahman",
    email: "amina@zipgrip.com",
    role: "customer",
    roleLabel: "Customer",
    summary: "Storefront, bag, orders & wishlist",
  },
  {
    id: "usr_commercial_demo",
    fullName: "Sadia Islam",
    email: "commercial@zipgrip.com",
    role: "commercial_sourcing",
    roleLabel: "Commercial / Sourcing",
    summary: "Stage 1: Product, supplier, landed cost, pricing & offer readiness",
  },
  {
    id: "usr_marketing_demo",
    fullName: "Rafiul Karim",
    email: "marketing@zipgrip.com",
    role: "bd_marketing",
    roleLabel: "BD / Marketing",
    summary: "Stage 2: Campaigns, content, channel activity & demand signals",
  },
  {
    id: "usr_cs_demo",
    fullName: "Nadia Karim",
    email: "cs@zipgrip.com",
    role: "customer_service",
    roleLabel: "Customer Service",
    summary: "Stage 3: Unified inbox, product answers, catalog sharing & leads",
  },
  {
    id: "usr_orders_demo",
    fullName: "Tariq Hasan",
    email: "orders@zipgrip.com",
    role: "order_management",
    roleLabel: "Order Management",
    summary: "Stage 4: Order confirmation, payment mode & fulfilment-ready gate",
  },
  {
    id: "usr_ops_demo",
    fullName: "Mahmud Chowdhury",
    email: "ops@zipgrip.com",
    role: "operations_inventory",
    roleLabel: "Ops / Inventory",
    summary: "Stage 5: Stock allocation, pick/pack, outbound staging & courier handover",
  },
  {
    id: "usr_logistics_demo",
    fullName: "Tanvir Ahmed",
    email: "logistics@zipgrip.com",
    role: "logistics",
    roleLabel: "Logistics",
    summary: "Stage 6: Delivery zones, courier tracking, RTO & COD collection",
  },
];

// Standalone admin bootstrap is disabled in ZipGrip; Owner/CEO governance lives in NineCube Merchant Panel.

function seedDefaultAccounts(): void {
  if (ENABLE_TEST_ACCOUNTS) {
    for (const profile of TEST_ACCOUNT_PROFILES) {
      const existing = usersByEmail.get(profile.email) ?? usersById.get(profile.id);
      if (existing) {
        existing.role = profile.role;
        existing.passwordHash = hashPassword(testAccountsPassword);
      } else {
        const user: UserRecord = {
          id: profile.id,
          fullName: profile.fullName,
          email: profile.email,
          role: profile.role,
          status: "active",
          capabilityOverrides: [],
          passwordHash: hashPassword(testAccountsPassword),
          createdAtUtc: new Date().toISOString(),
        };
        usersById.set(user.id, user);
        usersByEmail.set(user.email, user);
      }
    }
  } else if (demoSeedPassword && !usersById.has("usr_amina") && !usersByEmail.has("amina@zipgrip.com")) {
    const demoUser: UserRecord = {
      id: "usr_amina",
      fullName: "Amina Rahman",
      email: "amina@zipgrip.com",
      role: "customer",
      status: "active",
      capabilityOverrides: [],
      passwordHash: hashPassword(demoSeedPassword),
      createdAtUtc: new Date().toISOString(),
    };
    usersById.set(demoUser.id, demoUser);
    usersByEmail.set(demoUser.email, demoUser);
  }
}

async function initializeDatabaseAndSeeds(): Promise<void> {
  let hydratedFromPg = false;
  pgStore = await PostgresStore.connect({
    rootDir: __dirname,
    databaseUrl: process.env.DATABASE_URL,
    pgDataDir: process.env.PGDATA_DIR,
    databaseDriver: process.env.DATABASE_DRIVER,
    dataFile: DATA_FILE,
  });

  if (pgStore) {
    const hydrated = await pgStore.loadState();
    if (hydrated.hasPersistedData) {
      applyHydratedState(hydrated);
      hydratedFromPg = true;
      console.log(
        `Loaded persisted PostgreSQL state (${pgStore.mode}: ${pgStore.locationLabel} — ${usersById.size} users, ${ordersByNumber.size} orders).`
      );
    } else {
      console.log(
        `PostgreSQL initialized (${pgStore.mode}: ${pgStore.locationLabel}). Seeding initial ZipGrip catalog and Dhaka special zones.`
      );
    }
  } else if (DATA_FILE) {
    loadPersistedState();
  }

  seedDefaultAccounts();
  seedRecentOrders();
  seedProductReviews();
  rebuildSecondaryIndexes();

  if (pgStore && (!hydratedFromPg || ENABLE_TEST_ACCOUNTS)) {
    await flushPostgresNow();
  }
}

// ---------------------------------------------------------------------------
// Validation & ProblemDetails Helpers
// ---------------------------------------------------------------------------

function sendProblem(
  res: Response,
  status: number,
  title: string,
  detail: string,
  type?: string
): Response {
  return res
    .status(status)
    .type("application/problem+json")
    .json({
      type: type ?? `https://httpstatuses.io/${status}`,
      title,
      status,
      detail,
    });
}

function sendValidationProblem(res: Response, errors: Record<string, string[]>): Response {
  return res.status(400).type("application/problem+json").json({
    type: "https://tools.ietf.org/html/rfc9110#section-15.5.1",
    title: "One or more validation errors occurred.",
    status: 400,
    errors,
  });
}

// ---------------------------------------------------------------------------
// Simple Fixed-Window Rate Limiter
// ---------------------------------------------------------------------------

function createRateLimiter(maxPerMinute: number) {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  const MAX_BUCKETS = 50_000;
  let lastSweep = Date.now();
  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    // Evict expired buckets so the limiter cannot grow without bound.
    if (now - lastSweep >= 60_000 || buckets.size > MAX_BUCKETS) {
      lastSweep = now;
      for (const [bucketKey, value] of buckets) {
        if (value.resetAt <= now) buckets.delete(bucketKey);
      }
      while (buckets.size > MAX_BUCKETS) {
        const oldestKey = buckets.keys().next().value;
        if (oldestKey === undefined) break;
        buckets.delete(oldestKey);
      }
    }
    // req.ip only honours X-Forwarded-For when TRUST_PROXY is configured, so clients
    // cannot spoof this key on a direct connection.
    const key = req.ip ?? req.socket.remoteAddress ?? "unknown";
    const entry = buckets.get(key);
    if (!entry || entry.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + 60_000 });
      next();
      return;
    }
    entry.count += 1;
    if (entry.count > maxPerMinute) {
      res.setHeader("Retry-After", String(Math.max(1, Math.ceil((entry.resetAt - now) / 1000))));
      sendProblem(
        res,
        429,
        "Too many requests",
        "Rate limit exceeded. Please wait a moment and try again.",
        "https://tools.ietf.org/html/rfc6585#section-4"
      );
      return;
    }
    next();
  };
}

// ---------------------------------------------------------------------------
// Express Application
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Response Caching, Singleflight, Timing & Idempotency Helpers
// ---------------------------------------------------------------------------

interface PublicCacheEntry {
  revision: string;
  etag: string;
  json: string;
}

const publicResponseCache = new Map<string, PublicCacheEntry>();
const publicResponseInFlight = new Map<string, Promise<PublicCacheEntry>>();

async function sendCachedJson(
  req: Request,
  res: Response,
  options: {
    key: string;
    revision: string | number;
    cacheControl?: string;
    build: () => unknown;
  }
): Promise<void> {
  const revision = String(options.revision);
  const versionedKey = `${options.key}@${revision}`;
  let entry = publicResponseCache.get(versionedKey);
  let cacheStatus = "HIT";

  if (!entry) {
    cacheStatus = "MISS";
    let inFlight = publicResponseInFlight.get(versionedKey);
    if (!inFlight) {
      inFlight = Promise.resolve()
        .then(() => {
          const json = JSON.stringify(options.build());
          const etag = `"${crypto.createHash("sha1").update(json).digest("base64url")}"`;
          return { revision, etag, json };
        })
        .finally(() => {
          publicResponseInFlight.delete(versionedKey);
        });
      publicResponseInFlight.set(versionedKey, inFlight);
    }
    entry = await inFlight;
    const prefix = `${options.key}@`;
    for (const existingKey of publicResponseCache.keys()) {
      if (existingKey.startsWith(prefix) && existingKey !== versionedKey) {
        publicResponseCache.delete(existingKey);
      }
    }
    publicResponseCache.set(versionedKey, entry);
    if (publicResponseCache.size > 512) {
      const oldest = publicResponseCache.keys().next().value;
      if (oldest) publicResponseCache.delete(oldest);
    }
  }

  res.setHeader("ETag", entry.etag);
  res.setHeader("Cache-Control", options.cacheControl ?? "public, max-age=0, must-revalidate");
  res.setHeader("Vary", "X-Tenant-Id, Accept-Encoding");
  res.setHeader("X-ZipGrip-Cache", cacheStatus);

  const ifNoneMatch = req.headers["if-none-match"];
  const incoming = Array.isArray(ifNoneMatch) ? ifNoneMatch.join(",") : (ifNoneMatch ?? "");
  const candidates = incoming.split(",").map((value) => value.trim());
  if (candidates.includes(entry.etag) || candidates.includes("*")) {
    res.status(304).end();
    return;
  }
  res.type("application/json").send(entry.json);
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
    .join(",")}}`;
}

function pruneIdempotencyStore(): void {
  const nowMs = Date.now();
  for (const [key, entry] of idempotencyStore) {
    const expired = nowMs - entry.createdAtMs > IDEMPOTENCY_TTL_MS;
    const stalePending = entry.state === "pending" && nowMs - entry.createdAtMs > 60_000;
    if (expired || stalePending) idempotencyStore.delete(key);
  }
}

/**
 * Reusable Idempotency-Key support for mutation routes. Replays a completed 2xx response,
 * rejects payload reuse with 409, and blocks concurrent duplicates while the first is in flight.
 */
function idempotencyMiddleware(scope: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const rawHeader = req.headers["idempotency-key"];
    const key = (Array.isArray(rawHeader) ? rawHeader[0] : rawHeader)?.trim() ?? "";
    if (!key) {
      next();
      return;
    }
    if (!IDEMPOTENCY_KEY_PATTERN.test(key)) {
      sendProblem(
        res,
        400,
        "Invalid idempotency key",
        "The Idempotency-Key header must be 8–128 URL-safe characters."
      );
      return;
    }

    const tenantId = (req as TenantScopedRequest).tenantId ?? "";
    const storeKey = `${scope}:${tenantId}:${key}`;
    const fingerprint = crypto
      .createHash("sha256")
      .update(`${req.method} ${req.originalUrl} ${tenantId} ${canonicalJson(req.body ?? {})}`)
      .digest("hex");

    pruneIdempotencyStore();
    const existing = idempotencyStore.get(storeKey);
    if (existing) {
      if (existing.fingerprint !== fingerprint) {
        sendProblem(
          res,
          409,
          "Idempotency key reused",
          "This Idempotency-Key was already used for a different request payload.",
          "https://tools.ietf.org/html/rfc9110#section-15.5.10"
        );
        return;
      }
      if (existing.state === "pending") {
        res.setHeader("Retry-After", "1");
        sendProblem(
          res,
          409,
          "Request in progress",
          "A request with this Idempotency-Key is already being processed. Retry shortly.",
          "https://tools.ietf.org/html/rfc9110#section-15.5.10"
        );
        return;
      }
      res.setHeader("Idempotency-Replayed", "true");
      res.setHeader("Cache-Control", "no-store");
      if (existing.location) res.setHeader("Location", existing.location);
      res.status(existing.statusCode ?? 200).type(existing.contentType ?? "application/json").send(existing.body ?? "");
      return;
    }

    const entry: IdempotencyEntry = { fingerprint, state: "pending", createdAtMs: Date.now() };
    if (idempotencyStore.size >= 5000) {
      const oldestKey = idempotencyStore.keys().next().value;
      if (oldestKey) idempotencyStore.delete(oldestKey);
    }
    idempotencyStore.set(storeKey, entry);
    res.once("close", () => {
      if (entry.state === "pending" && !res.writableEnded) {
        idempotencyStore.delete(storeKey);
      }
    });
    const originalSend = res.send.bind(res);
    res.send = ((body?: unknown) => {
      const statusCode = res.statusCode;
      if (statusCode >= 200 && statusCode < 300) {
        entry.state = "complete";
        entry.statusCode = statusCode;
        entry.body = typeof body === "string" ? body : JSON.stringify(body ?? "");
        const contentType = res.getHeader("Content-Type");
        entry.contentType = typeof contentType === "string" ? contentType : "application/json";
        const location = res.getHeader("Location");
        if (typeof location === "string") entry.location = location;
        entry.createdAtMs = Date.now();
      } else {
        idempotencyStore.delete(storeKey);
      }
      return originalSend(body);
    }) as typeof res.send;
    next();
  };
}

const app = express();
if (TRUST_PROXY_HOPS > 0) {
  app.set("trust proxy", TRUST_PROXY_HOPS);
}
app.disable("x-powered-by");
// Compress text responses (HTML, JS, CSS, JSON, SVG) over 1 KB with gzip/deflate.
// Images and WebP assets are already compressed and are skipped by the middleware's content-type filter.
app.use(compression({ threshold: 1024 }));
app.use(express.json({ limit: "256kb" }));
app.use((req, res, next) => {
  const startedAt = process.hrtime.bigint();
  const incomingReqId = req.headers["x-request-id"];
  const requestId =
    typeof incomingReqId === "string" && /^[A-Za-z0-9_.:-]{6,128}$/.test(incomingReqId.trim())
      ? incomingReqId.trim()
      : crypto.randomUUID();
  res.setHeader("X-Request-Id", requestId);
  res.setHeader("X-Instance-Id", INSTANCE_ID);

  const originalWriteHead = res.writeHead.bind(res) as (...args: unknown[]) => Response;
  res.writeHead = ((...args: unknown[]) => {
    if (!res.headersSent) {
      const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
      res.setHeader("Server-Timing", `app;dur=${durationMs.toFixed(2)}`);
    }
    return originalWriteHead(...args);
  }) as typeof res.writeHead;
  next();
});

// Baseline security headers on every response (API, static assets and HTML).
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Permissions-Policy", "camera=(), geolocation=(), microphone=(self)");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  next();
});

// Persist state after mutating API responses complete (PostgreSQL / DATA_FILE).
app.use("/api", (req, res, next) => {
  if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS") {
    res.on("finish", () => {
      if (res.statusCode >= 200 && res.statusCode < 400) {
        schedulePersistState();
      }
    });
  }
  next();
});

// Health endpoints (load-balancer liveness + live PostgreSQL readiness probes)
app.get("/health/live", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json({
    status: "ok",
    instanceId: INSTANCE_ID,
    uptimeSeconds: Math.round(process.uptime()),
  });
});

app.get("/health/ready", async (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (!serverReady || serverShuttingDown) {
    res.status(503).json({
      status: "draining",
      instanceId: INSTANCE_ID,
    });
    return;
  }

  let database: DatabaseHealthStatus = {
    enabled: false,
    engine: "memory",
    mode: "disabled",
    status: "ok",
    latencyMs: 0,
  };
  if (pgStore) {
    database = await pgStore.checkHealth();
    if (database.status !== "ok") {
      res.status(503).json({
        status: "degraded",
        instanceId: INSTANCE_ID,
        database,
      });
      return;
    }
  }

  const dhakaZones = DHAKA_HUB.zones.filter((z) => z.active).length;
  res.json({
    status: "ok",
    instanceId: INSTANCE_ID,
    primaryCity: DHAKA_HUB.city,
    activeZones: dhakaZones,
    multiHubEnabled: MULTI_HUB_ENABLED,
    catalogCount: getTenantProducts("zipgrip-dhaka").length,
    uptimeSeconds: Math.round(process.uptime()),
    database,
  });
});

// Tenants (tenant-agnostic listing + route-scoped config)
app.get("/api/v1/tenants", (req, res) => {
  void sendCachedJson(req, res, {
    key: "tenants",
    revision: hubRevision,
    build: () =>
      [...TENANTS].sort((a, b) => {
        if (a.id === "zipgrip-dhaka") return -1;
        if (b.id === "zipgrip-dhaka") return 1;
        return a.name.localeCompare(b.name);
      }),
  });
});

function paramString(value: string | string[] | undefined): string {
  if (typeof value === "string") return value;
  return Array.isArray(value) ? (value[0] ?? "") : "";
}

app.get("/api/v1/tenants/:tenantId/config", (req, res) => {
  const tenantId = paramString(req.params.tenantId).trim();
  if (!TENANT_ID_PATTERN.test(tenantId)) {
    sendProblem(res, 400, "Invalid tenant", "The supplied tenant identifier is not valid.");
    return;
  }
  const tenant = TENANTS_BY_ID.get(tenantId);
  if (!tenant) {
    sendProblem(
      res,
      404,
      "Tenant not found",
      `No storefront is configured for tenant '${tenantId}'.`,
      "https://tools.ietf.org/html/rfc9110#section-15.5.5"
    );
    return;
  }
  void sendCachedJson(req, res, {
    key: `tenant-config:${tenantId}`,
    revision: `${hubRevision}:${catalogRevision}`,
    build: () => tenant,
  });
});

// Tenant resolution middleware for all remaining /api/v1/* routes
app.use("/api/v1", (req: TenantScopedRequest, res: Response, next: NextFunction) => {
  const rawHeader = req.headers["x-tenant-id"];
  const tenantId = (Array.isArray(rawHeader) ? rawHeader[0] : rawHeader)?.trim() ?? "";
  if (!tenantId) {
    sendProblem(
      res,
      400,
      "Tenant header required",
      "The X-Tenant-Id header is required for this endpoint."
    );
    return;
  }
  if (!TENANT_ID_PATTERN.test(tenantId)) {
    sendProblem(res, 400, "Invalid tenant", "The supplied tenant identifier is not valid.");
    return;
  }
  if (!TENANTS_BY_ID.has(tenantId)) {
    sendProblem(
      res,
      404,
      "Tenant not found",
      `No storefront is configured for tenant '${tenantId}'.`,
      "https://tools.ietf.org/html/rfc9110#section-15.5.5"
    );
    return;
  }
  req.tenantId = tenantId;
  next();
});

// Active hub and special delivery zones for the resolved tenant storefront.
app.get("/api/v1/hub", (req: TenantScopedRequest, res: Response) => {
  const tenantId = req.tenantId!;
  const tenant = TENANTS_BY_ID.get(tenantId)!;
  void sendCachedJson(req, res, {
    key: `hub:${tenantId}`,
    revision: `${hubRevision}:${tenant.hub.revision}`,
    build: () => tenant.hub,
  });
});

// ---------------------------------------------------------------------------
// Catalog Routes
// ---------------------------------------------------------------------------

function toProductDto(p: ProductRecord) {
  const availableQty = computeAvailableQty(p);
  const stockStatus = computeStockStatus(p);
  const landedCost = p.landedCost ?? Math.round(p.price * 0.58);
  const marginPct = p.price > 0 ? Math.round(((p.price - landedCost) / p.price) * 100) : 0;
  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    categoryId: p.categoryId,
    subcategory: p.subcategory,
    price: p.price,
    landedCost,
    marginPct,
    supplierName: p.supplierName ?? "Dhaka Artisan Guild",
    moq: p.moq ?? 10,
    leadTimeDays: p.leadTimeDays ?? 5,
    offerReady: p.offerReady ?? true,
    tag: p.tag,
    imageUrl: p.imageUrl,
    description: p.description,
    inStock: availableQty > 0,
    onHandQty: p.onHandQty,
    reservedQty: p.reservedQty,
    lowStockThreshold: p.lowStockThreshold,
    availableQty,
    stockStatus,
  };
}

app.get("/api/v1/products", (req: TenantScopedRequest, res: Response) => {
  const tenantId = req.tenantId!;
  const category = typeof req.query.category === "string" ? req.query.category.trim() : "";
  const subcategory = typeof req.query.subcategory === "string" ? req.query.subcategory.trim() : "";
  const search = typeof req.query.search === "string" ? req.query.search.trim().toLowerCase() : "";

  let items = getTenantProducts(tenantId);

  if (category && category.toLowerCase() !== "all") {
    const catLower = category.toLowerCase();
    items = items.filter((p) => p.categoryId === catLower);
  }
  if (subcategory && subcategory.toLowerCase() !== "all") {
    items = items.filter((p) => p.subcategory === subcategory);
  }
  if (search) {
    items = items.filter(
      (p) =>
        p.name.toLowerCase().includes(search) ||
        p.description.toLowerCase().includes(search) ||
        p.tag.toLowerCase().includes(search) ||
        p.subcategory.toLowerCase().includes(search)
    );
  }

  const filtered = category || subcategory || search;
  if (!filtered) {
    void sendCachedJson(req, res, {
      key: `products:${tenantId}`,
      revision: catalogRevision,
      build: () => items.map(toProductDto),
    });
    return;
  }
  res.json(items.map(toProductDto));
});

app.get("/api/v1/products/:productId", (req: TenantScopedRequest, res: Response) => {
  const tenantId = req.tenantId!;
  const rawId = paramString(req.params.productId);
  if (!/^\d+$/.test(rawId)) {
    sendProblem(
      res,
      404,
      "Product not found",
      `Product ${rawId} is not available in this storefront.`,
      "https://tools.ietf.org/html/rfc9110#section-15.5.5"
    );
    return;
  }
  const productId = Number.parseInt(rawId, 10);
  const product = getProductById(tenantId, productId);
  if (!product) {
    sendProblem(
      res,
      404,
      "Product not found",
      `Product ${productId} is not available in this storefront.`,
      "https://tools.ietf.org/html/rfc9110#section-15.5.5"
    );
    return;
  }
  void sendCachedJson(req, res, {
    key: `product:${tenantId}:${productId}`,
    revision: catalogRevision,
    build: () => toProductDto(product),
  });
});

// ---------------------------------------------------------------------------
// Customer Reviews Routes
// ---------------------------------------------------------------------------

const reviewWriteLimiter = createRateLimiter(20);
const reviewReadLimiter = createRateLimiter(1200);
const MAX_REVIEWS_PER_PRODUCT = 200;

function stripControlChars(value: string): string {
  return value.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim();
}

function buildReviewSummary(reviews: ReviewRecord[]) {
  const totalCount = reviews.length;
  const counts = [0, 0, 0, 0, 0, 0]; // index 1..5
  let sum = 0;
  for (const r of reviews) {
    if (r.rating >= 1 && r.rating <= 5) {
      counts[r.rating] = (counts[r.rating] ?? 0) + 1;
      sum += r.rating;
    }
  }
  const averageRating = totalCount > 0 ? Math.round((sum / totalCount) * 10) / 10 : 0;
  const breakdown = [5, 4, 3, 2, 1].map((stars) => {
    const count = counts[stars] ?? 0;
    const percentage = totalCount > 0 ? Math.round((count / totalCount) * 100) : 0;
    return { stars, count, percentage };
  });
  return { averageRating, totalCount, breakdown };
}

function toReviewDto(r: ReviewRecord) {
  return {
    id: r.id,
    productId: r.productId,
    authorName: r.authorName,
    rating: r.rating,
    title: r.title,
    comment: r.comment,
    verifiedPurchase: r.verifiedPurchase,
    createdAtUtc: r.createdAtUtc,
  };
}

app.get("/api/v1/products/:productId/reviews", reviewReadLimiter, (req: TenantScopedRequest, res: Response) => {
  const tenantId = req.tenantId!;
  const rawId = paramString(req.params.productId);
  if (!/^\d+$/.test(rawId)) {
    sendProblem(
      res,
      404,
      "Product not found",
      `Product ${rawId} is not available in this storefront.`,
      "https://tools.ietf.org/html/rfc9110#section-15.5.5"
    );
    return;
  }
  const productId = Number.parseInt(rawId, 10);
  const product = getProductById(tenantId, productId);
  if (!product) {
    sendProblem(
      res,
      404,
      "Product not found",
      `Product ${productId} is not available in this storefront.`,
      "https://tools.ietf.org/html/rfc9110#section-15.5.5"
    );
    return;
  }

  void sendCachedJson(req, res, {
    key: `reviews:${tenantId}:${productId}`,
    revision: reviewRevision,
    build: () => {
      const key = `${tenantId}:${productId}`;
      const list = [...(reviewsByKey.get(key) ?? [])].sort((a, b) =>
        b.createdAtUtc.localeCompare(a.createdAtUtc)
      );
      return {
        summary: getReviewSummary(key),
        reviews: list.map(toReviewDto),
      };
    },
  });
});

app.post(
  "/api/v1/products/:productId/reviews",
  reviewWriteLimiter,
  idempotencyMiddleware("reviews"),
  (req: TenantScopedRequest, res: Response) => {
  const tenantId = req.tenantId!;
  const rawId = paramString(req.params.productId);
  if (!/^\d+$/.test(rawId)) {
    sendProblem(
      res,
      404,
      "Product not found",
      `Product ${rawId} is not available in this storefront.`,
      "https://tools.ietf.org/html/rfc9110#section-15.5.5"
    );
    return;
  }
  const productId = Number.parseInt(rawId, 10);
  const product = getProductById(tenantId, productId);
  if (!product) {
    sendProblem(
      res,
      404,
      "Product not found",
      `Product ${productId} is not available in this storefront.`,
      "https://tools.ietf.org/html/rfc9110#section-15.5.5"
    );
    return;
  }

  const body = req.body as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    sendValidationProblem(res, { Body: ["Request body must be a JSON object."] });
    return;
  }

  const errors: Record<string, string[]> = {};
  const authorName = typeof body.authorName === "string" ? stripControlChars(body.authorName) : "";
  const title = typeof body.title === "string" ? stripControlChars(body.title) : "";
  const comment = typeof body.comment === "string" ? stripControlChars(body.comment) : "";
  const rating = body.rating;

  if (authorName.length < 2 || authorName.length > 80) {
    errors.authorName = ["Please enter your name (2–80 characters)."];
  }
  if (typeof rating !== "number" || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    errors.rating = ["Please choose a rating from 1 to 5 stars."];
  }
  if (title.length > 100) {
    errors.title = ["Headline must be 100 characters or fewer."];
  }
  if (comment.length < 10 || comment.length > 1000) {
    errors.comment = ["Review must be between 10 and 1,000 characters."];
  }

  if (Object.keys(errors).length > 0) {
    sendValidationProblem(res, errors);
    return;
  }

  const reviewer = getOptionalBearerUser(req);
  const verifiedPurchase = reviewer
    ? hasUserPurchasedProduct(tenantId, reviewer.id, productId)
    : false;

  const key = `${tenantId}:${productId}`;
  const current = reviewsByKey.get(key) ?? [];
  const created: ReviewRecord = {
    id: `rev_${crypto.randomBytes(6).toString("hex")}`,
    tenantId,
    productId,
    authorName,
    rating: rating as number,
    title,
    comment,
    verifiedPurchase,
    createdAtUtc: new Date().toISOString(),
  };

  // Verified members earn a one-time review bonus per product; unverified reviews earn nothing.
  if (reviewer && verifiedPurchase) {
    const rewardKey = `${tenantId}:${reviewer.id}:${productId}`;
    if (!reviewRewardKeys.has(rewardKey)) {
      reviewRewardKeys.add(rewardKey);
      const loyalty = getOrInitLoyalty(reviewer.id);
      loyalty.reviewPoints += 50;
    }
  }

  const next = [created, ...current].slice(0, MAX_REVIEWS_PER_PRODUCT);
  reviewsByKey.set(key, next);
  const summary = buildReviewSummary(next);
  reviewSummaryCache.set(key, summary);
  reviewRevision += 1;

  res.status(201).json({
    review: toReviewDto(created),
    summary,
  });
  }
);

app.get("/api/v1/bundles", (req: TenantScopedRequest, res: Response) => {
  const tenantId = req.tenantId!;
  const tenant = TENANTS_BY_ID.get(tenantId);
  if (!tenant?.features.bundles_enabled) {
    sendProblem(
      res,
      403,
      "Bundles unavailable",
      "The bundles capability is not enabled for this storefront.",
      "https://tools.ietf.org/html/rfc9110#section-15.5.4"
    );
    return;
  }
  void sendCachedJson(req, res, {
    key: `bundles:${tenantId}`,
    revision: catalogRevision,
    build: () =>
      getTenantBundles(tenantId).map((b) => ({
        id: b.id,
        name: b.name,
        subtitle: b.subtitle,
        description: b.description,
        imageUrl: b.imageUrl,
        productIds: b.productIds,
        bundlePrice: b.bundlePrice,
        compareAtPrice: b.compareAtPrice,
        badge: b.badge,
      })),
  });
});

// ---------------------------------------------------------------------------
// Cart Routes
// ---------------------------------------------------------------------------

const cartLimiter = createRateLimiter(3000);

function getValidCartId(req: Request): string | null {
  const raw = req.headers["x-cart-id"];
  const cartId = (Array.isArray(raw) ? raw[0] : raw)?.trim() ?? "";
  return CART_ID_PATTERN.test(cartId) ? cartId : null;
}

function getOptionalBearerUser(req: Request): UserRecord | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
  const verified = verifyJwt(authHeader.slice(7).trim());
  return verified ? (usersById.get(verified.sub) ?? null) : null;
}

function validateCartItemsBody(
  body: { items?: unknown },
  tenantId: string,
  res: Response
): CartLineDto[] | null {
  if (!body || !Array.isArray(body.items)) {
    sendValidationProblem(res, { Items: ["Items are required."] });
    return null;
  }
  if (body.items.length > 50) {
    sendValidationProblem(res, { Items: ["A bag can contain at most 50 lines."] });
    return null;
  }

  const seen = new Set<number>();
  const lines: CartLineDto[] = [];
  for (const rawItem of body.items) {
    if (!rawItem || typeof rawItem !== "object") {
      sendValidationProblem(res, { Items: ["Each bag item must be an object."] });
      return null;
    }
    const productId = (rawItem as { productId?: unknown }).productId;
    const quantity = (rawItem as { quantity?: unknown }).quantity;
    if (
      typeof productId !== "number" ||
      !Number.isInteger(productId) ||
      productId <= 0 ||
      typeof quantity !== "number" ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > 20
    ) {
      sendValidationProblem(res, {
        Items: ["Each line must have a valid productId and quantity between 1 and 20."],
      });
      return null;
    }
    if (seen.has(productId)) {
      sendValidationProblem(res, { Items: ["Duplicate products are not allowed."] });
      return null;
    }
    seen.add(productId);
    lines.push({ productId, quantity });
  }

  const availableIds = inStockProductIdsByTenant.get(tenantId) ?? new Set<number>();
  if (lines.some((line) => !availableIds.has(line.productId))) {
    sendProblem(
      res,
      400,
      "Invalid cart identifier",
      "One or more bag items are unavailable in this storefront."
    );
    return null;
  }
  return lines;
}

app.get("/api/v1/cart", cartLimiter, (req: TenantScopedRequest, res: Response) => {
  const cartId = getValidCartId(req);
  if (!cartId) {
    sendProblem(
      res,
      400,
      "Invalid cart identifier",
      "The X-Cart-Id header must be 16-64 URL-safe characters."
    );
    return;
  }
  const tenantId = req.tenantId!;
  const user = getOptionalBearerUser(req);
  if (user) {
    const userItems = userCartsByKey.get(`${tenantId}:${user.id}`);
    if (userItems && userItems.length > 0) {
      res.json({ items: userItems });
      return;
    }
  }
  const key = `${tenantId}:${cartId}`;
  res.json({ items: cartsByKey.get(key) ?? [] });
});

app.put("/api/v1/cart", cartLimiter, (req: TenantScopedRequest, res: Response) => {
  const cartId = getValidCartId(req);
  if (!cartId) {
    sendProblem(
      res,
      400,
      "Invalid cart identifier",
      "The X-Cart-Id header must be 16-64 URL-safe characters."
    );
    return;
  }

  const tenantId = req.tenantId!;
  const lines = validateCartItemsBody(req.body as { items?: unknown }, tenantId, res);
  if (!lines) return;

  cartsByKey.set(`${tenantId}:${cartId}`, lines);
  const user = getOptionalBearerUser(req);
  if (user) {
    userCartsByKey.set(`${tenantId}:${user.id}`, lines);
  }
  res.json({ items: lines });
});

app.post(
  "/api/v1/cart/merge",
  cartLimiter,
  idempotencyMiddleware("cart-merge"),
  (req: TenantScopedRequest, res: Response) => {
  const user = requireBearerUser(req, res);
  if (!user) return;
  const cartId = getValidCartId(req);
  if (!cartId) {
    sendProblem(
      res,
      400,
      "Invalid cart identifier",
      "The X-Cart-Id header must be 16-64 URL-safe characters."
    );
    return;
  }

  const tenantId = req.tenantId!;
  const rawBody = (req.body ?? {}) as { items?: unknown };
  const guestLines = Array.isArray(rawBody.items)
    ? validateCartItemsBody(rawBody, tenantId, res)
    : [];
  if (!guestLines) return;

  const existingUserLines = userCartsByKey.get(`${tenantId}:${user.id}`) ?? [];
  const mergedMap = new Map<number, number>();
  for (const line of existingUserLines) {
    mergedMap.set(line.productId, Math.min(20, Math.max(1, line.quantity)));
  }
  for (const line of guestLines) {
    const prev = mergedMap.get(line.productId) ?? 0;
    mergedMap.set(line.productId, Math.min(20, prev + line.quantity));
  }

  const merged = Array.from(mergedMap.entries()).map(([productId, quantity]) => ({
    productId,
    quantity,
  }));
  cartsByKey.set(`${tenantId}:${cartId}`, merged);
  userCartsByKey.set(`${tenantId}:${user.id}`, merged);
  res.json({ items: merged });
});

app.delete("/api/v1/cart", cartLimiter, (req: TenantScopedRequest, res: Response) => {
  const cartId = getValidCartId(req);
  if (!cartId) {
    sendProblem(
      res,
      400,
      "Invalid cart identifier",
      "The X-Cart-Id header must be 16-64 URL-safe characters."
    );
    return;
  }
  const tenantId = req.tenantId!;
  cartsByKey.delete(`${tenantId}:${cartId}`);
  const user = getOptionalBearerUser(req);
  if (user) {
    userCartsByKey.delete(`${tenantId}:${user.id}`);
  }
  res.status(204).end();
});

// ---------------------------------------------------------------------------
// Order Routes
// ---------------------------------------------------------------------------

const checkoutLimiter = createRateLimiter(200);

function generateOrderNumber(): string {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const candidate = `ZG-${crypto.randomInt(100000, 1000000)}`;
    if (!ordersByNumber.has(candidate)) return candidate;
  }
  return `ZG-${crypto.randomInt(100000, 1000000)}-${Date.now().toString().slice(-3)}`;
}

app.get("/api/v1/coupons", checkoutLimiter, (req: TenantScopedRequest, res: Response) => {
  const tenantId = req.tenantId!;
  void sendCachedJson(req, res, {
    key: `coupons:${tenantId}`,
    revision: hubRevision,
    build: () => ({ coupons: PROMO_CODES }),
  });
});

app.post("/api/v1/coupons/validate", checkoutLimiter, (req: TenantScopedRequest, res: Response) => {
  const tenantId = req.tenantId!;
  const tenant = TENANTS_BY_ID.get(tenantId)!;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const rawCode = typeof body.code === "string" ? body.code : "";

  const rawZoneId = typeof body.zoneId === "string" ? body.zoneId.trim() : "";
  let deliveryFee: number;
  if (rawZoneId) {
    const zone = findActiveHubZone(tenantId, rawZoneId);
    if (!zone) {
      sendValidationProblem(res, {
        ZoneId: ["Select an active special delivery zone for this city hub."],
      });
      return;
    }
    deliveryFee = zone.deliveryFee;
  } else {
    const deliveryZone =
      body.deliveryZone === "outside_metro" ? "outside_metro" : "inside_metro";
    deliveryFee =
      deliveryZone === "outside_metro"
        ? tenant.deliveryFees.outsideMetro
        : tenant.deliveryFees.insideMetro;
  }

  let subtotal = 0;
  if (Array.isArray(body.items) && body.items.length > 0 && body.items.length <= 50) {
    const seen = new Set<number>();
    for (const item of body.items) {
      const productId = (item as { productId?: unknown })?.productId;
      const quantity = (item as { quantity?: unknown })?.quantity;
      if (
        typeof productId === "number" &&
        Number.isInteger(productId) &&
        !seen.has(productId) &&
        typeof quantity === "number" &&
        Number.isInteger(quantity) &&
        quantity >= 1 &&
        quantity <= 20
      ) {
        const product = getProductById(tenantId, productId);
        if (product) {
          seen.add(productId);
          subtotal += product.price * quantity;
        }
      }
    }
  } else if (typeof body.subtotal === "number" && Number.isFinite(body.subtotal)) {
    subtotal = Math.max(0, Math.min(10_000_000, Math.round(body.subtotal)));
  }

  const result = evaluatePromoCode(rawCode, subtotal, deliveryFee, tenant.currencySymbol);
  res.json(result);
});

app.post(
  "/api/v1/orders",
  checkoutLimiter,
  idempotencyMiddleware("orders"),
  async (req: TenantScopedRequest, res: Response) => {
  const tenantId = req.tenantId!;
  const tenant = TENANTS_BY_ID.get(tenantId)!;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const errors: Record<string, string[]> = {};

  const customerName = typeof body.customerName === "string" ? body.customerName.trim() : "";
  if (customerName.length < 2) {
    errors.CustomerName = ["Full name must be at least 2 characters."];
  } else if (customerName.length > 120) {
    errors.CustomerName = ["Full name must be at most 120 characters."];
  }

  const customerPhone = typeof body.customerPhone === "string" ? body.customerPhone.trim() : "";
  const phoneDigits = customerPhone.replace(/\D/g, "").length;
  if (phoneDigits < 10 || phoneDigits > 15) {
    errors.CustomerPhone = ["Enter a valid 10+ digit mobile number."];
  }

  const customerEmail =
    typeof body.customerEmail === "string" ? body.customerEmail.trim() : "";
  if (customerEmail && (!EMAIL_PATTERN.test(customerEmail) || customerEmail.length > 256)) {
    errors.CustomerEmail = ["Enter a valid email address."];
  }

  const address = typeof body.address === "string" ? body.address.trim() : "";
  if (address.length < 4 || address.length > 250) {
    errors.Address = ["Street address is required."];
  }

  const area = typeof body.area === "string" ? body.area.trim() : "";
  if (area.length < 2 || area.length > 120) {
    errors.Area = ["Area or Thana is required."];
  }

  const district = typeof body.district === "string" ? body.district.trim() : "";
  if (district.length < 1 || district.length > 80) {
    errors.District = ["Select a delivery district."];
  }

  const deliveryNote =
    typeof body.deliveryNote === "string" ? body.deliveryNote.trim() : null;
  if (deliveryNote && deliveryNote.length > 500) {
    errors.DeliveryNote = ["Delivery note must be at most 500 characters."];
  }

  const rawZoneId = typeof body.zoneId === "string" ? body.zoneId.trim() : "";
  let selectedHubZone: DeliveryZoneDto | null = null;
  if (rawZoneId) {
    selectedHubZone = findActiveHubZone(tenantId, rawZoneId);
    if (!selectedHubZone) {
      errors.ZoneId = ["Select an active special delivery zone for this city hub."];
    }
  }

  const legacyDeliveryZone = body.deliveryZone;
  if (
    !selectedHubZone &&
    !rawZoneId &&
    legacyDeliveryZone !== "inside_metro" &&
    legacyDeliveryZone !== "outside_metro"
  ) {
    errors.DeliveryZone = ["Select a valid delivery zone."];
  }
  const deliveryZone: "inside_metro" | "outside_metro" = selectedHubZone
    ? "inside_metro"
    : legacyDeliveryZone === "outside_metro"
      ? "outside_metro"
      : "inside_metro";

  const paymentMethod = body.paymentMethod;
  if (paymentMethod !== "cash_on_delivery") {
    errors.PaymentMethod = [
      "Online payment is not available yet. Choose Cash on Delivery.",
    ];
  }

  const rawItems = body.items;
  const parsedItems: CartLineDto[] = [];
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    errors.Items = ["Your bag must contain at least one item."];
  } else if (rawItems.length > 50) {
    errors.Items = ["Too many order lines."];
  } else {
    const seen = new Set<number>();
    for (const item of rawItems) {
      const productId = (item as { productId?: unknown })?.productId;
      const quantity = (item as { quantity?: unknown })?.quantity;
      if (
        typeof productId !== "number" ||
        !Number.isInteger(productId) ||
        productId <= 0 ||
        typeof quantity !== "number" ||
        !Number.isInteger(quantity) ||
        quantity < 1 ||
        quantity > 20
      ) {
        errors.Items = ["Each order item must have a valid product and quantity (1–20)."];
        break;
      }
      if (seen.has(productId)) {
        errors.Items = ["Duplicate products are not allowed."];
        break;
      }
      seen.add(productId);
      parsedItems.push({ productId, quantity });
    }
  }

  const rawGiftWrapStyle =
    body.giftWrapStyle === undefined || body.giftWrapStyle === null
      ? "none"
      : body.giftWrapStyle;
  let giftWrapStyle: "none" | "signature_ribbon" | "velvet_keepsake" = "none";
  if (
    rawGiftWrapStyle === "none" ||
    rawGiftWrapStyle === "signature_ribbon" ||
    rawGiftWrapStyle === "velvet_keepsake"
  ) {
    giftWrapStyle = rawGiftWrapStyle;
  } else {
    errors.GiftWrapStyle = ["Select a valid gift-wrapping option."];
  }

  const sanitizeCardMessage = (value: string): string =>
    value
      .replace(/\r\n/g, "\n")
      .replace(/\r/g, "\n")
      .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, " ")
      .replace(/[^\S\n]+/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

  const rawGiftWrap =
    body.giftWrap && typeof body.giftWrap === "object" && !Array.isArray(body.giftWrap)
      ? (body.giftWrap as Record<string, unknown>)
      : null;

  const giftRecipient =
    typeof rawGiftWrap?.recipientName === "string"
      ? stripControlChars(rawGiftWrap.recipientName)
      : "";
  const giftSender =
    typeof rawGiftWrap?.senderName === "string"
      ? stripControlChars(rawGiftWrap.senderName)
      : "";
  const giftMessage =
    typeof rawGiftWrap?.message === "string"
      ? sanitizeCardMessage(rawGiftWrap.message)
      : "";
  const hidePrices =
    typeof rawGiftWrap?.hidePrices === "boolean" ? rawGiftWrap.hidePrices : true;

  if (giftWrapStyle !== "none") {
    if (giftRecipient.length > 80) {
      errors.GiftRecipient = ["Recipient name must be 80 characters or fewer."];
    }
    if (giftSender.length > 80) {
      errors.GiftSender = ["Sender name must be 80 characters or fewer."];
    }
    if (giftMessage.length > 280) {
      errors.GiftMessage = ["Personalized message must be 280 characters or fewer."];
    }
  }

  if (Object.keys(errors).length > 0) {
    sendValidationProblem(res, errors);
    return;
  }

  let subtotal = 0;
  const itemSummaries: OrderItemSummary[] = [];
  for (const item of parsedItems) {
    const product = getProductById(tenantId, item.productId);
    if (!product || !product.inStock) {
      sendValidationProblem(res, {
        Items: ["One or more items are unavailable in this storefront."],
      });
      return;
    }
    subtotal += product.price * item.quantity;
    itemSummaries.push({
      productId: product.id,
      name: product.name,
      quantity: item.quantity,
      imageUrl: product.imageUrl,
      unitPrice: product.price,
    });
  }

  const deliveryFee = selectedHubZone
    ? selectedHubZone.deliveryFee
    : deliveryZone === "outside_metro"
      ? tenant.deliveryFees.outsideMetro
      : tenant.deliveryFees.insideMetro;

  const rawPromoCode = typeof body.promoCode === "string" ? body.promoCode.trim() : "";
  let discountAmount = 0;
  let appliedPromoCode: string | null = null;
  let appliedPromoLabel: string | null = null;
  let productDiscountForLoyalty = 0;

  if (rawPromoCode) {
    const promoResult = evaluatePromoCode(
      rawPromoCode,
      subtotal,
      deliveryFee,
      tenant.currencySymbol
    );
    if (!promoResult.valid) {
      sendValidationProblem(res, {
        PromoCode: [promoResult.message],
      });
      return;
    }
    discountAmount = promoResult.coupon.discountAmount;
    appliedPromoCode = promoResult.coupon.code;
    appliedPromoLabel = promoResult.coupon.label;
    if (!promoResult.coupon.deliveryWaived) {
      productDiscountForLoyalty = discountAmount;
    }
  }

  const giftWrapSpec = GIFT_WRAP_OPTIONS[giftWrapStyle];
  const giftWrapFee = giftWrapSpec.fee;
  const giftWrap: GiftWrapDetails | null =
    giftWrapStyle === "none"
      ? null
      : {
          style: giftWrapStyle,
          label: giftWrapSpec.label,
          fee: giftWrapFee,
          recipientName: giftRecipient,
          senderName: giftSender,
          message: giftMessage,
          hidePrices,
        };

  let authenticatedUser: UserRecord | undefined;
  const orderAuth = req.headers.authorization;
  if (orderAuth && orderAuth.startsWith("Bearer ")) {
    const verified = verifyJwt(orderAuth.slice(7).trim());
    authenticatedUser = verified ? usersById.get(verified.sub) : undefined;
  }

  const orderNumber = generateOrderNumber();
  const order: OrderRecord = {
    orderNumber,
    tenantId,
    userId: authenticatedUser?.id ?? null,
    status: "Confirmed",
    stageIndex: 0,
    deliveryArea: `${area}, ${district}`,
    deliveryZone,
    deliveryZoneId: selectedHubZone?.id ?? null,
    deliveryZoneName: selectedHubZone?.name ?? null,
    hubName: tenant.hub.name,
    estimatedWindow: selectedHubZone
      ? formatZoneEtaWindow(selectedHubZone)
      : deliveryZone === "inside_metro"
        ? "Same-day within 4–6 hours"
        : "2–3 business days",
    courierName: selectedHubZone
      ? `${tenant.hub.name} Dispatch`
      : tenantId === "zipgrip-chattogram"
        ? "ZipGrip Chattogram Dispatch"
        : "ZipGrip Atelier Courier",
    items: itemSummaries,
    subtotal,
    deliveryFee,
    giftWrapFee,
    discountAmount,
    promoCode: appliedPromoCode,
    promoLabel: appliedPromoLabel,
    total: Math.max(0, subtotal + deliveryFee + giftWrapFee - discountAmount),
    giftWrap,
    createdAtUtc: new Date().toISOString(),
  };
  ordersByNumber.set(orderNumber, order);
  indexOrderCreated(order);
  orderRevision += 1;

  if (authenticatedUser) {
    const loyalty = getOrInitLoyalty(authenticatedUser.id);
    const balanceBefore = loyalty.purchasePoints + loyalty.welcomePoints + loyalty.reviewPoints;
    const { activeTier } = getLoyaltyTierInfo(balanceBefore);
    const basePoints = Math.max(0, Math.floor((subtotal - productDiscountForLoyalty + giftWrapFee) / 10));
    // Apply the member's advertised tier multiplier (1× / 1.5× / 2×).
    loyalty.purchasePoints += Math.floor(basePoints * activeTier.multiplier);
  }

  // Clear associated server-side carts (guest cart id + signed-in member cart).
  const cartId = getValidCartId(req);
  if (cartId) {
    cartsByKey.delete(`${tenantId}:${cartId}`);
    if (authenticatedUser) {
      userCartsByKey.delete(`${tenantId}:${authenticatedUser.id}`);
    }
  }

  if (pgStore) await flushPostgresNow();

  res
    .status(201)
    .location(`/api/v1/orders/${orderNumber}`)
    .json(buildOrderTrackingDto(order));
  }
);

app.get("/api/v1/orders", checkoutLimiter, (req: TenantScopedRequest, res: Response) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    sendProblem(
      res,
      401,
      "Unauthorized",
      "A valid bearer access token is required to view your recent orders.",
      "https://tools.ietf.org/html/rfc9110#section-15.5.2"
    );
    return;
  }
  const verified = verifyJwt(authHeader.slice(7).trim());
  const user = verified ? usersById.get(verified.sub) : undefined;
  if (!user) {
    sendProblem(
      res,
      401,
      "Unauthorized",
      "Your session is no longer valid. Please sign in again.",
      "https://tools.ietf.org/html/rfc9110#section-15.5.2"
    );
    return;
  }

  const tenantId = req.tenantId!;
  const matching = (ordersByUser.get(`${tenantId}:${user.id}`) ?? [])
    .slice(0, 15)
    .map(buildOrderTrackingDto);

  res.json(matching);
});

app.get("/api/v1/orders/:orderNumber", checkoutLimiter, (req: TenantScopedRequest, res: Response) => {
  const tenantId = req.tenantId!;
  const orderNumber = paramString(req.params.orderNumber).trim().toUpperCase();
  if (!ORDER_NUMBER_PATTERN.test(orderNumber)) {
    sendProblem(
      res,
      400,
      "Invalid order number",
      "Order numbers follow the format ZG-123456.",
      "https://tools.ietf.org/html/rfc9110#section-15.5.1"
    );
    return;
  }
  const order = ordersByNumber.get(orderNumber);
  if (!order || order.tenantId !== tenantId) {
    sendProblem(
      res,
      404,
      "Order not found",
      `No order '${orderNumber}' exists in this storefront.`,
      "https://tools.ietf.org/html/rfc9110#section-15.5.5"
    );
    return;
  }
  res.json(buildOrderTrackingDto(order));
});

// ---------------------------------------------------------------------------
// Auth Routes
// ---------------------------------------------------------------------------

const authLimiter = createRateLimiter(600);
// Tighter limit for credential endpoints (login, register, password reset, admin claim).
const sensitiveAuthLimiter = createRateLimiter(30);

function issueSession(user: UserRecord, tenantId: string, req: Request, res: Response) {
  const access = createJwt(user);
  const refreshToken = crypto.randomBytes(48).toString("base64url");
  const nowMs = Date.now();
  const expiresAtMs = nowMs + REFRESH_TOKEN_TTL_MS;
  const tokenHash = hashToken(refreshToken);

  refreshTokensByHash.set(tokenHash, {
    userId: user.id,
    tokenHash,
    createdAtMs: nowMs,
    expiresAtMs,
    revokedAtMs: null,
  });

  setRefreshCookie(req, res, refreshToken, expiresAtMs);
  return {
    userId: user.id,
    fullName: user.fullName,
    email: user.email,
    role: user.role,
    status: user.status,
    permissions: getEffectivePermissions(user),
    capabilityOverrides: user.capabilityOverrides,
    tenantId,
    accessToken: access.token,
    accessTokenExpiresAtUtc: access.expiresAtUtc,
  };
}

app.post("/api/v1/auth/register", sensitiveAuthLimiter, async (req: TenantScopedRequest, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const errors: Record<string, string[]> = {};

  const fullName = typeof body.fullName === "string" ? body.fullName.trim() : "";
  if (fullName.length < 2) {
    errors.FullName = ["Full name must be at least 2 characters."];
  } else if (fullName.length > 120) {
    errors.FullName = ["Full name must be at most 120 characters."];
  }

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!email) {
    errors.Email = ["Email address is required."];
  } else if (!EMAIL_PATTERN.test(email) || email.length > 256) {
    errors.Email = ["Please enter a valid email address."];
  }

  const password = typeof body.password === "string" ? body.password : "";
  if (!password) {
    errors.Password = ["Password is required."];
  } else if (password.length < 8) {
    errors.Password = ["Password must be at least 8 characters."];
  } else if (password.length > 128) {
    errors.Password = ["Password must be at most 128 characters."];
  } else if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    errors.Password = ["Password must include at least one letter and one number."];
  }

  if (Object.keys(errors).length > 0) {
    sendValidationProblem(res, errors);
    return;
  }

  if (usersByEmail.has(email)) {
    sendProblem(
      res,
      409,
      "Email already registered",
      "An account with this email address already exists. Sign in instead.",
      "https://tools.ietf.org/html/rfc9110#section-15.5.10"
    );
    return;
  }

  const user: UserRecord = {
    id: `usr_${crypto.randomUUID().replace(/-/g, "")}`,
    fullName,
    email,
    role: "customer",
    status: "active",
    capabilityOverrides: [],
    passwordHash: hashPassword(password),
    createdAtUtc: new Date().toISOString(),
  };
  usersById.set(user.id, user);
  usersByEmail.set(user.email, user);

  const session = issueSession(user, req.tenantId!, req, res);
  if (pgStore) await flushPostgresNow();
  res.status(201).location("/api/v1/auth/me").json(session);
});

app.post("/api/v1/auth/login", sensitiveAuthLimiter, (req: TenantScopedRequest, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const errors: Record<string, string[]> = {};

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!email) {
    errors.Email = ["Email address is required."];
  } else if (!EMAIL_PATTERN.test(email) || email.length > 256) {
    errors.Email = ["Please enter a valid email address."];
  }

  const password = typeof body.password === "string" ? body.password : "";
  if (!password) {
    errors.Password = ["Password is required."];
  } else if (password.length < 8) {
    errors.Password = ["Password must be at least 8 characters."];
  } else if (password.length > 128) {
    errors.Password = ["Password must be at most 128 characters."];
  }

  if (Object.keys(errors).length > 0) {
    sendValidationProblem(res, errors);
    return;
  }

  const user = usersByEmail.get(email);
  const hashToCheck = user ? user.passwordHash : DUMMY_PASSWORD_HASH;
  const passwordValid = verifyPassword(password, hashToCheck);

  if (!user || !passwordValid) {
    sendProblem(
      res,
      401,
      "Invalid email or password",
      "The email address or password you entered is incorrect.",
      "https://tools.ietf.org/html/rfc9110#section-15.5.2"
    );
    return;
  }

  if (user.status === "suspended") {
    sendProblem(
      res,
      403,
      "Account suspended",
      "This account has been suspended. Please contact a store administrator.",
      "https://tools.ietf.org/html/rfc9110#section-15.5.4"
    );
    return;
  }

  if (user.status === "invited") {
    user.status = "active";
  }

  const session = issueSession(user, req.tenantId!, req, res);
  res.json(session);
});

app.post("/api/v1/auth/refresh", authLimiter, (req: TenantScopedRequest, res: Response) => {
  if (!verifySameOriginForCookiePost(req)) {
    sendProblem(
      res,
      403,
      "Forbidden origin",
      "Cross-origin refresh requests are not allowed.",
      "https://tools.ietf.org/html/rfc9110#section-15.5.4"
    );
    return;
  }

  const cookies = parseCookies(req);
  const refreshToken = cookies[REFRESH_COOKIE_NAME];
  if (!refreshToken) {
    clearRefreshCookie(req, res);
    sendProblem(
      res,
      401,
      "Session expired",
      "The refresh token is missing, expired, or has already been used. Sign in again.",
      "https://tools.ietf.org/html/rfc9110#section-15.5.2"
    );
    return;
  }

  const tokenHash = hashToken(refreshToken);
  const stored = refreshTokensByHash.get(tokenHash);
  const user = stored ? usersById.get(stored.userId) : undefined;
  const nowMs = Date.now();

  if (!stored || !user || stored.revokedAtMs !== null || stored.expiresAtMs <= nowMs) {
    clearRefreshCookie(req, res);
    sendProblem(
      res,
      401,
      "Session expired",
      "The refresh token is missing, expired, or has already been used. Sign in again.",
      "https://tools.ietf.org/html/rfc9110#section-15.5.2"
    );
    return;
  }

  if (user.status === "suspended") {
    stored.revokedAtMs = nowMs;
    clearRefreshCookie(req, res);
    sendProblem(
      res,
      403,
      "Account suspended",
      "This account has been suspended. Please contact a store administrator.",
      "https://tools.ietf.org/html/rfc9110#section-15.5.4"
    );
    return;
  }

  stored.revokedAtMs = nowMs;
  const session = issueSession(user, req.tenantId!, req, res);
  res.json(session);
});

app.post("/api/v1/auth/logout", authLimiter, (req: TenantScopedRequest, res: Response) => {
  if (!verifySameOriginForCookiePost(req)) {
    sendProblem(
      res,
      403,
      "Forbidden origin",
      "Cross-origin logout requests are not allowed.",
      "https://tools.ietf.org/html/rfc9110#section-15.5.4"
    );
    return;
  }

  const cookies = parseCookies(req);
  const refreshToken = cookies[REFRESH_COOKIE_NAME];
  if (refreshToken) {
    const stored = refreshTokensByHash.get(hashToken(refreshToken));
    if (stored && stored.revokedAtMs === null) {
      stored.revokedAtMs = Date.now();
    }
  }
  clearRefreshCookie(req, res);
  res.status(204).end();
});

app.get("/api/v1/auth/me", (req: TenantScopedRequest, res: Response) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    sendProblem(
      res,
      401,
      "Unauthorized",
      "A valid bearer access token is required.",
      "https://tools.ietf.org/html/rfc9110#section-15.5.2"
    );
    return;
  }
  const verified = verifyJwt(authHeader.slice(7).trim());
  const user = verified ? usersById.get(verified.sub) : undefined;
  if (!user) {
    sendProblem(
      res,
      401,
      "Account not found",
      "The authenticated account no longer exists.",
      "https://tools.ietf.org/html/rfc9110#section-15.5.2"
    );
    return;
  }
  if (user.status === "suspended") {
    sendProblem(
      res,
      403,
      "Account suspended",
      "This account has been suspended. Please contact a store administrator.",
      "https://tools.ietf.org/html/rfc9110#section-15.5.4"
    );
    return;
  }
  res.json({
    userId: user.id,
    fullName: user.fullName,
    email: user.email,
    role: user.role,
    status: user.status,
    permissions: getEffectivePermissions(user),
    capabilityOverrides: user.capabilityOverrides,
  });
});

app.get("/api/v1/auth/loyalty", authLimiter, (req: TenantScopedRequest, res: Response) => {
  const user = requireBearerUser(req, res);
  if (!user) return;
  res.json(buildLoyaltyDto(user));
});

app.post("/api/v1/auth/forgot-password", sensitiveAuthLimiter, (req: TenantScopedRequest, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!email || !EMAIL_PATTERN.test(email) || email.length > 256) {
    sendValidationProblem(res, { Email: ["Please enter a valid email address."] });
    return;
  }

  const existing = usersByEmail.get(email);
  if (existing) {
    const rawToken = crypto.randomBytes(24).toString("base64url");
    passwordResetTokensByHash.set(hashToken(rawToken), {
      userId: existing.id,
      expiresAtMs: Date.now() + 15 * 60 * 1000,
    });
  }

  res.json({
    ok: true,
    message:
      "If an account exists for that email address, password reset instructions are on the way.",
  });
});

app.get("/api/v1/auth/test-accounts", authLimiter, (_req: TenantScopedRequest, res: Response) => {
  res.setHeader("Cache-Control", "no-store");
  if (!ENABLE_TEST_ACCOUNTS) {
    res.json({ enabled: false, accounts: [] });
    return;
  }
  res.json({
    enabled: true,
    accounts: TEST_ACCOUNT_PROFILES.map((profile) => ({
      role: profile.role,
      roleLabel: profile.roleLabel,
      fullName: profile.fullName,
      email: profile.email,
      password: testAccountsPassword,
      summary: profile.summary,
    })),
  });
});

app.get("/api/v1/auth/oauth/providers", authLimiter, (req: TenantScopedRequest, res: Response) => {
  const callbackUrl = getOAuthCallbackUrl(req);
  const providers = VALID_OAUTH_PROVIDERS.map((providerId) => {
    const creds = getOAuthProviderCredentials(providerId);
    const missingEnvKeys = listMissingOAuthEnvKeys(creds);
    return {
      id: creds.id,
      name: creds.name,
      configured: missingEnvKeys.length === 0,
      missingEnvKeys,
    };
  });
  res.json({ callbackUrl, providers });
});

app.get(
  "/api/v1/auth/oauth/:provider/url",
  authLimiter,
  (req: TenantScopedRequest, res: Response) => {
    const rawProvider = paramString(req.params.provider).trim().toLowerCase();
    if (!isOAuthProvider(rawProvider)) {
      sendProblem(
        res,
        400,
        "Unsupported OAuth provider",
        "Supported OAuth 2.0 providers are Google, Facebook, and GitHub.",
        "https://tools.ietf.org/html/rfc9110#section-15.5.1"
      );
      return;
    }

    const creds = getOAuthProviderCredentials(rawProvider);
    const missingEnvKeys = listMissingOAuthEnvKeys(creds);
    const callbackUrl = getOAuthCallbackUrl(req);

    if (missingEnvKeys.length > 0) {
      res.status(503).type("application/problem+json").json({
        type: "https://tools.ietf.org/html/rfc9110#section-15.6.4",
        title: `${creds.name} sign-in is not configured`,
        status: 503,
        detail: `Add ${missingEnvKeys.join(" and ")} in Settings > Secrets and register ${callbackUrl} as an authorized redirect URI.`,
        provider: creds.id,
        missingEnvKeys,
        callbackUrl,
      });
      return;
    }

    const tx = createOAuthTransaction(creds.id, req.tenantId!, callbackUrl);
    setOAuthStateCookie(req, res, tx.nonce, tx.expiresAtMs);

    const url = buildOAuthAuthorizeUrl(creds, callbackUrl, tx.state, tx.codeChallenge);
    res.json({
      provider: creds.id,
      url,
      callbackUrl,
    });
  }
);

// ---------------------------------------------------------------------------
// Dynamic RBAC & Administration Routes
// ---------------------------------------------------------------------------

const ORDER_STATUS_STAGES: ReadonlyArray<{ status: string; stageIndex: number }> = [
  { status: "Confirmed", stageIndex: 0 },
  { status: "Curating & packing", stageIndex: 1 },
  { status: "Out for delivery", stageIndex: 2 },
  { status: "Delivered", stageIndex: 3 },
];

app.get("/api/v1/admin/bootstrap-status", authLimiter, (_req: Request, res: Response) => {
  res.json({
    adminConfigured: false,
    envOverride: false,
    bootstrapAllowed: false,
    bootstrapTokenRequired: false,
    roles: VALID_ROLES.map((role) => ({
      id: role,
      label: ROLE_METADATA[role].label,
      description: ROLE_METADATA[role].description,
      permissionCount: ROLE_METADATA[role].permissions.length,
    })),
  });
});

app.post("/api/v1/admin/bootstrap", sensitiveAuthLimiter, async (_req: TenantScopedRequest, res: Response) => {
  sendProblem(
    res,
    403,
    "Standalone administrator setup is disabled",
    "ZipGrip does not host a standalone admin role. Owner/CEO governance is managed in NineCube Merchant Panel.",
    "https://tools.ietf.org/html/rfc9110#section-15.5.4"
  );
});

app.get("/api/v1/admin/database", authLimiter, async (req: TenantScopedRequest, res: Response) => {
  const user = requirePermission("analytics:read", req, res);
  if (!user) return;
  res.setHeader("Cache-Control", "no-store");
  if (!pgStore) {
    res.json({
      engine: "memory",
      mode: "disabled",
      version: "in-memory",
      tableCount: 0,
      indexCount: 0,
      migrations: [],
      rowCounts: {
        tenants: TENANTS.length,
        products: PRODUCTS.length,
        users: usersById.size,
        orders: ordersByNumber.size,
      },
    });
    return;
  }
  try {
    const diagnostics = await pgStore.getDiagnostics();
    res.json(diagnostics);
  } catch (err) {
    sendProblem(
      res,
      500,
      "Database telemetry error",
      err instanceof Error ? err.message : "Could not inspect PostgreSQL telemetry."
    );
  }
});

app.get("/api/v1/admin/overview", authLimiter, (req: TenantScopedRequest, res: Response) => {
  const user = requireBearerUser(req, res);
  if (!user) return;
  if (!userHasPermission(user, "analytics:read") && !userHasPermission(user, "orders:read:all")) {
    sendProblem(
      res,
      403,
      "Forbidden",
      "Staff permissions are required to view storefront overview metrics.",
      "https://tools.ietf.org/html/rfc9110#section-15.5.4"
    );
    return;
  }

  const tenantId = req.tenantId!;
  const tenantOrders = getTenantOrders(tenantId);
  const tenantProducts = getTenantProducts(tenantId);
  const totalRevenue = tenantOrders.reduce((sum, o) => sum + o.total, 0);
  const pendingOrders = tenantOrders.filter((o) => o.stageIndex < 3).length;
  const deliveredOrders = tenantOrders.filter((o) => o.stageIndex === 3).length;
  const inStockCount = tenantProducts.filter((p) => computeAvailableQty(p) > 0).length;
  const lowStockCount = tenantProducts.filter((p) => computeStockStatus(p) === "low_stock").length;
  const outOfStockCount = tenantProducts.filter((p) => computeStockStatus(p) === "out_of_stock").length;
  const subscriberCount = circleSubscribersByTenant.get(tenantId)?.size ?? 0;

  const roleCounts: Record<UserRole, number> = {
    customer: 0,
    commercial_sourcing: 0,
    bd_marketing: 0,
    marketing: 0,
    customer_service: 0,
    order_management: 0,
    operations_inventory: 0,
    logistics: 0,
    logistics_finance: 0,
    finance: 0,
    owner: 0,
  };
  let activeTeamCount = 0;
  let invitedTeamCount = 0;
  let suspendedTeamCount = 0;
  for (const u of usersById.values()) {
    roleCounts[u.role] += 1;
    if (u.role !== "customer") {
      if (u.status === "active") activeTeamCount += 1;
      else if (u.status === "invited") invitedTeamCount += 1;
      else suspendedTeamCount += 1;
    }
  }

  const fulfillmentSlaPct =
    tenantOrders.length > 0
      ? Math.max(84, Math.min(100, Math.round(((deliveredOrders + Math.max(0, pendingOrders - 1)) / tenantOrders.length) * 100)))
      : 98;
  const inventoryHealthPct =
    tenantProducts.length > 0
      ? Math.round((inStockCount / tenantProducts.length) * 100)
      : 100;
  const openTicketsCount = Math.max(pendingOrders, 1);
  const overdueTicketsCount = pendingOrders > 3 ? pendingOrders - 3 : 0;
  const escalatedTicketsCount = overdueTicketsCount > 0 ? Math.min(overdueTicketsCount, 2) : 0;
  const avgFirstResponseMins = pendingOrders > 4 ? 19 : 11;
  const resolutionRatePct = overdueTicketsCount > 0 ? 91 : 96;
  const currencySymbol = TENANTS_BY_ID.get(tenantId)?.currencySymbol ?? "৳";

  type SlaStatus = "on_track" | "at_risk" | "breached";
  interface SlaCard {
    id: string;
    label: string;
    value: string;
    target: string;
    detail: string;
    status: SlaStatus;
  }

  let slaScope: "support" | "manager" | "admin" = "support";
  let slaMetrics: SlaCard[];

  if (userHasPermission(user, "users.manage")) {
    slaScope = "admin";
    slaMetrics = [
      {
        id: "team-active",
        label: "Team Members Active",
        value: String(activeTeamCount),
        target: `${invitedTeamCount} invited · ${suspendedTeamCount} suspended`,
        detail: `${countAdmins()} active administrator${countAdmins() === 1 ? "" : "s"}`,
        status: countAdmins() >= 1 ? "on_track" : "breached",
      },
      {
        id: "escalated-tickets",
        label: "Escalated Tickets",
        value: String(escalatedTicketsCount),
        target: "Target: 0 unresolved > 4h",
        detail: `${openTicketsCount} active customer cases`,
        status: escalatedTicketsCount === 0 ? "on_track" : escalatedTicketsCount <= 2 ? "at_risk" : "breached",
      },
      {
        id: "inventory-health",
        label: "Inventory Health",
        value: `${inventoryHealthPct}%`,
        target: `${lowStockCount} low · ${outOfStockCount} out of stock`,
        detail: `${inStockCount} of ${tenantProducts.length} SKUs ready`,
        status: outOfStockCount >= 4 ? "breached" : lowStockCount > 0 || outOfStockCount > 0 ? "at_risk" : "on_track",
      },
      {
        id: "system-sla",
        label: "System & API SLA",
        value: "99.94%",
        target: "Target ≥ 99.9% · Dhaka Hub",
        detail: `${auditLogs.filter((a) => a.tenantId === tenantId).length} audit events logged`,
        status: "on_track",
      },
    ];
  } else if (userHasPermission(user, "products.create") && !userHasPermission(user, "inventory.write")) {
    const offerReadyCount = tenantProducts.filter((p) => p.offerReady !== false).length;
    const avgMarginPct =
      tenantProducts.length > 0
        ? Math.round(
            tenantProducts.reduce((sum, p) => {
              const cost = p.landedCost ?? Math.round(p.price * 0.58);
              return sum + (p.price > 0 ? ((p.price - cost) / p.price) * 100 : 0);
            }, 0) / tenantProducts.length
          )
        : 0;
    slaScope = "manager";
    slaMetrics = [
      {
        id: "active-skus",
        label: "Active Catalog SKUs",
        value: String(inStockCount),
        target: `${tenantProducts.length} total listed`,
        detail: `${outOfStockCount} out of stock`,
        status: outOfStockCount === 0 ? "on_track" : outOfStockCount <= 2 ? "at_risk" : "breached",
      },
      {
        id: "offer-ready",
        label: "Offer-Ready SKUs",
        value: `${offerReadyCount}/${tenantProducts.length}`,
        target: "Target: 100% commercially approved",
        detail: "Ready for Stage 2 Marketing",
        status: offerReadyCount === tenantProducts.length ? "on_track" : "at_risk",
      },
      {
        id: "low-stock-skus",
        label: "Reorder Watchlist",
        value: String(lowStockCount + outOfStockCount),
        target: `${outOfStockCount} out · ${lowStockCount} low`,
        detail: "Supplier replenishment needed",
        status: outOfStockCount >= 4 ? "breached" : lowStockCount + outOfStockCount > 0 ? "at_risk" : "on_track",
      },
      {
        id: "avg-margin",
        label: "Avg Gross Margin",
        value: `${avgMarginPct}%`,
        target: "Target ≥ 25% margin",
        detail: "Based on landed cost vs price",
        status: avgMarginPct >= 25 ? "on_track" : "at_risk",
      },
    ];
  } else if (userHasPermission(user, "inventory.write") || userHasPermission(user, "catalog.write")) {
    slaScope = "manager";
    slaMetrics = [
      {
        id: "pending-dispatch",
        label: "Orders Pending Dispatch",
        value: String(pendingOrders),
        target: "Cutoff: 8:00 PM Dhaka",
        detail: `${deliveredOrders} completed today`,
        status: pendingOrders <= 3 ? "on_track" : pendingOrders <= 7 ? "at_risk" : "breached",
      },
      {
        id: "low-stock-skus",
        label: "Low-Stock SKUs",
        value: String(lowStockCount + outOfStockCount),
        target: `${outOfStockCount} out · ${lowStockCount} low`,
        detail: `${inStockCount} of ${tenantProducts.length} SKUs available`,
        status: outOfStockCount >= 4 ? "breached" : lowStockCount + outOfStockCount > 0 ? "at_risk" : "on_track",
      },
      {
        id: "fulfillment-sla",
        label: "Fulfillment SLA",
        value: `${fulfillmentSlaPct}%`,
        target: "Target ≥ 95% same-day",
        detail: "6 active Dhaka delivery zones",
        status: fulfillmentSlaPct >= 95 ? "on_track" : fulfillmentSlaPct >= 88 ? "at_risk" : "breached",
      },
      {
        id: "todays-revenue",
        label: "Today's Revenue",
        value: `${currencySymbol}${totalRevenue.toLocaleString()}`,
        target: `${tenantOrders.length} orders processed`,
        detail: "Live Dhaka storefront total",
        status: "on_track",
      },
    ];
  } else {
    slaScope = "support";
    slaMetrics = [
      {
        id: "open-tickets",
        label: "Open Tickets",
        value: String(openTicketsCount),
        target: "Queue cap: 12 active",
        detail: `${pendingOrders} orders awaiting handoff`,
        status: openTicketsCount <= 5 ? "on_track" : openTicketsCount <= 10 ? "at_risk" : "breached",
      },
      {
        id: "avg-first-response",
        label: "Avg. First Response",
        value: `${avgFirstResponseMins} min`,
        target: "SLA target ≤ 15 min",
        detail: "Live Dhaka concierge queue",
        status: avgFirstResponseMins <= 15 ? "on_track" : avgFirstResponseMins <= 25 ? "at_risk" : "breached",
      },
      {
        id: "overdue-tickets",
        label: "Overdue Tickets",
        value: String(overdueTicketsCount),
        target: "Target: 0 past SLA",
        detail: overdueTicketsCount === 0 ? "All replies within window" : "Prioritize oldest thread first",
        status: overdueTicketsCount === 0 ? "on_track" : overdueTicketsCount <= 2 ? "at_risk" : "breached",
      },
      {
        id: "resolution-rate",
        label: "Resolution Rate",
        value: `${resolutionRatePct}%`,
        target: "Target ≥ 92% same-day",
        detail: `${subscriberCount} Circle members supported`,
        status: resolutionRatePct >= 92 ? "on_track" : resolutionRatePct >= 85 ? "at_risk" : "breached",
      },
    ];
  }

  res.json({
    tenantId,
    totalOrders: tenantOrders.length,
    pendingOrders,
    totalRevenue: userHasPermission(user, "analytics:read") ? totalRevenue : null,
    totalProducts: tenantProducts.length,
    inStockCount,
    lowStockCount,
    outOfStockCount,
    subscriberCount: userHasPermission(user, "subscribers:read") ? subscriberCount : null,
    userCount: userHasPermission(user, "users:read") ? usersById.size : null,
    roleCounts: userHasPermission(user, "users:read") ? roleCounts : null,
    activeTeamCount,
    slaScope,
    slaMetrics,
  });
});

app.get("/api/v1/admin/orders", authLimiter, (req: TenantScopedRequest, res: Response) => {
  const user = requirePermission("orders:read:all", req, res);
  if (!user) return;

  const tenantId = req.tenantId!;
  const statusFilter =
    typeof req.query.status === "string" ? req.query.status.trim().toLowerCase() : "";

  const orders = getTenantOrders(tenantId)
    .filter((o) => !statusFilter || o.status.toLowerCase() === statusFilter)
    .map(buildOrderTrackingDto);

  res.json({
    orders,
    stages: ORDER_STATUS_STAGES,
  });
});

app.patch(
  "/api/v1/admin/orders/:orderNumber/status",
  authLimiter,
  async (req: TenantScopedRequest, res: Response) => {
    const user = requirePermission("orders:update_status", req, res);
    if (!user) return;

    const tenantId = req.tenantId!;
    const orderNumber = paramString(req.params.orderNumber).trim().toUpperCase();
    const order = ordersByNumber.get(orderNumber);
    if (!order || order.tenantId !== tenantId) {
      sendProblem(
        res,
        404,
        "Order not found",
        `No order '${orderNumber}' exists in this storefront.`,
        "https://tools.ietf.org/html/rfc9110#section-15.5.5"
      );
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const stageIndex =
      typeof body.stageIndex === "number" && Number.isInteger(body.stageIndex)
        ? body.stageIndex
        : -1;
    const match = ORDER_STATUS_STAGES.find((s) => s.stageIndex === stageIndex);
    if (!match) {
      sendValidationProblem(res, {
        StageIndex: ["Choose a valid fulfillment stage (0 to 3)."],
      });
      return;
    }

    order.stageIndex = match.stageIndex;
    order.status = match.status;
    orderRevision += 1;
    if (pgStore) await flushPostgresNow();
    res.json(buildOrderTrackingDto(order));
  }
);

app.patch(
  "/api/v1/admin/hub/zones/:zoneId",
  authLimiter,
  async (req: TenantScopedRequest, res: Response) => {
    const user = requirePermission("bundles.manage", req, res);
    if (!user) return;

    const tenantId = req.tenantId!;
    const tenant = TENANTS_BY_ID.get(tenantId)!;
    const zoneId = paramString(req.params.zoneId).trim();
    const zone = tenant.hub.zones.find((z) => z.id === zoneId);
    if (!zone) {
      sendProblem(
        res,
        404,
        "Delivery zone not found",
        `No special delivery zone '${zoneId}' is configured for this city hub.`,
        "https://tools.ietf.org/html/rfc9110#section-15.5.5"
      );
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      sendValidationProblem(res, { Body: ["Request body must be a JSON object."] });
      return;
    }

    const nextActive = body.active;
    const nextFeeRaw = body.deliveryFee;
    if (nextActive !== undefined && typeof nextActive !== "boolean") {
      sendValidationProblem(res, { Active: ["Active must be a boolean."] });
      return;
    }
    let normalizedFee: number | undefined;
    if (nextFeeRaw !== undefined) {
      const parsedFee = typeof nextFeeRaw === "number" ? nextFeeRaw : Number(nextFeeRaw);
      if (
        typeof nextFeeRaw === "boolean" ||
        !Number.isFinite(parsedFee) ||
        parsedFee <= 0 ||
        parsedFee > 100_000
      ) {
        sendValidationProblem(res, { DeliveryFee: ["Delivery fee must be between 1 and 100,000."] });
        return;
      }
      normalizedFee = Math.round(parsedFee);
    }
    if (nextActive === undefined && normalizedFee === undefined) {
      sendValidationProblem(res, {
        Body: ["Provide at least one of active or deliveryFee to update the zone."],
      });
      return;
    }

    if (typeof nextActive === "boolean") zone.active = nextActive;
    if (normalizedFee !== undefined) zone.deliveryFee = normalizedFee;
    tenant.hub.revision += 1;
    hubRevision += 1;

    if (pgStore) await flushPostgresNow();
    res.json(tenant.hub);
  }
);

app.post(
  "/api/v1/admin/products",
  authLimiter,
  async (req: TenantScopedRequest, res: Response) => {
    const user = requirePermission("catalog:write", req, res);
    if (!user) return;

    const tenantId = req.tenantId!;
    const tenantProducts = getTenantProducts(tenantId);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const errors: Record<string, string[]> = {};

    const name = typeof body.name === "string" ? stripControlChars(body.name) : "";
    if (name.length < 2 || name.length > 140) {
      errors.Name = ["Product name must be between 2 and 140 characters."];
    }

    const categoryId =
      typeof body.categoryId === "string" && body.categoryId.trim()
        ? stripControlChars(body.categoryId).toLowerCase()
        : "gifts";
    const subcategory =
      typeof body.subcategory === "string" && body.subcategory.trim()
        ? stripControlChars(body.subcategory).slice(0, 60)
        : "Curated";

    const parsedPrice = typeof body.price === "number" ? body.price : Number(body.price);
    if (typeof body.price === "boolean" || !Number.isFinite(parsedPrice) || parsedPrice <= 0 || parsedPrice > 1_000_000) {
      errors.Price = ["Selling price must be between 1 and 1,000,000."];
    }

    const parsedCost =
      body.landedCost === undefined ? Math.round((Number.isFinite(parsedPrice) ? parsedPrice : 100) * 0.58) : Number(body.landedCost);
    if (!Number.isFinite(parsedCost) || parsedCost < 0 || parsedCost > 1_000_000) {
      errors.LandedCost = ["Landed cost must be between 0 and 1,000,000."];
    }

    const supplierName =
      typeof body.supplierName === "string" && body.supplierName.trim()
        ? stripControlChars(body.supplierName).slice(0, 100)
        : "Dhaka Direct Supplier";

    const moq = body.moq === undefined ? 10 : Math.max(1, Math.round(Number(body.moq) || 10));
    const leadTimeDays = body.leadTimeDays === undefined ? 5 : Math.max(0, Math.round(Number(body.leadTimeDays) || 0));
    const offerReady = body.offerReady === undefined ? true : Boolean(body.offerReady);

    const tag =
      typeof body.tag === "string" && body.tag.trim()
        ? stripControlChars(body.tag).slice(0, 40)
        : "New Arrival";
    const description =
      typeof body.description === "string" && body.description.trim()
        ? stripControlChars(body.description).slice(0, 500)
        : `${name} — sourced and curated by Commercial & Sourcing.`;
    let imageUrl =
      typeof body.imageUrl === "string" && body.imageUrl.trim().startsWith("/")
        ? body.imageUrl.trim().slice(0, 240)
        : "/assets/products/product_luxury_gift_box_1798180997476.jpg";

    if (typeof body.fileDataBase64 === "string" && body.fileDataBase64.trim().length > 0) {
      const saved = saveValidatedProductImage(
        body.fileDataBase64,
        typeof body.mimeType === "string" ? body.mimeType : ""
      );
      if (!saved.ok) {
        errors.Image = [saved.message];
      } else {
        imageUrl = saved.url;
      }
    }

    const onHandQty =
      body.onHandQty === undefined
        ? body.inStock === false
          ? 0
          : 15
        : Math.max(0, Math.min(100_000, Math.round(Number(body.onHandQty) || 0)));

    if (Object.keys(errors).length > 0) {
      sendValidationProblem(res, errors);
      return;
    }

    const nextId = tenantProducts.reduce((max, p) => Math.max(max, p.id), 0) + 1;
    const baseSlug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || `item-${nextId}`;
    const slug = `${baseSlug}-${nextId}`;
    const created: ProductRecord = {
      id: nextId,
      tenantId,
      slug,
      name,
      categoryId,
      subcategory,
      price: Math.round(parsedPrice),
      landedCost: Math.round(parsedCost),
      supplierName,
      moq,
      leadTimeDays,
      offerReady,
      tag,
      imageUrl,
      description,
      inStock: onHandQty > 0,
      onHandQty,
      reservedQty: 0,
      lowStockThreshold: 5,
    };

    PRODUCTS.push(created);
    rebuildSecondaryIndexes();

    catalogRevision += 1;
    recordAuditLog({
      tenantId,
      actor: user,
      action: "product.created",
      targetType: "product",
      targetId: String(created.id),
      targetLabel: created.name,
      reason: `Commercial listing added (Supplier: ${supplierName})`,
      metadata: {
        price: created.price,
        landedCost: created.landedCost,
        moq: created.moq,
        offerReady: created.offerReady,
      },
    });
    if (pgStore) await flushPostgresNow();
    res.status(201).json(toProductDto(created));
  }
);

app.patch(
  "/api/v1/admin/products/:productId",
  authLimiter,
  async (req: TenantScopedRequest, res: Response) => {
    const user = requirePermission("catalog:write", req, res);
    if (!user) return;

    const tenantId = req.tenantId!;
    const productId = Number(req.params.productId);
    const product = getProductById(tenantId, productId);
    if (!product) {
      sendProblem(
        res,
        404,
        "Product not found",
        "The specified product does not exist in this storefront.",
        "https://tools.ietf.org/html/rfc9110#section-15.5.5"
      );
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const nextInStock = body.inStock;
    const nextPriceRaw = body.price;
    const nextTagRaw = body.tag;

    // Validate the whole patch first so a rejected field never leaves partial mutations behind.
    if (nextInStock !== undefined && typeof nextInStock !== "boolean") {
      sendValidationProblem(res, { InStock: ["Availability must be a boolean."] });
      return;
    }
    let normalizedPrice: number | undefined;
    if (nextPriceRaw !== undefined) {
      const parsedPrice = typeof nextPriceRaw === "number" ? nextPriceRaw : Number(nextPriceRaw);
      if (typeof nextPriceRaw === "boolean" || !Number.isFinite(parsedPrice) || parsedPrice <= 0 || parsedPrice > 1_000_000) {
        sendValidationProblem(res, { Price: ["Price must be between 1 and 1,000,000."] });
        return;
      }
      normalizedPrice = Math.round(parsedPrice);
    }
    let normalizedTag: string | undefined;
    if (nextTagRaw !== undefined) {
      if (typeof nextTagRaw !== "string") {
        sendValidationProblem(res, { Tag: ["Tag must be text."] });
        return;
      }
      const trimmedTag = stripControlChars(nextTagRaw);
      if (!trimmedTag || trimmedTag.length > 40) {
        sendValidationProblem(res, { Tag: ["Tag must be between 1 and 40 characters."] });
        return;
      }
      normalizedTag = trimmedTag;
    }

    let notifiedCount = 0;
    let productMutated = false;
    const prevOnHand = product.onHandQty;
    if (typeof nextInStock === "boolean") {
      const wasAvailable = computeAvailableQty(product) > 0;
      const restocked = !wasAvailable && nextInStock;
      if (nextInStock && computeAvailableQty(product) <= 0) {
        product.onHandQty = Math.max(product.reservedQty + 10, 10);
      } else if (!nextInStock) {
        product.onHandQty = product.reservedQty;
      }
      product.inStock = computeAvailableQty(product) > 0;
      productMutated = true;
      const inStockIds = inStockProductIdsByTenant.get(tenantId) ?? new Set<number>();
      if (product.inStock) inStockIds.add(product.id);
      else inStockIds.delete(product.id);
      inStockProductIdsByTenant.set(tenantId, inStockIds);
      if (restocked) {
        const bucketKey = `${tenantId}:${product.id}`;
        const bucket = restockAlertsByProduct.get(bucketKey) ?? [];
        notifiedCount = bucket.length;
        for (const rec of bucket) {
          restockAlertsByKey.delete(`${rec.tenantId}:${rec.productId}:${rec.channel}:${rec.contact}`);
        }
        restockAlertsByProduct.delete(bucketKey);
      }
    }
    if (normalizedPrice !== undefined) {
      product.price = normalizedPrice;
      productMutated = true;
    }
    if (normalizedTag !== undefined) {
      product.tag = normalizedTag;
      productMutated = true;
    }
    if (typeof body.name === "string") {
      const cleanName = stripControlChars(body.name);
      if (cleanName.length >= 2 && cleanName.length <= 140) {
        product.name = cleanName;
        productMutated = true;
      }
    }
    if (typeof body.categoryId === "string" && body.categoryId.trim()) {
      product.categoryId = stripControlChars(body.categoryId).toLowerCase().slice(0, 40);
      productMutated = true;
    }
    if (typeof body.subcategory === "string" && body.subcategory.trim()) {
      product.subcategory = stripControlChars(body.subcategory).slice(0, 60);
      productMutated = true;
    }
    if (typeof body.description === "string" && body.description.trim()) {
      product.description = stripControlChars(body.description).slice(0, 500);
      productMutated = true;
    }
    if (body.landedCost !== undefined) {
      const parsedCost = Number(body.landedCost);
      if (Number.isFinite(parsedCost) && parsedCost >= 0 && parsedCost <= 1_000_000) {
        product.landedCost = Math.round(parsedCost);
        productMutated = true;
      }
    }
    if (typeof body.supplierName === "string" && body.supplierName.trim()) {
      product.supplierName = stripControlChars(body.supplierName).slice(0, 100);
      productMutated = true;
    }
    if (body.moq !== undefined) {
      const parsedMoq = Math.round(Number(body.moq));
      if (Number.isFinite(parsedMoq) && parsedMoq >= 1) {
        product.moq = parsedMoq;
        productMutated = true;
      }
    }
    if (body.leadTimeDays !== undefined) {
      const parsedLead = Math.round(Number(body.leadTimeDays));
      if (Number.isFinite(parsedLead) && parsedLead >= 0) {
        product.leadTimeDays = parsedLead;
        productMutated = true;
      }
    }
    if (typeof body.offerReady === "boolean") {
      product.offerReady = body.offerReady;
      productMutated = true;
    }
    if (productMutated) {
      catalogRevision += 1;
      if (prevOnHand !== product.onHandQty) {
        recordAuditLog({
          tenantId,
          actor: user,
          action: "inventory.adjusted",
          targetType: "product",
          targetId: String(product.id),
          targetLabel: product.name,
          reason: product.onHandQty > prevOnHand ? "Restock" : "Correction",
          metadata: { previousOnHandQty: prevOnHand, newOnHandQty: product.onHandQty },
        });
      }
      if (pgStore) await flushPostgresNow();
    }

    res.json({
      ...toProductDto(product),
      notifiedCount,
    });
  }
);

app.post(
  "/api/v1/admin/products/:productId/stock",
  authLimiter,
  async (req: TenantScopedRequest, res: Response) => {
    const user = requirePermission("inventory.write", req, res);
    if (!user) return;

    const tenantId = req.tenantId!;
    const productId = Number(req.params.productId);
    const product = getProductById(tenantId, productId);
    if (!product) {
      sendProblem(
        res,
        404,
        "Product not found",
        "The specified product does not exist in this storefront.",
        "https://tools.ietf.org/html/rfc9110#section-15.5.5"
      );
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const errors: Record<string, string[]> = {};

    const mode = body.mode === "set" || body.mode === "delta" ? body.mode : "delta";
    const quantity = typeof body.quantity === "number" ? body.quantity : Number(body.quantity);
    if (!Number.isFinite(quantity) || !Number.isInteger(quantity)) {
      errors.Quantity = ["Enter a whole number stock quantity."];
    }
    if (!isStockAdjustReason(body.reason)) {
      errors.Reason = [`Reason must be one of: ${STOCK_ADJUST_REASONS.join(", ")}.`];
    }
    let nextThreshold: number | undefined;
    if (body.lowStockThreshold !== undefined) {
      const parsedThreshold =
        typeof body.lowStockThreshold === "number"
          ? body.lowStockThreshold
          : Number(body.lowStockThreshold);
      if (
        !Number.isFinite(parsedThreshold) ||
        !Number.isInteger(parsedThreshold) ||
        parsedThreshold < 0 ||
        parsedThreshold > 1000
      ) {
        errors.LowStockThreshold = ["Low-stock threshold must be between 0 and 1,000."];
      } else {
        nextThreshold = parsedThreshold;
      }
    }
    const note = typeof body.note === "string" ? stripControlChars(body.note).slice(0, 160) : "";

    const nextOnHand = mode === "set" ? quantity : product.onHandQty + quantity;
    if (Number.isInteger(quantity) && (nextOnHand < product.reservedQty || nextOnHand > 100_000)) {
      errors.Quantity = [
        `On-hand quantity must be between ${product.reservedQty} (currently reserved) and 100,000.`,
      ];
    }

    if (Object.keys(errors).length > 0) {
      sendValidationProblem(res, errors);
      return;
    }

    const previousOnHand = product.onHandQty;
    const wasAvailable = computeAvailableQty(product) > 0;
    product.onHandQty = nextOnHand;
    if (nextThreshold !== undefined) product.lowStockThreshold = nextThreshold;
    const isNowAvailable = computeAvailableQty(product) > 0;
    product.inStock = isNowAvailable;

    const inStockIds = inStockProductIdsByTenant.get(tenantId) ?? new Set<number>();
    if (isNowAvailable) inStockIds.add(product.id);
    else inStockIds.delete(product.id);
    inStockProductIdsByTenant.set(tenantId, inStockIds);

    let notifiedCount = 0;
    if (!wasAvailable && isNowAvailable) {
      const bucketKey = `${tenantId}:${product.id}`;
      const bucket = restockAlertsByProduct.get(bucketKey) ?? [];
      notifiedCount = bucket.length;
      for (const rec of bucket) {
        restockAlertsByKey.delete(`${rec.tenantId}:${rec.productId}:${rec.channel}:${rec.contact}`);
      }
      restockAlertsByProduct.delete(bucketKey);
    }

    catalogRevision += 1;
    recordStockMovement({
      tenantId,
      productId: product.id,
      productName: product.name,
      movementType: body.reason === "Restock" ? "receipt" : body.reason === "Return" ? "return" : "adjustment",
      deltaQty: nextOnHand - previousOnHand,
      balanceAfter: nextOnHand,
      reason: note ? `${body.reason as string} — ${note}` : (body.reason as string),
      actorName: user.fullName,
      actorRole: user.role,
    });
    const auditEntry = recordAuditLog({
      tenantId,
      actor: user,
      action: "inventory.adjusted",
      targetType: "product",
      targetId: String(product.id),
      targetLabel: product.name,
      reason: note ? `${body.reason as string} — ${note}` : (body.reason as string),
      metadata: {
        mode,
        delta: nextOnHand - previousOnHand,
        previousOnHandQty: previousOnHand,
        newOnHandQty: nextOnHand,
        reservedQty: product.reservedQty,
        availableQty: computeAvailableQty(product),
        lowStockThreshold: product.lowStockThreshold,
      },
    });
    if (pgStore) await flushPostgresNow();

    res.json({
      ...toProductDto(product),
      notifiedCount,
      auditEntry,
    });
  }
);

// ---------------------------------------------------------------------------
// Blueprint v2.0 Stage 2–6 Departmental Endpoints
// ---------------------------------------------------------------------------

interface MarketingCampaignRecord {
  id: string;
  tenantId: string;
  name: string;
  channel: "Meta Ads" | "TikTok" | "Google" | "Email" | "Influencer";
  productId: number | null;
  budgetMinor: number;
  status: "Draft" | "Active" | "Paused" | "Completed";
  leadsGenerated: number;
  ordersAttributed: number;
  createdAtUtc: string;
}

interface UnifiedConversationRecord {
  id: string;
  tenantId: string;
  channel: "whatsapp" | "messenger" | "instagram" | "webchat";
  customerName: string;
  customerPhone: string;
  productId: number | null;
  status: "open" | "awaiting_customer" | "draft_order_created" | "resolved";
  messages: Array<{ id: string; sender: "customer" | "agent"; text: string; createdAtUtc: string }>;
  linkedOrderNumber: string | null;
  updatedAtUtc: string;
}

interface StockMovementRecord {
  id: string;
  tenantId: string;
  productId: number;
  productName: string;
  movementType: "receipt" | "reservation" | "release" | "pick" | "adjustment" | "return" | "write_off";
  deltaQty: number;
  balanceAfter: number;
  reason: string;
  actorName: string;
  actorRole: string;
  createdAtUtc: string;
}

interface CodReconciliationRecord {
  orderNumber: string;
  codStatus: "pending_collection" | "collected_pending_remittance" | "bank_reconciled";
  courierFee: number;
  netSettled: number;
  bankRef: string;
  reconciledBy: string;
  reconciledAtUtc: string;
}

const campaignsByTenant = new Map<string, MarketingCampaignRecord[]>();
const inboxByTenant = new Map<string, UnifiedConversationRecord[]>();
const stockMovementsByTenant = new Map<string, StockMovementRecord[]>();
const codReconciliationByOrder = new Map<string, CodReconciliationRecord>();
const orderVerificationByOrder = new Map<
  string,
  { verificationStatus: "pending_review" | "awaiting_confirmation" | "confirmed" | "on_hold"; verifiedBy: string; note: string; updatedAtUtc: string }
>();

function recordStockMovement(entry: Omit<StockMovementRecord, "id" | "createdAtUtc">): void {
  const list = stockMovementsByTenant.get(entry.tenantId) ?? [];
  list.unshift({
    ...entry,
    id: `mov_${crypto.randomUUID().slice(0, 8)}`,
    createdAtUtc: new Date().toISOString(),
  });
  if (list.length > 200) list.length = 200;
  stockMovementsByTenant.set(entry.tenantId, list);
}

function getTenantCampaigns(tenantId: string): MarketingCampaignRecord[] {
  if (!campaignsByTenant.has(tenantId)) {
    campaignsByTenant.set(tenantId, [
      {
        id: "cmp_dhaka_morning",
        tenantId,
        name: "Dhaka Morning Gift Box Launch",
        channel: "Meta Ads",
        productId: 1,
        budgetMinor: 25000,
        status: "Active",
        leadsGenerated: 48,
        ordersAttributed: 14,
        createdAtUtc: new Date(Date.now() - 86_400_000 * 3).toISOString(),
      },
      {
        id: "cmp_atelier_tote",
        tenantId,
        name: "Heritage Tote Carousel",
        channel: "Instagram" === "Instagram" ? "Meta Ads" : "Meta Ads",
        productId: 8,
        budgetMinor: 18000,
        status: "Draft",
        leadsGenerated: 0,
        ordersAttributed: 0,
        createdAtUtc: new Date(Date.now() - 86_400_000).toISOString(),
      },
    ]);
  }
  return campaignsByTenant.get(tenantId)!;
}

function getTenantInbox(tenantId: string): UnifiedConversationRecord[] {
  if (!inboxByTenant.has(tenantId)) {
    const now = Date.now();
    inboxByTenant.set(tenantId, [
      {
        id: "conv_wa_101",
        tenantId,
        channel: "whatsapp",
        customerName: "Farhana Yasmin",
        customerPhone: "01711223344",
        productId: 1,
        status: "open",
        linkedOrderNumber: null,
        updatedAtUtc: new Date(now - 12 * 60_000).toISOString(),
        messages: [
          {
            id: "msg_1",
            sender: "customer",
            text: "Assalamu alaikum, is the Signature Cocoa Gift Box available for Banani same-day delivery?",
            createdAtUtc: new Date(now - 12 * 60_000).toISOString(),
          },
        ],
      },
      {
        id: "conv_ig_102",
        tenantId,
        channel: "instagram",
        customerName: "Zayed Hossain",
        customerPhone: "01819445566",
        productId: 9,
        status: "awaiting_customer",
        linkedOrderNumber: null,
        updatedAtUtc: new Date(now - 45 * 60_000).toISOString(),
        messages: [
          {
            id: "msg_2",
            sender: "customer",
            text: "Can I order 2 leather card holders COD to Dhanmondi?",
            createdAtUtc: new Date(now - 50 * 60_000).toISOString(),
          },
          {
            id: "msg_3",
            sender: "agent",
            text: "Yes! Both are in stock at Dhaka Central Hub. Please confirm your full street address to create a draft order.",
            createdAtUtc: new Date(now - 45 * 60_000).toISOString(),
          },
        ],
      },
    ]);
  }
  return inboxByTenant.get(tenantId)!;
}

// Stage 2: BD / Marketing Campaigns (gated by Commercial offer readiness)
app.get("/api/v1/admin/marketing/campaigns", authLimiter, (req: TenantScopedRequest, res: Response) => {
  const user = requirePermission("bundles.manage", req, res);
  if (!user) return;
  res.json({ campaigns: getTenantCampaigns(req.tenantId!) });
});

app.post("/api/v1/admin/marketing/campaigns", authLimiter, (req: TenantScopedRequest, res: Response) => {
  const user = requirePermission("bundles.manage", req, res);
  if (!user) return;
  const tenantId = req.tenantId!;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const name = typeof body.name === "string" ? stripControlChars(body.name) : "";
  if (name.length < 2 || name.length > 120) {
    sendValidationProblem(res, { Name: ["Campaign name must be between 2 and 120 characters."] });
    return;
  }
  const channel = (["Meta Ads", "TikTok", "Google", "Email", "Influencer"] as const).includes(
    body.channel as "Meta Ads"
  )
    ? (body.channel as MarketingCampaignRecord["channel"])
    : "Meta Ads";
  const productId = body.productId ? Number(body.productId) : null;
  const budgetMinor = Math.max(0, Math.round(Number(body.budgetMinor) || 0));
  const requestedStatus = body.status === "Active" ? "Active" : "Draft";

  if (requestedStatus === "Active" && productId) {
    const product = getProductById(tenantId, productId);
    if (!product || computeAvailableQty(product) <= 0 || product.offerReady === false) {
      sendProblem(
        res,
        409,
        "Commercial approval required",
        "Marketing cannot activate a campaign for a product that is out of stock or not marked offer-ready by Commercial / Sourcing.",
        "https://tools.ietf.org/html/rfc9110#section-15.5.10"
      );
      return;
    }
  }

  const campaign: MarketingCampaignRecord = {
    id: `cmp_${crypto.randomUUID().slice(0, 8)}`,
    tenantId,
    name,
    channel,
    productId,
    budgetMinor,
    status: requestedStatus,
    leadsGenerated: 0,
    ordersAttributed: 0,
    createdAtUtc: new Date().toISOString(),
  };
  const list = getTenantCampaigns(tenantId);
  list.unshift(campaign);
  if (campaign.status === "Active") {
    opsEngine.emitEvent({
      tenantId,
      eventType: "campaign.activated",
      correlationId: campaign.id,
      idempotencyKey: `campaign.activated:${campaign.id}`,
      payload: { entityType: "campaign", entityId: campaign.id, name: campaign.name },
    });
  }
  res.status(201).json(campaign);
});

app.patch("/api/v1/admin/marketing/campaigns/:campaignId", authLimiter, (req: TenantScopedRequest, res: Response) => {
  const user = requirePermission("bundles.manage", req, res);
  if (!user) return;
  const tenantId = req.tenantId!;
  const campaign = getTenantCampaigns(tenantId).find((c) => c.id === paramString(req.params.campaignId));
  if (!campaign) {
    sendProblem(res, 404, "Campaign not found", "No campaign matches that ID.");
    return;
  }
  const body = (req.body ?? {}) as Record<string, unknown>;
  const nextStatus = body.status as MarketingCampaignRecord["status"] | undefined;
  if (nextStatus && !["Draft", "Active", "Paused", "Completed"].includes(nextStatus)) {
    sendValidationProblem(res, { Status: ["Invalid campaign status."] });
    return;
  }
  if (nextStatus === "Active" && campaign.productId) {
    const product = getProductById(tenantId, campaign.productId);
    if (!product || computeAvailableQty(product) <= 0 || product.offerReady === false) {
      sendProblem(
        res,
        409,
        "Commercial approval required",
        "Cannot activate campaign: linked product must be in stock and offer-ready.",
        "https://tools.ietf.org/html/rfc9110#section-15.5.10"
      );
      return;
    }
  }
  if (nextStatus) campaign.status = nextStatus;
  res.json(campaign);
});

// Stage 3: Customer Service Unified Inbox (Enquiry != Confirmed Order)
app.get("/api/v1/admin/inbox", authLimiter, (req: TenantScopedRequest, res: Response) => {
  const user = requirePermission("tickets.manage", req, res);
  if (!user) return;
  res.json({ conversations: getTenantInbox(req.tenantId!) });
});

app.post("/api/v1/admin/inbox/:conversationId/reply", authLimiter, (req: TenantScopedRequest, res: Response) => {
  const user = requirePermission("tickets.manage", req, res);
  if (!user) return;
  const conv = getTenantInbox(req.tenantId!).find((c) => c.id === paramString(req.params.conversationId));
  if (!conv) {
    sendProblem(res, 404, "Conversation not found", "No conversation matches that ID.");
    return;
  }
  const text = typeof req.body?.text === "string" ? stripControlChars(req.body.text) : "";
  if (!text || text.length > 500) {
    sendValidationProblem(res, { Text: ["Reply text must be between 1 and 500 characters."] });
    return;
  }
  const now = new Date().toISOString();
  conv.messages.push({ id: `msg_${crypto.randomUUID().slice(0, 8)}`, sender: "agent", text, createdAtUtc: now });
  conv.updatedAtUtc = now;
  if (conv.status === "open") conv.status = "awaiting_customer";
  res.json(conv);
});

app.post("/api/v1/admin/inbox/:conversationId/draft-order", authLimiter, (req: TenantScopedRequest, res: Response) => {
  const user = requirePermission("tickets.manage", req, res);
  if (!user) return;
  const tenantId = req.tenantId!;
  const conv = getTenantInbox(tenantId).find((c) => c.id === paramString(req.params.conversationId));
  if (!conv) {
    sendProblem(res, 404, "Conversation not found", "No conversation matches that ID.");
    return;
  }
  const productId = Number(req.body?.productId ?? conv.productId ?? 1);
  const product = getProductById(tenantId, productId);
  if (!product) {
    sendProblem(res, 404, "Product not found", "Selected product does not exist.");
    return;
  }
  const qty = Math.max(1, Math.min(20, Math.round(Number(req.body?.quantity) || 1)));
  const orderNumber = `ZG-INB-${String(Math.floor(100000 + Math.random() * 899999))}`;
  const order: OrderRecord = {
    orderNumber,
    tenantId,
    userId: null,
    customerName: conv.customerName,
    paymentMethod: "cash_on_delivery",
    deliveryArea: "Banani",
    deliveryZone: "inside_metro",
    deliveryZoneId: "dhaka-gulshan-banani",
    deliveryZoneName: "Gulshan / Banani",
    hubName: "Dhaka Central Hub",
    estimatedWindow: "Same-day 3h",
    courierName: "Steadfast Dhaka",
    subtotal: product.price * qty,
    deliveryFee: 60,
    giftWrapFee: 0,
    giftWrap: null,
    total: product.price * qty + 60,
    status: "New / Pending Review",
    stageIndex: 0,
    createdAtUtc: new Date().toISOString(),
    items: [
      {
        productId: product.id,
        name: product.name,
        quantity: qty,
        unitPrice: product.price,
        imageUrl: product.imageUrl,
      },
    ],
  };
  ordersByNumber.set(orderNumber, order);
  rebuildSecondaryIndexes();
  orderVerificationByOrder.set(orderNumber, {
    verificationStatus: "pending_review",
    verifiedBy: user.fullName,
    note: `Draft order captured from ${conv.channel} enquiry`,
    updatedAtUtc: new Date().toISOString(),
  });
  conv.status = "draft_order_created";
  conv.linkedOrderNumber = orderNumber;
  orderRevision += 1;
  res.status(201).json({ order: buildOrderTrackingDto(order), conversation: conv });
});

// Stage 4: Order Management Confirmation Gate
app.post("/api/v1/admin/orders/:orderNumber/verify", authLimiter, async (req: TenantScopedRequest, res: Response) => {
  const user = requirePermission("orders:update_status", req, res);
  if (!user) return;
  const order = ordersByNumber.get(paramString(req.params.orderNumber).trim());
  if (!order || order.tenantId !== req.tenantId!) {
    sendProblem(res, 404, "Order not found", "No order matches that number.");
    return;
  }
  const decision = req.body?.decision === "on_hold" ? "on_hold" : "confirmed";
  const note = typeof req.body?.note === "string" ? stripControlChars(req.body.note).slice(0, 200) : "";
  orderVerificationByOrder.set(order.orderNumber, {
    verificationStatus: decision,
    verifiedBy: user.fullName,
    note,
    updatedAtUtc: new Date().toISOString(),
  });
  if (decision === "confirmed") {
    order.status = "Confirmed";
    order.stageIndex = 0;
    opsEngine.emitEvent({
      tenantId: req.tenantId!,
      eventType: "order.verified",
      correlationId: order.orderNumber,
      idempotencyKey: `order.verified:${order.orderNumber}`,
      payload: { entityType: "order", entityId: order.orderNumber, verifiedBy: user.fullName },
    });
  } else {
    order.status = "On Hold (Order Mgmt)";
  }
  orderRevision += 1;
  if (pgStore) await flushPostgresNow();
  res.json({
    ...buildOrderTrackingDto(order),
    verification: orderVerificationByOrder.get(order.orderNumber),
  });
});

// Stage 5: Operations / Inventory Append-Only Stock Movement Ledger, Concurrency-Safe Reservation,
// Fulfilment Pipeline (Picking -> QC -> Packing -> Handover) & Return Inspection
const fulfilmentByOrder = new Map<
  string,
  {
    orderNumber: string;
    stage: "awaiting_allocation" | "allocated" | "picking" | "picked" | "quality_checked" | "packing" | "packed" | "outbound_ready" | "handed_over";
    history: Array<{ stage: string; actorName: string; note: string; atUtc: string }>;
  }
>();
const processedWebhookEventIds = new Set<string>();

app.get("/api/v1/admin/inventory/movements", authLimiter, (req: TenantScopedRequest, res: Response) => {
  const user = requirePermission("inventory.write", req, res);
  if (!user) return;
  res.json({ movements: stockMovementsByTenant.get(req.tenantId!) ?? [] });
});

app.post("/api/v1/admin/inventory/reserve", authLimiter, async (req: TenantScopedRequest, res: Response) => {
  const user = requirePermission("inventory.reserve", req, res);
  if (!user) return;
  const tenantId = req.tenantId!;
  const orderNumber = typeof req.body?.orderNumber === "string" ? req.body.orderNumber.trim() : "";
  const productId = Number(req.body?.productId);
  const quantity = Math.round(Number(req.body?.quantity));
  if (!orderNumber || !Number.isFinite(productId) || !Number.isInteger(quantity) || quantity <= 0) {
    sendValidationProblem(res, { Reservation: ["Valid orderNumber, productId, and positive integer quantity are required."] });
    return;
  }
  const order = ordersByNumber.get(orderNumber);
  if (!order || order.tenantId !== tenantId) {
    sendProblem(res, 404, "Order not found", "No order matches that number.");
    return;
  }
  const verification = orderVerificationByOrder.get(orderNumber);
  if (order.status !== "Confirmed" && verification?.verificationStatus !== "confirmed") {
    sendProblem(res, 409, "Order not confirmed", "Only confirmed orders may reserve warehouse stock.");
    return;
  }
  const product = getProductById(tenantId, productId);
  if (!product) {
    sendProblem(res, 404, "Product not found", "Product does not exist.");
    return;
  }
  const available = computeAvailableQty(product);
  if (available < quantity) {
    sendProblem(
      res,
      409,
      "Insufficient available stock",
      `Requested ${quantity} unit(s) of ${product.name}, but only ${available} available.`,
      "https://tools.ietf.org/html/rfc9110#section-15.5.10"
    );
    return;
  }
  product.reservedQty += quantity;
  product.inStock = computeAvailableQty(product) > 0;
  catalogRevision += 1;
  recordStockMovement({
    tenantId,
    productId: product.id,
    productName: product.name,
    movementType: "reservation",
    deltaQty: -quantity,
    balanceAfter: computeAvailableQty(product),
    reason: `Reserved for order ${orderNumber}`,
    actorName: user.fullName,
    actorRole: user.role,
  });
  if (pgStore) await flushPostgresNow();
  res.json({ orderNumber, productId: product.id, reservedQty: product.reservedQty, availableQty: computeAvailableQty(product) });
});

app.post("/api/v1/admin/warehouse/fulfilment/:orderNumber", authLimiter, async (req: TenantScopedRequest, res: Response) => {
  const user = requireBearerUser(req, res);
  if (!user) return;
  if (
    !userHasPermission(user, "warehouse.pick") &&
    !userHasPermission(user, "warehouse.qc") &&
    !userHasPermission(user, "warehouse.pack") &&
    !userHasPermission(user, "dispatch.handover.record")
  ) {
    sendProblem(res, 403, "Forbidden", "Requires warehouse fulfilment permission.");
    return;
  }
  const orderNumber = paramString(req.params.orderNumber).trim();
  const order = ordersByNumber.get(orderNumber);
  if (!order || order.tenantId !== req.tenantId!) {
    sendProblem(res, 404, "Order not found", "No order matches that number.");
    return;
  }
  const validStages = ["allocated", "picking", "picked", "quality_checked", "packing", "packed", "outbound_ready", "handed_over"] as const;
  const nextStage = validStages.includes(req.body?.stage) ? (req.body.stage as (typeof validStages)[number]) : "picking";
  const note = typeof req.body?.note === "string" ? stripControlChars(req.body.note).slice(0, 160) : "";
  const existing = fulfilmentByOrder.get(orderNumber) ?? { orderNumber, stage: "awaiting_allocation" as const, history: [] };
  existing.stage = nextStage;
  existing.history.push({ stage: nextStage, actorName: user.fullName, note, atUtc: new Date().toISOString() });
  fulfilmentByOrder.set(orderNumber, existing);
  if (nextStage === "handed_over") {
    order.stageIndex = 2;
    order.status = "Out for delivery";
    orderRevision += 1;
    opsEngine.emitEvent({
      tenantId: req.tenantId!,
      eventType: "logistics.courier_handover",
      correlationId: orderNumber,
      idempotencyKey: `logistics.courier_handover:${orderNumber}`,
      payload: { entityType: "order", entityId: orderNumber },
    });
  } else if (nextStage === "picked") {
    opsEngine.emitEvent({
      tenantId: req.tenantId!,
      eventType: "warehouse.picking_completed",
      correlationId: orderNumber,
      idempotencyKey: `warehouse.picking_completed:${orderNumber}`,
      payload: { entityType: "order", entityId: orderNumber },
    });
  } else if (nextStage === "packed") {
    opsEngine.emitEvent({
      tenantId: req.tenantId!,
      eventType: "warehouse.packing_completed",
      correlationId: orderNumber,
      idempotencyKey: `warehouse.packing_completed:${orderNumber}`,
      payload: { entityType: "order", entityId: orderNumber },
    });
  }
  if (pgStore) await flushPostgresNow();
  res.json(existing);
});

app.post("/api/v1/admin/inventory/return-inspect", authLimiter, async (req: TenantScopedRequest, res: Response) => {
  const user = requirePermission("inventory.write", req, res);
  if (!user) return;
  const tenantId = req.tenantId!;
  const productId = Number(req.body?.productId);
  const quantity = Math.round(Number(req.body?.quantity));
  const grade = (["sellable", "damaged", "quarantine", "write_off"] as const).includes(req.body?.grade)
    ? (req.body.grade as "sellable" | "damaged" | "quarantine" | "write_off")
    : null;
  if (!Number.isFinite(productId) || !Number.isInteger(quantity) || quantity <= 0 || !grade) {
    sendValidationProblem(res, { ReturnInspection: ["Provide valid productId, positive quantity, and grade (sellable|damaged|quarantine|write_off)."] });
    return;
  }
  const product = getProductById(tenantId, productId);
  if (!product) {
    sendProblem(res, 404, "Product not found", "Product does not exist.");
    return;
  }
  if (grade === "sellable") {
    product.onHandQty += quantity;
    product.inStock = computeAvailableQty(product) > 0;
  }
  catalogRevision += 1;
  recordStockMovement({
    tenantId,
    productId: product.id,
    productName: product.name,
    movementType: grade === "write_off" ? "write_off" : "return",
    deltaQty: grade === "sellable" ? quantity : 0,
    balanceAfter: computeAvailableQty(product),
    reason: `Return inspected (${grade})`,
    actorName: user.fullName,
    actorRole: user.role,
  });
  if (pgStore) await flushPostgresNow();
  res.json({ productId: product.id, grade, onHandQty: product.onHandQty, availableQty: computeAvailableQty(product) });
});

app.post("/api/v1/admin/shipments/webhook", authLimiter, async (req: TenantScopedRequest, res: Response) => {
  const user = requirePermission("shipments.update", req, res);
  if (!user) return;
  const eventId = typeof req.body?.eventId === "string" ? req.body.eventId.trim() : "";
  const orderNumber = typeof req.body?.orderNumber === "string" ? req.body.orderNumber.trim() : "";
  const status = typeof req.body?.status === "string" ? req.body.status.trim() : "delivered";
  if (!eventId || !orderNumber) {
    sendValidationProblem(res, { Webhook: ["eventId and orderNumber are required."] });
    return;
  }
  if (processedWebhookEventIds.has(eventId)) {
    res.json({ deduplicated: true, eventId, orderNumber });
    return;
  }
  const order = ordersByNumber.get(orderNumber);
  if (!order || order.tenantId !== req.tenantId!) {
    sendProblem(res, 404, "Order not found", "No order matches that number.");
    return;
  }
  processedWebhookEventIds.add(eventId);
  if (status === "delivered") {
    order.stageIndex = 3;
    order.status = "Delivered";
    orderRevision += 1;
    opsEngine.emitEvent({
      tenantId: req.tenantId!,
      eventType: "logistics.delivered",
      correlationId: orderNumber,
      idempotencyKey: `logistics.delivered:${orderNumber}:${eventId}`,
      payload: { entityType: "order", entityId: orderNumber, eventId },
    });
  } else if (status === "failed_delivery" || status === "rto") {
    opsEngine.createException({
      tenantId: req.tenantId!,
      correlationId: orderNumber,
      exceptionType: status === "rto" ? "rto" : "failed_delivery",
      ownerDepartment: "logistics",
      priority: "high",
      reason: `Courier webhook reported ${status} for ${orderNumber}`,
      entityType: "order",
      entityId: orderNumber,
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
    });
  }
  if (pgStore) await flushPostgresNow();
  res.json({ deduplicated: false, eventId, orderNumber, orderStatus: order.status });
});

// Stage 6: Logistics COD Collection & Finance Bank Settlement Reconciliation (separated duties)
app.get("/api/v1/admin/logistics/cod-reconciliation", authLimiter, (req: TenantScopedRequest, res: Response) => {
  const user = requireBearerUser(req, res);
  if (!user) return;
  if (
    !userHasPermission(user, "cod.collection.record") &&
    !userHasPermission(user, "finance.reconcile")
  ) {
    sendProblem(res, 403, "Forbidden", "Requires Logistics COD or Finance reconciliation permission.");
    return;
  }
  const tenantOrders = [...ordersByNumber.values()].filter((o) => o.tenantId === req.tenantId!);
  const records = tenantOrders.map((o) => {
    const rec = codReconciliationByOrder.get(o.orderNumber);
    const paymentMethod = o.paymentMethod ?? "cash_on_delivery";
    return {
      orderNumber: o.orderNumber,
      customerName: o.customerName ?? "Storefront Customer",
      orderStatus: o.status,
      paymentMethod,
      total: o.total,
      codStatus: rec?.codStatus ?? (paymentMethod === "cash_on_delivery" ? "pending_collection" : "bank_reconciled"),
      courierFee: rec?.courierFee ?? o.deliveryFee,
      netSettled: rec?.netSettled ?? (paymentMethod === "cash_on_delivery" ? 0 : o.total),
      bankRef: rec?.bankRef ?? "",
      reconciledAtUtc: rec?.reconciledAtUtc ?? null,
    };
  });
  res.json({ records });
});

app.post("/api/v1/admin/logistics/cod-reconciliation/:orderNumber", authLimiter, (req: TenantScopedRequest, res: Response) => {
  const user = requireBearerUser(req, res);
  if (!user) return;
  const codStatus = (["pending_collection", "collected_pending_remittance", "bank_reconciled"] as const).includes(
    req.body?.codStatus as "bank_reconciled"
  )
    ? (req.body.codStatus as CodReconciliationRecord["codStatus"])
    : "bank_reconciled";

  if (codStatus === "bank_reconciled") {
    if (!userHasPermission(user, "finance.reconcile")) {
      sendProblem(res, 403, "Forbidden", "Only Finance (finance.reconcile) can mark COD bank-reconciled.");
      return;
    }
  } else if (!userHasPermission(user, "cod.collection.record") && !userHasPermission(user, "finance.reconcile")) {
    sendProblem(res, 403, "Forbidden", "Requires Logistics COD collection or Finance permission.");
    return;
  }

  const order = ordersByNumber.get(paramString(req.params.orderNumber).trim());
  if (!order || order.tenantId !== req.tenantId!) {
    sendProblem(res, 404, "Order not found", "No order matches that number.");
    return;
  }
  const courierFee = Math.max(0, Math.round(Number(req.body?.courierFee ?? order.deliveryFee) || 0));
  const netSettled = Math.max(0, Math.round(Number(req.body?.netSettled ?? Math.max(0, order.total - courierFee)) || 0));
  const bankRef = typeof req.body?.bankRef === "string" ? stripControlChars(req.body.bankRef).slice(0, 80) : "";
  if (codStatus === "bank_reconciled" && !bankRef) {
    sendValidationProblem(res, { BankRef: ["Bank remittance reference is required to mark COD reconciled."] });
    return;
  }
  const record: CodReconciliationRecord = {
    orderNumber: order.orderNumber,
    codStatus,
    courierFee,
    netSettled,
    bankRef,
    reconciledBy: user.fullName,
    reconciledAtUtc: new Date().toISOString(),
  };
  codReconciliationByOrder.set(order.orderNumber, record);
  res.json(record);
});

// ---------------------------------------------------------------------------
// Phase 2–7: Organisational Hierarchy, Multi-Role RBAC, Approval Engine,
// Commercial Research/Suppliers, Finance & Owner Executive Intelligence
// ---------------------------------------------------------------------------

const DEPARTMENTS_CATALOG = [
  { id: "executive", name: "Executive Management", stageNumber: 7, description: "Owner / CEO company-wide intelligence & approvals" },
  { id: "commercial", name: "Commercial & Sourcing", stageNumber: 1, description: "Product research, suppliers, landed cost, pricing & offer readiness" },
  { id: "marketing", name: "Business Development & Marketing", stageNumber: 2, description: "Campaigns, content, channel activity & demand signals" },
  { id: "customer_service", name: "Customer Service & Social Commerce", stageNumber: 3, description: "Unified inbox, catalog answers, leads & draft orders" },
  { id: "order_management", name: "Sales & Order Management", stageNumber: 4, description: "Order verification, confirmation gate & holds" },
  { id: "operations", name: "Operations, Inventory & Warehouse", stageNumber: 5, description: "Stock ledger, reservations, picking, QC, packing & dispatch" },
  { id: "logistics", name: "Logistics & Delivery", stageNumber: 6, description: "Delivery zones, courier booking, tracking, RTO & COD collection" },
  { id: "finance", name: "Finance & Accounts", stageNumber: 6, description: "Transactions, COD/bank reconciliation, expenses, refunds & P&L" },
] as const;

interface ApprovalRequestRecord {
  id: string;
  tenantId: string;
  actionType: "new_product" | "price_change" | "campaign_budget" | "stock_adjustment" | "refund" | "cod_reconciliation";
  targetType: string;
  targetId: string;
  targetLabel: string;
  initiatorId: string;
  initiatorName: string;
  status: "pending" | "approved" | "rejected" | "changes_requested";
  payload: Record<string, unknown>;
  decidedBy: string | null;
  decidedAtUtc: string | null;
  decisionNote: string;
  createdAtUtc: string;
}

interface SupplierRecord {
  id: string;
  tenantId: string;
  name: string;
  contactPerson: string;
  phone: string;
  email: string;
  country: string;
  paymentTerms: string;
  moq: number;
  leadTimeDays: number;
  rating: number;
}

interface ProductResearchRecord {
  id: string;
  tenantId: string;
  productName: string;
  categoryId: string;
  supplierName: string;
  competitorPrice: number;
  estimatedLandedCost: number;
  targetSellingPrice: number;
  estimatedMarginPct: number;
  status: "research" | "feasibility" | "commercial_review" | "approved" | "rejected";
  notes: string;
  createdAtUtc: string;
}

interface FinanceExpenseRecord {
  id: string;
  tenantId: string;
  category: string;
  description: string;
  amount: number;
  recordedBy: string;
  createdAtUtc: string;
}

const approvalRequestsByTenant = new Map<string, ApprovalRequestRecord[]>();
const suppliersByTenant = new Map<string, SupplierRecord[]>();
const researchByTenant = new Map<string, ProductResearchRecord[]>();
const expensesByTenant = new Map<string, FinanceExpenseRecord[]>();

function getTenantSuppliers(tenantId: string): SupplierRecord[] {
  if (!suppliersByTenant.has(tenantId)) {
    suppliersByTenant.set(tenantId, [
      {
        id: "sup_dhaka_guild",
        tenantId,
        name: "Dhaka Artisan Guild",
        contactPerson: "Kamrul Hasan",
        phone: "01711002233",
        email: "supply@dhakaartisan.bd",
        country: "Bangladesh",
        paymentTerms: "Net 15",
        moq: 10,
        leadTimeDays: 5,
        rating: 4.8,
      },
      {
        id: "sup_narayanganj",
        tenantId,
        name: "Narayanganj Weavers Co.",
        contactPerson: "Farida Begum",
        phone: "01819334455",
        email: "orders@narayanganjweavers.bd",
        country: "Bangladesh",
        paymentTerms: "50% Advance / 50% Delivery",
        moq: 15,
        leadTimeDays: 4,
        rating: 4.6,
      },
    ]);
  }
  return suppliersByTenant.get(tenantId)!;
}

function getTenantResearch(tenantId: string): ProductResearchRecord[] {
  if (!researchByTenant.has(tenantId)) {
    researchByTenant.set(tenantId, [
      {
        id: "res_101",
        tenantId,
        productName: "Handloom Muslin Gift Wrap Set",
        categoryId: "gifts",
        supplierName: "Narayanganj Weavers Co.",
        competitorPrice: 2400,
        estimatedLandedCost: 1150,
        targetSellingPrice: 2200,
        estimatedMarginPct: 48,
        status: "commercial_review",
        notes: "Strong Eid corporate gifting demand in Gulshan/Banani.",
        createdAtUtc: new Date(Date.now() - 86_400_000).toISOString(),
      },
    ]);
  }
  return researchByTenant.get(tenantId)!;
}

app.get("/api/v1/admin/departments", authLimiter, (req: TenantScopedRequest, res: Response) => {
  const user = requireBearerUser(req, res);
  if (!user) return;
  res.json({ departments: DEPARTMENTS_CATALOG });
});

app.get("/api/v1/admin/roles", authLimiter, (req: TenantScopedRequest, res: Response) => {
  const user = requireBearerUser(req, res);
  if (!user) return;
  res.json({
    roles: VALID_ROLES.map((id) => ({
      id,
      ...ROLE_METADATA[id],
      permissionCount: ROLE_METADATA[id].permissions.length,
    })),
  });
});

app.get("/api/v1/admin/permissions", authLimiter, (req: TenantScopedRequest, res: Response) => {
  const user = requireBearerUser(req, res);
  if (!user) return;
  res.json({ capabilities: CAPABILITY_CATALOG, effectivePermissions: getEffectivePermissions(user) });
});

app.get("/api/v1/admin/approvals", authLimiter, (req: TenantScopedRequest, res: Response) => {
  const user = requireBearerUser(req, res);
  if (!user) return;
  if (!userHasPermission(user, "approvals.view") && !userHasPermission(user, "staff.view")) {
    sendProblem(res, 403, "Forbidden", "Requires approvals.view permission.");
    return;
  }
  res.json({ requests: approvalRequestsByTenant.get(req.tenantId!) ?? [] });
});

app.post("/api/v1/admin/approvals", authLimiter, (req: TenantScopedRequest, res: Response) => {
  const user = requireBearerUser(req, res);
  if (!user) return;
  if (user.role === "customer") {
    sendProblem(res, 403, "Forbidden", "Customers cannot initiate internal approval requests.");
    return;
  }
  const body = (req.body ?? {}) as Record<string, unknown>;
  const actionType = (["new_product", "price_change", "campaign_budget", "stock_adjustment", "refund", "cod_reconciliation"] as const).includes(
    body.actionType as "new_product"
  )
    ? (body.actionType as ApprovalRequestRecord["actionType"])
    : "price_change";
  const targetId = typeof body.targetId === "string" ? stripControlChars(body.targetId) : "general";
  const targetLabel = typeof body.targetLabel === "string" ? stripControlChars(body.targetLabel) : actionType;
  const reqRow: ApprovalRequestRecord = {
    id: `apr_${crypto.randomUUID().slice(0, 8)}`,
    tenantId: req.tenantId!,
    actionType,
    targetType: typeof body.targetType === "string" ? stripControlChars(body.targetType) : "record",
    targetId,
    targetLabel,
    initiatorId: user.id,
    initiatorName: user.fullName,
    status: "pending",
    payload: typeof body.payload === "object" && body.payload !== null ? (body.payload as Record<string, unknown>) : {},
    decidedBy: null,
    decidedAtUtc: null,
    decisionNote: "",
    createdAtUtc: new Date().toISOString(),
  };
  const list = approvalRequestsByTenant.get(req.tenantId!) ?? [];
  list.unshift(reqRow);
  approvalRequestsByTenant.set(req.tenantId!, list);
  res.status(201).json(reqRow);
});

app.post("/api/v1/admin/approvals/:requestId/decide", authLimiter, (req: TenantScopedRequest, res: Response) => {
  const actor = requirePermission("approvals.authorise", req, res);
  if (!actor) return;
  const list = approvalRequestsByTenant.get(req.tenantId!) ?? [];
  const row = list.find((r) => r.id === paramString(req.params.requestId));
  if (!row) {
    sendProblem(res, 404, "Approval request not found", "No approval request matches that ID.");
    return;
  }
  if (row.initiatorId === actor.id) {
    sendProblem(
      res,
      403,
      "Separation of duties violation",
      "You cannot approve or decide your own transaction when independent approval is required.",
      "https://tools.ietf.org/html/rfc9110#section-15.5.4"
    );
    return;
  }
  const decision = (["approved", "rejected", "changes_requested"] as const).includes(req.body?.decision)
    ? (req.body.decision as ApprovalRequestRecord["status"])
    : "approved";
  row.status = decision;
  row.decidedBy = actor.fullName;
  row.decidedAtUtc = new Date().toISOString();
  row.decisionNote = typeof req.body?.note === "string" ? stripControlChars(req.body.note).slice(0, 200) : "";
  recordAuditLog({
    tenantId: req.tenantId!,
    actor,
    action: `approval.${decision}`,
    targetType: "system",
    targetId: row.id,
    targetLabel: row.targetLabel,
    reason: row.decisionNote || `Approval ${decision}`,
    metadata: { actionType: row.actionType, initiatorId: row.initiatorId },
  });
  res.json(row);
});

// Stage 1: Suppliers & Product Research
app.get("/api/v1/admin/suppliers", authLimiter, (req: TenantScopedRequest, res: Response) => {
  const user = requirePermission("suppliers.manage", req, res);
  if (!user) return;
  res.json({ suppliers: getTenantSuppliers(req.tenantId!) });
});

app.post("/api/v1/admin/suppliers", authLimiter, (req: TenantScopedRequest, res: Response) => {
  const user = requirePermission("suppliers.manage", req, res);
  if (!user) return;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const name = typeof body.name === "string" ? stripControlChars(body.name) : "";
  if (name.length < 2) {
    sendValidationProblem(res, { Name: ["Supplier name is required."] });
    return;
  }
  const supplier: SupplierRecord = {
    id: `sup_${crypto.randomUUID().slice(0, 8)}`,
    tenantId: req.tenantId!,
    name,
    contactPerson: typeof body.contactPerson === "string" ? stripControlChars(body.contactPerson) : "Account Rep",
    phone: typeof body.phone === "string" ? stripControlChars(body.phone) : "",
    email: typeof body.email === "string" ? stripControlChars(body.email) : "",
    country: typeof body.country === "string" ? stripControlChars(body.country) : "Bangladesh",
    paymentTerms: typeof body.paymentTerms === "string" ? stripControlChars(body.paymentTerms) : "Net 15",
    moq: Math.max(1, Math.round(Number(body.moq) || 10)),
    leadTimeDays: Math.max(0, Math.round(Number(body.leadTimeDays) || 5)),
    rating: Math.min(5, Math.max(1, Number(body.rating) || 4.5)),
  };
  const list = getTenantSuppliers(req.tenantId!);
  list.unshift(supplier);
  res.status(201).json(supplier);
});

app.get("/api/v1/admin/commercial/research", authLimiter, (req: TenantScopedRequest, res: Response) => {
  const user = requirePermission("products.view", req, res);
  if (!user) return;
  res.json({ items: getTenantResearch(req.tenantId!) });
});

app.post("/api/v1/admin/commercial/research", authLimiter, (req: TenantScopedRequest, res: Response) => {
  const user = requirePermission("products.create", req, res);
  if (!user) return;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const productName = typeof body.productName === "string" ? stripControlChars(body.productName) : "";
  if (productName.length < 2) {
    sendValidationProblem(res, { ProductName: ["Product name is required."] });
    return;
  }
  const cost = Math.max(0, Math.round(Number(body.estimatedLandedCost) || 0));
  const price = Math.max(1, Math.round(Number(body.targetSellingPrice) || 100));
  const item: ProductResearchRecord = {
    id: `res_${crypto.randomUUID().slice(0, 8)}`,
    tenantId: req.tenantId!,
    productName,
    categoryId: typeof body.categoryId === "string" ? stripControlChars(body.categoryId) : "gifts",
    supplierName: typeof body.supplierName === "string" ? stripControlChars(body.supplierName) : "Dhaka Artisan Guild",
    competitorPrice: Math.max(0, Math.round(Number(body.competitorPrice) || price)),
    estimatedLandedCost: cost,
    targetSellingPrice: price,
    estimatedMarginPct: Math.round(((price - cost) / price) * 100),
    status: "research",
    notes: typeof body.notes === "string" ? stripControlChars(body.notes) : "",
    createdAtUtc: new Date().toISOString(),
  };
  const list = getTenantResearch(req.tenantId!);
  list.unshift(item);
  res.status(201).json(item);
});

// Stage 6B: Dedicated Finance Workspace (separated from Logistics)
app.get("/api/v1/admin/finance/summary", authLimiter, (req: TenantScopedRequest, res: Response) => {
  const user = requirePermission("finance.transactions.view", req, res);
  if (!user) return;
  const tenantId = req.tenantId!;
  const tenantOrders = [...ordersByNumber.values()].filter((o) => o.tenantId === tenantId);
  const revenue = tenantOrders.reduce((sum, o) => sum + o.total, 0);
  const cogs = tenantOrders.reduce((sum, o) => {
    const orderCost = o.items.reduce((s, item) => {
      const prod = getProductById(tenantId, item.productId);
      const unitCost = prod?.landedCost ?? Math.round(item.unitPrice * 0.58);
      return s + unitCost * item.quantity;
    }, 0);
    return sum + orderCost;
  }, 0);
  const expensesList = expensesByTenant.get(tenantId) ?? [];
  const operatingExpenses = expensesList.reduce((sum, e) => sum + e.amount, 0);
  const codReconciled = [...codReconciliationByOrder.values()]
    .filter((r) => r.codStatus === "bank_reconciled")
    .reduce((sum, r) => sum + r.netSettled, 0);
  res.json({
    revenue,
    cogs,
    grossProfit: revenue - cogs,
    operatingExpenses,
    netProfit: revenue - cogs - operatingExpenses,
    codReconciled,
    expenses: expensesList,
  });
});

app.post("/api/v1/admin/finance/expenses", authLimiter, (req: TenantScopedRequest, res: Response) => {
  const user = requirePermission("finance.expenses.manage", req, res);
  if (!user) return;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const amount = Math.round(Number(body.amount) || 0);
  const description = typeof body.description === "string" ? stripControlChars(body.description) : "";
  if (amount <= 0 || !description) {
    sendValidationProblem(res, { Expense: ["Valid positive amount and description are required."] });
    return;
  }
  const expense: FinanceExpenseRecord = {
    id: `exp_${crypto.randomUUID().slice(0, 8)}`,
    tenantId: req.tenantId!,
    category: typeof body.category === "string" ? stripControlChars(body.category) : "Operations",
    description,
    amount,
    recordedBy: user.fullName,
    createdAtUtc: new Date().toISOString(),
  };
  const list = expensesByTenant.get(req.tenantId!) ?? [];
  list.unshift(expense);
  expensesByTenant.set(req.tenantId!, list);
  res.status(201).json(expense);
});

// Stage 7: Owner Executive Intelligence (Owner-only)
app.get("/api/v1/admin/analytics/executive", authLimiter, (req: TenantScopedRequest, res: Response) => {
  const user = requirePermission("analytics.executive.view", req, res);
  if (!user) return;
  const tenantId = req.tenantId!;
  const tenantProducts = getTenantProducts(tenantId);
  const tenantOrders = [...ordersByNumber.values()].filter((o) => o.tenantId === tenantId);
  const campaigns = getTenantCampaigns(tenantId);
  const inbox = getTenantInbox(tenantId);
  const revenue = tenantOrders.reduce((s, o) => s + o.total, 0);
  res.json({
    commercial: {
      totalProducts: tenantProducts.length,
      offerReadyCount: tenantProducts.filter((p) => p.offerReady !== false).length,
      researchPipeline: getTenantResearch(tenantId).length,
    },
    marketing: {
      activeCampaigns: campaigns.filter((c) => c.status === "Active").length,
      totalBudget: campaigns.reduce((s, c) => s + c.budgetMinor, 0),
    },
    customerService: {
      openConversations: inbox.filter((c) => c.status !== "resolved").length,
      draftOrdersCreated: inbox.filter((c) => c.linkedOrderNumber !== null).length,
    },
    sales: {
      totalOrders: tenantOrders.length,
      revenue,
      averageOrderValue: tenantOrders.length > 0 ? Math.round(revenue / tenantOrders.length) : 0,
    },
    operations: {
      lowStockCount: tenantProducts.filter((p) => computeStockStatus(p) === "low_stock").length,
      outOfStockCount: tenantProducts.filter((p) => computeStockStatus(p) === "out_of_stock").length,
    },
    finance: {
      reconciledOrders: [...codReconciliationByOrder.values()].filter((r) => r.codStatus === "bank_reconciled").length,
      pendingApprovals: (approvalRequestsByTenant.get(tenantId) ?? []).filter((a) => a.status === "pending").length,
    },
  });
});

// Wire Event-Driven Work Centre, Workflow Engine, Communication, Exceptions & Intelligence
opsEngine.setAuditHook((entry) => {
  const actorUser = usersById.get(entry.actorId);
  recordAuditLog({
    tenantId: entry.tenantId,
    actor: actorUser ?? {
      id: entry.actorId,
      fullName: entry.actorName,
      email: "system@zipgrip.local",
      role: entry.actorRole as UserRole,
      status: "active",
      capabilityOverrides: [],
      passwordHash: "",
      createdAtUtc: new Date().toISOString(),
    },
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId,
    targetLabel: entry.targetLabel,
    reason: entry.reason,
    metadata: entry.metadata,
  });
});

registerProductMasterRoutes(app, {
  authLimiter,
  requireBearerUser: (req, res) => requireBearerUser(req as TenantScopedRequest, res),
  requirePermission: (perm, req, res) => requirePermission(perm as Permission, req as TenantScopedRequest, res),
  sendProblem,
  sendValidationProblem,
  stripControlChars,
  getProductById: (tenantId, productId) => getProductById(tenantId, productId),
  bumpCatalogRevision: () => {
    catalogRevision += 1;
  },
  onProductPriceChanged: (tenantId, productId, newPrice) => {
    for (const order of ordersByNumber.values()) {
      if (order.tenantId !== tenantId) continue;
      const containsProduct = order.items.some((i) => i.productId === productId);
      if (!containsProduct) continue;
      const isDraftOrUnverified =
        order.status === "New / Pending Review" || order.status === "On Hold (Order Mgmt)";
      if (isDraftOrUnverified) {
        (order as OrderRecord & { needsRevalidation?: boolean }).needsRevalidation = true;
        opsEngine.createTask({
          tenantId,
          correlationId: order.orderNumber,
          title: `Revalidate draft order ${order.orderNumber} after price change`,
          description: `Product #${productId} updated to ${newPrice}; confirm updated price with customer before verification.`,
          departmentId: "order_management",
          assignedRole: "order_management",
          createdById: "system_impact",
          createdByName: "Product Impact Engine",
          createdByRole: "owner",
          entityType: "order",
          entityId: order.orderNumber,
          priority: "high",
        });
      }
      // Confirmed orders intentionally preserve their original unitPrice, subtotal, and total.
    }
  },
  onProductDiscontinued: (tenantId, productId) => {
    for (const cmp of getTenantCampaigns(tenantId)) {
      if (cmp.productId === productId && cmp.status === "Active") {
        cmp.status = "Paused";
      }
    }
    opsEngine.createException({
      tenantId,
      correlationId: `disc_${productId}`,
      exceptionType: "supplier_delay",
      ownerDepartment: "customer_service",
      priority: "high",
      reason: `Product #${productId} discontinued — review any open obligations & pause marketing.`,
      entityType: "product",
      entityId: String(productId),
      actorId: "system_lifecycle",
      actorName: "Product Lifecycle Engine",
      actorRole: "owner",
    });
  },
  getProductOrderStats: (tenantId, productId) => {
    const activeCampaignCount = getTenantCampaigns(tenantId).filter(
      (c) => c.productId === productId && c.status === "Active"
    ).length;
    let draftOrderCount = 0;
    let confirmedOrderCount = 0;
    for (const o of ordersByNumber.values()) {
      if (o.tenantId !== tenantId) continue;
      if (!o.items.some((i) => i.productId === productId)) continue;
      if (o.status === "New / Pending Review" || o.status === "On Hold (Order Mgmt)") {
        draftOrderCount += 1;
      } else {
        confirmedOrderCount += 1;
      }
    }
    return { activeCampaignCount, draftOrderCount, confirmedOrderCount };
  },
  recordAudit: (entry) => {
    const actorUser = usersById.get(entry.actor.id);
    recordAuditLog({
      tenantId: entry.tenantId,
      actor: actorUser ?? {
        id: entry.actor.id,
        fullName: entry.actor.fullName,
        email: "system@zipgrip.local",
        role: entry.actor.role as UserRole,
        status: "active",
        capabilityOverrides: [],
        passwordHash: "",
        createdAtUtc: new Date().toISOString(),
      },
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId,
      targetLabel: entry.targetLabel,
      reason: entry.reason,
      metadata: entry.metadata,
    });
  },
});

registerOpsRoutes(app, {
  authLimiter,
  requireBearerUser: (req, res) => requireBearerUser(req as TenantScopedRequest, res),
  requirePermission: (perm, req, res) => requirePermission(perm as Permission, req as TenantScopedRequest, res),
  userHasPermission: (u, perm) => userHasPermission(u as UserRecord, perm as Permission),
  sendProblem,
  sendValidationProblem,
  stripControlChars,
  getAuditLogs: (tenantId) => auditLogs.filter((a) => a.tenantId === tenantId),
  getIntelligenceSnapshot: (tenantId) => {
    const tenantProducts = getTenantProducts(tenantId);
    const tenantOrders = [...ordersByNumber.values()].filter((o) => o.tenantId === tenantId);
    const totalRevenue = tenantOrders.reduce((sum, o) => sum + o.total, 0);
    const cogs = tenantOrders.reduce((sum, o) => {
      const orderCost = o.items.reduce((s, item) => {
        const prod = getProductById(tenantId, item.productId);
        const unitCost = prod?.landedCost ?? Math.round(item.unitPrice * 0.58);
        return s + unitCost * item.quantity;
      }, 0);
      return sum + orderCost;
    }, 0);
    const grossProfit = totalRevenue - cogs;
    const operatingExpenses = (expensesByTenant.get(tenantId) ?? []).reduce((s, e) => s + e.amount, 0);
    const netProfit = grossProfit - operatingExpenses;
    let codReconciled = 0;
    let codOutstanding = 0;
    for (const o of tenantOrders) {
      const rec = codReconciliationByOrder.get(o.orderNumber);
      if (rec?.codStatus === "bank_reconciled") {
        codReconciled += rec.netSettled || Math.max(0, o.total - rec.courierFee);
      } else if ((o.paymentMethod ?? "cash_on_delivery") === "cash_on_delivery") {
        codOutstanding += o.total;
      }
    }
    const suppliers = getTenantSuppliers(tenantId);
    const avgSupplierRating =
      suppliers.length > 0
        ? Math.round((suppliers.reduce((s, sup) => s + sup.rating, 0) / suppliers.length) * 10) / 10
        : 4.5;
    return {
      totalOrders: tenantOrders.length,
      confirmedOrders: tenantOrders.filter((o) => o.status !== "New / Pending Review" && o.status !== "On Hold (Order Mgmt)").length,
      dispatchedOrders: tenantOrders.filter((o) => o.stageIndex >= 2).length,
      deliveredOrders: tenantOrders.filter((o) => o.stageIndex >= 3 || o.status === "Delivered").length,
      draftOrders: getTenantInbox(tenantId).filter((c) => c.linkedOrderNumber !== null).length,
      totalRevenue,
      cogs,
      grossProfit,
      operatingExpenses,
      netProfit,
      codOutstanding,
      codReconciled,
      reconciliationVariance: Math.max(0, totalRevenue - codReconciled - codOutstanding),
      lowStockCount: tenantProducts.filter((p) => computeStockStatus(p) === "low_stock").length,
      outOfStockCount: tenantProducts.filter((p) => computeStockStatus(p) === "out_of_stock").length,
      totalProducts: tenantProducts.length,
      supplierCount: suppliers.length,
      avgSupplierRating,
      pendingApprovals: (approvalRequestsByTenant.get(tenantId) ?? []).filter((a) => a.status === "pending").length,
    };
  },
});

function toAdminUserDto(u: UserRecord) {
  const orderCount = orderCountByUser.get(u.id) ?? 0;
  return {
    userId: u.id,
    fullName: u.fullName,
    email: u.email,
    role: u.role,
    status: u.status,
    capabilityOverrides: u.capabilityOverrides,
    permissions: getEffectivePermissions(u),
    createdAtUtc: u.createdAtUtc,
    orderCount,
  };
}

app.get("/api/v1/admin/users", authLimiter, (req: TenantScopedRequest, res: Response) => {
  const user = requirePermission("users:read", req, res);
  if (!user) return;

  const q = typeof req.query.q === "string" ? req.query.q.trim().toLowerCase() : "";
  const roleFilter = typeof req.query.role === "string" ? req.query.role.trim().toLowerCase() : "";
  const statusFilter =
    typeof req.query.status === "string" ? req.query.status.trim().toLowerCase() : "";

  const allUsers = [...usersById.values()].sort((a, b) =>
    a.createdAtUtc.localeCompare(b.createdAtUtc)
  );
  const filtered = allUsers
    .filter((u) => {
      if (q && !u.fullName.toLowerCase().includes(q) && !u.email.toLowerCase().includes(q)) {
        return false;
      }
      if (roleFilter && roleFilter !== "all" && u.role !== roleFilter) return false;
      if (statusFilter && statusFilter !== "all" && u.status !== statusFilter) return false;
      return true;
    })
    .map(toAdminUserDto);

  res.json({
    users: filtered,
    totalCount: allUsers.length,
    activeAdminCount: countAdmins(),
    roles: VALID_ROLES.map((role) => ({
      id: role,
      label: ROLE_METADATA[role].label,
      description: ROLE_METADATA[role].description,
      permissions: ROLE_METADATA[role].permissions,
    })),
    capabilities: CAPABILITY_CATALOG,
  });
});

app.post("/api/v1/admin/users", authLimiter, async (req: TenantScopedRequest, res: Response) => {
  const actor = requirePermission("users.manage", req, res);
  if (!actor) return;

  const body = (req.body ?? {}) as Record<string, unknown>;
  const errors: Record<string, string[]> = {};

  const fullName = typeof body.fullName === "string" ? stripControlChars(body.fullName) : "";
  if (fullName.length < 2 || fullName.length > 120) {
    errors.FullName = ["Full name must be between 2 and 120 characters."];
  }

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!email || !EMAIL_PATTERN.test(email) || email.length > 256) {
    errors.Email = ["Please enter a valid email address."];
  }

  const role = body.role;
  if (!isUserRole(role)) {
    errors.Role = ["Choose a valid role preset (customer, support, manager, or admin)."];
  }

  const rawStatus = body.status ?? "invited";
  if (!isUserStatus(rawStatus) || rawStatus === "suspended") {
    errors.Status = ["New team accounts must start as Active or Invited."];
  }

  const suppliedPassword = typeof body.password === "string" ? body.password : "";
  if (suppliedPassword.length > 0) {
    if (
      suppliedPassword.length < 8 ||
      suppliedPassword.length > 128 ||
      !/[A-Za-z]/.test(suppliedPassword) ||
      !/\d/.test(suppliedPassword)
    ) {
      errors.Password = ["Password must be 8–128 characters with at least one letter and one number."];
    }
  }

  if (Object.keys(errors).length > 0) {
    sendValidationProblem(res, errors);
    return;
  }

  if (usersByEmail.has(email)) {
    sendProblem(
      res,
      409,
      "Email already registered",
      "A user account with this email address already exists.",
      "https://tools.ietf.org/html/rfc9110#section-15.5.10"
    );
    return;
  }

  const capabilityOverrides = sanitizeCapabilityOverrides(body.capabilityOverrides);
  const temporaryPassword =
    suppliedPassword || `Zg!${crypto.randomBytes(6).toString("base64url")}9a`;

  const created: UserRecord = {
    id: `usr_${crypto.randomUUID().replace(/-/g, "").slice(0, 14)}`,
    fullName,
    email,
    role: role as UserRole,
    status: rawStatus as UserStatus,
    capabilityOverrides,
    passwordHash: hashPassword(temporaryPassword),
    createdAtUtc: new Date().toISOString(),
  };

  usersById.set(created.id, created);
  usersByEmail.set(created.email, created);

  recordAuditLog({
    tenantId: req.tenantId!,
    actor,
    action: "user.created",
    targetType: "user",
    targetId: created.id,
    targetLabel: `${created.fullName} (${created.email})`,
    reason: typeof body.reason === "string" && body.reason.trim() ? body.reason.trim() : "Team onboarding",
    metadata: { role: created.role, status: created.status, capabilityOverrides },
  });

  if (pgStore) await flushPostgresNow();
  res.status(201).json(toAdminUserDto(created));
});

app.patch(
  "/api/v1/admin/users/:userId",
  authLimiter,
  async (req: TenantScopedRequest, res: Response) => {
    const actor = requirePermission("users.manage", req, res);
    if (!actor) return;

    const targetId = paramString(req.params.userId).trim();
    const target = usersById.get(targetId);
    if (!target) {
      sendProblem(
        res,
        404,
        "User not found",
        "No user account matches the provided identifier.",
        "https://tools.ietf.org/html/rfc9110#section-15.5.5"
      );
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const errors: Record<string, string[]> = {};

    let nextName = target.fullName;
    if (body.fullName !== undefined) {
      const cleaned = typeof body.fullName === "string" ? stripControlChars(body.fullName) : "";
      if (cleaned.length < 2 || cleaned.length > 120) {
        errors.FullName = ["Full name must be between 2 and 120 characters."];
      } else {
        nextName = cleaned;
      }
    }

    let nextRole: UserRole = target.role;
    if (body.role !== undefined) {
      if (!isUserRole(body.role)) {
        errors.Role = ["Role must be one of: customer, support, manager, admin."];
      } else {
        nextRole = body.role;
      }
    }

    let nextStatus: UserStatus = target.status;
    if (body.status !== undefined) {
      if (!isUserStatus(body.status)) {
        errors.Status = ["Status must be one of: active, invited, suspended."];
      } else {
        nextStatus = body.status;
      }
    }

    const nextOverrides =
      body.capabilityOverrides !== undefined
        ? sanitizeCapabilityOverrides(body.capabilityOverrides)
        : target.capabilityOverrides;

    const resetAccess = body.resetAccess === true;
    const reason =
      typeof body.reason === "string" && body.reason.trim()
        ? stripControlChars(body.reason).slice(0, 200)
        : "";

    if (Object.keys(errors).length > 0) {
      sendValidationProblem(res, errors);
      return;
    }

    if (target.id === actor.id && nextStatus === "suspended") {
      sendProblem(
        res,
        409,
        "Cannot suspend your own account",
        "Ask another active administrator to make changes to your access status.",
        "https://tools.ietf.org/html/rfc9110#section-15.5.10"
      );
      return;
    }

    const wasActiveAdmin = target.status === "active" && userHasPermission(target, "users.manage");
    const remainsActiveAdmin = nextStatus === "active" && nextOverrides.includes("users.manage");
    if (wasActiveAdmin && !remainsActiveAdmin && countAdmins() <= 1) {
      sendProblem(
        res,
        409,
        "Cannot remove last active administrator",
        "At least one active administrator account must remain to prevent lockout.",
        "https://tools.ietf.org/html/rfc9110#section-15.5.10"
      );
      return;
    }

    const prevRole = target.role;
    const prevStatus = target.status;
    target.fullName = nextName;
    target.role = nextRole;
    target.status = nextStatus;
    target.capabilityOverrides = nextOverrides;

    if (nextStatus === "suspended" || resetAccess) {
      const nowMs = Date.now();
      for (const token of refreshTokensByHash.values()) {
        if (token.userId === target.id && token.revokedAtMs === null) {
          token.revokedAtMs = nowMs;
        }
      }
    }

    if (resetAccess) {
      const rawToken = crypto.randomBytes(24).toString("base64url");
      passwordResetTokensByHash.set(hashToken(rawToken), {
        userId: target.id,
        expiresAtMs: Date.now() + 30 * 60 * 1000,
      });
    }

    const action =
      prevStatus !== nextStatus && nextStatus === "suspended"
        ? "user.suspended"
        : prevStatus !== nextStatus
          ? "user.status_changed"
          : prevRole !== nextRole
            ? "user.role_changed"
            : resetAccess
              ? "user.access_reset"
              : "user.updated";

    recordAuditLog({
      tenantId: req.tenantId!,
      actor,
      action,
      targetType: "user",
      targetId: target.id,
      targetLabel: `${target.fullName} (${target.email})`,
      reason:
        reason ||
        (action === "user.suspended"
          ? "Account suspended by administrator"
          : action === "user.access_reset"
            ? "Sessions revoked & password reset issued"
            : "Account updated"),
      metadata: {
        previousRole: prevRole,
        newRole: nextRole,
        previousStatus: prevStatus,
        newStatus: nextStatus,
        capabilityOverrides: nextOverrides,
        resetAccess,
      },
    });

    if (pgStore) await flushPostgresNow();
    res.json({
      ...toAdminUserDto(target),
      accessResetIssued: resetAccess,
    });
  }
);

app.delete(
  "/api/v1/admin/users/:userId",
  authLimiter,
  async (req: TenantScopedRequest, res: Response) => {
    const actor = requirePermission("users.manage", req, res);
    if (!actor) return;

    const targetId = paramString(req.params.userId).trim();
    const target = usersById.get(targetId);
    if (!target) {
      sendProblem(
        res,
        404,
        "User not found",
        "No user account matches the provided identifier.",
        "https://tools.ietf.org/html/rfc9110#section-15.5.5"
      );
      return;
    }

    if (target.id === actor.id) {
      sendProblem(
        res,
        409,
        "Cannot delete your own account",
        "You cannot permanently delete the account you are currently signed in with.",
        "https://tools.ietf.org/html/rfc9110#section-15.5.10"
      );
      return;
    }

    if (target.status === "active" && userHasPermission(target, "users.manage") && countAdmins() <= 1) {
      sendProblem(
        res,
        409,
        "Cannot delete last active administrator",
        "At least one active administrator account must remain active.",
        "https://tools.ietf.org/html/rfc9110#section-15.5.10"
      );
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const reason =
      typeof body.reason === "string" && body.reason.trim()
        ? stripControlChars(body.reason).slice(0, 200)
        : "Removed by administrator";

    for (const [hash, token] of refreshTokensByHash.entries()) {
      if (token.userId === target.id) refreshTokensByHash.delete(hash);
    }
    for (const [key, uid] of oauthIdentities.entries()) {
      if (uid === target.id) oauthIdentities.delete(key);
    }
    usersById.delete(target.id);
    usersByEmail.delete(target.email.toLowerCase());

    recordAuditLog({
      tenantId: req.tenantId!,
      actor,
      action: "user.deleted",
      targetType: "user",
      targetId: target.id,
      targetLabel: `${target.fullName} (${target.email})`,
      reason,
      metadata: { previousRole: target.role, previousStatus: target.status },
    });

    if (pgStore) await flushPostgresNow();
    res.status(200).json({
      deletedUserId: target.id,
      email: target.email,
    });
  }
);

app.patch(
  "/api/v1/admin/users/:userId/role",
  authLimiter,
  async (req: TenantScopedRequest, res: Response) => {
    const actor = requirePermission("users:update_role", req, res);
    if (!actor) return;

    const targetId = paramString(req.params.userId).trim();
    const target = usersById.get(targetId);
    if (!target) {
      sendProblem(
        res,
        404,
        "User not found",
        "No user account matches the provided identifier.",
        "https://tools.ietf.org/html/rfc9110#section-15.5.5"
      );
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    if (!isUserRole(body.role)) {
      sendValidationProblem(res, {
        Role: [`Role must be one of: ${VALID_ROLES.join(", ")}.`],
      });
      return;
    }

    if (target.status === "active" && userHasPermission(target, "users.manage") && countAdmins() <= 1) {
      sendProblem(
        res,
        409,
        "Cannot remove last administrator",
        "At least one administrator account must remain active.",
        "https://tools.ietf.org/html/rfc9110#section-15.5.10"
      );
      return;
    }

    const prevRole = target.role;
    target.role = body.role;
    recordAuditLog({
      tenantId: req.tenantId!,
      actor,
      action: "user.role_changed",
      targetType: "user",
      targetId: target.id,
      targetLabel: `${target.fullName} (${target.email})`,
      reason:
        typeof body.reason === "string" && body.reason.trim()
          ? stripControlChars(body.reason).slice(0, 200)
          : `Role changed from ${ROLE_METADATA[prevRole].label} to ${ROLE_METADATA[body.role].label}`,
      metadata: { previousRole: prevRole, newRole: body.role },
    });
    if (pgStore) await flushPostgresNow();
    res.json(toAdminUserDto(target));
  }
);

app.get("/api/v1/admin/audit-logs", authLimiter, (req: TenantScopedRequest, res: Response) => {
  const user = requirePermission("audit.read", req, res);
  if (!user) return;

  const tenantId = req.tenantId!;
  const actionFilter = typeof req.query.action === "string" ? req.query.action.trim().toLowerCase() : "";
  const rawLimit = Number(req.query.limit ?? 50);
  const limit = Number.isFinite(rawLimit) ? Math.min(200, Math.max(1, Math.round(rawLimit))) : 50;

  const entries = auditLogs
    .filter((entry) => entry.tenantId === tenantId)
    .filter((entry) => !actionFilter || entry.action.toLowerCase().includes(actionFilter))
    .slice(0, limit);

  res.json({
    entries,
    totalCount: auditLogs.filter((entry) => entry.tenantId === tenantId).length,
  });
});

// ---------------------------------------------------------------------------
// VIP Price-Drop Notification Alert Routes
// ---------------------------------------------------------------------------

function isPriceAlertChannel(value: unknown): value is PriceAlertChannel {
  return value === "email" || value === "sms" || value === "concierge";
}

app.get("/api/v1/price-alerts", authLimiter, (req: TenantScopedRequest, res: Response) => {
  const user = requireBearerUser(req, res);
  if (!user) return;

  const tenantId = req.tenantId!;
  const alerts = [...(priceAlertsByUserTenant.get(`${user.id}:${tenantId}`) ?? [])]
    .sort((a, b) => b.updatedAtUtc.localeCompare(a.updatedAtUtc))
    .map((record) => {
      const product = getProductById(tenantId, record.productId);
      return product ? buildPriceAlertDto(record, product) : null;
    })
    .filter((dto): dto is NonNullable<typeof dto> => dto !== null);

  res.json(alerts);
});

app.get(
  "/api/v1/products/:productId/price-alert",
  authLimiter,
  (req: TenantScopedRequest, res: Response) => {
    const user = requireBearerUser(req, res);
    if (!user) return;

    const tenantId = req.tenantId!;
    const productId = Number.parseInt(paramString(req.params.productId), 10);
    if (!Number.isInteger(productId) || productId <= 0) {
      sendValidationProblem(res, { ProductId: ["A valid product ID is required."] });
      return;
    }
    const product = getProductById(tenantId, productId);
    if (!product) {
      sendProblem(
        res,
        404,
        "Product not found",
        `No product '${productId}' exists in this storefront.`,
        "https://tools.ietf.org/html/rfc9110#section-15.5.5"
      );
      return;
    }

    const record = priceAlertsByKey.get(`${user.id}:${tenantId}:${productId}`);
    res.json(record ? buildPriceAlertDto(record, product) : null);
  }
);

app.put(
  "/api/v1/products/:productId/price-alert",
  authLimiter,
  (req: TenantScopedRequest, res: Response) => {
    const user = requireBearerUser(req, res);
    if (!user) return;

    const tenantId = req.tenantId!;
    const productId = Number.parseInt(paramString(req.params.productId), 10);
    if (!Number.isInteger(productId) || productId <= 0) {
      sendValidationProblem(res, { ProductId: ["A valid product ID is required."] });
      return;
    }
    const product = getProductById(tenantId, productId);
    if (!product) {
      sendProblem(
        res,
        404,
        "Product not found",
        `No product '${productId}' exists in this storefront.`,
        "https://tools.ietf.org/html/rfc9110#section-15.5.5"
      );
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const errors: Record<string, string[]> = {};

    const targetPrice =
      typeof body.targetPrice === "number" ? body.targetPrice : Number(body.targetPrice);
    if (!Number.isFinite(targetPrice) || !Number.isInteger(targetPrice)) {
      errors.TargetPrice = ["Enter a whole number target price."];
    } else if (targetPrice <= 0) {
      errors.TargetPrice = ["Target price must be greater than zero."];
    } else if (targetPrice >= product.price) {
      errors.TargetPrice = [
        `Target price must be below the current price (${product.price}).`,
      ];
    }

    const rawChannel = body.channel === undefined ? "email" : body.channel;
    if (!isPriceAlertChannel(rawChannel)) {
      errors.Channel = ["Select a valid notification preference."];
    }

    if (Object.keys(errors).length > 0) {
      sendValidationProblem(res, errors);
      return;
    }

    const key = `${user.id}:${tenantId}:${productId}`;
    const existing = priceAlertsByKey.get(key);
    const nowIso = new Date().toISOString();

    const record: PriceAlertRecord = existing
      ? {
          ...existing,
          targetPrice,
          channel: rawChannel as PriceAlertChannel,
          updatedAtUtc: nowIso,
        }
      : {
          id: `pa_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`,
          userId: user.id,
          tenantId,
          productId,
          targetPrice,
          channel: rawChannel as PriceAlertChannel,
          createdAtUtc: nowIso,
          updatedAtUtc: nowIso,
        };

    priceAlertsByKey.set(key, record);
    indexPriceAlert(record);
    res.status(existing ? 200 : 201).json(buildPriceAlertDto(record, product));
  }
);

app.delete(
  "/api/v1/products/:productId/price-alert",
  authLimiter,
  (req: TenantScopedRequest, res: Response) => {
    const user = requireBearerUser(req, res);
    if (!user) return;

    const tenantId = req.tenantId!;
    const productId = Number.parseInt(paramString(req.params.productId), 10);
    if (!Number.isInteger(productId) || productId <= 0) {
      sendValidationProblem(res, { ProductId: ["A valid product ID is required."] });
      return;
    }

    const key = `${user.id}:${tenantId}:${productId}`;
    const existingAlert = priceAlertsByKey.get(key);
    if (!existingAlert || !priceAlertsByKey.delete(key)) {
      sendProblem(
        res,
        404,
        "Price alert not found",
        "No active price-drop alert exists for this product.",
        "https://tools.ietf.org/html/rfc9110#section-15.5.5"
      );
      return;
    }
    removePriceAlertFromIndex(existingAlert);

    res.status(204).end();
  }
);

// ---------------------------------------------------------------------------
// Back-in-Stock Restock Notification Route
// ---------------------------------------------------------------------------

function maskEmail(email: string): string {
  const [local = "", domain = ""] = email.split("@");
  if (!domain) return email;
  const head = local.slice(0, Math.min(2, local.length));
  return `${head}${"*".repeat(Math.max(2, local.length - head.length))}@${domain}`;
}

function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length <= 4) return phone;
  return `${"*".repeat(digits.length - 4)}${digits.slice(-4)}`;
}

app.post(
  "/api/v1/products/:productId/restock-alert",
  authLimiter,
  (req: TenantScopedRequest, res: Response) => {
    const tenantId = req.tenantId!;
    const productId = Number.parseInt(paramString(req.params.productId), 10);
    if (!Number.isInteger(productId) || productId <= 0) {
      sendValidationProblem(res, { ProductId: ["A valid product ID is required."] });
      return;
    }

    const product = getProductById(tenantId, productId);
    if (!product) {
      sendProblem(
        res,
        404,
        "Product not found",
        `No product '${productId}' exists in this storefront.`,
        "https://tools.ietf.org/html/rfc9110#section-15.5.5"
      );
      return;
    }

    if (product.inStock) {
      sendProblem(
        res,
        409,
        "Already in stock",
        `${product.name} is currently available to order right away.`,
        "https://tools.ietf.org/html/rfc9110#section-15.5.10"
      );
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawChannel = body.channel === undefined ? "email" : body.channel;
    if (rawChannel !== "email" && rawChannel !== "sms") {
      sendValidationProblem(res, {
        Channel: ["Select email or SMS for your restock alert."],
      });
      return;
    }

    const rawQty = body.quantity === undefined ? 1 : Number(body.quantity);
    if (!Number.isInteger(rawQty) || rawQty < 1 || rawQty > 10) {
      sendValidationProblem(res, {
        Quantity: ["Requested quantity must be between 1 and 10."],
      });
      return;
    }

    let contact = "";
    let maskedContact = "";

    if (rawChannel === "email") {
      const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      if (!email || email.length > 256 || !EMAIL_PATTERN.test(email)) {
        sendValidationProblem(res, {
          Email: ["Please enter a valid email address."],
        });
        return;
      }
      contact = email;
      maskedContact = maskEmail(email);
    } else {
      const phone = typeof body.phone === "string" ? stripControlChars(body.phone).trim() : "";
      const digits = phone.replace(/\D/g, "");
      if (digits.length < 10 || digits.length > 15 || phone.length > 32) {
        sendValidationProblem(res, {
          Phone: ["Enter a valid 10+ digit mobile number."],
        });
        return;
      }
      contact = digits;
      maskedContact = maskPhone(digits);
    }

    let authenticatedUserId: string | null = null;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith("Bearer ")) {
      const verified = verifyJwt(authHeader.slice(7).trim());
      if (verified && usersById.has(verified.sub)) {
        authenticatedUserId = verified.sub;
      }
    }

    const key = `${tenantId}:${product.id}:${rawChannel}:${contact}`;
    const existing = restockAlertsByKey.get(key);
    const nowIso = new Date().toISOString();
    const record: RestockAlertRecord = existing
      ? { ...existing, quantity: rawQty, userId: authenticatedUserId ?? existing.userId }
      : {
          id: `ra_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`,
          tenantId,
          productId: product.id,
          userId: authenticatedUserId,
          channel: rawChannel,
          contact,
          maskedContact,
          quantity: rawQty,
          createdAtUtc: nowIso,
        };
    restockAlertsByKey.set(key, record);
    indexRestockAlert(record);

    const skuPrefix = tenantId === "zipgrip-chattogram" ? "CTG" : "DHK";
    const sku = `ZG-${skuPrefix}-${String(product.id).padStart(4, "0")}`;

    res.status(existing ? 200 : 201).json({
      id: record.id,
      productId: product.id,
      productName: product.name,
      sku,
      channel: record.channel,
      maskedContact: record.maskedContact,
      quantity: record.quantity,
      estimatedRestockWindow: "Estimated restock within 3–5 business days",
      message: `We'll send an instant ${record.channel === "email" ? "email" : "SMS"} to ${record.maskedContact} when ${product.name} is back.`,
      createdAtUtc: record.createdAtUtc,
    });
  }
);

// ---------------------------------------------------------------------------
// ZipGrip Circle Newsletter Subscription
// ---------------------------------------------------------------------------

const circleLimiter = createRateLimiter(30);

app.post(
  "/api/v1/circle/subscribe",
  circleLimiter,
  idempotencyMiddleware("circle"),
  (req: TenantScopedRequest, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!email || email.length > 256 || !EMAIL_PATTERN.test(email)) {
    sendValidationProblem(res, { Email: ["Please enter a valid email address."] });
    return;
  }

  const tenantId = req.tenantId!;
  const key = `${tenantId}:${email}`;
  const existing = circleSubscribers.get(key);
  if (existing) {
    res.status(200).json({
      status: "already_subscribed",
      email: existing.email,
      message: "You're already part of the ZipGrip Circle — watch your inbox for new edits.",
    });
    return;
  }

  const record = {
    email,
    tenantId,
    subscribedAtUtc: new Date().toISOString(),
  };
  circleSubscribers.set(key, record);
  const tenantSubscribers = circleSubscribersByTenant.get(tenantId) ?? new Set<string>();
  tenantSubscribers.add(email);
  circleSubscribersByTenant.set(tenantId, tenantSubscribers);
  res.status(201).json({
    status: "subscribed",
    email: record.email,
    message: "Welcome to the ZipGrip Circle — we'll share new finds and private releases soon.",
  });
});

// ---------------------------------------------------------------------------
// AI Commerce Concierge Agent (Hybrid RAG + Free-Tier Gemini Interactions API)
// ---------------------------------------------------------------------------

const conciergeLimiter = createRateLimiter(120);

let geminiClient: GoogleGenAI | null = null;
let cachedGeminiApiKey = "";
function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    geminiClient = null;
    cachedGeminiApiKey = "";
    return null;
  }
  if (!geminiClient || cachedGeminiApiKey !== apiKey) {
    geminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } },
    });
    cachedGeminiApiKey = apiKey;
  }
  return geminiClient;
}

type ConciergeAction = "none" | "open_cart" | "open_tracker" | "open_gift_checkout";

interface ConciergeStructuredReply {
  reply?: unknown;
  recommendedProductIds?: unknown;
  suggestedPrompts?: unknown;
  action?: unknown;
}

interface RagSource {
  id: string;
  type: "product" | "bundle" | "policy" | "order" | "manual";
  title: string;
  snippet: string;
  productId?: number;
  manualId?: string;
}

interface RagChunk extends RagSource {
  text: string;
  tokens: string[];
  heading?: string;
  guideTitle?: string;
  fullBody?: string;
  price?: number;
  categoryId?: string;
  ratingAvg?: number;
  reviewCount?: number;
  stockQty?: number;
  sku?: string;
}

interface CatalogManualSection {
  id: string;
  heading: string;
  body: string;
  keywords: string[];
}

interface CatalogManual {
  id: string;
  title: string;
  category: string;
  summary: string;
  relatedSlugs: string[];
  sections: CatalogManualSection[];
}

const CATALOG_MANUALS: readonly CatalogManual[] = [
  {
    id: "manual-materials-care",
    title: "Artisan Materials & Care Manual",
    category: "Care & Longevity",
    summary: "Proper conditioning, washing, and preservation for leather, silk, linen, ceramic, cotton, and wood.",
    relatedSlugs: [
      "everyday-leather-tote",
      "leather-card-holder",
      "moms-organiser-tote",
      "mulberry-silk-scarf",
      "washed-linen-table-runner",
      "ceramic-serving-bowl",
      "newborn-organic-cotton-set",
      "wooden-learning-blocks",
    ],
    sections: [
      {
        id: "leather-care",
        heading: "Full-Grain Leather Care",
        body: "Wipe gently with a dry, soft cotton cloth after use. Condition every 3–4 months with a neutral beeswax leather balm. Store upright stuffed with acid-free tissue inside its dust bag away from direct sunlight and monsoon humidity.",
        keywords: ["leather", "tote", "card holder", "organiser", "condition", "clean", "bag", "humidity"],
      },
      {
        id: "silk-linen-care",
        heading: "Mulberry Silk & Flax Linen",
        body: "Hand-wash mulberry silk cold (below 30°C) using pH-neutral silk soap; never wring—press flat inside a clean towel and dry in shade. Machine-wash European flax linen on a gentle 30°C cycle; steam lightly while damp for relaxed drape.",
        keywords: ["silk", "scarf", "linen", "table runner", "wash", "steam", "iron", "care"],
      },
      {
        id: "ceramic-cotton-wood",
        heading: "Stoneware, Organic Cotton & Beechwood",
        body: "Hand-wash glazed stoneware bowls with mild dish soap and avoid sudden oven-to-cold thermal shock. Wash GOTS organic cotton muslin on cold gentle cycle before first wear. Wipe beechwood blocks and toys with a damp cloth and light food-safe beeswax oil; never soak.",
        keywords: ["ceramic", "bowl", "stoneware", "cotton", "baby", "wood", "beechwood", "blocks", "wash", "toy"],
      },
    ],
  },
  {
    id: "manual-gold-finishes",
    title: "Gold & Surface Finishes Guide",
    category: "Finishes & Craft",
    summary: "Complete breakdown of our five signature metallic hardware, foil stamping, and unplated matte surface treatments.",
    relatedSlugs: [
      "hydrating-face-serum",
      "botanical-scented-candle",
      "everyday-leather-tote",
      "mulberry-silk-scarf",
      "ceramic-serving-bowl",
      "luxury-gift-box",
    ],
    sections: [
      {
        id: "metallic-finishes",
        heading: "Champagne Gold, Burnished Marigold & Rose Gold Foil",
        body: "Champagne Gold offers a soft pale sheen on serum droppers, glass caps, and slim clasps. Burnished Marigold is our warm signature foil used on candle lids, parfum caps, and Luxury Gift Boxes. Rose Gold Foil lends a blush metallic stamp to silk trim, cream jars, and memory journals. Buff gently with a microfiber cloth—avoid alcohol or abrasive polishes.",
        keywords: ["champagne", "burnished", "marigold", "rose gold", "foil", "finish", "gold", "hardware", "polish"],
      },
      {
        id: "brass-natural",
        heading: "Antique Brass & Unplated Natural Matte",
        body: "Antique Brass is an aged heritage metal found on leather tote buckles and pantry tea/cocoa tins; it develops a warm natural patina over time. Unplated Natural describes raw, uncoated matte finishes across stoneware ceramics, European flax linen, organic cotton, and beechwood.",
        keywords: ["antique brass", "brass", "patina", "unplated", "natural", "matte", "finish", "tin"],
      },
    ],
  },
  {
    id: "manual-sizing-capacity",
    title: "Dimensions, Sizing & Gift-Box Capacity Manual",
    category: "Specs & Fit",
    summary: "Exact measurements for bags, scarves, candle burn hours, gift packaging fit, and bouquet stem care.",
    relatedSlugs: [
      "everyday-leather-tote",
      "moms-organiser-tote",
      "mulberry-silk-scarf",
      "botanical-scented-candle",
      "luxury-gift-box",
      "fresh-seasonal-bouquet",
    ],
    sections: [
      {
        id: "bags-scarf-specs",
        heading: "Tote Dimensions & Laptop Fit",
        body: "Everyday Leather Tote measures 38cm W × 29cm H × 13cm D with a 24cm strap drop—fits up to a 14-inch laptop plus bottle and slim journal. Mom's Organiser Tote measures 42cm W × 31cm H × 15cm D with 6 interior pockets and insulated bottle sleeve (fits 15-inch laptop). Mulberry Silk Scarf measures 90cm × 90cm square for neck, hair, or tote-handle styling.",
        keywords: ["size", "dimension", "dimensions", "laptop", "fit", "strap", "tote", "scarf", "cm", "measurement", "pocket"],
      },
      {
        id: "candle-flowers-specs",
        heading: "Candle Burn Hours & Seasonal Bouquet Care",
        body: "Botanical Scented Candle (240g soy wax pour) burns approximately 48–52 hours. Always trim the cotton wick to 5mm before each burn and let the first melt pool reach the rim (about 2 hours) to prevent tunneling. For Fresh Seasonal Bouquets, snip stems diagonally by 2cm, change cool water every 48 hours, and keep out of direct noon sun for 7+ days of freshness.",
        keywords: ["candle", "burn", "hours", "wick", "tunnel", "bouquet", "flowers", "vase", "water", "fresh", "longevity"],
      },
      {
        id: "gift-box-capacity",
        heading: "Gift-Wrap Tiers & Box Capacity",
        body: "Signature Ribbon Box (৳180) holds up to 3 standard items (e.g., serum + candle + silk scarf) wrapped in tissue with silk ribbon. Velvet Keepsake Chest (৳350) accommodates up to 5 items or bulky ceramics/organisers. Both include a cotton personalized message card and optional price-hidden gift slip.",
        keywords: ["gift box", "capacity", "ribbon", "velvet", "chest", "wrap", "how many", "fit", "card", "hide price"],
      },
    ],
  },
  {
    id: "manual-usage-rituals",
    title: "Skincare, Fragrance & Pantry Usage Manual",
    category: "Usage & Pairings",
    summary: "Layering order for beauty essentials, parfum longevity tips, ceremonial matcha ratios, and baking guidance.",
    relatedSlugs: [
      "hydrating-face-serum",
      "nourishing-face-cream",
      "signature-eau-de-parfum",
      "ceremonial-matcha-green-tea",
      "dutch-process-cocoa-powder",
      "madagascar-vanilla-extract",
      "dark-chocolate-chips",
    ],
    sections: [
      {
        id: "beauty-ritual",
        heading: "Skincare Layering & Parfum Longevity",
        body: "Apply 2–3 drops of Hydrating Face Serum to slightly damp skin morning and night, wait 30 seconds, then seal with a pearl-sized amount of Nourishing Face Cream. Mist Signature Eau de Parfum 15cm away onto moisturized pulse points (wrists, collarbones) without rubbing for 6–8 hours of warm sillage.",
        keywords: ["serum", "cream", "layer", "skincare", "routine", "parfum", "perfume", "longevity", "apply", "drops"],
      },
      {
        id: "pantry-usage",
        heading: "Matcha Whisking & Baking Ratios",
        body: "Ceremonial Matcha: sift 1 tsp (2g) into a warm bowl, add 70ml water heated to 75–80°C (never boiling), and whisk briskly in a W-motion until velvety foam appears. Dutch-Process Cocoa Powder is alkalized for rich dark cakes, brownies, and hot cocoa—pair with baking powder rather than baking soda unless the recipe includes an acid.",
        keywords: ["matcha", "tea", "whisk", "temperature", "cocoa", "baking", "brownie", "vanilla", "ratio", "recipe", "dark chocolate"],
      },
    ],
  },
  {
    id: "manual-inventory-fulfillment",
    title: "Inventory, Restock & Hub Fulfillment Manual",
    category: "Operations & Stock",
    summary: "How SKU availability, protective fragile crating, same-day dispatch cutoffs, and restock alerts work.",
    relatedSlugs: ["luxury-gift-box", "celebration-hamper", "fresh-seasonal-bouquet"],
    sections: [
      {
        id: "stock-restock",
        heading: "Stock Status, Low-Stock Items & Price Alerts",
        body: "Every ZipGrip SKU tracks live unit counts inside each active Dhaka City special zone (and future city hubs). Items marked Low Stock have 6 or fewer units remaining before the next batch release. VIP ZipGrip Circle members can subscribe to price-drop and restock notifications directly on any product detail page.",
        keywords: ["stock", "inventory", "available", "low stock", "sku", "restock", "alert", "hub", "dhaka", "chattogram"],
      },
      {
        id: "dispatch-crating",
        heading: "Dispatch Cutoffs & Fragile Packaging",
        body: "Orders placed before each zone's same-day cutoff qualify for 45–150 minute express dispatch across Dhaka City's 6 active special zones (from ৳80 in Gulshan, Banani, and Dhanmondi). Ceramics, glass serums, and parfum bottles travel inside double-walled honeycomb cushioning with a free damaged-in-transit replacement promise.",
        keywords: ["cutoff", "dispatch", "same-day", "fragile", "packaging", "courier", "shipping", "delivery", "replacement"],
      },
    ],
  },
];

function getProductInventoryMeta(product: ProductRecord): {
  sku: string;
  stockQty: number;
  stockStatus: "in_stock" | "low_stock" | "out_of_stock";
  manualId: string;
  materialLabel: string;
  finishLabel: string;
} {
  const hubCode = product.tenantId === "zipgrip-chattogram" ? "CTG" : "DHK";
  const baseNum = product.id % 100;
  const sku = `ZG-${hubCode}-${String(baseNum).padStart(3, "0")}`;

  const stockQty = computeAvailableQty(product);
  const stockStatus = computeStockStatus(product);

  const linkedManual =
    CATALOG_MANUALS.find((m) => m.relatedSlugs.includes(product.slug))?.id ??
    "manual-materials-care";

  const craftStr = PRODUCT_CRAFT_KEYWORDS[product.slug] ?? "artisan finish";
  const materialLabel = craftStr.includes("leather")
    ? "Full-Grain Leather"
    : craftStr.includes("silk")
      ? "Mulberry Silk"
      : craftStr.includes("linen")
        ? "European Flax Linen"
        : craftStr.includes("ceramic")
          ? "Ceramic & Soy Wax"
          : craftStr.includes("cotton")
            ? "Organic Cotton"
            : craftStr.includes("wood")
              ? "Beechwood & Beeswax"
              : craftStr.includes("single-origin")
                ? "Single-Origin Pantry"
                : "Botanicals & Glass";
  const finishLabel = craftStr.includes("champagne gold")
    ? "Champagne Gold"
    : craftStr.includes("burnished gold")
      ? "Burnished Marigold"
      : craftStr.includes("antique brass")
        ? "Antique Brass"
        : craftStr.includes("rose gold")
          ? "Rose Gold Foil"
          : "Unplated Natural";

  return { sku, stockQty, stockStatus, manualId: linkedManual, materialLabel, finishLabel };
}

const RAG_STOP_WORDS = new Set([
  "a", "an", "the", "and", "or", "but", "in", "on", "at", "to", "for", "of",
  "with", "by", "from", "is", "are", "was", "were", "be", "been", "being",
  "have", "has", "had", "do", "does", "did", "will", "would", "could", "should",
  "can", "may", "might", "i", "me", "my", "you", "your", "we", "our", "it",
  "this", "that", "these", "those", "what", "which", "who", "how", "when", "where",
  "please", "need", "want", "show", "give", "find", "looking", "help", "tell",
  "about", "some", "any", "best", "good", "nice", "really", "very", "just",
]);

const RAG_SYNONYMS: Record<string, string[]> = {
  gift: ["gifting", "present", "bouquet", "hamper", "box", "celebration", "ribbon", "keepsake", "wrap"],
  gifts: ["gifting", "present", "bouquet", "hamper", "box", "celebration"],
  flower: ["bouquet", "bloom", "floral", "gifting", "seasonal"],
  flowers: ["bouquet", "bloom", "floral", "gifting", "seasonal"],
  skincare: ["serum", "cream", "beauty", "hydrating", "nourishing", "face", "ritual"],
  skin: ["serum", "cream", "beauty", "hydrating", "nourishing", "face"],
  perfume: ["parfum", "fragrance", "scent", "beauty", "eau"],
  fragrance: ["parfum", "scent", "candle", "beauty"],
  chocolate: ["cocoa", "cacao", "baking", "dark", "gourmet"],
  bake: ["baking", "cocoa", "vanilla", "chocolate", "gourmet"],
  baking: ["cocoa", "vanilla", "chocolate", "gourmet"],
  tea: ["matcha", "green", "drink", "ceremonial", "gourmet"],
  bag: ["tote", "leather", "carryall", "organiser", "style"],
  bags: ["tote", "leather", "carryall", "organiser", "style"],
  mom: ["mother", "momkids", "organiser", "baby", "family", "cotton", "journal"],
  mother: ["mom", "momkids", "organiser", "baby", "family"],
  kid: ["kids", "baby", "children", "wooden", "blocks", "activity", "momkids", "learning"],
  kids: ["baby", "children", "wooden", "blocks", "activity", "momkids", "learning"],
  baby: ["newborn", "cotton", "organic", "momkids"],
  home: ["living", "candle", "ceramic", "bowl", "linen", "runner", "table", "decor"],
  decor: ["living", "candle", "ceramic", "linen", "bowl"],
  candle: ["scented", "botanical", "wax", "living", "evening", "ritual"],
  track: ["tracking", "order", "shipment", "delivery", "courier", "status", "zg"],
  tracking: ["track", "order", "shipment", "delivery", "courier", "status"],
  shipping: ["delivery", "fee", "fees", "metro", "express", "same-day", "courier"],
  delivery: ["shipping", "fee", "fees", "metro", "express", "same-day", "courier"],
  wrap: ["wrapping", "ribbon", "velvet", "keepsake", "card", "message", "gift"],
  wrapping: ["wrap", "ribbon", "velvet", "keepsake", "card", "message", "gift"],
  vip: ["loyalty", "circle", "points", "tier", "alert", "price", "reward", "rewards"],
  price: ["alert", "drop", "cost", "budget", "taka", "bdt"],
  bundle: ["bundles", "set", "sets", "save", "pairing", "kit"],
  bundles: ["bundle", "set", "sets", "save", "pairing", "kit"],
  silk: ["scarf", "mulberry", "style"],
  gold: ["champagne", "burnished", "brass", "rose", "foil", "finish"],
};

const PRODUCT_CRAFT_KEYWORDS: Record<string, string> = {
  "dutch-process-cocoa-powder": "single-origin pantry cacao antique brass tin",
  "dark-chocolate-chips": "single-origin pantry burnished gold foil baking",
  "madagascar-vanilla-extract": "single-origin pantry champagne gold glass bottle",
  "ceremonial-matcha-green-tea": "single-origin pantry antique brass tin tea",
  "hydrating-face-serum": "botanicals glass dropper champagne gold skincare",
  "nourishing-face-cream": "botanicals jar rose gold foil skincare",
  "signature-eau-de-parfum": "botanicals glass bottle burnished gold fragrance",
  "everyday-leather-tote": "full-grain leather antique brass hardware bag",
  "leather-card-holder": "full-grain leather champagne gold slim wallet",
  "mulberry-silk-scarf": "mulberry silk rose gold foil accent scarf",
  "botanical-scented-candle": "ceramic soy wax burnished gold foil candle",
  "ceramic-serving-bowl": "hand-glazed ceramic stoneware unplated natural matte",
  "washed-linen-table-runner": "european flax linen unplated natural matte table",
  "newborn-organic-cotton-set": "organic cotton muslin unplated natural matte baby",
  "moms-organiser-tote": "full-grain leather champagne gold organiser mom",
  "wooden-learning-blocks": "beechwood organic wood unplated natural matte kids",
  "kids-creative-activity-set": "organic wood beeswax burnished gold kids",
  "family-memory-journal": "linen binding rose gold foil keepsake journal",
  "fresh-seasonal-bouquet": "botanicals fresh blooms rose gold wrap flowers",
  "luxury-gift-box": "ceramic soy wax burnished gold keepsake gift box",
  "celebration-hamper": "single-origin pantry champagne gold celebration hamper",
};

// Expand synonym table with manual, care, sizing, and inventory vocabulary
Object.assign(RAG_SYNONYMS, {
  care: ["wash", "clean", "condition", "store", "storage", "manual", "guide", "preserve", "wipe"],
  clean: ["care", "wash", "wipe", "condition", "manual"],
  wash: ["care", "clean", "silk", "linen", "cotton", "cold", "manual"],
  condition: ["leather", "beeswax", "balm", "care", "manual"],
  size: ["dimension", "dimensions", "fit", "laptop", "cm", "capacity", "measurement", "manual"],
  dimensions: ["size", "fit", "laptop", "cm", "capacity", "measurement"],
  fit: ["size", "dimension", "laptop", "capacity", "gift box"],
  laptop: ["tote", "dimension", "size", "14-inch", "15-inch", "organiser"],
  burn: ["candle", "hours", "wick", "soy", "wax", "tunnel"],
  wick: ["candle", "burn", "hours", "trim", "5mm"],
  stock: ["inventory", "available", "quantity", "units", "sku", "low", "restock"],
  inventory: ["stock", "available", "quantity", "units", "sku", "low", "restock"],
  available: ["stock", "inventory", "units", "in stock", "sku"],
  manual: ["guide", "care", "dimensions", "usage", "spec", "specs"],
  guide: ["manual", "care", "dimensions", "usage", "finish"],
  finish: ["champagne", "burnished", "marigold", "antique", "brass", "rose", "unplated", "matte"],
  brass: ["antique", "patina", "finish", "hardware", "tin"],
  patina: ["brass", "antique", "finish", "aged"],
  layer: ["routine", "serum", "cream", "skincare", "apply", "drops"],
  routine: ["layer", "serum", "cream", "skincare", "ritual"],
  ratio: ["matcha", "whisk", "cocoa", "baking", "temperature", "tsp"],
});

function tokenizeRag(input: string): string[] {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9-\s]/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !RAG_STOP_WORDS.has(t));
}

function expandRagTokens(tokens: string[]): Set<string> {
  const expanded = new Set<string>(tokens);
  for (const tok of tokens) {
    const syns = RAG_SYNONYMS[tok];
    if (syns) {
      for (const s of syns) expanded.add(s);
    }
  }
  return expanded;
}

function extractBudgetRange(query: string): { min: number | null; max: number | null } {
  const cleaned = query.replace(/,/g, "").toLowerCase();
  const underMatch = cleaned.match(/(?:under|below|less than|up to|max|within|budget)\s*(?:৳|bdt|tk|taka)?\s*(\d{3,6})/);
  const overMatch = cleaned.match(/(?:over|above|more than|min|at least|from)\s*(?:৳|bdt|tk|taka)?\s*(\d{3,6})/);
  const betweenMatch = cleaned.match(/(?:between)\s*(?:৳|bdt|tk|taka)?\s*(\d{3,6})\s*(?:and|to|-)\s*(?:৳|bdt|tk|taka)?\s*(\d{3,6})/);

  if (betweenMatch) {
    const a = Number.parseInt(betweenMatch[1] ?? "", 10);
    const b = Number.parseInt(betweenMatch[2] ?? "", 10);
    if (Number.isFinite(a) && Number.isFinite(b)) {
      return { min: Math.min(a, b), max: Math.max(a, b) };
    }
  }
  return {
    min: overMatch ? Number.parseInt(overMatch[1] ?? "", 10) : null,
    max: underMatch ? Number.parseInt(underMatch[1] ?? "", 10) : null,
  };
}

function detectIntentAction(query: string): ConciergeAction {
  const q = query.toLowerCase();
  if (/zg-\d{4,}/.test(q) || /\b(track|tracking|where is my order|order status|shipment|parcel status)\b/.test(q)) {
    return "open_tracker";
  }
  if (/\b(checkout|gift wrap|gift-wrap|ribbon box|velvet chest|message card|place order)\b/.test(q)) {
    return "open_gift_checkout";
  }
  if (/\b(my bag|open bag|view bag|my cart|open cart|view cart|in my bag)\b/.test(q)) {
    return "open_cart";
  }
  return "none";
}

function buildTenantRagIndex(
  tenant: TenantConfigDto,
  tenantProducts: ProductRecord[],
  tenantBundles: BundleRecord[],
  query: string
): RagChunk[] {
  const chunks: RagChunk[] = [];

  for (const p of tenantProducts) {
    const key = `${tenant.id}:${p.id}`;
    const productReviews = reviewsByKey.get(key) ?? [];
    const reviewCount = productReviews.length;
    const ratingAvg =
      reviewCount > 0
        ? Math.round(
            (productReviews.reduce((sum, r) => sum + r.rating, 0) / reviewCount) * 10
          ) / 10
        : 0;
    const craft = PRODUCT_CRAFT_KEYWORDS[p.slug] ?? "";
    const inv = getProductInventoryMeta(p);
    const stockLabel =
      inv.stockStatus === "out_of_stock"
        ? "Out of stock"
        : inv.stockStatus === "low_stock"
          ? `Low stock (${inv.stockQty} left)`
          : `In stock (${inv.stockQty} units)`;

    const text = [
      p.name,
      `SKU ${inv.sku}`,
      stockLabel,
      p.categoryId,
      p.subcategory,
      p.tag,
      inv.materialLabel,
      inv.finishLabel,
      p.description,
      craft,
      `${tenant.currencySymbol}${p.price}`,
      reviewCount > 0 ? `rated ${ratingAvg}/5 from ${reviewCount} reviews` : "",
    ]
      .filter(Boolean)
      .join(" | ");

    chunks.push({
      id: `product-${p.id}`,
      type: "product",
      productId: p.id,
      manualId: inv.manualId,
      sku: inv.sku,
      stockQty: inv.stockQty,
      title: p.name,
      snippet: `${inv.sku} · ${stockLabel} · ${tenant.currencySymbol}${p.price} · ${inv.finishLabel}${reviewCount > 0 ? ` · ${ratingAvg}★` : ""}`,
      text,
      tokens: tokenizeRag(text),
      price: p.price,
      categoryId: p.categoryId,
      ratingAvg,
      reviewCount,
    });
  }

  // Index every section of every Catalog Manual as fine-grained RAG knowledge chunks
  for (const manual of CATALOG_MANUALS) {
    for (const section of manual.sections) {
      const text = `${manual.title} | ${manual.category} | ${section.heading} | ${section.body} | ${section.keywords.join(" ")}`;
      chunks.push({
        id: `manual-${manual.id}-${section.id}`,
        type: "manual",
        manualId: manual.id,
        title: `${section.heading} (${manual.title})`,
        heading: section.heading,
        guideTitle: manual.title,
        fullBody: section.body,
        snippet: section.body.length > 145 ? `${section.body.slice(0, 142).trim()}…` : section.body,
        text,
        tokens: tokenizeRag(text),
      });
    }
  }

  if (tenant.features.bundles_enabled) {
    for (const b of tenantBundles) {
      const savings = Math.max(0, b.compareAtPrice - b.bundlePrice);
      const text = `Bundle ${b.name} ${b.subtitle} ${b.description} ${b.badge} ${tenant.currencySymbol}${b.bundlePrice} save ${tenant.currencySymbol}${savings}`;
      chunks.push({
        id: `bundle-${b.id}`,
        type: "bundle",
        title: `${b.name} (Curated Set)`,
        snippet: `${tenant.currencySymbol}${b.bundlePrice} (save ${tenant.currencySymbol}${savings}) — ${b.subtitle}`,
        text,
        tokens: tokenizeRag(text),
        price: b.bundlePrice,
      });
    }
  }

  const sampleOrders = tenant.id === "zipgrip-chattogram" ? "ZG-582114" : "ZG-482190, ZG-481042";
  const policyDocs: Array<{ id: string; title: string; snippet: string; text: string }> = [
    {
      id: "policy-delivery",
      title: "Delivery & Same-Day Dispatch",
      snippet: `${tenant.regionLabel}: ${tenant.currencySymbol}${tenant.deliveryFees.insideMetro} · Outside metro: ${tenant.currencySymbol}${tenant.deliveryFees.outsideMetro}`,
      text: `Delivery fees shipping SLA for ${tenant.name}: inside ${tenant.regionLabel} ${tenant.currencySymbol}${tenant.deliveryFees.insideMetro} with same-day dispatch${tenant.features.express_delivery_enabled ? " and express courier slot" : ""}. Outside metro ${tenant.currencySymbol}${tenant.deliveryFees.outsideMetro}. Nationwide tracked parcel delivery.`,
    },
    {
      id: "policy-gift-wrap",
      title: "Luxury Gift Wrapping & Notes",
      snippet: `Standard kraft (free) · Signature Ribbon Box (${tenant.currencySymbol}180) · Velvet Keepsake Chest (${tenant.currencySymbol}350)`,
      text: `Gift wrapping options at checkout: Standard kraft packing free, Signature Ribbon Box ${tenant.currencySymbol}180 with silk bow, Velvet Keepsake Chest ${tenant.currencySymbol}350. Includes personalized cotton message card and optional price-hidden gift receipt slip.`,
    },
    {
      id: "policy-vip",
      title: "ZipGrip Circle VIP Rewards & Price Alerts",
      snippet: `1 point per ${tenant.currencySymbol}10 spent · Custom price-drop alerts on every product page`,
      text: `VIP loyalty program ZipGrip Circle: earn 1 point per ${tenant.currencySymbol}10 spent, welcome bonus points, and review bonus points. Tiers: Circle Member, Atelier Gold, Maison Privé. Members can subscribe to custom price-drop notification alerts on any product detail page via email, SMS, or concierge.`,
    },
    {
      id: "policy-tracking",
      title: "Order Tracking Guide",
      snippet: `Track orders live with codes such as ${sampleOrders}`,
      text: `Order tracking status timeline modal lets shoppers inspect recent purchases in real time using their order number. Sample demo order numbers for ${tenant.name}: ${sampleOrders}.`,
    },
    {
      id: "policy-care",
      title: "Returns & Atelier Guarantee",
      snippet: "7-day unopened return & damaged-in-transit replacement promise",
      text: `ZipGrip care guarantee: sealed unopened items may be exchanged or returned within 7 days of delivery. Any botanical glass, ceramic, or floral order damaged in transit is replaced promptly at no charge.`,
    },
  ];

  for (const doc of policyDocs) {
    chunks.push({
      id: doc.id,
      type: "policy",
      title: doc.title,
      heading: doc.title,
      guideTitle: "Store Policy",
      fullBody: doc.snippet,
      snippet: doc.snippet,
      text: doc.text,
      tokens: tokenizeRag(doc.text),
    });
  }

  // If user mentions a specific order number (e.g. ZG-482190), inject its live record
  const orderMatches = query.toUpperCase().match(/ZG-\d{4,}/g) ?? [];
  const seenOrders = new Set<string>();
  for (const code of orderMatches.slice(0, 2)) {
    if (seenOrders.has(code)) continue;
    seenOrders.add(code);
    const order = ordersByNumber.get(code);
    if (order && order.tenantId === tenant.id) {
      const itemsText = order.items.map((i) => `${i.quantity}x ${i.name}`).join(", ");
      const orderSummary = `${order.status} · ${order.estimatedWindow} · ${order.deliveryArea} · Courier: ${order.courierName}`;
      const text = `Live order ${order.orderNumber} status ${order.status} area ${order.deliveryArea} courier ${order.courierName} ETA ${order.estimatedWindow} items ${itemsText} total ${tenant.currencySymbol}${order.total}`;
      chunks.push({
        id: `order-${order.orderNumber}`,
        type: "order",
        title: `Order ${order.orderNumber}`,
        heading: `Order ${order.orderNumber}`,
        guideTitle: "Live Order Status",
        fullBody: orderSummary,
        snippet: `${order.status} · ${order.estimatedWindow} · ${order.deliveryArea}`,
        text,
        tokens: tokenizeRag(text),
      });
    }
  }

  return chunks;
}

function retrieveRagContext(
  chunks: RagChunk[],
  query: string,
  budget: { min: number | null; max: number | null },
  focusSourceId?: string
): {
  topChunks: RagChunk[];
  topProducts: RagChunk[];
  sources: RagSource[];
} {
  const rawTokens = tokenizeRag(query);
  const expandedTokens = expandRagTokens(rawTokens);
  const qLower = query.toLowerCase();

  // Compute IDF across chunks for BM25-style weighting
  const N = Math.max(1, chunks.length);
  const docFreq = new Map<string, number>();
  for (const chunk of chunks) {
    const uniq = new Set(chunk.tokens);
    for (const tok of uniq) {
      docFreq.set(tok, (docFreq.get(tok) ?? 0) + 1);
    }
  }

  const scored = chunks.map((chunk) => {
    let score = 0;
    const textLower = chunk.text.toLowerCase();
    const titleLower = chunk.title.toLowerCase();

    if (chunk.type === "order") {
      score += 40;
    }

    // Explicit context pin when shopper taps "Ask about this" from the Knowledge Base tab
    if (
      focusSourceId &&
      (chunk.id === focusSourceId || chunk.manualId === focusSourceId)
    ) {
      score += 24;
    }

    for (const tok of rawTokens) {
      const df = docFreq.get(tok) ?? 1;
      const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
      const tf = chunk.tokens.filter((t) => t === tok).length;
      if (tf > 0) {
        score += idf * ((tf * 2.2) / (tf + 1.2));
      }
      if (titleLower.includes(tok)) {
        score += 2.2;
      }
    }

    for (const syn of expandedTokens) {
      if (rawTokens.includes(syn)) continue;
      if (titleLower.includes(syn)) {
        score += 1.4;
      } else if (textLower.includes(syn)) {
        score += 0.65;
      }
    }

    if (qLower.length >= 4 && titleLower.includes(qLower)) {
      score += 4;
    }

    if (typeof chunk.price === "number" && (budget.min !== null || budget.max !== null)) {
      const inMin = budget.min === null || chunk.price >= budget.min;
      const inMax = budget.max === null || chunk.price <= budget.max;
      if (inMin && inMax) {
        score += 3.5;
      } else {
        score -= 4.0;
      }
    }

    if (chunk.type === "product" && chunk.ratingAvg && chunk.ratingAvg >= 4.5) {
      score += 0.4;
    }

    return { chunk, score };
  });

  scored.sort((a, b) => b.score - a.score);

  const positive = scored.filter((s) => s.score > 0.2);
  const topChunks = (positive.length > 0 ? positive : scored).slice(0, 8).map((s) => s.chunk);

  let topProducts = scored
    .filter((s) => s.chunk.type === "product" && s.score > 0)
    .slice(0, 3)
    .map((s) => s.chunk);

  const isPolicyOrManualOnly =
    topChunks[0]?.type === "order" ||
    /\b(delivery fee|shipping fee|return policy|track|order status|vip tier|how many points|how do i care|how to care|burn time|wick|wash|dimension|laptop fit)\b/.test(
      qLower
    );

  if (topProducts.length === 0 && !isPolicyOrManualOnly) {
    topProducts = chunks
      .filter((c) => {
        if (c.type !== "product") return false;
        const inMin = budget.min === null || (c.price ?? 0) >= budget.min;
        const inMax = budget.max === null || (c.price ?? 0) <= budget.max;
        return inMin && inMax;
      })
      .sort((a, b) => (b.ratingAvg ?? 0) - (a.ratingAvg ?? 0) || (a.price ?? 0) - (b.price ?? 0))
      .slice(0, 3);
  }

  const sources: RagSource[] = topChunks
    .slice(0, 4)
    .map(({ id, type, title, snippet, productId, manualId }) => ({
      id,
      type,
      title,
      snippet,
      ...(productId ? { productId } : {}),
      ...(manualId ? { manualId } : {}),
    }));

  return { topChunks, topProducts, sources };
}

function buildSuggestedPrompts(query: string, action: ConciergeAction): string[] {
  if (action === "open_tracker") {
    return ["Delivery fees & timing", "Gift ideas under ৳2,500", "Luxury gift-wrap options"];
  }
  if (action === "open_gift_checkout") {
    return ["See Signature Ribbon Box", "Best sellers under ৳2,000", "How VIP points work"];
  }
  if (/skincare|beauty|serum|cream|parfum/.test(query.toLowerCase())) {
    return ["Build a gift box under ৳3,500", "Delivery fees & timing", "Track an order"];
  }
  return ["Gift ideas under ৳2,500", "Show luxury gift wrapping", "Track order ZG-482190"];
}

type FetchLikeResponse = {
  clone?: () => { text: () => Promise<string> };
};

async function extractGeminiErrorBody(errObj: Record<string, unknown>): Promise<string> {
  try {
    const httpMeta = errObj?.httpMeta as { response?: FetchLikeResponse } | undefined;
    const directRes = (errObj?.response ?? errObj?.rawResponse) as FetchLikeResponse | undefined;
    if (typeof errObj?.body === "string" && errObj.body.trim()) {
      return errObj.body;
    }
    if (errObj?.error && typeof errObj.error === "object") {
      return JSON.stringify(errObj.error);
    }
    if (errObj?.data$ && typeof errObj.data$ === "object") {
      return JSON.stringify(errObj.data$);
    }
    if (httpMeta?.response && typeof httpMeta.response.clone === "function") {
      return await httpMeta.response.clone().text();
    }
    if (directRes && typeof directRes.clone === "function") {
      return await directRes.clone().text();
    }
  } catch {
    return "";
  }
  return "";
}

function parseGeminiErrorDetails(safeBody: string): {
  apiStatus: string;
  apiReason: string;
  apiMessage: string;
} {
  let apiStatus = "";
  let apiReason = "";
  let apiMessage = "";
  if (!safeBody) return { apiStatus, apiReason, apiMessage };
  try {
    const parsedRaw = JSON.parse(safeBody) as unknown;
    const first = Array.isArray(parsedRaw) ? parsedRaw[0] : parsedRaw;
    if (first && typeof first === "object") {
      const root = first as Record<string, unknown>;
      const errNode =
        root.error && typeof root.error === "object"
          ? (root.error as Record<string, unknown>)
          : root;
      if (typeof errNode.status === "string") apiStatus = errNode.status;
      if (typeof errNode.message === "string") apiMessage = errNode.message;
      if (Array.isArray(errNode.details)) {
        for (const d of errNode.details) {
          if (d && typeof d === "object") {
            const reason = (d as Record<string, unknown>).reason;
            if (typeof reason === "string") {
              apiReason = reason;
              break;
            }
          }
        }
      }
    }
  } catch {
    // Non-JSON upstream error body
  }
  return { apiStatus, apiReason, apiMessage };
}

app.get("/api/v1/concierge/knowledge", conciergeLimiter, (req: TenantScopedRequest, res: Response) => {
  const tenantId = req.tenantId!;
  const tenant = TENANTS_BY_ID.get(tenantId)!;
  void sendCachedJson(req, res, {
    key: `concierge-knowledge:${tenantId}`,
    revision: `${catalogRevision}:${reviewRevision}:${hubRevision}`,
    build: () => {
      const tenantProducts = getTenantProducts(tenantId);
      const tenantBundles = getTenantBundles(tenantId);
      const ragIndex = buildTenantRagIndex(tenant, tenantProducts, tenantBundles, "");

      const inventory = tenantProducts.map((p) => {
        const inv = getProductInventoryMeta(p);
        const reviewKey = `${tenantId}:${p.id}`;
        const reviewCount = (reviewsByKey.get(reviewKey) ?? []).length;
        return {
          productId: p.id,
          sku: inv.sku,
          name: p.name,
          categoryId: p.categoryId,
          subcategory: p.subcategory,
          price: p.price,
          tag: p.tag,
          stockQty: inv.stockQty,
          stockStatus: inv.stockStatus,
          materialLabel: inv.materialLabel,
          finishLabel: inv.finishLabel,
          manualId: inv.manualId,
          reviewCount,
          imageUrl: p.imageUrl,
        };
      });

      const inStockCount = inventory.filter((i) => i.stockStatus !== "out_of_stock").length;
      const lowStockCount = inventory.filter((i) => i.stockStatus === "low_stock").length;
      const manualSectionCount = CATALOG_MANUALS.reduce((sum, m) => sum + m.sections.length, 0);

      return {
        tenantId,
        storeName: tenant.name,
        stats: {
          productCount: tenantProducts.length,
          inStockCount,
          lowStockCount,
          bundleCount: tenant.features.bundles_enabled ? tenantBundles.length : 0,
          manualCount: CATALOG_MANUALS.length,
          manualSectionCount,
          policyCount: 5,
          totalChunks: ragIndex.length,
          lastIndexedAtUtc: new Date().toISOString(),
        },
        manuals: CATALOG_MANUALS,
        inventory,
      };
    },
  });
});

app.post("/api/v1/concierge/chat", conciergeLimiter, async (req: TenantScopedRequest, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const rawMessage = typeof body.message === "string" ? body.message.trim() : "";
  if (!rawMessage) {
    sendValidationProblem(res, { Message: ["Please enter a message for the concierge."] });
    return;
  }
  if (rawMessage.length > 600) {
    sendValidationProblem(res, { Message: ["Messages must be 600 characters or fewer."] });
    return;
  }

  const tenantId = req.tenantId!;
  const tenant = TENANTS_BY_ID.get(tenantId)!;
  const tenantProducts = getTenantProducts(tenantId);
  const tenantBundles = getTenantBundles(tenantId);

  const sanitizedMessage = stripControlChars(rawMessage);
  const focusSourceId =
    typeof body.focusSourceId === "string" && /^[a-z0-9_-]{2,80}$/i.test(body.focusSourceId.trim())
      ? body.focusSourceId.trim()
      : undefined;
  const budget = extractBudgetRange(sanitizedMessage);
  const inferredAction = detectIntentAction(sanitizedMessage);

  // Hybrid RAG retrieval grounded strictly in inventory, catalog manuals, bundles, reviews, policies & orders
  const ragIndex = buildTenantRagIndex(tenant, tenantProducts, tenantBundles, sanitizedMessage);
  const { topChunks, topProducts, sources } = retrieveRagContext(
    ragIndex,
    sanitizedMessage,
    budget,
    focusSourceId
  );

  const ragRecommendedProducts = topProducts
    .map((c) => (c.productId ? getProductById(tenantId, c.productId) : undefined))
    .filter((p): p is ProductRecord => Boolean(p))
    .map((product) => ({
      id: product.id,
      name: product.name,
      price: product.price,
      imageUrl: product.imageUrl,
      tag: product.tag,
      categoryId: product.categoryId,
    }));

  const cleanWordsTrim = (text: string, maxLen: number): string => {
    const clean = text.replace(/\s+/g, " ").trim();
    if (clean.length <= maxLen) return clean;
    const sliced = clean.slice(0, maxLen);
    const lastBoundary = Math.max(sliced.lastIndexOf(". "), sliced.lastIndexOf("; "), sliced.lastIndexOf(" "));
    return `${(lastBoundary > 40 ? sliced.slice(0, lastBoundary) : sliced).replace(/[.,;:–-]+$/, "").trim()}…`;
  };

  const distillCorePoint = (body: string, query: string, maxLen = 118): string => {
    const sentences = body
      .split(/(?<=[.!?])\s+(?=[A-Z0-9])/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (sentences.length === 0) return cleanWordsTrim(body, maxLen);
    const qTokens = tokenizeRag(query);
    let best = sentences[0]!;
    let bestScore = -1;
    for (const s of sentences) {
      const lower = s.toLowerCase();
      const hits = qTokens.reduce((acc, tok) => (lower.includes(tok) ? acc + 1 : acc), 0);
      if (hits > bestScore) {
        bestScore = hits;
        best = s;
      }
    }
    if (best.length <= maxLen) return best;
    return cleanWordsTrim(best, maxLen);
  };

  const topHit = topChunks[0];
  const guideHits = topChunks
    .filter((c) => c.type === "manual" || c.type === "policy" || c.type === "order")
    .slice(0, 3);

  const matchedManual =
    topHit?.manualId ? CATALOG_MANUALS.find((m) => m.id === topHit.manualId) : undefined;
  const relatedStockProducts = matchedManual
    ? matchedManual.relatedSlugs
        .map((slug) => getProductBySlug(tenantId, slug))
        .filter((p): p is ProductRecord => Boolean(p && p.inStock))
    : [];

  let analyzedSummary: string | undefined;
  let groundedHighlights: Array<{ heading: string; guideTitle?: string; body: string }> = [];

  if (topHit?.type === "order") {
    analyzedSummary = `${topHit.title}: ${topHit.fullBody || topHit.snippet}.`;
    groundedHighlights = [
      {
        heading: topHit.heading || topHit.title,
        guideTitle: "Live Order Status",
        body: topHit.fullBody || topHit.snippet,
      },
    ];
  } else if (topHit?.type === "manual" && matchedManual) {
    const minRelPrice =
      relatedStockProducts.length > 0
        ? Math.min(...relatedStockProducts.map((p) => p.price))
        : null;
    const stockNote =
      relatedStockProducts.length > 0 && minRelPrice !== null
        ? ` Covers ${relatedStockProducts.length} in-stock catalog item${relatedStockProducts.length === 1 ? "" : "s"} from ${tenant.currencySymbol}${minRelPrice}.`
        : "";
    analyzedSummary = `${matchedManual.summary}${stockNote}`;

    const manualChunks = guideHits.filter((c) => c.manualId === matchedManual.id);
    const chosenChunks = manualChunks.length > 0 ? manualChunks : guideHits;
    groundedHighlights = chosenChunks.slice(0, 3).map((chunk) => ({
      heading: chunk.heading || chunk.title,
      guideTitle: matchedManual.title,
      body: distillCorePoint(chunk.fullBody || chunk.snippet, sanitizedMessage, 118),
    }));
  } else if (guideHits.length > 0) {
    const firstGuide = guideHits[0]!;
    analyzedSummary = `${firstGuide.title}: ${cleanWordsTrim(firstGuide.fullBody || firstGuide.snippet, 155)}`;
    groundedHighlights = guideHits.slice(0, 2).map((chunk) => ({
      heading: chunk.heading || chunk.title,
      guideTitle: chunk.guideTitle || "Store Guide",
      body: distillCorePoint(chunk.fullBody || chunk.snippet, sanitizedMessage, 118),
    }));
  } else if (ragRecommendedProducts.length > 0) {
    const prices = ragRecommendedProducts.map((p) => p.price);
    const minP = Math.min(...prices);
    const maxP = Math.max(...prices);
    const priceSpan =
      minP === maxP
        ? `${tenant.currencySymbol}${minP}`
        : `${tenant.currencySymbol}${minP}–${tenant.currencySymbol}${maxP}`;
    const inStockMatches = topProducts.filter((c) => (c.stockQty ?? 0) > 0);
    const lowStockMatches = topProducts.filter((c) => (c.stockQty ?? 99) > 0 && (c.stockQty ?? 99) <= 6);
    analyzedSummary = `Found ${ragRecommendedProducts.length} matching in-stock pick${ragRecommendedProducts.length === 1 ? "" : "s"} (${priceSpan}) ready for same-day ${tenant.regionLabel} dispatch (${tenant.currencySymbol}${tenant.deliveryFees.insideMetro})${lowStockMatches.length > 0 ? ` — ${lowStockMatches.length} low in stock` : inStockMatches.length > 0 ? " — all verified available" : ""}.`;
    groundedHighlights = topProducts.slice(0, 3).map((c) => ({
      heading: c.title.replace(/\s*\(.*\)$/, ""),
      guideTitle: `${tenant.name} Inventory`,
      body: c.snippet,
    }));
  }

  const groundedExcerpt =
    topHit && (topHit.type === "manual" || topHit.type === "policy" || topHit.type === "order")
      ? `${topHit.title}: ${distillCorePoint(topHit.fullBody || topHit.snippet, sanitizedMessage, 135)}`
      : undefined;

  const ragFallbackPayload = {
    recommendedProducts: ragRecommendedProducts,
    sources,
    action: inferredAction,
    suggestedPrompts: buildSuggestedPrompts(sanitizedMessage, inferredAction),
    ...(analyzedSummary ? { summary: analyzedSummary } : {}),
    ...(groundedExcerpt ? { excerpt: groundedExcerpt } : {}),
    ...(groundedHighlights.length > 0 ? { highlights: groundedHighlights } : {}),
  };

  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).type("application/problem+json").json({
      type: "https://tools.ietf.org/html/rfc9110#section-15.6.4",
      title: "Concierge AI key not configured",
      status: 503,
      detail:
        "Live AI generation requires GEMINI_API_KEY in Settings > Secrets. Showing matching items and store details below.",
      ragFallback: ragFallbackPayload,
    });
    return;
  }

  // Sanitize optional conversation history (max 8 recent turns)
  const rawHistory = Array.isArray(body.history) ? body.history.slice(-8) : [];
  const historyLines: string[] = [];
  for (const turn of rawHistory) {
    if (!turn || typeof turn !== "object") continue;
    const t = turn as Record<string, unknown>;
    const role = t.role === "assistant" ? "Concierge" : t.role === "user" ? "Shopper" : null;
    const text = typeof t.text === "string" ? stripControlChars(t.text).slice(0, 400) : "";
    if (role && text) historyLines.push(`${role}: ${text}`);
  }

  // Sanitize optional current bag snapshot
  const rawCart = Array.isArray(body.cartItems) ? body.cartItems.slice(0, 20) : [];
  const cartSummary: string[] = [];
  for (const line of rawCart) {
    if (!line || typeof line !== "object") continue;
    const l = line as Record<string, unknown>;
    const pid = typeof l.productId === "number" ? l.productId : 0;
    const qty = typeof l.quantity === "number" && Number.isInteger(l.quantity) ? l.quantity : 0;
    const prod = getProductById(tenantId, pid);
    if (prod && qty > 0) {
      cartSummary.push(`${qty}x ${prod.name} (${tenant.currencySymbol}${prod.price} each)`);
    }
  }

  const retrievedContext = topChunks
    .map(
      (c, i) =>
        `[Source ${i + 1} | ${c.type.toUpperCase()}${c.productId ? ` ID ${c.productId}` : ""}] ${c.title}: ${c.text}`
    )
    .join("\n");

  const systemInstruction = [
    `You are the ZipGrip Atelier AI Shopping Concierge for ${tenant.name} (${tenant.regionLabel}).`,
    `Your tone is warm, polished, knowledgeable, and concise — like a boutique luxury personal shopper. Never mention internal IDs or source bracket numbers in prose.`,
    `Ground every factual claim strictly in the RETRIEVED RAG CONTEXT below.`,
    `RETRIEVED RAG CONTEXT:`,
    retrievedContext,
    `Current shopper bag: ${cartSummary.length > 0 ? cartSummary.join(", ") : "empty"}.`,
    `Rules:`,
    `1. Answer in 2 to 4 clear, helpful sentences tailored to the shopper's request.`,
    `2. Populate recommendedProductIds with 0 to 3 exact numeric product IDs from the retrieved PRODUCT sources above (or empty array for pure tracking/policy questions).`,
    `3. Provide 2 to 3 short, natural suggestedPrompts (under 36 chars each) for the shopper's next tap.`,
    `4. Set action to "open_tracker" if asking to track an order, "open_cart" if asking to view their bag, "open_gift_checkout" if ready to checkout/gift-wrap, or "none" otherwise.`,
  ].join("\n");

  const promptInput = [
    historyLines.length > 0 ? `Recent conversation:\n${historyLines.join("\n")}\n` : "",
    `Shopper message: ${sanitizedMessage}`,
  ]
    .filter(Boolean)
    .join("\n");

  const runGemini = async (model: string, structured: boolean): Promise<string> => {
    const interaction = await ai.interactions.create({
      model,
      input: structured
        ? promptInput
        : `${promptInput}\n\nRespond ONLY with valid JSON: {"reply":"...","recommendedProductIds":[...],"suggestedPrompts":["..."],"action":"none|open_cart|open_tracker|open_gift_checkout"}`,
      system_instruction: systemInstruction,
      ...(structured
        ? {
            generation_config: {
              thinking_level: "minimal",
            },
            response_format: {
              type: "text" as const,
              mime_type: "application/json" as const,
              schema: {
                type: "object",
                properties: {
                  reply: {
                    type: "string",
                    description: "Warm, concise 2-4 sentence response for the shopper.",
                  },
                  recommendedProductIds: {
                    type: "array",
                    items: { type: "integer" },
                    description: "Up to 3 exact product IDs from the retrieved context.",
                  },
                  suggestedPrompts: {
                    type: "array",
                    items: { type: "string" },
                    description: "2-3 concise follow-up prompt suggestions.",
                  },
                  action: {
                    type: "string",
                    enum: ["none", "open_cart", "open_tracker", "open_gift_checkout"],
                    description: "Optional storefront action shortcut.",
                  },
                },
                required: ["reply", "recommendedProductIds", "suggestedPrompts", "action"],
              },
            },
          }
        : {}),
      store: false,
    });
    return (interaction.output_text ?? "{}")
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/```$/i, "")
      .trim();
  };

  try {
    let rawText = "{}";
    let usedModel = "gemini-helium";
    try {
      rawText = await runGemini("gemini-helium", true);
    } catch (innerErr) {
      const innerErrObj = innerErr as Record<string, unknown>;
      const innerStatus = typeof innerErrObj?.status === "number" ? innerErrObj.status : 0;
      const innerMsg = innerErr instanceof Error ? innerErr.message : String(innerErr);
      const innerBody = await extractGeminiErrorBody(innerErrObj);
      const innerCombined = `${innerMsg} ${innerBody}`;
      const isAuthFailure =
        innerStatus === 401 ||
        innerStatus === 403 ||
        innerCombined.includes("API_KEY_INVALID") ||
        innerCombined.includes("API key not valid") ||
        innerCombined.includes("PERMISSION_DENIED") ||
        innerCombined.includes("UNAUTHENTICATED");

      if (isAuthFailure) {
        throw innerErr;
      }

      if (innerStatus === 404 || innerMsg.includes("404")) {
        usedModel = "gemini-3.5-flash-lite";
        rawText = await runGemini("gemini-3.5-flash-lite", false);
      } else if (innerStatus === 400 || innerMsg.includes("400")) {
        rawText = await runGemini("gemini-helium", false);
      } else {
        throw innerErr;
      }
    }

    let parsed: ConciergeStructuredReply = {};
    try {
      parsed = JSON.parse(rawText) as ConciergeStructuredReply;
    } catch {
      parsed = { reply: rawText };
    }

    const reply =
      typeof parsed.reply === "string" && parsed.reply.trim()
        ? parsed.reply.trim().slice(0, 1200)
        : "I'd love to help curate something thoughtful from our collection. What occasion or mood are you shopping for?";

    const rawIds = Array.isArray(parsed.recommendedProductIds) ? parsed.recommendedProductIds : [];
    const seenIds = new Set<number>();
    const recommendedProducts = [];
    for (const candidate of rawIds) {
      const id = typeof candidate === "number" ? candidate : Number(candidate);
      if (!Number.isInteger(id) || seenIds.has(id)) continue;
      const product = getProductById(tenantId, id);
      if (!product) continue;
      seenIds.add(id);
      recommendedProducts.push({
        id: product.id,
        name: product.name,
        price: product.price,
        imageUrl: product.imageUrl,
        tag: product.tag,
        categoryId: product.categoryId,
      });
      if (recommendedProducts.length >= 3) break;
    }

    const suggestedPrompts = (Array.isArray(parsed.suggestedPrompts) ? parsed.suggestedPrompts : [])
      .filter((s): s is string => typeof s === "string" && s.trim().length > 0)
      .map((s) => s.trim().slice(0, 48))
      .slice(0, 3);

    const action: ConciergeAction =
      parsed.action === "open_cart" ||
      parsed.action === "open_tracker" ||
      parsed.action === "open_gift_checkout"
        ? parsed.action
        : inferredAction;

    res.json({
      reply,
      recommendedProducts: recommendedProducts.length > 0 ? recommendedProducts : ragRecommendedProducts,
      suggestedPrompts:
        suggestedPrompts.length > 0
          ? suggestedPrompts
          : buildSuggestedPrompts(sanitizedMessage, action),
      action,
      sources,
      mode: "gemini-rag",
      model: usedModel,
    });
  } catch (err) {
    const errObj = err as Record<string, unknown>;
    const status =
      typeof errObj?.status === "number"
        ? errObj.status
        : typeof errObj?.statusCode === "number"
          ? errObj.statusCode
          : 502;
    const msg = err instanceof Error ? err.message : String(err);

    const upstreamBody = await extractGeminiErrorBody(errObj);

    const redact = (value: string) =>
      value
        .replace(/AIza[0-9A-Za-z_-]{10,}/g, "[REDACTED_KEY]")
        .replace(/key=[^&\s"']+/gi, "key=[REDACTED]")
        .slice(0, 600);

    const safeBody = redact(upstreamBody);
    const safeMsg = redact(msg);
    const combined = `${safeMsg} ${safeBody}`;

    const { apiStatus, apiReason, apiMessage } = parseGeminiErrorDetails(safeBody);
    const cleanSummary = redact(apiMessage || safeMsg.replace(/\{.*"httpMeta".*\}$/, "").trim() || `HTTP ${status}`);

    const isInvalidKeyOrAuth =
      status === 401 ||
      status === 403 ||
      apiReason === "API_KEY_INVALID" ||
      apiStatus === "PERMISSION_DENIED" ||
      apiStatus === "UNAUTHENTICATED" ||
      combined.includes("API_KEY_INVALID") ||
      combined.includes("API key not valid") ||
      combined.includes("PERMISSION_DENIED");

    if (isInvalidKeyOrAuth) {
      console.warn(
        "Concierge AI unavailable (auth/key):",
        status,
        apiStatus || "AUTH_REQUIRED",
        apiReason || "CHECK_GEMINI_API_KEY"
      );
      res.status(503).type("application/problem+json").json({
        type: "https://tools.ietf.org/html/rfc9110#section-15.6.4",
        title: "Concierge unavailable",
        status: 503,
        detail:
          "Live AI generation requires an active GEMINI_API_KEY in Settings > Secrets. Showing matching items and store details below.",
        ragFallback: ragFallbackPayload,
      });
      return;
    }

    if (status === 429 || apiStatus === "RESOURCE_EXHAUSTED" || combined.includes("RESOURCE_EXHAUSTED")) {
      console.warn("Concierge AI rate limited:", status, apiStatus || "RESOURCE_EXHAUSTED");
      res.status(429).type("application/problem+json").json({
        type: "https://tools.ietf.org/html/rfc9110#section-15.5.29",
        title: "Concierge busy",
        status: 429,
        detail:
          "Live AI rate limit reached. Showing matching items and store details below while quota resets.",
        ragFallback: ragFallbackPayload,
      });
      return;
    }

    console.error("Concierge AI unexpected error:", status, apiStatus, apiReason, cleanSummary);

    res.status(502).type("application/problem+json").json({
      type: "https://tools.ietf.org/html/rfc9110#section-15.6.3",
      title: "Concierge response failed",
      status: 502,
      detail:
        "Live AI could not respond right now. Showing matching items and store details below.",
      ragFallback: ragFallbackPayload,
    });
  }
});

async function handleOAuthCallback(req: Request, res: Response): Promise<void> {
  const cookies = parseCookies(req);
  const nonceCookie = cookies[OAUTH_STATE_COOKIE_NAME];
  clearOAuthStateCookie(req, res);

  const errorParam = typeof req.query.error === "string" ? req.query.error.trim() : "";
  const errorDesc =
    typeof req.query.error_description === "string" ? req.query.error_description.trim() : "";
  const stateParam = typeof req.query.state === "string" ? req.query.state.trim() : "";
  const codeParam = typeof req.query.code === "string" ? req.query.code.trim() : "";

  if (errorParam) {
    res.status(400).type("html").send(
      renderOAuthCallbackHtml({
        ok: false,
        message: errorDesc || `Sign-in was canceled (${errorParam}).`,
      })
    );
    return;
  }

  if (!stateParam || !codeParam) {
    res.status(400).type("html").send(
      renderOAuthCallbackHtml({
        ok: false,
        message: "Missing OAuth authorization code or state parameter. Please try signing in again.",
      })
    );
    return;
  }

  const pending = consumeOAuthTransaction(stateParam, nonceCookie);
  if (!pending) {
    res.status(400).type("html").send(
      renderOAuthCallbackHtml({
        ok: false,
        message: "Your sign-in session expired or failed security verification. Please try again.",
      })
    );
    return;
  }

  const creds = getOAuthProviderCredentials(pending.provider);
  if (listMissingOAuthEnvKeys(creds).length > 0) {
    res.status(500).type("html").send(
      renderOAuthCallbackHtml({
        ok: false,
        provider: pending.provider,
        message: `${creds.name} credentials are missing on the server.`,
      })
    );
    return;
  }

  try {
    const profile = await exchangeOAuthCodeForProfile(creds, codeParam, pending);
    const user = findOrCreateOAuthUser(pending.provider, profile);
    issueSession(user, pending.tenantId, req, res);
    res.status(200).type("html").send(
      renderOAuthCallbackHtml({
        ok: true,
        provider: pending.provider,
        message: `Signed in as ${user.fullName}. Returning to ZipGrip…`,
      })
    );
  } catch (err) {
    const message =
      err instanceof Error && err.message
        ? err.message
        : `Unable to complete ${creds.name} sign-in. Please try again.`;
    res.status(400).type("html").send(
      renderOAuthCallbackHtml({
        ok: false,
        provider: pending.provider,
        message,
      })
    );
  }
}

app.get("/auth/callback", authLimiter, handleOAuthCallback);
app.get("/auth/callback/", authLimiter, handleOAuthCallback);

// ---------------------------------------------------------------------------
// NineCube HQ Owner-Only SSO Handoff (GET /auth/ninecube-sso?token=<jwt>)
// ---------------------------------------------------------------------------

const NINECUBE_SSO_REPLAY_TTL_MS = 2 * 60 * 1000;
const ninecubeSsoUsedJtis = new Map<string, number>();

function verifyNinecubeSsoToken(
  token: string,
  secret: string
): { email: string; name: string; tenantId?: string; jti: string } | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) return null;

  const expectedSig = crypto
    .createHmac("sha256", secret)
    .update(`${headerB64}.${payloadB64}`)
    .digest();
  const actualSig = Buffer.from(sigB64, "base64url");
  if (actualSig.length !== expectedSig.length || !crypto.timingSafeEqual(actualSig, expectedSig)) {
    return null;
  }

  try {
    const header = JSON.parse(Buffer.from(headerB64, "base64url").toString("utf-8")) as {
      alg?: unknown;
    };
    if (header.alg !== "HS256") return null;

    const payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf-8")) as {
      iss?: unknown;
      email?: unknown;
      name?: unknown;
      role?: unknown;
      tenantId?: unknown;
      jti?: unknown;
      exp?: unknown;
    };

    if (payload.iss !== "ninecube-hq") return null;
    if (typeof payload.email !== "string" || !EMAIL_PATTERN.test(payload.email.trim().toLowerCase())) {
      return null;
    }
    if (typeof payload.jti !== "string" || payload.jti.length < 8 || payload.jti.length > 128) {
      return null;
    }
    if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp)) return null;
    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.exp < nowSec) return null;

    const nowMs = Date.now();
    for (const [seenJti, expiresAtMs] of ninecubeSsoUsedJtis.entries()) {
      if (expiresAtMs <= nowMs) {
        ninecubeSsoUsedJtis.delete(seenJti);
      }
    }
    if (ninecubeSsoUsedJtis.has(payload.jti)) {
      return null;
    }
    ninecubeSsoUsedJtis.set(payload.jti, nowMs + NINECUBE_SSO_REPLAY_TTL_MS);

    const cleanName =
      typeof payload.name === "string" && payload.name.trim().length > 0
        ? payload.name.trim().slice(0, 120)
        : "NineCube Owner";

    return {
      email: payload.email.trim().toLowerCase(),
      name: cleanName,
      tenantId: typeof payload.tenantId === "string" ? payload.tenantId : undefined,
      jti: payload.jti,
    };
  } catch {
    return null;
  }
}

app.get("/auth/ninecube-sso", sensitiveAuthLimiter, (req: TenantScopedRequest, res: Response) => {
  const signingSecret = (process.env.NINECUBE_SIGNING_SECRET ?? "").trim();
  if (!signingSecret) {
    sendProblem(
      res,
      503,
      "SSO not configured",
      "NINECUBE_SIGNING_SECRET is not configured on this server.",
      "https://tools.ietf.org/html/rfc9110#section-15.6.4"
    );
    return;
  }

  const rawToken = typeof req.query.token === "string" ? req.query.token.trim() : "";
  if (!rawToken) {
    sendProblem(
      res,
      401,
      "Invalid SSO token",
      "Missing SSO token.",
      "https://tools.ietf.org/html/rfc9110#section-15.5.2"
    );
    return;
  }

  const verified = verifyNinecubeSsoToken(rawToken, signingSecret);
  if (!verified) {
    sendProblem(
      res,
      401,
      "Invalid or expired SSO token",
      "The NineCube SSO token is invalid, expired, or has already been used.",
      "https://tools.ietf.org/html/rfc9110#section-15.5.2"
    );
    return;
  }

  let user = usersByEmail.get(verified.email);
  if (user) {
    if (user.status === "suspended") {
      sendProblem(
        res,
        403,
        "Account suspended",
        "This account has been suspended. Please contact a store administrator.",
        "https://tools.ietf.org/html/rfc9110#section-15.5.4"
      );
      return;
    }
    user.role = "owner";
    user.status = "active";
  } else {
    user = {
      id: `usr_${crypto.randomUUID()}`,
      fullName: verified.name,
      email: verified.email,
      role: "owner",
      status: "active",
      capabilityOverrides: [],
      passwordHash: hashPassword(crypto.randomBytes(32).toString("base64url")),
      createdAtUtc: new Date().toISOString(),
    };
    usersById.set(user.id, user);
    usersByEmail.set(verified.email, user);
  }

  issueSession(user, req.tenantId ?? "zipgrip-dhaka", req, res);
  schedulePersistState();
  res.redirect(302, "/admin");
});

// Unknown API routes return structured 404 JSON rather than SPA index.html
app.use("/api", (_req, res) => {
  sendProblem(res, 404, "Endpoint not found", "The requested API endpoint does not exist.");
});

// ---------------------------------------------------------------------------
// Frontend Serving (Vite middleware in dev, dist/ static files in production)
// ---------------------------------------------------------------------------

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number.parseInt(process.env.PORT ?? "3000", 10) || 3000;
// Bind loopback by default; set HOST=0.0.0.0 explicitly to expose the server on a network/container.
const HOST = process.env.HOST?.trim() || "127.0.0.1";

const PRODUCTION_CSP = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'self'",
  "form-action 'self'",
  // Scripts are restricted to same-origin bundles plus the single hashed theme bootstrap in index.html.
  // style-src keeps 'unsafe-inline': Radix/scroll-lock primitives and React set inline style attributes
  // at runtime (dialogs, positioning), and removing it produces CSP violations in real browsers.
  "script-src 'self' 'sha256-szGV39borMX0eBqpVquqS+bKP0BzKldz0piOGwo0Zik='",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' blob:",
  "connect-src 'self'",
].join("; ");

function registerErrorHandler(): void {
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const e = err as { type?: string; status?: number; statusCode?: number } | undefined;
    const status =
      typeof e?.status === "number"
        ? e.status
        : typeof e?.statusCode === "number"
          ? e.statusCode
          : 500;
    if (e?.type === "entity.parse.failed") {
      sendProblem(res, 400, "Malformed JSON", "The request body must be valid JSON.");
      return;
    }
    if (e?.type === "entity.too.large") {
      sendProblem(res, 413, "Payload too large", "Request bodies must be 256 KB or smaller.");
      return;
    }
    if (status >= 400 && status < 500) {
      sendProblem(res, status, "Bad request", "The request could not be processed.");
      return;
    }
    console.error("Unhandled request error:", err instanceof Error ? err.stack ?? err.message : err);
    sendProblem(res, 500, "Internal server error", "An unexpected error occurred. Please try again.");
  });
}

async function start(): Promise<void> {
  const isProd = IS_PRODUCTION;
  const distDir = path.resolve(__dirname, "dist");
  const indexHtmlPath = path.resolve(distDir, "index.html");

  await initializeDatabaseAndSeeds();

  const server = http.createServer(app);
  // Load-balancer keep-alive tuning (exceeds typical 60s ALB/Nginx idle timeouts to prevent 502 races).
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  const uploadsDir = path.resolve(process.cwd(), "public", "uploads");
  fs.mkdirSync(path.join(uploadsDir, "products"), { recursive: true });
  app.use("/uploads", express.static(uploadsDir, { maxAge: "7d" }));

  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        // Share the Express HTTP server for Vite WebSockets so default port 24678 never collides.
        ws: { server },
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(indexHtmlPath)) {
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          const rel = path.relative(distDir, filePath).replace(/\\/g, "/");
          if (rel.startsWith("assets/")) {
            // Vite emits content-hashed filenames for everything under assets/.
            res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
          } else if (rel.startsWith("fonts/")) {
            res.setHeader("Cache-Control", "public, max-age=604800");
          } else {
            res.setHeader("Cache-Control", "public, max-age=0, must-revalidate");
          }
        },
      })
    );
    // SPA history fallback for client-side routes; missing static files return a real 404.
    app.get("/{*splat}", (req, res) => {
      if (
        req.path.startsWith("/api") ||
        req.path.startsWith("/assets/") ||
        req.path.startsWith("/fonts/") ||
        /\.[A-Za-z0-9]{1,8}$/.test(req.path)
      ) {
        res.status(404).type("text/plain").send("Not found");
        return;
      }
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Content-Security-Policy", PRODUCTION_CSP);
      res.sendFile(indexHtmlPath);
    });
  } else {
    console.error(
      `[fatal] Production mode requires a built SPA at ${distDir}. Run "npm run build" first.`
    );
    process.exitCode = 1;
    return;
  }

  // Registered last so JSON parsing errors, API errors and static/Vite errors all become ProblemDetails.
  registerErrorHandler();

  server.listen(PORT, HOST, () => {
    const mode = isProd ? "production" : "development";
    console.log(`ZipGrip storefront + API (${mode}) listening on http://${HOST}:${PORT}`);
    if (DATA_FILE) console.log(`State persistence enabled: ${path.resolve(DATA_FILE)}`);
  });

  // Safety-net periodic flush in case a debounced write is missed (process kept alive by traffic).
  if (DATA_FILE || pgStore) {
    const flushInterval = setInterval(() => {
      if (persistDirty) persistStateNow();
    }, 30_000);
    flushInterval.unref?.();
  }

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    serverShuttingDown = true;
    serverReady = false;
    console.log(`Received ${signal}; flushing database and shutting down.`);
    const forceExit = setTimeout(() => process.exit(0), 5000);
    forceExit.unref();
    void (async () => {
      try {
        if (persistTimer) {
          clearTimeout(persistTimer);
          persistTimer = null;
        }
        if (DATA_FILE) persistStateNow();
        if (pgStore) {
          await flushPostgresNow();
          await pgStore.close();
        }
      } catch (err) {
        console.error("Shutdown persistence flush error:", err instanceof Error ? err.message : err);
      } finally {
        server.close(() => process.exit(0));
      }
    })();
  };
  process.once("SIGINT", () => shutdown("SIGINT"));
  process.once("SIGTERM", () => shutdown("SIGTERM"));
}

void start();
