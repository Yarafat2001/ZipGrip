-- ============================================================================
-- ZipGrip Delivery — Permanent PostgreSQL 16/17 Schema & Indexing Blueprint
-- Normalized 3NF multi-tenant relational schema with Dhaka special-zone support,
-- composite/partial/GIN indexes, ACID constraints, and durable idempotency.
-- ============================================================================

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  description TEXT NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1. Storefront tenants & city operational configuration
CREATE TABLE IF NOT EXISTS tenants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  region_label TEXT NOT NULL,
  currency_code TEXT NOT NULL DEFAULT 'BDT',
  currency_symbol TEXT NOT NULL DEFAULT '৳',
  announcement TEXT NOT NULL,
  inside_metro_fee INTEGER NOT NULL CHECK (inside_metro_fee >= 0),
  outside_metro_fee INTEGER NOT NULL CHECK (outside_metro_fee >= 0),
  bundles_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  express_delivery_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  companion_chat_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  multi_hub_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  hub_id TEXT NOT NULL,
  hub_name TEXT NOT NULL,
  hub_city TEXT NOT NULL,
  hub_address TEXT NOT NULL,
  hub_timezone TEXT NOT NULL DEFAULT 'Asia/Dhaka',
  hub_operating_hours TEXT NOT NULL,
  hub_same_day_cutoff TEXT NOT NULL,
  hub_active BOOLEAN NOT NULL DEFAULT TRUE,
  hub_revision INTEGER NOT NULL DEFAULT 1 CHECK (hub_revision >= 1),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Dynamic city special delivery zones (Dhaka zones active now; extensible per city)
