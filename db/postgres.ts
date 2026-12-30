import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Pool, type PoolClient, type QueryResultRow } from "pg";
import { PGlite } from "@electric-sql/pglite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA_PATH = path.resolve(__dirname, "schema.sql");

// ---------------------------------------------------------------------------
// Domain Snapshot Types (shared between server.ts and PostgreSQL repository)
// ---------------------------------------------------------------------------

export interface PgTenantSeed {
  id: string;
  name: string;
  regionLabel: string;
  currencyCode: string;
  currencySymbol: string;
  announcement: string;
  deliveryFees: { insideMetro: number; outsideMetro: number };
  features: {
    bundles_enabled: boolean;
    express_delivery_enabled: boolean;
    companion_chat_enabled: boolean;
    multi_hub_enabled: boolean;
  };
  hub: {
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
    zones: Array<{
      id: string;
      name: string;
      areas: string[];
      deliveryFee: number;
      etaMinMinutes: number;
      etaMaxMinutes: number;
      sameDayCutoff: string;
      active: boolean;
      special: boolean;
    }>;
  };
}

export interface PgProductRecord {
  id: number;
  tenantId: string;
  slug: string;
  name: string;
  categoryId: string;
  subcategory: string;
  price: number;
  tag: string;
  imageUrl: string;
  description: string;
  inStock: boolean;
  onHandQty: number;
  reservedQty: number;
  lowStockThreshold: number;
}

export interface PgAuditLogRecord {
  id: string;
  tenantId: string;
  actorId: string;
  actorName: string;
  actorRole: string;
  targetType: "user" | "product" | "order" | "zone" | "system";
  targetId: string;
  targetLabel: string;
  action: string;
  reason: string;
  metadata: Record<string, unknown>;
  createdAtUtc: string;
}

export interface PgBundleRecord {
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

export type PgUserRole =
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

export interface PgStateSnapshot {
  tenants: PgTenantSeed[];
  products: PgProductRecord[];
  bundles: PgBundleRecord[];
  users: Array<{
    id: string;
    fullName: string;
    email: string;
    role: PgUserRole;
    status?: "active" | "invited" | "suspended";
    capabilityOverrides?: string[];
    passwordHash: string;
    createdAtUtc: string;
  }>;
  oauthIdentities: Array<[string, string]>;
  refreshTokens: Array<{
    userId: string;
    tokenHash: string;
    createdAtMs: number;
    expiresAtMs: number;
    revokedAtMs: number | null;
  }>;
  passwordResetTokens: Array<[string, { userId: string; expiresAtMs: number }]>;
  carts: Array<[string, Array<{ productId: number; quantity: number }>]>;
  userCarts: Array<[string, Array<{ productId: number; quantity: number }>]>;
  orders: Array<{
    orderNumber: string;
    tenantId: string;
    userId: string | null;
    status: string;
    stageIndex: number;
    deliveryArea: string;
    deliveryZone: "inside_metro" | "outside_metro";
    deliveryZoneId?: string | null;
    deliveryZoneName?: string | null;
    hubName?: string | null;
    estimatedWindow: string;
    courierName: string;
    items: Array<{
      productId: number;
      name: string;
      quantity: number;
      imageUrl: string;
      unitPrice: number;
    }>;
    subtotal: number;
    deliveryFee: number;
    giftWrapFee: number;
    discountAmount?: number;
    promoCode?: string | null;
    promoLabel?: string | null;
    total: number;
    giftWrap: {
      style: "signature_ribbon" | "velvet_keepsake";
      label: string;
      fee: number;
      recipientName: string;
      senderName: string;
      message: string;
      hidePrices: boolean;
    } | null;
    createdAtUtc: string;
  }>;
  reviews: Array<
    [
      string,
      Array<{
        id: string;
        tenantId: string;
        productId: number;
        authorName: string;
        rating: number;
        title: string;
        comment: string;
        verifiedPurchase: boolean;
        createdAtUtc: string;
      }>,
    ]
  >;
  loyalty: Array<[string, { purchasePoints: number; welcomePoints: number; reviewPoints: number }]>;
  reviewRewardKeys: string[];
  priceAlerts: Array<
    [
      string,
      {
        id: string;
        userId: string;
        tenantId: string;
        productId: number;
        targetPrice: number;
        channel: "email" | "sms" | "concierge";
        createdAtUtc: string;
        updatedAtUtc: string;
      },
    ]
  >;
  restockAlerts: Array<
    [
      string,
      {
        id: string;
        tenantId: string;
        productId: number;
        userId: string | null;
        channel: "email" | "sms";
        contact: string;
        maskedContact: string;
        quantity: number;
        createdAtUtc: string;
      },
    ]
  >;
  circleSubscribers: Array<[string, { email: string; tenantId: string; subscribedAtUtc: string }]>;
  idempotency: Array<
    [
      string,
      {
        fingerprint: string;
        state: "pending" | "complete";
        statusCode?: number;
        body?: string;
        contentType?: string;
        location?: string;
        createdAtMs: number;
      },
    ]
  >;
  auditLogs?: PgAuditLogRecord[];
}

export interface HydratedPgState {
  hasPersistedData: boolean;
  users: PgStateSnapshot["users"];
  oauthIdentities: PgStateSnapshot["oauthIdentities"];
  refreshTokens: PgStateSnapshot["refreshTokens"];
  passwordResetTokens: PgStateSnapshot["passwordResetTokens"];
  carts: PgStateSnapshot["carts"];
  userCarts: PgStateSnapshot["userCarts"];
  orders: PgStateSnapshot["orders"];
  reviews: PgStateSnapshot["reviews"];
  loyalty: PgStateSnapshot["loyalty"];
  reviewRewardKeys: string[];
  priceAlerts: PgStateSnapshot["priceAlerts"];
  restockAlerts: PgStateSnapshot["restockAlerts"];
  circleSubscribers: PgStateSnapshot["circleSubscribers"];
  idempotency: PgStateSnapshot["idempotency"];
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
  hubOverrides: Array<{
    tenantId: string;
    zoneId: string;
    active: boolean;
    deliveryFee: number;
  }>;
  auditLogs: PgAuditLogRecord[];
}

export type PostgresDriverMode = "pg-pool" | "pglite-disk" | "pglite-memory" | "disabled";

export interface DatabaseHealthStatus {
  enabled: boolean;
  engine: "postgresql" | "memory";
  mode: PostgresDriverMode;
  status: "ok" | "error";
  latencyMs: number;
  pool?: {
    totalCount: number;
    idleCount: number;
    waitingCount: number;
  };
  error?: string;
}

export interface DatabaseDiagnostics {
  engine: "postgresql" | "memory";
  mode: PostgresDriverMode;
  version: string;
  tableCount: number;
  indexCount: number;
  migrations: Array<{ version: string; description: string; appliedAt: string }>;
  rowCounts: Record<string, number>;
  pool?: {
    totalCount: number;
    idleCount: number;
    waitingCount: number;
  };
}

// ---------------------------------------------------------------------------
// Internal SQL Executor Abstraction (unifies pg.Pool and embedded PGlite)
// ---------------------------------------------------------------------------

interface SqlTx {
  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[]
  ): Promise<{ rows: T[] }>;
}

