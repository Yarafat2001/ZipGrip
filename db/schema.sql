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
  role TEXT NOT NULL CHECK (role IN ('customer', 'commercial_sourcing', 'bd_marketing', 'marketing', 'customer_service', 'order_management', 'operations_inventory', 'logistics', 'logistics_finance', 'finance', 'owner')),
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

-- 20. Database-Driven Organisational Hierarchy, Multi-Role RBAC & Approval Engine
CREATE TABLE IF NOT EXISTS departments (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  stage_number INTEGER NOT NULL CHECK (stage_number >= 1 AND stage_number <= 7),
  description TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS roles (
  id TEXT PRIMARY KEY,
  department_id TEXT REFERENCES departments(id) ON DELETE SET NULL,
  hierarchy_level INTEGER NOT NULL CHECK (hierarchy_level BETWEEN 1 AND 4),
  label TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS permissions (
  id TEXT PRIMARY KEY,
  module_group TEXT NOT NULL,
  label TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id TEXT NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS user_role_assignments (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  assigned_by TEXT NOT NULL,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, user_id, role_id)
);

CREATE TABLE IF NOT EXISTS permission_scopes (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  permission_id TEXT NOT NULL,
  scope_type TEXT NOT NULL CHECK (scope_type IN ('all', 'department', 'assigned_only')),
  scope_value TEXT NOT NULL DEFAULT '',
  UNIQUE (tenant_id, user_id, permission_id)
);

CREATE TABLE IF NOT EXISTS approval_policies (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  action_type TEXT NOT NULL,
  initiator_role TEXT NOT NULL,
  approver_role TEXT NOT NULL,
  require_independent_approver BOOLEAN NOT NULL DEFAULT TRUE,
  threshold_amount INTEGER NULL,
  UNIQUE (tenant_id, action_type)
);

CREATE TABLE IF NOT EXISTS approval_requests (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  action_type TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  target_label TEXT NOT NULL,
  initiator_id TEXT NOT NULL,
  initiator_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected', 'changes_requested')),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  decided_by TEXT NULL,
  decided_at TIMESTAMPTZ NULL,
  decision_note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS approval_history (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES approval_requests(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  decision TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO schema_migrations (version, description)
VALUES ('003_multi_role_rbac_approvals', 'Departments, roles, multi-role assignments, permission scopes, and separation-of-duties approval engine')
ON CONFLICT (version) DO NOTHING;


-- ============================================================================
-- Migration 004: Central Work Centre, Workflow Engine, Interdepartmental
-- Communication, Event Outbox, Exceptions & Operational Intelligence
-- ============================================================================

CREATE TABLE IF NOT EXISTS workflow_definitions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  trigger_event TEXT NOT NULL,
  conditions JSONB NOT NULL DEFAULT '{}'::jsonb,
  responsible_department TEXT NOT NULL,
  responsible_role TEXT NOT NULL,
  required_action TEXT NOT NULL,
  sla_minutes INTEGER NOT NULL DEFAULT 120 CHECK (sla_minutes > 0),
  approval_required BOOLEAN NOT NULL DEFAULT FALSE,
  success_transition TEXT NOT NULL,
  failure_transition TEXT NOT NULL,
  escalation_rule JSONB NOT NULL DEFAULT '{}'::jsonb,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, code)
);

CREATE TABLE IF NOT EXISTS workflow_instances (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  definition_id TEXT REFERENCES workflow_definitions(id) ON DELETE SET NULL,
  correlation_id TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  current_stage TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('running', 'waiting_approval', 'completed', 'failed', 'escalated')),
  assigned_department TEXT NOT NULL,
  assigned_user_id TEXT NULL,
  deadline_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_workflow_instances_tenant_corr
  ON workflow_instances (tenant_id, correlation_id);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  workflow_instance_id TEXT REFERENCES workflow_instances(id) ON DELETE SET NULL,
  correlation_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  department_id TEXT NOT NULL,
  assigned_role TEXT NOT NULL,
  assigned_user_id TEXT NULL,
  created_by_id TEXT NOT NULL,
  created_by_name TEXT NOT NULL,
  entity_type TEXT NOT NULL DEFAULT 'general',
  entity_id TEXT NOT NULL DEFAULT '',
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'blocked', 'in_review', 'completed', 'cancelled')),
  depends_on_task_id TEXT NULL,
  approval_required BOOLEAN NOT NULL DEFAULT FALSE,
  deadline_at TIMESTAMPTZ NULL,
  completed_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tasks_tenant_dept_status
  ON tasks (tenant_id, department_id, status);

CREATE TABLE IF NOT EXISTS handovers (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  correlation_id TEXT NOT NULL,
  from_department TEXT NOT NULL,
  from_user_id TEXT NOT NULL,
  from_user_name TEXT NOT NULL,
  to_department TEXT NOT NULL,
  to_role TEXT NOT NULL,
  to_user_id TEXT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  entity_label TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected', 'escalated', 'resolved')),
  rejection_reason TEXT NOT NULL DEFAULT '',
  accepted_by_id TEXT NULL,
  accepted_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_handovers_tenant_to_dept
  ON handovers (tenant_id, to_department, status);

CREATE TABLE IF NOT EXISTS internal_comments (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  author_name TEXT NOT NULL,
  author_role TEXT NOT NULL,
  author_department TEXT NOT NULL,
  body TEXT NOT NULL,
  comment_type TEXT NOT NULL DEFAULT 'comment' CHECK (comment_type IN ('comment', 'clarification', 'cross_dept_request', 'handover_note', 'escalation', 'resolution')),
  mentions TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
  task_id TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_internal_comments_entity
  ON internal_comments (tenant_id, entity_type, entity_id, created_at DESC);

CREATE TABLE IF NOT EXISTS ops_notifications (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  recipient_user_id TEXT NULL,
  recipient_role TEXT NULL,
  recipient_department TEXT NULL,
  correlation_id TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  entity_type TEXT NOT NULL DEFAULT 'system',
  entity_id TEXT NOT NULL DEFAULT '',
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'urgent')),
  read_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ops_notifications_tenant_created
  ON ops_notifications (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS ops_exceptions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  correlation_id TEXT NOT NULL,
  exception_type TEXT NOT NULL CHECK (exception_type IN (
    'supplier_delay', 'cost_change', 'low_stock', 'stockout',
    'invalid_order', 'duplicate_order', 'customer_cancellation', 'failed_payment',
    'damaged_goods', 'stock_discrepancy', 'failed_delivery', 'rto',
    'return', 'refund', 'cod_mismatch', 'bank_settlement_mismatch',
    'customer_complaint', 'missed_sla'
  )),
  owner_department TEXT NOT NULL,
  owner_user_id TEXT NULL,
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'critical')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'investigating', 'escalated', 'resolved', 'closed')),
  reason TEXT NOT NULL,
  resolution_note TEXT NOT NULL DEFAULT '',
  entity_type TEXT NOT NULL DEFAULT 'order',
  entity_id TEXT NOT NULL DEFAULT '',
  deadline_at TIMESTAMPTZ NULL,
  resolved_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ops_exceptions_tenant_status
  ON ops_exceptions (tenant_id, status, priority);