CREATE TABLE IF NOT EXISTS delivery_zones (
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  areas TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  delivery_fee INTEGER NOT NULL CHECK (delivery_fee > 0 AND delivery_fee <= 100000),
  eta_min_minutes INTEGER NOT NULL CHECK (eta_min_minutes > 0),
  eta_max_minutes INTEGER NOT NULL CHECK (eta_max_minutes >= eta_min_minutes),
  same_day_cutoff TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  special BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS idx_delivery_zones_tenant_active
  ON delivery_zones (tenant_id, delivery_fee)
  WHERE active = TRUE;

CREATE INDEX IF NOT EXISTS idx_delivery_zones_areas_gin
  ON delivery_zones USING GIN (areas);

-- 3. Tenant-isolated product catalog
CREATE TABLE IF NOT EXISTS products (
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  id INTEGER NOT NULL CHECK (id > 0),
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  category_id TEXT NOT NULL,
  subcategory TEXT NOT NULL,
  price INTEGER NOT NULL CHECK (price > 0),
  tag TEXT NOT NULL,
  image_url TEXT NOT NULL,
  description TEXT NOT NULL,
  in_stock BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT uq_products_tenant_slug UNIQUE (tenant_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_products_tenant_category_sub
  ON products (tenant_id, category_id, subcategory, id);

CREATE INDEX IF NOT EXISTS idx_products_tenant_in_stock
  ON products (tenant_id, id)
  WHERE in_stock = TRUE;

CREATE INDEX IF NOT EXISTS idx_products_search_fts
  ON products USING GIN (
    to_tsvector(
      'english'::regconfig,
      COALESCE(name, '') || ' ' || COALESCE(description, '') || ' ' || COALESCE(tag, '') || ' ' || COALESCE(subcategory, '')
    )
  );

-- 4. Curated product bundles
CREATE TABLE IF NOT EXISTS bundles (
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  subtitle TEXT NOT NULL,
  description TEXT NOT NULL,
  image_url TEXT NOT NULL,
  product_ids INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[],
  bundle_price INTEGER NOT NULL CHECK (bundle_price > 0),
  compare_at_price INTEGER NOT NULL CHECK (compare_at_price >= bundle_price),
  badge TEXT NOT NULL,
  PRIMARY KEY (tenant_id, id)
);

-- 5. User accounts & RBAC
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  email_lower TEXT GENERATED ALWAYS AS (lower(email)) STORED,
  role TEXT NOT NULL CHECK (role IN ('customer', 'support', 'manager', 'admin')),
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_users_email_lower
  ON users (email_lower);

CREATE INDEX IF NOT EXISTS idx_users_role
  ON users (role);

-- 6. Linked OAuth 2.0 identities
CREATE TABLE IF NOT EXISTS oauth_identities (
  identity_key TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_oauth_identities_user_id
  ON oauth_identities (user_id);

-- 7. Hashed rotating refresh tokens
CREATE TABLE IF NOT EXISTS refresh_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at_ms BIGINT NOT NULL,
  expires_at_ms BIGINT NOT NULL,
  revoked_at_ms BIGINT NULL
);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user_active
  ON refresh_tokens (user_id, expires_at_ms)
  WHERE revoked_at_ms IS NULL;

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_expires
  ON refresh_tokens (expires_at_ms);

-- 8. Ephemeral hashed password reset tokens
CREATE TABLE IF NOT EXISTS password_reset_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at_ms BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_expires
  ON password_reset_tokens (expires_at_ms);

-- 9. Persistent guest and member shopping carts
CREATE TABLE IF NOT EXISTS carts (
  cart_key TEXT PRIMARY KEY,
  owner_type TEXT NOT NULL CHECK (owner_type IN ('guest', 'user')),
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_carts_tenant_owner
  ON carts (tenant_id, owner_type, owner_id);

CREATE INDEX IF NOT EXISTS idx_carts_updated_at
  ON carts (updated_at);

-- 10. Customer orders & special-zone dispatch metadata
CREATE TABLE IF NOT EXISTS orders (
  order_number TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  user_id TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL,
  stage_index INTEGER NOT NULL CHECK (stage_index BETWEEN 0 AND 3),
  delivery_area TEXT NOT NULL,
  delivery_zone TEXT NOT NULL CHECK (delivery_zone IN ('inside_metro', 'outside_metro')),
  delivery_zone_id TEXT NULL,
  delivery_zone_name TEXT NULL,
  hub_name TEXT NULL,
  estimated_window TEXT NOT NULL,
  courier_name TEXT NOT NULL,
  subtotal INTEGER NOT NULL CHECK (subtotal >= 0),
  delivery_fee INTEGER NOT NULL CHECK (delivery_fee >= 0),
  gift_wrap_fee INTEGER NOT NULL DEFAULT 0 CHECK (gift_wrap_fee >= 0),
  discount_amount INTEGER NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  promo_code TEXT NULL,
  promo_label TEXT NULL,
  total INTEGER NOT NULL CHECK (total >= 0),
  gift_wrap JSONB NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_orders_tenant_created_desc
  ON orders (tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_orders_tenant_user_created_desc
  ON orders (tenant_id, user_id, created_at DESC)
  WHERE user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_orders_tenant_stage
  ON orders (tenant_id, stage_index, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_orders_tenant_zone
  ON orders (tenant_id, delivery_zone_id)
  WHERE delivery_zone_id IS NOT NULL;

-- 11. Normalized order line items (prevents N+1 verified-purchase & revenue queries)
CREATE TABLE IF NOT EXISTS order_items (
  order_number TEXT NOT NULL REFERENCES orders(order_number) ON DELETE CASCADE,
  line_index INTEGER NOT NULL CHECK (line_index >= 0),
  tenant_id TEXT NOT NULL,
  product_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 20),
  image_url TEXT NOT NULL,
  unit_price INTEGER NOT NULL CHECK (unit_price >= 0),
  PRIMARY KEY (order_number, line_index)
);

CREATE INDEX IF NOT EXISTS idx_order_items_tenant_product
  ON order_items (tenant_id, product_id);

-- 12. Product reviews & verified purchase flags
CREATE TABLE IF NOT EXISTS reviews (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL,
  author_name TEXT NOT NULL,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  title TEXT NOT NULL,
  comment TEXT NOT NULL,
  verified_purchase BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reviews_tenant_product_created
  ON reviews (tenant_id, product_id, created_at DESC);

-- 13. ZipGrip Circle loyalty point ledgers
CREATE TABLE IF NOT EXISTS loyalty_accounts (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  purchase_points INTEGER NOT NULL DEFAULT 0 CHECK (purchase_points >= 0),
  welcome_points INTEGER NOT NULL DEFAULT 0 CHECK (welcome_points >= 0),
  review_points INTEGER NOT NULL DEFAULT 0 CHECK (review_points >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 14. One-time verified-review bonus ledger (prevents duplicate point awards)
CREATE TABLE IF NOT EXISTS review_rewards (
  reward_key TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 15. Private price-drop alerts
CREATE TABLE IF NOT EXISTS price_alerts (
  alert_key TEXT PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL,
  target_price INTEGER NOT NULL CHECK (target_price > 0),
  channel TEXT NOT NULL CHECK (channel IN ('email', 'sms', 'concierge')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_price_alerts_user_tenant_updated
  ON price_alerts (user_id, tenant_id, updated_at DESC);

-- 16. Back-in-stock notification subscriptions
CREATE TABLE IF NOT EXISTS restock_alerts (
  alert_key TEXT PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL,
  user_id TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
  channel TEXT NOT NULL CHECK (channel IN ('email', 'sms')),
  contact TEXT NOT NULL,
  masked_contact TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_restock_alerts_tenant_product
  ON restock_alerts (tenant_id, product_id);

-- 17. ZipGrip Circle newsletter subscribers
CREATE TABLE IF NOT EXISTS circle_subscribers (
  subscriber_key TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  subscribed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_circle_subscribers_tenant_email
  ON circle_subscribers (tenant_id, email);

-- 18. Durable HTTP Idempotency-Key records (safe across retries & replica restarts)
CREATE TABLE IF NOT EXISTS idempotency_keys (
  store_key TEXT PRIMARY KEY,
  fingerprint TEXT NOT NULL,
  status_code INTEGER NOT NULL,
  body TEXT NOT NULL,
  content_type TEXT NOT NULL DEFAULT 'application/json',
  location TEXT NULL,
  created_at_ms BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_idempotency_keys_created
  ON idempotency_keys (created_at_ms);

INSERT INTO schema_migrations (version, description)
VALUES ('001_initial_postgresql_schema', 'Normalized ZipGrip multi-tenant schema with Dhaka special zones, indexes, and idempotency')
ON CONFLICT (version) DO NOTHING;

-- ============================================================================
-- Migration 002: Granular RBAC capabilities, user lifecycle status,
-- live stock quantities (OnHand/Reserved/LowStockThreshold), and AuditLog.
-- ============================================================================

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS on_hand_qty INTEGER NOT NULL DEFAULT 24 CHECK (on_hand_qty >= 0);

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS reserved_qty INTEGER NOT NULL DEFAULT 0 CHECK (reserved_qty >= 0);

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS low_stock_threshold INTEGER NOT NULL DEFAULT 6 CHECK (low_stock_threshold >= 0);

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'invited', 'suspended'));

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS capability_overrides TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

CREATE INDEX IF NOT EXISTS idx_users_status
  ON users (status, role);

-- 19. Append-only operational AuditLog (role changes, suspensions, deletions, stock adjustments)
CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  target_type TEXT NOT NULL CHECK (target_type IN ('user', 'product', 'order', 'zone', 'system')),
  target_id TEXT NOT NULL,
  target_label TEXT NOT NULL,
  action TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_tenant_created_desc
  ON audit_logs (tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_target
  ON audit_logs (tenant_id, target_type, target_id);

INSERT INTO schema_migrations (version, description)
VALUES ('002_rbac_inventory_audit', 'Granular RBAC capabilities, user status, stock quantities, and append-only audit log')
ON CONFLICT (version) DO NOTHING;