export class PostgresStore {
  public readonly mode: PostgresDriverMode;
  public readonly locationLabel: string;
  private pool: Pool | null = null;
  private pglite: PGlite | null = null;
  private pgliteLock: Promise<void> = Promise.resolve();
  private closed = false;

  private constructor(mode: PostgresDriverMode, locationLabel: string, pool: Pool | null, pglite: PGlite | null) {
    this.mode = mode;
    this.locationLabel = locationLabel;
    this.pool = pool;
    this.pglite = pglite;
  }

  public static async connect(options: {
    rootDir: string;
    databaseUrl?: string;
    pgDataDir?: string;
    databaseDriver?: string;
    dataFile?: string;
  }): Promise<PostgresStore | null> {
    const databaseUrl = options.databaseUrl?.trim() ?? "";
    const pgDataDir = options.pgDataDir?.trim() ?? "";
    const driverOverride = options.databaseDriver?.trim().toLowerCase() ?? "";
    const dataFile = options.dataFile?.trim() ?? "";

    if (driverOverride === "memory") {
      return null;
    }

    // Mode 1: External PostgreSQL server via DATABASE_URL (production / Docker / managed Postgres)
    if (databaseUrl) {
      const poolMax = Math.max(2, Math.min(100, Number.parseInt(process.env.PG_POOL_MAX ?? "20", 10) || 20));
      const useSsl =
        process.env.DATABASE_SSL === "true" ||
        /[?&]sslmode=(require|verify-ca|verify-full)/i.test(databaseUrl);

      const pool = new Pool({
        connectionString: databaseUrl,
        max: poolMax,
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 5_000,
        statement_timeout: 15_000,
        ...(useSsl ? { ssl: { rejectUnauthorized: process.env.DATABASE_SSL_REJECT_UNAUTHORIZED !== "false" } } : {}),
      });

      const store = new PostgresStore("pg-pool", sanitizeConnectionLabel(databaseUrl), pool, null);
      try {
        await store.migrate();
        return store;
      } catch (err) {
        await pool.end().catch(() => undefined);
        const isProd = process.env.NODE_ENV === "production" || process.argv.includes("--prod");
        if (isProd || process.env.REQUIRE_EXTERNAL_DB === "true") {
          throw err;
        }
        console.warn(
          `Could not connect to external PostgreSQL (${sanitizeConnectionLabel(databaseUrl)}): ${
            err instanceof Error ? err.message : String(err)
          }. Start it with "docker compose up -d postgres" or unset DATABASE_URL. Falling back to permanent on-disk embedded PostgreSQL.`
        );
      }
    }

    // Preserve explicit legacy DATA_FILE JSON mode if PGDATA_DIR was not requested.
    if (dataFile && !pgDataDir) {
      return null;
    }

    // Mode 2: Permanent Embedded PostgreSQL 17 via PGlite (on-disk by default at ./data/pgdata)
    if (pgDataDir.toLowerCase() === "memory") {
      const pglite = new PGlite();
      await pglite.waitReady;
      const store = new PostgresStore("pglite-memory", "embedded-postgresql (memory)", null, pglite);
      await store.migrate();
      return store;
    }

    const resolvedDir = pgDataDir
      ? path.resolve(pgDataDir)
      : path.resolve(options.rootDir, "data", "pgdata");
    fs.mkdirSync(resolvedDir, { recursive: true });
    const pglite = new PGlite(resolvedDir);
    await pglite.waitReady;
    const store = new PostgresStore("pglite-disk", resolvedDir, null, pglite);
    await store.migrate();
    return store;
  }

  private async runWithPgliteLock<T>(fn: () => Promise<T>): Promise<T> {
    let release!: () => void;
    const prev = this.pgliteLock;
    this.pgliteLock = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  }

  private async migrate(): Promise<void> {
    const schemaSql = fs.readFileSync(SCHEMA_PATH, "utf-8");
    const roleConstraintUpgradeSql = `
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.table_constraints
          WHERE table_name = 'users' AND constraint_name = 'users_role_check'
        ) THEN
          ALTER TABLE users DROP CONSTRAINT users_role_check;
        END IF;
        UPDATE users SET role = 'customer_service' WHERE role = 'support';
        UPDATE users SET role = 'order_management' WHERE role = 'manager';
        UPDATE users SET role = 'operations_inventory' WHERE role = 'admin';
        ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (
          role IN ('customer', 'commercial_sourcing', 'bd_marketing', 'marketing', 'customer_service', 'order_management', 'operations_inventory', 'logistics', 'logistics_finance', 'finance', 'owner')
        );
      END $$;
    `;
    if (this.pool) {
      const client = await this.pool.connect();
      try {
        await client.query(schemaSql);
        await client.query(roleConstraintUpgradeSql);
      } finally {
        client.release();
      }
      return;
    }
    if (this.pglite) {
      await this.runWithPgliteLock(async () => {
        await this.pglite!.exec(schemaSql);
        await this.pglite!.exec(roleConstraintUpgradeSql);
      });
    }
  }