CREATE TABLE IF NOT EXISTS event_outbox (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  correlation_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'processed', 'failed', 'dead_letter')),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  last_error TEXT NOT NULL DEFAULT '',
  next_retry_at TIMESTAMPTZ NULL,
  processed_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS event_consumptions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL REFERENCES event_outbox(id) ON DELETE CASCADE,
  consumer_name TEXT NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (event_id, consumer_name)
);

INSERT INTO schema_migrations (version, description)
VALUES ('004_work_centre_event_engine', 'Work Centre tasks, handovers, internal discussions, notifications, 18 exception types, workflow definitions/instances, and transactional event outbox')
ON CONFLICT (version) DO NOTHING;


-- ============================================================================
-- Migration 005: Product Master Lifecycle, Media Studio, Version Control,
-- Product Change Requests & Cross-Department Impact Engine
-- ============================================================================

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS lifecycle_state TEXT NOT NULL DEFAULT 'published'
    CHECK (lifecycle_state IN (
      'research', 'sourcing_review', 'draft', 'content_incomplete',
      'commercial_review', 'pending_approval', 'approved', 'published',
      'paused', 'discontinued', 'archived'
    ));

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS active_version INTEGER NOT NULL DEFAULT 1 CHECK (active_version >= 1);

CREATE TABLE IF NOT EXISTS product_media (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL,
  media_role TEXT NOT NULL CHECK (media_role IN ('primary', 'gallery', 'packaging', 'detail', 'lifestyle', 'variant', 'video')),
  url TEXT NOT NULL,
  alt_text TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'commercial_studio',
  usage_rights_ref TEXT NOT NULL DEFAULT '',
  dimensions TEXT NOT NULL DEFAULT '',
  file_size_bytes INTEGER NOT NULL DEFAULT 0,
  version_number INTEGER NOT NULL DEFAULT 1,
  approval_status TEXT NOT NULL DEFAULT 'uploaded'
    CHECK (approval_status IN ('uploaded', 'technical_validation', 'content_review', 'approved', 'published', 'archived', 'rejected')),
  is_published BOOLEAN NOT NULL DEFAULT FALSE,
  uploaded_by TEXT NOT NULL,
  approved_by TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  published_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_product_media_tenant_prod
  ON product_media (tenant_id, product_id, version_number DESC);

CREATE TABLE IF NOT EXISTS product_versions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL,
  version_number INTEGER NOT NULL,
  previous_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  proposed_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  change_reason TEXT NOT NULL DEFAULT '',
  employee_id TEXT NOT NULL,
  department TEXT NOT NULL,
  approval_status TEXT NOT NULL DEFAULT 'draft'
    CHECK (approval_status IN ('draft', 'pending_approval', 'approved', 'published', 'rejected', 'superseded')),
  approver_id TEXT NULL,
  effective_date TIMESTAMPTZ NULL,
  published_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, product_id, version_number)
);

CREATE TABLE IF NOT EXISTS product_change_requests (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL,
  requesting_employee TEXT NOT NULL,
  requesting_department TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN (
    'product_info_correction', 'image_replacement', 'gallery_addition',
    'description_change', 'price_change', 'landed_cost_change',
    'supplier_change', 'sku_variant_change', 'stock_discrepancy',
    'availability_change', 'discontinuation'
  )),
  existing_value JSONB NOT NULL DEFAULT '{}'::jsonb,
  proposed_value JSONB NOT NULL DEFAULT '{}'::jsonb,
  business_reason TEXT NOT NULL,
  attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
  assigned_employee TEXT NULL,
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  deadline_at TIMESTAMPTZ NULL,
  approval_required BOOLEAN NOT NULL DEFAULT TRUE,
  status TEXT NOT NULL DEFAULT 'Submitted' CHECK (status IN (
    'Submitted', 'Assigned', 'In Review', 'Clarification Required',
    'Approved', 'Rejected', 'Implemented', 'Verified', 'Closed'
  )),
  resolution_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_product_cr_tenant_prod
  ON product_change_requests (tenant_id, product_id, status);

INSERT INTO schema_migrations (version, description)
VALUES ('005_product_master_media_versions_cr', 'Product lifecycle states, Product Media Studio versions, Product Version Control, and Change Requests')
ON CONFLICT (version) DO NOTHING;