  public async query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[]
  ): Promise<{ rows: T[] }> {
    if (this.closed) {
      throw new Error("PostgreSQL store is closed.");
    }
    if (this.pool) {
      const res = await this.pool.query<T>(text, params);
      return { rows: res.rows };
    }
    if (this.pglite) {
      return this.runWithPgliteLock(async () => {
        const res = await this.pglite!.query<T>(text, params);
        return { rows: res.rows };
      });
    }
    throw new Error("No PostgreSQL driver configured.");
  }

  public async transaction<T>(fn: (tx: SqlTx) => Promise<T>): Promise<T> {
    if (this.closed) {
      throw new Error("PostgreSQL store is closed.");
    }
    if (this.pool) {
      const client: PoolClient = await this.pool.connect();
      try {
        await client.query("BEGIN");
        const result = await fn({
          query: async <R extends QueryResultRow = QueryResultRow>(text: string, params?: unknown[]) => {
            const res = await client.query<R>(text, params);
            return { rows: res.rows };
          },
        });
        await client.query("COMMIT");
        return result;
      } catch (err) {
        try {
          await client.query("ROLLBACK");
        } catch {
          // ignore rollback errors
        }
        throw err;
      } finally {
        client.release();
      }
    }

    if (this.pglite) {
      return this.runWithPgliteLock(async () => {
        const db = this.pglite!;
        await db.exec("BEGIN");
        try {
          const result = await fn({
            query: async <R extends QueryResultRow = QueryResultRow>(text: string, params?: unknown[]) => {
              const res = await db.query<R>(text, params);
              return { rows: res.rows };
            },
          });
          await db.exec("COMMIT");
          return result;
        } catch (err) {
          try {
            await db.exec("ROLLBACK");
          } catch {
            // ignore rollback errors
          }
          throw err;
        }
      });
    }

    throw new Error("No PostgreSQL driver configured.");
  }

  public async checkHealth(): Promise<DatabaseHealthStatus> {
    const started = process.hrtime.bigint();
    try {
      await this.query("SELECT 1 AS ok");
      const latencyMs = Number(process.hrtime.bigint() - started) / 1e6;
      return {
        enabled: true,
        engine: "postgresql",
        mode: this.mode,
        status: "ok",
        latencyMs: Number(latencyMs.toFixed(2)),
        ...(this.pool
          ? {
              pool: {
                totalCount: this.pool.totalCount,
                idleCount: this.pool.idleCount,
                waitingCount: this.pool.waitingCount,
              },
            }
          : {}),
      };
    } catch (err) {
      const latencyMs = Number(process.hrtime.bigint() - started) / 1e6;
      return {
        enabled: true,
        engine: "postgresql",
        mode: this.mode,
        status: "error",
        latencyMs: Number(latencyMs.toFixed(2)),
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  public async getDiagnostics(): Promise<DatabaseDiagnostics> {
    const versionRow = await this.query<{ version: string }>("SELECT version()");
    const tablesRow = await this.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt
       FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`
    );
    const indexesRow = await this.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt
       FROM pg_indexes
       WHERE schemaname = 'public'`
    );
    const migrationsRes = await this.query<{ version: string; description: string; applied_at: string | Date }>(
      `SELECT version, description, applied_at FROM schema_migrations ORDER BY version ASC`
    );

    const countsRes = await this.query<{ tbl: string; cnt: string }>(
      `SELECT 'tenants' AS tbl, COUNT(*)::text AS cnt FROM tenants
       UNION ALL SELECT 'delivery_zones', COUNT(*)::text FROM delivery_zones
       UNION ALL SELECT 'products', COUNT(*)::text FROM products
       UNION ALL SELECT 'bundles', COUNT(*)::text FROM bundles
       UNION ALL SELECT 'users', COUNT(*)::text FROM users
       UNION ALL SELECT 'orders', COUNT(*)::text FROM orders
       UNION ALL SELECT 'order_items', COUNT(*)::text FROM order_items
       UNION ALL SELECT 'reviews', COUNT(*)::text FROM reviews
       UNION ALL SELECT 'carts', COUNT(*)::text FROM carts
       UNION ALL SELECT 'idempotency_keys', COUNT(*)::text FROM idempotency_keys
       UNION ALL SELECT 'audit_logs', COUNT(*)::text FROM audit_logs`
    );

    const rowCounts: Record<string, number> = {};
    for (const row of countsRes.rows) {
      rowCounts[row.tbl] = Number.parseInt(row.cnt, 10) || 0;
    }

    return {
      engine: "postgresql",
      mode: this.mode,
      version: versionRow.rows[0]?.version ?? "PostgreSQL",
      tableCount: Number.parseInt(tablesRow.rows[0]?.cnt ?? "0", 10) || 0,
      indexCount: Number.parseInt(indexesRow.rows[0]?.cnt ?? "0", 10) || 0,
      migrations: migrationsRes.rows.map((m) => ({
        version: m.version,
        description: m.description,
        appliedAt: m.applied_at instanceof Date ? m.applied_at.toISOString() : String(m.applied_at),
      })),
      rowCounts,
      ...(this.pool
        ? {
            pool: {
              totalCount: this.pool.totalCount,
              idleCount: this.pool.idleCount,
              waitingCount: this.pool.waitingCount,
            },
          }
        : {}),
    };
  }

  /**
   * Hydrate the application state from PostgreSQL using single-pass set queries (zero N+1).
   */
  public async loadState(): Promise<HydratedPgState> {
    const [
      tenantsRes,
      zonesRes,
      productsRes,
      usersRes,
      oauthRes,
      refreshRes,
      resetRes,
      cartsRes,
      ordersRes,
      orderItemsRes,
      reviewsRes,
      loyaltyRes,
      reviewRewardsRes,
      priceAlertsRes,
      restockAlertsRes,
      subscribersRes,
      idempotencyRes,
      auditLogsRes,
    ] = await Promise.all([
      this.query<{ id: string }>("SELECT id FROM tenants"),
      this.query<{ tenant_id: string; id: string; active: boolean; delivery_fee: number }>(
        "SELECT tenant_id, id, active, delivery_fee FROM delivery_zones"
      ),
      this.query<{
        id: number;
        tenant_id: string;
        price: number;
        tag: string;
        in_stock: boolean;
        on_hand_qty: number;
        reserved_qty: number;
        low_stock_threshold: number;
      }>("SELECT id, tenant_id, price, tag, in_stock, on_hand_qty, reserved_qty, low_stock_threshold FROM products"),
      this.query<{
        id: string;
        full_name: string;
        email: string;
        role: PgUserRole;
        status: "active" | "invited" | "suspended";
        capability_overrides: string[] | null;
        password_hash: string;
        created_at: string | Date;
      }>("SELECT id, full_name, email, role, status, capability_overrides, password_hash, created_at FROM users"),
      this.query<{ identity_key: string; user_id: string }>(
        "SELECT identity_key, user_id FROM oauth_identities"
      ),
      this.query<{
        token_hash: string;
        user_id: string;
        created_at_ms: string | number;
        expires_at_ms: string | number;
        revoked_at_ms: string | number | null;
      }>("SELECT token_hash, user_id, created_at_ms, expires_at_ms, revoked_at_ms FROM refresh_tokens"),
      this.query<{ token_hash: string; user_id: string; expires_at_ms: string | number }>(
        "SELECT token_hash, user_id, expires_at_ms FROM password_reset_tokens"
      ),
      this.query<{
        cart_key: string;
        owner_type: "guest" | "user";
        items: Array<{ productId: number; quantity: number }>;
      }>("SELECT cart_key, owner_type, items FROM carts"),
      this.query<{
        order_number: string;
        tenant_id: string;
        user_id: string | null;
        status: string;
        stage_index: number;
        delivery_area: string;
        delivery_zone: "inside_metro" | "outside_metro";
        delivery_zone_id: string | null;
        delivery_zone_name: string | null;
        hub_name: string | null;
        estimated_window: string;
        courier_name: string;
        subtotal: number;
        delivery_fee: number;
        gift_wrap_fee: number;
        discount_amount: number;
        promo_code: string | null;
        promo_label: string | null;
        total: number;
        gift_wrap: PgStateSnapshot["orders"][number]["giftWrap"];
        created_at: string | Date;
      }>("SELECT * FROM orders ORDER BY created_at DESC"),
      this.query<{
        order_number: string;
        line_index: number;
        product_id: number;
        name: string;
        quantity: number;
        image_url: string;
        unit_price: number;
      }>("SELECT order_number, line_index, product_id, name, quantity, image_url, unit_price FROM order_items ORDER BY order_number, line_index ASC"),
      this.query<{
        id: string;
        tenant_id: string;
        product_id: number;
        author_name: string;
        rating: number;
        title: string;
        comment: string;
        verified_purchase: boolean;
        created_at: string | Date;
      }>("SELECT * FROM reviews ORDER BY created_at DESC"),
      this.query<{
        user_id: string;
        purchase_points: number;
        welcome_points: number;
        review_points: number;
      }>("SELECT user_id, purchase_points, welcome_points, review_points FROM loyalty_accounts"),
      this.query<{ reward_key: string }>("SELECT reward_key FROM review_rewards"),
      this.query<{
        alert_key: string;
        id: string;
        user_id: string;
        tenant_id: string;
        product_id: number;
        target_price: number;
        channel: "email" | "sms" | "concierge";
        created_at: string | Date;
        updated_at: string | Date;
      }>("SELECT * FROM price_alerts"),
      this.query<{
        alert_key: string;
        id: string;
        tenant_id: string;
        product_id: number;
        user_id: string | null;
        channel: "email" | "sms";
        contact: string;
        masked_contact: string;
        quantity: number;
        created_at: string | Date;
      }>("SELECT * FROM restock_alerts"),
      this.query<{
        subscriber_key: string;
        tenant_id: string;
        email: string;
        subscribed_at: string | Date;
      }>("SELECT subscriber_key, tenant_id, email, subscribed_at FROM circle_subscribers"),
      this.query<{
        store_key: string;
        fingerprint: string;
        status_code: number;
        body: string;
        content_type: string;
        location: string | null;
        created_at_ms: string | number;
      }>("SELECT * FROM idempotency_keys"),
      this.query<{
        id: string;
        tenant_id: string;
        actor_id: string;
        actor_name: string;
        actor_role: string;
        target_type: "user" | "product" | "order" | "zone" | "system";
        target_id: string;
        target_label: string;
        action: string;
        reason: string;
        metadata: Record<string, unknown> | null;
        created_at: string | Date;
      }>("SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 500"),
    ]);

    const itemsByOrder = new Map<string, PgStateSnapshot["orders"][number]["items"]>();
    for (const item of orderItemsRes.rows) {
      const list = itemsByOrder.get(item.order_number) ?? [];
      list.push({
        productId: item.product_id,
        name: item.name,
        quantity: item.quantity,
        imageUrl: item.image_url,
        unitPrice: item.unit_price,
      });
      itemsByOrder.set(item.order_number, list);
    }

    const reviewsByKey = new Map<string, PgStateSnapshot["reviews"][number][1]>();
    for (const row of reviewsRes.rows) {
      const key = `${row.tenant_id}:${row.product_id}`;
      const list = reviewsByKey.get(key) ?? [];
      list.push({
        id: row.id,
        tenantId: row.tenant_id,
        productId: row.product_id,
        authorName: row.author_name,
        rating: row.rating,
        title: row.title,
        comment: row.comment,
        verifiedPurchase: row.verified_purchase,
        createdAtUtc: toIso(row.created_at),
      });
      reviewsByKey.set(key, list);
    }

    const carts: PgStateSnapshot["carts"] = [];
    const userCarts: PgStateSnapshot["userCarts"] = [];
    for (const c of cartsRes.rows) {
      const parsedItems = Array.isArray(c.items) ? c.items : [];
      if (c.owner_type === "user") userCarts.push([c.cart_key, parsedItems]);
      else carts.push([c.cart_key, parsedItems]);
    }

    const hasPersistedData =
      tenantsRes.rows.length > 0 || usersRes.rows.length > 0 || ordersRes.rows.length > 0;

    return {
      hasPersistedData,
      users: usersRes.rows.map((u) => ({
        id: u.id,
        fullName: u.full_name,
        email: u.email,
        role: u.role,
        status: u.status ?? "active",
        capabilityOverrides: Array.isArray(u.capability_overrides) ? u.capability_overrides : [],
        passwordHash: u.password_hash,
        createdAtUtc: toIso(u.created_at),
      })),
      oauthIdentities: oauthRes.rows.map((r) => [r.identity_key, r.user_id]),
      refreshTokens: refreshRes.rows.map((t) => ({
        tokenHash: t.token_hash,
        userId: t.user_id,
        createdAtMs: Number(t.created_at_ms),
        expiresAtMs: Number(t.expires_at_ms),
        revokedAtMs: t.revoked_at_ms === null ? null : Number(t.revoked_at_ms),
      })),
      passwordResetTokens: resetRes.rows.map((t) => [
        t.token_hash,
        { userId: t.user_id, expiresAtMs: Number(t.expires_at_ms) },
      ]),
      carts,
      userCarts,
      orders: ordersRes.rows.map((o) => ({
        orderNumber: o.order_number,
        tenantId: o.tenant_id,
        userId: o.user_id,
        status: o.status,
        stageIndex: o.stage_index,
        deliveryArea: o.delivery_area,
        deliveryZone: o.delivery_zone,
        deliveryZoneId: o.delivery_zone_id,
        deliveryZoneName: o.delivery_zone_name,
        hubName: o.hub_name,
        estimatedWindow: o.estimated_window,
        courierName: o.courier_name,
        items: itemsByOrder.get(o.order_number) ?? [],
        subtotal: o.subtotal,
        deliveryFee: o.delivery_fee,
        giftWrapFee: o.gift_wrap_fee,
        discountAmount: o.discount_amount,
        promoCode: o.promo_code,
        promoLabel: o.promo_label,
        total: o.total,
        giftWrap: o.gift_wrap ?? null,
        createdAtUtc: toIso(o.created_at),
      })),
      reviews: [...reviewsByKey.entries()],
      loyalty: loyaltyRes.rows.map((l) => [
        l.user_id,
        {
          purchasePoints: l.purchase_points,
          welcomePoints: l.welcome_points,
          reviewPoints: l.review_points,
        },
      ]),
      reviewRewardKeys: reviewRewardsRes.rows.map((r) => r.reward_key),
      priceAlerts: priceAlertsRes.rows.map((a) => [
        a.alert_key,
        {
          id: a.id,
          userId: a.user_id,
          tenantId: a.tenant_id,
          productId: a.product_id,
          targetPrice: a.target_price,
          channel: a.channel,
          createdAtUtc: toIso(a.created_at),
          updatedAtUtc: toIso(a.updated_at),
        },
      ]),
      restockAlerts: restockAlertsRes.rows.map((a) => [
        a.alert_key,
        {
          id: a.id,
          tenantId: a.tenant_id,
          productId: a.product_id,
          userId: a.user_id,
          channel: a.channel,
          contact: a.contact,
          maskedContact: a.masked_contact,
          quantity: a.quantity,
          createdAtUtc: toIso(a.created_at),
        },
      ]),
      circleSubscribers: subscribersRes.rows.map((s) => [
        s.subscriber_key,
        {
          email: s.email,
          tenantId: s.tenant_id,
          subscribedAtUtc: toIso(s.subscribed_at),
        },
      ]),
      idempotency: idempotencyRes.rows.map((i) => [
        i.store_key,
        {
          fingerprint: i.fingerprint,
          state: "complete" as const,
          statusCode: i.status_code,
          body: i.body,
          contentType: i.content_type,
          ...(i.location ? { location: i.location } : {}),
          createdAtMs: Number(i.created_at_ms),
        },
      ]),
      productOverrides: productsRes.rows.map((p) => ({
        id: p.id,
        tenantId: p.tenant_id,
        price: p.price,
        tag: p.tag,
        inStock: p.in_stock,
        onHandQty: p.on_hand_qty,
        reservedQty: p.reserved_qty,
        lowStockThreshold: p.low_stock_threshold,
      })),
      hubOverrides: zonesRes.rows.map((z) => ({
        tenantId: z.tenant_id,
        zoneId: z.id,
        active: z.active,
        deliveryFee: z.delivery_fee,
      })),
      auditLogs: auditLogsRes.rows.map((a) => ({
        id: a.id,
        tenantId: a.tenant_id,
        actorId: a.actor_id,
        actorName: a.actor_name,
        actorRole: a.actor_role,
        targetType: a.target_type,
        targetId: a.target_id,
        targetLabel: a.target_label,
        action: a.action,
        reason: a.reason,
        metadata: a.metadata ?? {},
        createdAtUtc: toIso(a.created_at),
      })),
    };
  }

  /**
   * Persist the full operational state inside a single ACID PostgreSQL transaction
   * using batched multi-row parameterized upserts (zero N+1 queries).
   */
  public async saveState(snapshot: PgStateSnapshot): Promise<void> {
    await this.transaction(async (tx) => {
      // 1. Tenants
      await bulkUpsert(
        tx,
        snapshot.tenants,
        21,
        (t) => [
          t.id,
          t.name,
          t.regionLabel,
          t.currencyCode,
          t.currencySymbol,
          t.announcement,
          t.deliveryFees.insideMetro,
          t.deliveryFees.outsideMetro,
          t.features.bundles_enabled,
          t.features.express_delivery_enabled,
          t.features.companion_chat_enabled,
          t.features.multi_hub_enabled,
          t.hub.id,
          t.hub.name,
          t.hub.city,
          t.hub.address,
          t.hub.timezone,
          t.hub.operatingHours,
          t.hub.sameDayCutoff,
          t.hub.active,
          t.hub.revision,
        ],
        (placeholders) => `
          INSERT INTO tenants (
            id, name, region_label, currency_code, currency_symbol, announcement,
            inside_metro_fee, outside_metro_fee, bundles_enabled, express_delivery_enabled,
            companion_chat_enabled, multi_hub_enabled, hub_id, hub_name, hub_city,
            hub_address, hub_timezone, hub_operating_hours, hub_same_day_cutoff,
            hub_active, hub_revision
          ) VALUES ${placeholders}
          ON CONFLICT (id) DO UPDATE SET
            name = EXCLUDED.name,
            region_label = EXCLUDED.region_label,
            announcement = EXCLUDED.announcement,
            inside_metro_fee = EXCLUDED.inside_metro_fee,
            outside_metro_fee = EXCLUDED.outside_metro_fee,
            bundles_enabled = EXCLUDED.bundles_enabled,
            express_delivery_enabled = EXCLUDED.express_delivery_enabled,
            companion_chat_enabled = EXCLUDED.companion_chat_enabled,
            multi_hub_enabled = EXCLUDED.multi_hub_enabled,
            hub_revision = EXCLUDED.hub_revision,
            updated_at = NOW()
        `
      );

      // 2. Delivery zones (Dhaka special zones + future cities)
      const allZones = snapshot.tenants.flatMap((t) =>
        t.hub.zones.map((z) => ({ tenantId: t.id, zone: z }))
      );
      await bulkUpsert(
        tx,
        allZones,
        10,
        ({ tenantId, zone }) => [
          tenantId,
          zone.id,
          zone.name,
          zone.areas,
          zone.deliveryFee,
          zone.etaMinMinutes,
          zone.etaMaxMinutes,
          zone.sameDayCutoff,
          zone.active,
          zone.special,
        ],
        (placeholders) => `
          INSERT INTO delivery_zones (
            tenant_id, id, name, areas, delivery_fee,
            eta_min_minutes, eta_max_minutes, same_day_cutoff, active, special
          ) VALUES ${placeholders}
          ON CONFLICT (tenant_id, id) DO UPDATE SET
            name = EXCLUDED.name,
            areas = EXCLUDED.areas,
            delivery_fee = EXCLUDED.delivery_fee,
            eta_min_minutes = EXCLUDED.eta_min_minutes,
            eta_max_minutes = EXCLUDED.eta_max_minutes,
            same_day_cutoff = EXCLUDED.same_day_cutoff,
            active = EXCLUDED.active,
            special = EXCLUDED.special,
            updated_at = NOW()
        `
      );

      // 3. Products (with live inventory quantities)
      await bulkUpsert(
        tx,
        snapshot.products,
        14,
        (p) => [
          p.tenantId,
          p.id,
          p.slug,
          p.name,
          p.categoryId,
          p.subcategory,
          p.price,
          p.tag,
          p.imageUrl,
          p.description,
          p.inStock,
          p.onHandQty,
          p.reservedQty,
          p.lowStockThreshold,
        ],
        (placeholders) => `
          INSERT INTO products (
            tenant_id, id, slug, name, category_id, subcategory,
            price, tag, image_url, description, in_stock,
            on_hand_qty, reserved_qty, low_stock_threshold
          ) VALUES ${placeholders}
          ON CONFLICT (tenant_id, id) DO UPDATE SET
            price = EXCLUDED.price,
            tag = EXCLUDED.tag,
            in_stock = EXCLUDED.in_stock,
            on_hand_qty = EXCLUDED.on_hand_qty,
            reserved_qty = EXCLUDED.reserved_qty,
            low_stock_threshold = EXCLUDED.low_stock_threshold,
            updated_at = NOW()
        `
      );

      // 4. Bundles
      await bulkUpsert(
        tx,
        snapshot.bundles,
        10,
        (b) => [
          b.tenantId,
          b.id,
          b.name,
          b.subtitle,
          b.description,
          b.imageUrl,
          b.productIds,
          b.bundlePrice,
          b.compareAtPrice,
          b.badge,
        ],
        (placeholders) => `
          INSERT INTO bundles (
            tenant_id, id, name, subtitle, description, image_url,
            product_ids, bundle_price, compare_at_price, badge
          ) VALUES ${placeholders}
          ON CONFLICT (tenant_id, id) DO UPDATE SET
            bundle_price = EXCLUDED.bundle_price,
            compare_at_price = EXCLUDED.compare_at_price
        `
      );

      // 5. Users (upsert + prune deleted accounts)
      await bulkUpsert(
        tx,
        snapshot.users,
        8,
        (u) => [
          u.id,
          u.fullName,
          u.email,
          u.role,
          u.status ?? "active",
          u.capabilityOverrides ?? [],
          u.passwordHash,
          u.createdAtUtc,
        ],
        (placeholders) => `
          INSERT INTO users (
            id, full_name, email, role, status, capability_overrides, password_hash, created_at
          )
          VALUES ${placeholders}
          ON CONFLICT (id) DO UPDATE SET
            full_name = EXCLUDED.full_name,
            email = EXCLUDED.email,
            role = EXCLUDED.role,
            status = EXCLUDED.status,
            capability_overrides = EXCLUDED.capability_overrides,
            password_hash = EXCLUDED.password_hash
        `
      );
      await pruneRemovedKeys(
        tx,
        "users",
        "id",
        snapshot.users.map((u) => u.id)
      );

      // 6. OAuth identities
      await bulkUpsert(
        tx,
        snapshot.oauthIdentities,
        2,
        ([key, userId]) => [key, userId],
        (placeholders) => `
          INSERT INTO oauth_identities (identity_key, user_id)
          VALUES ${placeholders}
          ON CONFLICT (identity_key) DO UPDATE SET user_id = EXCLUDED.user_id
        `
      );

      // 7. Refresh tokens (upsert + prune deleted)
      await bulkUpsert(
        tx,
        snapshot.refreshTokens,
        5,
        (t) => [t.tokenHash, t.userId, t.createdAtMs, t.expiresAtMs, t.revokedAtMs],
        (placeholders) => `
          INSERT INTO refresh_tokens (token_hash, user_id, created_at_ms, expires_at_ms, revoked_at_ms)
          VALUES ${placeholders}
          ON CONFLICT (token_hash) DO UPDATE SET
            revoked_at_ms = EXCLUDED.revoked_at_ms,
            expires_at_ms = EXCLUDED.expires_at_ms
        `
      );
      await pruneRemovedKeys(
        tx,
        "refresh_tokens",
        "token_hash",
        snapshot.refreshTokens.map((t) => t.tokenHash)
      );

      // 8. Password reset tokens
      await bulkUpsert(
        tx,
        snapshot.passwordResetTokens,
        3,
        ([hash, rec]) => [hash, rec.userId, rec.expiresAtMs],
        (placeholders) => `
          INSERT INTO password_reset_tokens (token_hash, user_id, expires_at_ms)
          VALUES ${placeholders}
          ON CONFLICT (token_hash) DO UPDATE SET expires_at_ms = EXCLUDED.expires_at_ms
        `
      );
      await pruneRemovedKeys(
        tx,
        "password_reset_tokens",
        "token_hash",
        snapshot.passwordResetTokens.map(([hash]) => hash)
      );

      // 9. Carts (guest + member)
      const allCarts = [
        ...snapshot.carts.map(([key, items]) => ({
          key,
          ownerType: "guest" as const,
          tenantId: key.split(":")[0] ?? "zipgrip-dhaka",
          ownerId: key.slice((key.split(":")[0] ?? "").length + 1),
          items,
        })),
        ...snapshot.userCarts.map(([key, items]) => ({
          key,
          ownerType: "user" as const,
          tenantId: key.split(":")[0] ?? "zipgrip-dhaka",
          ownerId: key.slice((key.split(":")[0] ?? "").length + 1),
          items,
        })),
      ];
      await bulkUpsert(
        tx,
        allCarts,
        5,
        (c) => [c.key, c.ownerType, c.tenantId, c.ownerId, JSON.stringify(c.items)],
        (placeholders) => `
          INSERT INTO carts (cart_key, owner_type, tenant_id, owner_id, items)
          VALUES ${placeholders}
          ON CONFLICT (cart_key) DO UPDATE SET
            items = EXCLUDED.items,
            updated_at = NOW()
        `
      );
      await pruneRemovedKeys(
        tx,
        "carts",
        "cart_key",
        allCarts.map((c) => c.key)
      );

      // 10. Orders & normalized order_items
      await bulkUpsert(
        tx,
        snapshot.orders,
        21,
        (o) => [
          o.orderNumber,
          o.tenantId,
          o.userId,
          o.status,
          o.stageIndex,
          o.deliveryArea,
          o.deliveryZone,
          o.deliveryZoneId ?? null,
          o.deliveryZoneName ?? null,
          o.hubName ?? null,
          o.estimatedWindow,
          o.courierName,
          o.subtotal,
          o.deliveryFee,
          o.giftWrapFee,
          o.discountAmount ?? 0,
          o.promoCode ?? null,
          o.promoLabel ?? null,
          o.total,
          o.giftWrap ? JSON.stringify(o.giftWrap) : null,
          o.createdAtUtc,
        ],
        (placeholders) => `
          INSERT INTO orders (
            order_number, tenant_id, user_id, status, stage_index, delivery_area,
            delivery_zone, delivery_zone_id, delivery_zone_name, hub_name,
            estimated_window, courier_name, subtotal, delivery_fee, gift_wrap_fee,
            discount_amount, promo_code, promo_label, total, gift_wrap, created_at
          ) VALUES ${placeholders}
          ON CONFLICT (order_number) DO UPDATE SET
            status = EXCLUDED.status,
            stage_index = EXCLUDED.stage_index
        `
      );

      const allOrderItems = snapshot.orders.flatMap((o) =>
        o.items.map((item, idx) => ({
          orderNumber: o.orderNumber,
          lineIndex: idx,
          tenantId: o.tenantId,
          item,
        }))
      );
      await bulkUpsert(
        tx,
        allOrderItems,
        8,
        (row) => [
          row.orderNumber,
          row.lineIndex,
          row.tenantId,
          row.item.productId,
          row.item.name,
          row.item.quantity,
          row.item.imageUrl,
          row.item.unitPrice,
        ],
        (placeholders) => `
          INSERT INTO order_items (
            order_number, line_index, tenant_id, product_id, name, quantity, image_url, unit_price
          ) VALUES ${placeholders}
          ON CONFLICT (order_number, line_index) DO NOTHING
        `
      );

      // 11. Reviews
      const allReviews = snapshot.reviews.flatMap(([, list]) => list);
      await bulkUpsert(
        tx,
        allReviews,
        9,
        (r) => [
          r.id,
          r.tenantId,
          r.productId,
          r.authorName,
          r.rating,
          r.title,
          r.comment,
          r.verifiedPurchase,
          r.createdAtUtc,
        ],
        (placeholders) => `
          INSERT INTO reviews (
            id, tenant_id, product_id, author_name, rating, title, comment, verified_purchase, created_at
          ) VALUES ${placeholders}
          ON CONFLICT (id) DO NOTHING
        `
      );

      // 12. Loyalty accounts & review rewards
      await bulkUpsert(
        tx,
        snapshot.loyalty,
        4,
        ([userId, l]) => [userId, l.purchasePoints, l.welcomePoints, l.reviewPoints],
        (placeholders) => `
          INSERT INTO loyalty_accounts (user_id, purchase_points, welcome_points, review_points)
          VALUES ${placeholders}
          ON CONFLICT (user_id) DO UPDATE SET
            purchase_points = EXCLUDED.purchase_points,
            welcome_points = EXCLUDED.welcome_points,
            review_points = EXCLUDED.review_points,
            updated_at = NOW()
        `
      );
      await bulkUpsert(
        tx,
        snapshot.reviewRewardKeys,
        1,
        (key) => [key],
        (placeholders) => `
          INSERT INTO review_rewards (reward_key)
          VALUES ${placeholders}
          ON CONFLICT (reward_key) DO NOTHING
        `
      );

      // 13. Price alerts (upsert + prune deleted)
      await bulkUpsert(
        tx,
        snapshot.priceAlerts,
        9,
        ([key, a]) => [
          key,
          a.id,
          a.userId,
          a.tenantId,
          a.productId,
          a.targetPrice,
          a.channel,
          a.createdAtUtc,
          a.updatedAtUtc,
        ],
        (placeholders) => `
          INSERT INTO price_alerts (
            alert_key, id, user_id, tenant_id, product_id, target_price, channel, created_at, updated_at
          ) VALUES ${placeholders}
          ON CONFLICT (alert_key) DO UPDATE SET
            target_price = EXCLUDED.target_price,
            channel = EXCLUDED.channel,
            updated_at = EXCLUDED.updated_at
        `
      );
      await pruneRemovedKeys(
        tx,
        "price_alerts",
        "alert_key",
        snapshot.priceAlerts.map(([k]) => k)
      );

      // 14. Restock alerts (upsert + prune notified/deleted)
      await bulkUpsert(
        tx,
        snapshot.restockAlerts,
        10,
        ([key, a]) => [
          key,
          a.id,
          a.tenantId,
          a.productId,
          a.userId,
          a.channel,
          a.contact,
          a.maskedContact,
          a.quantity,
          a.createdAtUtc,
        ],
        (placeholders) => `
          INSERT INTO restock_alerts (
            alert_key, id, tenant_id, product_id, user_id, channel, contact, masked_contact, quantity, created_at
          ) VALUES ${placeholders}
          ON CONFLICT (alert_key) DO UPDATE SET
            quantity = EXCLUDED.quantity
        `
      );
      await pruneRemovedKeys(
        tx,
        "restock_alerts",
        "alert_key",
        snapshot.restockAlerts.map(([k]) => k)
      );

      // 15. Circle subscribers
      await bulkUpsert(
        tx,
        snapshot.circleSubscribers,
        4,
        ([key, s]) => [key, s.tenantId, s.email, s.subscribedAtUtc],
        (placeholders) => `
          INSERT INTO circle_subscribers (subscriber_key, tenant_id, email, subscribed_at)
          VALUES ${placeholders}
          ON CONFLICT (subscriber_key) DO NOTHING
        `
      );

      // 16. Durable Idempotency-Key records (completed only)
      const completeIdempotency = snapshot.idempotency.filter(
        ([, entry]) => entry.state === "complete" && typeof entry.body === "string"
      );
      await bulkUpsert(
        tx,
        completeIdempotency,
        7,
        ([key, e]) => [
          key,
          e.fingerprint,
          e.statusCode ?? 200,
          e.body ?? "",
          e.contentType ?? "application/json",
          e.location ?? null,
          e.createdAtMs,
        ],
        (placeholders) => `
          INSERT INTO idempotency_keys (
            store_key, fingerprint, status_code, body, content_type, location, created_at_ms
          ) VALUES ${placeholders}
          ON CONFLICT (store_key) DO NOTHING
        `
      );
      await pruneRemovedKeys(
        tx,
        "idempotency_keys",
        "store_key",
        completeIdempotency.map(([k]) => k)
      );

      // 17. Append-only AuditLog entries (never pruned)
      await bulkUpsert(
        tx,
        snapshot.auditLogs ?? [],
        11,
        (a) => [
          a.id,
          a.tenantId,
          a.actorId,
          a.actorName,
          a.actorRole,
          a.targetType,
          a.targetId,
          a.targetLabel,
          a.action,
          a.reason,
          JSON.stringify(a.metadata ?? {}),
        ],
        (placeholders) => `
          INSERT INTO audit_logs (
            id, tenant_id, actor_id, actor_name, actor_role,
            target_type, target_id, target_label, action, reason, metadata
          ) VALUES ${placeholders}
          ON CONFLICT (id) DO NOTHING
        `
      );
    });
  }

  public async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    if (this.pool) {
      await this.pool.end();
      this.pool = null;
    }
    if (this.pglite) {
      await this.runWithPgliteLock(async () => {
        await this.pglite?.close();
      });
      this.pglite = null;
    }
  }
}

// ---------------------------------------------------------------------------
// Batched Parameterized SQL Helpers (chunked to stay well under PG's 65k param limit)
// ---------------------------------------------------------------------------

async function bulkUpsert<T>(
  tx: SqlTx,
  rows: readonly T[],
  cols: number,
  mapRow: (row: T) => unknown[],
  buildSql: (placeholders: string) => string
): Promise<void> {
  if (rows.length === 0) return;
  const maxRowsPerChunk = Math.max(1, Math.floor(30000 / cols));
  for (let offset = 0; offset < rows.length; offset += maxRowsPerChunk) {
    const chunk = rows.slice(offset, offset + maxRowsPerChunk);
    const params: unknown[] = [];
    const groups: string[] = [];
    for (let i = 0; i < chunk.length; i += 1) {
      const values = mapRow(chunk[i]!);
      const base = i * cols;
      const placeholders = values.map((_, idx) => `$${base + idx + 1}`).join(", ");
      groups.push(`(${placeholders})`);
      params.push(...values);
    }
    await tx.query(buildSql(groups.join(", ")), params);
  }
}

async function pruneRemovedKeys(
  tx: SqlTx,
  tableName: string,
  keyColumn: string,
  activeKeys: readonly string[]
): Promise<void> {
  if (activeKeys.length === 0) {
    await tx.query(`DELETE FROM ${tableName}`);
    return;
  }
  await tx.query(`DELETE FROM ${tableName} WHERE NOT (${keyColumn} = ANY($1::text[]))`, [activeKeys]);
}

function toIso(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function sanitizeConnectionLabel(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.hostname}:${parsed.port || "5432"}${parsed.pathname}`;
  } catch {
    return "postgresql://configured";
  }
}
