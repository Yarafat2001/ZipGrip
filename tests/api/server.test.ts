/**
 * Integration tests for the unified ZipGrip server (`server.ts` — Express API + SPA host).
 * Each suite boots a real server process on an ephemeral port and exercises it over HTTP.
 *
 * Run with: npm run test:api
 */
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const SERVER_ENTRY = path.join(ROOT, "server.ts");
const JWT_KEY = "zipgrip-test-jwt-signing-key-0123456789abcdef";
const BOOTSTRAP_TOKEN = "test-bootstrap-token-0123456789";

const ENV_KEYS_TO_CLEAR = [
  "PORT",
  "HOST",
  "NODE_ENV",
  "TRUST_PROXY",
  "DATA_FILE",
  "DATABASE_URL",
  "PGDATA_DIR",
  "DATABASE_DRIVER",
  "PG_POOL_MAX",
  "DATABASE_SSL",
  "JWT_SIGNING_KEY",
  "DEMO_USER_PASSWORD",
  "ENABLE_TEST_ACCOUNTS",
  "TEST_USERS_PASSWORD",
  "ADMIN_EMAIL",
  "ADMIN_PASSWORD",
  "ADMIN_BOOTSTRAP_TOKEN",
  "ALLOW_ADMIN_BOOTSTRAP",
  "ENABLE_MULTI_HUB",
  "INSTANCE_ID",
  "GEMINI_API_KEY",
  "APP_URL",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "FACEBOOK_APP_ID",
  "FACEBOOK_APP_SECRET",
  "GITHUB_CLIENT_ID",
  "GITHUB_CLIENT_SECRET",
];

interface RunningServer {
  port: number;
  baseUrl: string;
  child: ChildProcess;
  output: () => string;
  stop: () => Promise<void>;
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForHealth(baseUrl: string, child: ChildProcess, output: () => string): Promise<void> {
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Server exited early with code ${child.exitCode}:\n${output()}`);
    }
    try {
      const res = await fetch(`${baseUrl}/health/live`);
      if (res.ok) return;
    } catch {
      // not listening yet
    }
    await sleep(150);
  }
  throw new Error(`Server did not become healthy in time:\n${output()}`);
}

async function startServer(options: {
  mode: "prod" | "dev";
  env?: Record<string, string>;
}): Promise<RunningServer> {
  const port = await getFreePort();
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of ENV_KEYS_TO_CLEAR) delete env[key];
  env.PORT = String(port);
  env.HOST = "127.0.0.1";
  env.NODE_ENV = options.mode === "prod" ? "production" : "development";
  // Isolate each test server from the workspace's ./data/pgdata unless explicitly overridden.
  if (!options.env?.DATABASE_URL && !options.env?.PGDATA_DIR && !options.env?.DATA_FILE && !options.env?.DATABASE_DRIVER) {
    env.PGDATA_DIR = "memory";
  }
  Object.assign(env, options.env ?? {});

  const args = ["--import", "tsx", SERVER_ENTRY, ...(options.mode === "prod" ? ["--prod"] : [])];
  const child = spawn(process.execPath, args, {
    cwd: ROOT,
    env,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  let log = "";
  child.stdout?.on("data", (chunk: Buffer) => {
    log += chunk.toString();
  });
  child.stderr?.on("data", (chunk: Buffer) => {
    log += chunk.toString();
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await waitForHealth(baseUrl, child, () => log);
  } catch (err) {
    child.kill();
    throw err;
  }

  return {
    port,
    baseUrl,
    child,
    output: () => log,
    stop: async () => {
      if (child.exitCode !== null) return;
      const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
      child.kill();
      await Promise.race([exited, sleep(4000)]);
      if (child.exitCode === null) child.kill("SIGKILL");
    },
  };
}

interface CallOptions {
  method?: string;
  tenant?: string | null;
  token?: string;
  headers?: Record<string, string>;
  body?: unknown;
  rawBody?: string;
}

interface ApiResponse<T = any> {
  status: number;
  data: T;
  text: string;
  headers: Headers;
  setCookies: string[];
}

async function call<T = any>(baseUrl: string, pathname: string, opts: CallOptions = {}): Promise<ApiResponse<T>> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(opts.tenant === null ? {} : { "X-Tenant-Id": opts.tenant ?? "zipgrip-dhaka" }),
    ...(opts.headers ?? {}),
  };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;

  let body: string | undefined;
  if (opts.rawBody !== undefined) {
    body = opts.rawBody;
    if (!Object.keys(headers).some((k) => k.toLowerCase() === "content-type")) {
      headers["Content-Type"] = "application/json";
    }
  } else if (opts.body !== undefined) {
    body = JSON.stringify(opts.body);
    headers["Content-Type"] = "application/json";
  }

  const res = await fetch(baseUrl + pathname, {
    method: opts.method ?? (body !== undefined ? "POST" : "GET"),
    headers,
    body,
  });
  const text = await res.text();
  let data: unknown = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    // non-JSON body (HTML, plain text, binary)
  }
  return {
    status: res.status,
    data: data as T,
    text,
    headers: res.headers,
    setCookies: res.headers.getSetCookie(),
  };
}

function cookiePair(setCookies: string[], name: string): string {
  const match = setCookies.find((c) => c.startsWith(`${name}=`));
  assert.ok(match, `Expected Set-Cookie for ${name}, got: ${setCookies.join(" | ")}`);
  return match.split(";")[0] ?? "";
}

function makeOrderBody(
  items: Array<{ productId: number; quantity: number }>,
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    customerName: "Test Shopper",
    customerPhone: "01712345678",
    customerEmail: "shopper@zipgrip.test",
    address: "House 12, Road 5",
    area: "Banani",
    district: "Dhaka",
    deliveryNote: "",
    deliveryZone: "inside_metro",
    paymentMethod: "cash_on_delivery",
    items,
    ...overrides,
  };
}

function b64url(value: string): string {
  return Buffer.from(value, "utf-8").toString("base64url");
}

// ---------------------------------------------------------------------------
// Main production-mode suite
// ---------------------------------------------------------------------------

describe("ZipGrip server — production mode", () => {
  let server: RunningServer;
  let dataDir: string;
  let dataFile: string;
  const baseEnv = () => ({
    JWT_SIGNING_KEY: JWT_KEY,
    DEMO_USER_PASSWORD: "StrongPass123!",
    ADMIN_BOOTSTRAP_TOKEN: BOOTSTRAP_TOKEN,
    DATA_FILE: dataFile,
  });

  before(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "zipgrip-api-"));
    dataFile = path.join(dataDir, "state.json");
    server = await startServer({ mode: "prod", env: baseEnv() });
  });

  after(async () => {
    await server.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  const api = <T = any>(pathname: string, opts: CallOptions = {}) =>
    call<T>(server.baseUrl, pathname, opts);

  it("serves health checks and the tenant directory", async () => {
    let r = await api("/health/live", { tenant: null });
    assert.equal(r.status, 200);
    assert.equal(r.data.status, "ok");
    r = await api("/health/ready", { tenant: null });
    assert.equal(r.status, 200);

    r = await api("/api/v1/tenants", { tenant: null });
    assert.equal(r.status, 200);
    assert.deepEqual(
      r.data.map((t: { id: string }) => t.id),
      ["zipgrip-dhaka", "zipgrip-chattogram"]
    );

    r = await api("/api/v1/tenants/zipgrip-dhaka/config", { tenant: null });
    assert.equal(r.status, 200);
    assert.equal(r.data.currencyCode, "BDT");

    r = await api("/api/v1/tenants/bad.tenant/config", { tenant: null });
    assert.equal(r.status, 400);
    r = await api("/api/v1/tenants/zipgrip-sylhet/config", { tenant: null });
    assert.equal(r.status, 404);
  });

  it("isolates tenants and enforces the X-Tenant-Id header", async () => {
    let r = await api("/api/v1/products");
    assert.equal(r.status, 200);
    assert.ok(r.data.length > 0);
    const dhakaProducts = r.data as Array<{ id: number; slug: string; price: number; inStock: boolean }>;

    r = await api("/api/v1/products", { tenant: "zipgrip-chattogram" });
    assert.equal(r.status, 200);
    assert.ok(r.data.every((p: { id: number }) => p.id >= 100), "Chattogram catalog ids must be isolated");

    // A Dhaka product is not visible through the Chattogram storefront.
    const dhakaOnly = dhakaProducts.find((p) => p.id < 100)!;
    r = await api(`/api/v1/products/${dhakaOnly.id}`, { tenant: "zipgrip-chattogram" });
    assert.equal(r.status, 404);

    r = await api("/api/v1/bundles");
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.data) && r.data.length >= 1);
    assert.ok(r.data[0].bundlePrice > 0 && r.data[0].productIds.length === 3);
    r = await api("/api/v1/bundles", { tenant: "zipgrip-chattogram" });
    assert.equal(r.status, 403, "bundles capability must be gated per tenant");

    r = await api("/api/v1/products", { tenant: null });
    assert.equal(r.status, 400);
    assert.match(r.headers.get("content-type") ?? "", /application\/problem\+json/);

    r = await api("/api/v1/products", { tenant: "bad tenant!" });
    assert.equal(r.status, 400);
    r = await api("/api/v1/products", { tenant: "zipgrip-unknown" });
    assert.equal(r.status, 404);

    r = await api("/api/v1/products", {
      headers: { "X-Tenant-Id": "zipgrip-dhaka" },
    });
    assert.equal(r.status, 200);
    r = await api("/api/v1/products?category=kitchen&search=zzz-nothing-matches");
    assert.equal(r.status, 200);
    assert.deepEqual(r.data, []);
  });

  it("serves the SPA shell with hardened headers, cache policy and real 404s", async () => {
    let r = await api("/", { tenant: null });
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-type") ?? "", /text\/html/);
    assert.match(r.text, /<!doctype html>/i);
    assert.match(r.headers.get("content-security-policy") ?? "", /default-src 'self'/);
    assert.match(r.headers.get("content-security-policy") ?? "", /frame-ancestors 'self'/);
    assert.match(r.headers.get("cache-control") ?? "", /no-cache/);
    assert.equal(r.headers.get("x-content-type-options"), "nosniff");
    assert.equal(r.headers.get("x-frame-options"), "SAMEORIGIN");
    assert.match(r.headers.get("referrer-policy") ?? "", /strict-origin/);
    assert.match(r.headers.get("permissions-policy") ?? "", /camera=\(\)/);
    assert.equal(r.headers.get("x-powered-by"), null);
    // Self-hosted fonts only — no Google Fonts CDN requests.
    assert.doesNotMatch(r.text, /fonts\.(googleapis|gstatic)\.com/);
    assert.match(r.text, /\/fonts\/instrument-sans-latin\.woff2/);

    r = await api("/shop", { tenant: null });
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-type") ?? "", /text\/html/);
    r = await api("/product/1", { tenant: null });
    assert.equal(r.status, 200);

    const shell = await api("/", { tenant: null });
    const asset = shell.text.match(/\/assets\/index-[A-Za-z0-9_-]+\.js/)?.[0];
    assert.ok(asset, "built shell must reference a hashed JS bundle");
    r = await api(asset, { tenant: null });
    assert.equal(r.status, 200);
    assert.match(r.headers.get("cache-control") ?? "", /immutable/);

    r = await api("/fonts/instrument-sans-latin.woff2", { tenant: null });
    assert.equal(r.status, 200);
    assert.match(r.headers.get("cache-control") ?? "", /max-age=604800/);

    for (const missing of ["/assets/does-not-exist.js", "/assets/raw/crayons-3.src", "/fonts/missing.woff2", "/assets/aistudio/x.png"]) {
      r = await api(missing, { tenant: null });
      assert.equal(r.status, 404, `${missing} must not fall back to index.html`);
    }

    r = await api("/api/v1/does-not-exist");
    assert.equal(r.status, 404);
    assert.match(r.headers.get("content-type") ?? "", /application\/problem\+json/);
    assert.equal(typeof r.data.title, "string");
  });

  it("rejects malformed JSON, oversized bodies and cross-origin cookie posts", async () => {
    let r = await api("/api/v1/auth/login", { rawBody: "{not valid json" });
    assert.equal(r.status, 400);
    assert.match(r.headers.get("content-type") ?? "", /application\/problem\+json/);
    assert.equal(r.data.status, 400);

    r = await api("/api/v1/auth/login", {
      rawBody: JSON.stringify({ email: "a".repeat(300 * 1024) }),
    });
    assert.equal(r.status, 413);
    assert.match(r.headers.get("content-type") ?? "", /application\/problem\+json/);

    r = await api("/api/v1/auth/refresh", {
      method: "POST",
      headers: { Origin: "https://evil.example" },
    });
    assert.equal(r.status, 403);

    r = await api("/api/v1/auth/logout", {
      method: "POST",
      headers: { Origin: "https://evil.example" },
    });
    assert.equal(r.status, 403);
  });

  it("never trusts X-Forwarded-Host/Proto from direct clients", async () => {
    let r = await api("/api/v1/auth/oauth/providers", {
      headers: {
        "X-Forwarded-Host": "evil.example",
        "X-Forwarded-Proto": "https",
      },
    });
    assert.equal(r.status, 200);
    assert.ok(
      r.data.callbackUrl.startsWith(`http://127.0.0.1:${server.port}/auth/callback`),
      `callback URL must ignore spoofed forwarded headers, got ${r.data.callbackUrl}`
    );
    assert.ok(r.data.providers.every((p: { configured: boolean }) => p.configured === false));

    r = await api("/api/v1/auth/login", {
      method: "POST",
      headers: { "X-Forwarded-Proto": "https" },
      body: { email: "amina@zipgrip.com", password: "StrongPass123!" },
    });
    assert.equal(r.status, 200);
    const refreshCookie = r.setCookies.find((c) => c.startsWith("zipgrip_refresh=")) ?? "";
    assert.match(refreshCookie, /HttpOnly/i);
    assert.match(refreshCookie, /Path=\/api\/v1\/auth/);
    assert.doesNotMatch(refreshCookie, /;\s*Secure/i, "spoofed proto must not mark cookie Secure");

    // OAuth providers are unconfigured in tests → explicit 503 with missing env keys.
    r = await api("/api/v1/auth/oauth/google/url");
    assert.equal(r.status, 503);
    assert.deepEqual(r.data.missingEnvKeys, ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"]);
    r = await api("/api/v1/auth/oauth/twitter/url");
    assert.equal(r.status, 400);
  });

  it("validates JWT header/claims and handles malformed or tampered tokens", async () => {
    const now = Math.floor(Date.now() / 1000);
    const payload = b64url(
      JSON.stringify({ sub: "usr_amina", iat: now, exp: now + 3600, iss: "zipgrip-api", aud: "zipgrip-web" })
    );

    // alg=none token must be rejected.
    const algNone = `${b64url(JSON.stringify({ alg: "none", typ: "JWT" }))}.${payload}.`;
    let r = await api("/api/v1/auth/me", { token: algNone });
    assert.equal(r.status, 401);

    // Token signed with the real key but the wrong issuer must be rejected.
    const badHeader = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
    const badPayload = b64url(
      JSON.stringify({ sub: "usr_amina", iat: now, exp: now + 3600, iss: "someone-else", aud: "zipgrip-web" })
    );
    const badSig = crypto.createHmac("sha256", JWT_KEY).update(`${badHeader}.${badPayload}`).digest("base64url");
    r = await api("/api/v1/auth/me", { token: `${badHeader}.${badPayload}.${badSig}` });
    assert.equal(r.status, 401);

    // Correct issuer/audience with the real key is accepted.
    const goodHeader = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
    const goodSig = crypto.createHmac("sha256", JWT_KEY).update(`${goodHeader}.${payload}`).digest("base64url");
    r = await api("/api/v1/auth/me", { token: `${goodHeader}.${payload}.${goodSig}` });
    assert.equal(r.status, 200);
    assert.equal(r.data.userId, "usr_amina");

    r = await api("/api/v1/auth/me", { token: "not-a-jwt" });
    assert.equal(r.status, 401);

    // Malformed percent-encoding in cookies must not throw a 500.
    r = await api("/api/v1/auth/refresh", {
      method: "POST",
      headers: { Cookie: "zipgrip_refresh=%E0%A4%A" },
    });
    assert.equal(r.status, 401);
  });

  it("supports password login, refresh-token rotation, logout and registration validation", async () => {
    // Wrong password → 401 with ProblemDetails.
    let r = await api("/api/v1/auth/login", {
      method: "POST",
      body: { email: "amina@zipgrip.com", password: "WrongPass123" },
    });
    assert.equal(r.status, 401);

    // Weak password & invalid email validation.
    r = await api("/api/v1/auth/register", {
      method: "POST",
      body: { fullName: "A", email: "not-an-email", password: "short" },
    });
    assert.equal(r.status, 400);
    assert.ok(r.data.errors.FullName && r.data.errors.Email && r.data.errors.Password);

    r = await api("/api/v1/auth/login", {
      method: "POST",
      body: { email: "amina@zipgrip.com", password: "StrongPass123!" },
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.userId, "usr_amina");
    assert.equal(r.data.role, "customer");
    const firstToken = r.data.accessToken as string;
    const firstCookie = cookiePair(r.setCookies, "zipgrip_refresh");
    assert.match(
      r.setCookies.find((c) => c.startsWith("zipgrip_refresh=")) ?? "",
      /HttpOnly/i
    );

    r = await api("/api/v1/auth/me", { token: firstToken });
    assert.equal(r.status, 200);
    assert.equal(r.data.email, "amina@zipgrip.com");
    assert.equal(r.data.passwordHash, undefined, "password hashes must never be serialized");

    // Refresh rotates the cookie and revokes the old token.
    r = await api("/api/v1/auth/refresh", {
      method: "POST",
      headers: { Cookie: firstCookie },
    });
    assert.equal(r.status, 200);
    assert.ok(r.data.accessToken);
    const rotatedCookie = cookiePair(r.setCookies, "zipgrip_refresh");
    assert.notEqual(rotatedCookie, firstCookie);

    r = await api("/api/v1/auth/refresh", {
      method: "POST",
      headers: { Cookie: firstCookie },
    });
    assert.equal(r.status, 401, "replayed refresh token must be rejected");

    // Logout revokes the rotated token.
    r = await api("/api/v1/auth/logout", {
      method: "POST",
      headers: { Cookie: rotatedCookie },
    });
    assert.equal(r.status, 204);
    r = await api("/api/v1/auth/refresh", {
      method: "POST",
      headers: { Cookie: rotatedCookie },
    });
    assert.equal(r.status, 401);

    // Forgot-password responds identically for known and unknown emails.
    r = await api("/api/v1/auth/forgot-password", {
      method: "POST",
      body: { email: "amina@zipgrip.com" },
    });
    assert.equal(r.status, 200);
    const knownMessage = r.data.message;
    r = await api("/api/v1/auth/forgot-password", {
      method: "POST",
      body: { email: "nobody@zipgrip.test" },
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.message, knownMessage);
  });

  // Shared state across the sequential shopping-journey tests.
  let shopperEmail = "";
  let shopperToken = "";
  let shopperId = "";
  let shopperOrderNumber = "";
  let shopperOrderTotal = 0;
  let shopperPointsAfterOrder = 0;
  let product9Before: { price: number; inStock: boolean; tag: string } = { price: 0, inStock: true, tag: "" };
  let seededRestockAlertProductId = 0;
  let adminToken = "";
  let adminId = "";
  const guestCartId = "test-guest-cart-0000000001";

  it("journey: guest cart CRUD, merge and order lifecycle", async () => {
    let r = await api("/api/v1/products");
    const products = r.data as Array<{ id: number; slug: string; price: number; inStock: boolean; tag: string }>;
    const cocoa = products.find((p) => p.id === 1)!;
    const tote = products.find((p) => p.id === 8)!;
    const cardHolder = products.find((p) => p.id === 9)!;
    product9Before = { price: cardHolder.price, inStock: cardHolder.inStock, tag: cardHolder.tag };
    assert.equal(cocoa.price, 850);
    assert.equal(tote.price, 4800);
    assert.equal(cardHolder.price, 1450);

    // Cart id validation.
    r = await api("/api/v1/cart", { headers: { "X-Cart-Id": "short" } });
    assert.equal(r.status, 400);
    r = await api("/api/v1/cart", { headers: { "X-Cart-Id": guestCartId } });
    assert.equal(r.status, 200);
    assert.deepEqual(r.data.items, []);

    // Guest cart: foreign products rejected, valid line stored.
    r = await api(`/api/v1/cart`, {
      method: "PUT",
      headers: { "X-Cart-Id": guestCartId },
      body: { items: [{ productId: 9999, quantity: 1 }] },
    });
    assert.equal(r.status, 400);
    r = await api("/api/v1/cart", {
      method: "PUT",
      headers: { "X-Cart-Id": guestCartId },
      body: { items: [{ productId: 101, quantity: 1 }] },
    });
    assert.equal(r.status, 400, "tenant B product id must not be accepted for tenant A cart");
    r = await api("/api/v1/cart", {
      method: "PUT",
      headers: { "X-Cart-Id": guestCartId },
      body: { items: [{ productId: cocoa.id, quantity: 19 }] },
    });
    assert.equal(r.status, 200);
    assert.deepEqual(r.data.items, [{ productId: cocoa.id, quantity: 19 }]);

    // Duplicate lines / out-of-range quantities rejected.
    r = await api("/api/v1/cart", {
      method: "PUT",
      headers: { "X-Cart-Id": guestCartId },
      body: { items: [{ productId: cocoa.id, quantity: 21 }] },
    });
    assert.equal(r.status, 400);
    r = await api("/api/v1/cart", {
      method: "PUT",
      headers: { "X-Cart-Id": guestCartId },
      body: { items: [{ productId: cocoa.id, quantity: 1 }, { productId: cocoa.id, quantity: 2 }] },
    });
    assert.equal(r.status, 400);

    // Register a new shopper.
    shopperEmail = `shopper+${Date.now()}@zipgrip.test`;
    r = await api("/api/v1/auth/register", {
      method: "POST",
      body: { fullName: "Test Shopper", email: shopperEmail, password: "ShopperPass123" },
    });
    assert.equal(r.status, 201);
    assert.equal(r.data.role, "customer");
    shopperToken = r.data.accessToken;
    shopperId = r.data.userId;
    assert.ok(shopperId.startsWith("usr_"));

    r = await api("/api/v1/auth/register", {
      method: "POST",
      body: { fullName: "Test Shopper", email: shopperEmail, password: "ShopperPass123" },
    });
    assert.equal(r.status, 409);

    // Merge requires auth and caps quantities at 20.
    r = await api("/api/v1/cart/merge", {
      method: "POST",
      headers: { "X-Cart-Id": guestCartId },
      body: { items: [{ productId: cocoa.id, quantity: 1 }] },
    });
    assert.equal(r.status, 401);

    r = await api("/api/v1/cart", {
      method: "PUT",
      token: shopperToken,
      headers: { "X-Cart-Id": guestCartId },
      body: { items: [{ productId: cocoa.id, quantity: 18 }] },
    });
    assert.equal(r.status, 200);
    r = await api("/api/v1/cart/merge", {
      method: "POST",
      token: shopperToken,
      headers: { "X-Cart-Id": guestCartId },
      body: { items: [{ productId: cocoa.id, quantity: 5 }, { productId: tote.id, quantity: 2 }] },
    });
    assert.equal(r.status, 200);
    assert.deepEqual(
      [...r.data.items].sort((a: any, b: any) => a.productId - b.productId),
      [
        { productId: cocoa.id, quantity: 20 },
        { productId: tote.id, quantity: 2 },
      ]
    );

    // Coupon validation.
    r = await api("/api/v1/coupons");
    assert.equal(r.status, 200);
    assert.ok(r.data.coupons.some((c: { code: string }) => c.code === "WELCOME10"));
    r = await api("/api/v1/coupons/validate", {
      method: "POST",
      body: { code: "WELCOME10", items: [{ productId: cocoa.id, quantity: 2 }], deliveryZone: "inside_metro" },
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.valid, true);
    const onlineDiscount = r.data.coupon.discountAmount as number;
    assert.ok(onlineDiscount > 0);
    r = await api("/api/v1/coupons/validate", {
      method: "POST",
      body: { code: "NOPE-CODE", items: [{ productId: cocoa.id, quantity: 2 }] },
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.valid, false);

    // Replace the signed-in bag with 2× cocoa for checkout.
    r = await api("/api/v1/cart", {
      method: "PUT",
      token: shopperToken,
      headers: { "X-Cart-Id": guestCartId },
      body: { items: [{ productId: cocoa.id, quantity: 2 }] },
    });
    assert.equal(r.status, 200);

    // Invalid order bodies are rejected with field errors.
    r = await api("/api/v1/orders", {
      method: "POST",
      token: shopperToken,
      body: makeOrderBody([{ productId: cocoa.id, quantity: 2 }], {
        paymentMethod: "card",
        promoCode: "NOPE-CODE",
        giftWrapStyle: "golden_unboxing",
      }),
    });
    assert.equal(r.status, 400);
    assert.ok(r.data.errors.PaymentMethod && r.data.errors.GiftWrapStyle);

    r = await api("/api/v1/orders", {
      method: "POST",
      token: shopperToken,
      body: makeOrderBody([{ productId: cocoa.id, quantity: 2 }], { promoCode: "NOPE-CODE" }),
    });
    assert.equal(r.status, 400);
    assert.ok(r.data.errors.PromoCode, "invalid promo codes must be rejected");

    r = await api("/api/v1/orders", {
      method: "POST",
      token: shopperToken,
      body: makeOrderBody([{ productId: 10, quantity: 1 }]),
    });
    assert.equal(r.status, 400, "out-of-stock products cannot be ordered");

    // Place the order: 2× cocoa (1700) + WELCOME10 + Signature Ribbon (180) + inside metro (80).
    const subtotal = cocoa.price * 2;
    r = await api("/api/v1/orders", {
      method: "POST",
      token: shopperToken,
      headers: { "X-Cart-Id": guestCartId },
      body: makeOrderBody([{ productId: cocoa.id, quantity: 2 }], {
        customerEmail: shopperEmail,
        promoCode: "WELCOME10",
        giftWrapStyle: "signature_ribbon",
        giftWrap: {
          recipientName: "Rafi",
          senderName: "Test Shopper",
          message: "Happy day!\r\nEnjoy your gift.\u0000",
          hidePrices: true,
        },
      }),
    });
    assert.equal(r.status, 201, JSON.stringify(r.data).slice(0, 300));
    const order = r.data;
    shopperOrderNumber = order.orderNumber;
    shopperOrderTotal = order.total;
    assert.match(order.orderNumber, /^ZG-\d{6}$/);
    assert.equal(order.status, "Confirmed");
    assert.equal(order.stageIndex, 0);
    assert.equal(order.subtotal, subtotal);
    assert.equal(order.giftWrapFee, 180);
    assert.equal(order.discountAmount, onlineDiscount);
    assert.equal(order.deliveryFee, 80);
    assert.equal(order.total, subtotal + 80 + 180 - onlineDiscount);
    assert.equal(order.giftWrap.label, "Signature Ribbon Box");
    assert.equal(order.giftWrap.recipientName, "Rafi");
    assert.equal(order.giftWrap.message, "Happy day!\nEnjoy your gift.");
    assert.equal(order.items[0].quantity, 2);
    assert.equal(r.headers.get("location"), `/api/v1/orders/${order.orderNumber}`);

    // Carts are cleared for both the guest cart id and the signed-in member.
    r = await api("/api/v1/cart", { token: shopperToken, headers: { "X-Cart-Id": guestCartId } });
    assert.equal(r.status, 200);
    assert.deepEqual(r.data.items, []);

    // Tracking is public and tenant-scoped.
    r = await api(`/api/v1/orders/${order.orderNumber}`);
    assert.equal(r.status, 200);
    assert.equal(r.data.orderNumber, order.orderNumber);
    assert.equal(r.data.timeline.length, 4);
    assert.equal(r.data.timeline[0].status, "current");
    r = await api(`/api/v1/orders/${order.orderNumber}`, { tenant: "zipgrip-chattogram" });
    assert.equal(r.status, 404);
    r = await api("/api/v1/orders/INVALID");
    assert.equal(r.status, 400);
    r = await api("/api/v1/orders", { tenant: null });
    assert.equal(r.status, 400);

    // Recent orders require auth and include the order.
    r = await api("/api/v1/orders");
    assert.equal(r.status, 401);
    r = await api("/api/v1/orders", { token: shopperToken });
    assert.equal(r.status, 200);
    assert.equal(r.data[0].orderNumber, order.orderNumber);

    // Loyalty: welcome bonus (250) + 1× purchase points on (subtotal − discount + gift wrap).
    const basePoints = Math.floor((subtotal - onlineDiscount + 180) / 10);
    r = await api("/api/v1/auth/loyalty", { token: shopperToken });
    assert.equal(r.status, 200);
    shopperPointsAfterOrder = r.data.pointsBalance;
    assert.equal(r.data.tier, "circle_member");
    assert.equal(r.data.multiplier, 1);
    assert.equal(r.data.pointsBalance, 250 + basePoints);
    assert.equal(r.data.breakdown.find((b: any) => b.label.includes("welcome")).points, 250);
  });

  it("journey: reviews verify purchases and award the one-time bonus", async () => {
    const productId = 1;
    let r = await api(`/api/v1/products/${productId}/reviews`);
    assert.equal(r.status, 200);
    const seededCount = r.data.summary.totalCount as number;
    assert.ok(seededCount >= 1);

    // Validation errors.
    r = await api(`/api/v1/products/${productId}/reviews`, {
      method: "POST",
      body: { authorName: "A", rating: 9, comment: "short" },
    });
    assert.equal(r.status, 400);
    assert.ok(r.data.errors.authorName && r.data.errors.rating && r.data.errors.comment);

    // Anonymous review: not a verified purchase, no loyalty reward.
    r = await api(`/api/v1/products/${productId}/reviews`, {
      method: "POST",
      body: { authorName: "Guest Reader", rating: 4, title: "Nice", comment: "Lovely texture and quick arrival." },
    });
    assert.equal(r.status, 201);
    assert.equal(r.data.review.verifiedPurchase, false);
    r = await api("/api/v1/auth/loyalty", { token: shopperToken });
    assert.equal(r.data.pointsBalance, shopperPointsAfterOrder);

    // Signed-in shopper who bought the product: verified purchase + 50 points once.
    r = await api(`/api/v1/products/${productId}/reviews`, {
      method: "POST",
      token: shopperToken,
      body: { authorName: "Test Shopper", rating: 5, title: "Wonderful", comment: "Rich cocoa and arrived beautifully packed." },
    });
    assert.equal(r.status, 201);
    assert.equal(r.data.review.verifiedPurchase, true);
    assert.equal(r.data.summary.totalCount, seededCount + 2);

    // Second review for the same product is still verified but does not grant points again.
    r = await api(`/api/v1/products/${productId}/reviews`, {
      method: "POST",
      token: shopperToken,
      body: { authorName: "Test Shopper", rating: 4, title: "Still great", comment: "Repurchased and still delighted with it." },
    });
    assert.equal(r.status, 201);
    assert.equal(r.data.review.verifiedPurchase, true);

    r = await api("/api/v1/auth/loyalty", { token: shopperToken });
    assert.equal(r.data.pointsBalance, shopperPointsAfterOrder + 50);
    assert.equal(r.data.breakdown.find((b: any) => b.label.includes("review")).points, 50);

    // Another product the shopper never bought stays unverified.
    r = await api("/api/v1/products/2/reviews", {
      method: "POST",
      token: shopperToken,
      body: { authorName: "Test Shopper", rating: 5, title: "Gift", comment: "Bought as a gift for a friend who loved it." },
    });
    assert.equal(r.status, 201);
    assert.equal(r.data.review.verifiedPurchase, false);
    r = await api("/api/v1/auth/loyalty", { token: shopperToken });
    assert.equal(r.data.pointsBalance, shopperPointsAfterOrder + 50, "no bonus for an unverified review");
  });

  it("journey: tier multiplier applies to subsequent orders (Atelier Gold 1.5×)", async () => {
    const email = `tier+${Date.now()}@zipgrip.test`;
    let r = await api("/api/v1/auth/register", {
      method: "POST",
      body: { fullName: "Tier Tester", email, password: "TierPass123" },
    });
    assert.equal(r.status, 201);
    const token = r.data.accessToken as string;

    // 2 × tote (4800 each) = 9600 → base 960 points + 250 welcome = 1210 → Atelier Gold.
    r = await api("/api/v1/orders", {
      method: "POST",
      token,
      body: makeOrderBody([{ productId: 8, quantity: 2 }], { customerEmail: email }),
    });
    assert.equal(r.status, 201);

    r = await api("/api/v1/auth/loyalty", { token });
    assert.equal(r.data.tier, "atelier_gold");
    assert.equal(r.data.multiplier, 1.5);
    assert.equal(r.data.pointsBalance, 250 + 960);

    // Next order: 1 × tote = 4800 → base 480 × 1.5 = 720 points.
    r = await api("/api/v1/orders", {
      method: "POST",
      token,
      body: makeOrderBody([{ productId: 8, quantity: 1 }], { customerEmail: email }),
    });
    assert.equal(r.status, 201);

    r = await api("/api/v1/auth/loyalty", { token });
    assert.equal(r.data.pointsBalance, 250 + 960 + 720);
    assert.equal(r.data.breakdown.find((b: any) => b.label.includes("Purchases")).points, 960 + 720);

    // Reaching Maison Privé (4000) doubles the multiplier.
    r = await api("/api/v1/orders", {
      method: "POST",
      token,
      body: makeOrderBody([{ productId: 8, quantity: 2 }], { customerEmail: email }),
    });
    assert.equal(r.status, 201);
    r = await api("/api/v1/auth/loyalty", { token });
    // 1930 before; buying 2× tote at 1.5× still applies the pre-order gold tier → +1440 = 3370 (< 4000).
    assert.equal(r.data.tier, "atelier_gold");
    assert.equal(r.data.pointsBalance, 1930 + 1440);
    r = await api("/api/v1/orders", {
      method: "POST",
      token,
      body: makeOrderBody([{ productId: 8, quantity: 1 }], { customerEmail: email }),
    });
    assert.equal(r.status, 201);
    r = await api("/api/v1/auth/loyalty", { token });
    assert.equal(r.data.tier, "maison_prive");
    assert.equal(r.data.multiplier, 2);
    // Crossing 4000 with the previous order: 3370 + 720 = 4090 → Maison Privé.
    assert.equal(r.data.pointsBalance, 3370 + 720);
    r = await api("/api/v1/orders", {
      method: "POST",
      token,
      body: makeOrderBody([{ productId: 8, quantity: 1 }], { customerEmail: email }),
    });
    assert.equal(r.status, 201);
    r = await api("/api/v1/auth/loyalty", { token });
    assert.equal(r.data.pointsBalance, 4090 + 960, "Maison Privé earns 2× (480 × 2 = 960)");
  });

  it("journey: price-drop and restock alerts validate ownership and state", async () => {
    // Price alerts require auth.
    let r = await api("/api/v1/products/9/price-alert", { method: "PUT", body: { targetPrice: 1200 } });
    assert.equal(r.status, 401);

    r = await api("/api/v1/products/9/price-alert", {
      method: "PUT",
      token: shopperToken,
      body: { targetPrice: 1200, channel: "email" },
    });
    assert.equal(r.status, 201);
    assert.equal(r.data.targetPrice, 1200);
    assert.equal(r.data.currentPrice, product9Before.price);

    // Target must be below the current price.
    r = await api("/api/v1/products/9/price-alert", {
      method: "PUT",
      token: shopperToken,
      body: { targetPrice: product9Before.price + 50 },
    });
    assert.equal(r.status, 400);
    assert.ok(r.data.errors.TargetPrice);

    // Updating the same alert returns 200 and keeps a single record.
    r = await api("/api/v1/products/9/price-alert", {
      method: "PUT",
      token: shopperToken,
      body: { targetPrice: 1200, channel: "sms" },
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.channel, "sms");
    r = await api("/api/v1/price-alerts", { token: shopperToken });
    assert.equal(r.status, 200);
    assert.equal(r.data.length, 1);

    // Alerts are private per user.
    const otherEmail = `other+${Date.now()}@zipgrip.test`;
    r = await api("/api/v1/auth/register", {
      method: "POST",
      body: { fullName: "Other User", email: otherEmail, password: "OtherPass123" },
    });
    assert.equal(r.status, 201);
    const otherToken = r.data.accessToken as string;
    r = await api("/api/v1/price-alerts", { token: otherToken });
    assert.equal(r.status, 200);
    assert.deepEqual(r.data, []);
    r = await api("/api/v1/products/9/price-alert", { token: otherToken });
    assert.equal(r.status, 200);
    assert.equal(r.data, null);

    r = await api("/api/v1/products/9/price-alert", { method: "DELETE", token: otherToken });
    assert.equal(r.status, 404);
    r = await api("/api/v1/products/9/price-alert", { method: "DELETE", token: shopperToken });
    assert.equal(r.status, 204);
    r = await api("/api/v1/price-alerts", { token: shopperToken });
    assert.deepEqual(r.data, []);

    // Re-create so the admin price drop below can be observed.
    r = await api("/api/v1/products/9/price-alert", {
      method: "PUT",
      token: shopperToken,
      body: { targetPrice: 1200, channel: "email" },
    });
    assert.equal(r.status, 201);

    // Restock alerts: out-of-stock product only.
    const oosProductId = 13;
    seededRestockAlertProductId = oosProductId;
    r = await api(`/api/v1/products/${oosProductId}/restock-alert`, {
      method: "POST",
      body: { email: "Waitlist@ZipGrip.test", channel: "email", quantity: 2 },
    });
    assert.equal(r.status, 201);
    assert.equal(r.data.maskedContact, "wa******@zipgrip.test");
    assert.equal(r.data.quantity, 2);
    // Same contact again is idempotent.
    r = await api(`/api/v1/products/${oosProductId}/restock-alert`, {
      method: "POST",
      body: { email: "waitlist@zipgrip.test", channel: "email", quantity: 3 },
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.quantity, 3);

    r = await api(`/api/v1/products/${oosProductId}/restock-alert`, {
      method: "POST",
      body: { email: "not-an-email", channel: "email" },
    });
    assert.equal(r.status, 400);
    r = await api(`/api/v1/products/${oosProductId}/restock-alert`, {
      method: "POST",
      body: { phone: "01712345678", channel: "sms", quantity: 1 },
    });
    assert.equal(r.status, 201);
    assert.match(r.data.maskedContact, /^\*+5678$/);
    r = await api("/api/v1/products/1/restock-alert", {
      method: "POST",
      body: { email: "waitlist@zipgrip.test", channel: "email" },
    });
    assert.equal(r.status, 409, "in-stock products cannot accept restock alerts");
  });

  it("journey: newsletter, concierge fallback and pagination-free catalog search", async () => {
    let r = await api("/api/v1/circle/subscribe", {
      method: "POST",
      body: { email: "circle@zipgrip.test" },
    });
    assert.ok(r.status === 200 || r.status === 201);
    r = await api("/api/v1/circle/subscribe", { method: "POST", body: { email: "circle@zipgrip.test" } });
    assert.ok(r.status === 200 || r.status === 201);
    r = await api("/api/v1/circle/subscribe", { method: "POST", body: { email: "nope" } });
    assert.equal(r.status, 400);

    r = await api("/api/v1/products?search=tote");
    assert.equal(r.status, 200);
    assert.ok(r.data.some((p: { slug: string }) => p.slug === "everyday-leather-tote"));
    r = await api("/api/v1/products?category=kitchen");
    assert.equal(r.status, 200);
    assert.ok(r.data.every((p: { categoryId: string }) => p.categoryId === "kitchen"));

    r = await api("/api/v1/concierge/knowledge");
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.data.inventory) && r.data.inventory.length > 0);
    assert.ok(Array.isArray(r.data.manuals) && r.data.manuals.length > 0);

    r = await api("/api/v1/concierge/chat", { method: "POST", body: { message: "gift under 2000" } });
    assert.equal(r.status, 503);
    assert.equal(r.data.title, "Concierge AI key not configured");
    assert.ok(Array.isArray(r.data.ragFallback.recommendedProducts));
    assert.ok(r.data.ragFallback.recommendedProducts.length > 0);
    assert.ok(Array.isArray(r.data.ragFallback.suggestedPrompts) && r.data.ragFallback.suggestedPrompts.length > 0);
    assert.ok(Array.isArray(r.data.ragFallback.sources));

    r = await api("/api/v1/concierge/chat", { method: "POST", body: { message: "   " } });
    assert.equal(r.status, 400);
  });

  it("admin: bootstrap requires the configured token and cannot be replayed", async () => {
    let r = await api("/api/v1/admin/bootstrap-status");
    assert.equal(r.status, 200);
    assert.equal(r.data.adminConfigured, false);
    assert.equal(r.data.envOverride, false);
    assert.equal(r.data.bootstrapAllowed, true);
    assert.equal(r.data.bootstrapTokenRequired, true);
    assert.deepEqual(
      r.data.roles.map((role: { id: string }) => role.id),
      ["customer", "support", "manager", "admin"]
    );

    const payload = { fullName: "Store Owner", email: "owner@zipgrip.test", password: "OwnerPass123" };
    r = await api("/api/v1/admin/bootstrap", { method: "POST", body: payload });
    assert.equal(r.status, 403, "missing setup token must be rejected");
    r = await api("/api/v1/admin/bootstrap", {
      method: "POST",
      body: { ...payload, bootstrapToken: "wrong-token-000000000000" },
    });
    assert.equal(r.status, 403, "incorrect setup token must be rejected");
    r = await api("/api/v1/admin/bootstrap", {
      method: "POST",
      body: { ...payload, bootstrapToken: BOOTSTRAP_TOKEN, password: "short" },
    });
    assert.equal(r.status, 400, "validation errors must not be bypassed by a valid token");
    r = await api("/api/v1/admin/bootstrap-status");
    assert.equal(r.data.adminConfigured, false);

    r = await api("/api/v1/admin/bootstrap", {
      method: "POST",
      body: { ...payload, bootstrapToken: BOOTSTRAP_TOKEN },
    });
    assert.equal(r.status, 201);
    assert.equal(r.data.role, "admin");
    adminToken = r.data.accessToken;
    adminId = r.data.userId;
    assert.ok(r.data.permissions.includes("users:update_role"));

    r = await api("/api/v1/admin/bootstrap", {
      method: "POST",
      body: { ...payload, bootstrapToken: BOOTSTRAP_TOKEN },
    });
    assert.equal(r.status, 409);

    r = await api("/api/v1/admin/bootstrap-status");
    assert.equal(r.data.adminConfigured, true);
    assert.equal(r.data.bootstrapAllowed, false);
  });

  it("admin: RBAC is enforced on every protected endpoint", async () => {
    // Anonymous requests.
    for (const pathname of [
      "/api/v1/admin/overview",
      "/api/v1/admin/orders",
      "/api/v1/admin/users",
    ]) {
      const r = await api(pathname);
      assert.equal(r.status, 401, `${pathname} must require auth`);
    }

    // Customer tokens are rejected from staff endpoints.
    let r = await api("/api/v1/admin/overview", { token: shopperToken });
    assert.equal(r.status, 403);
    r = await api("/api/v1/admin/users", { token: shopperToken });
    assert.equal(r.status, 403);
    r = await api(`/api/v1/admin/products/9`, {
      method: "PATCH",
      token: shopperToken,
      body: { price: 1 },
    });
    assert.equal(r.status, 403);

    // Administrator overview exposes metrics and role counts.
    r = await api("/api/v1/admin/overview", { token: adminToken });
    assert.equal(r.status, 200);
    assert.equal(r.data.tenantId, "zipgrip-dhaka");
    assert.equal(typeof r.data.totalOrders, "number");
    assert.equal(typeof r.data.totalRevenue, "number");
    assert.equal(r.data.roleCounts.admin, 1);

    r = await api("/api/v1/admin/orders", { token: adminToken });
    assert.equal(r.status, 200);
    assert.equal(r.data.stages.length, 4);
    assert.ok(r.data.orders.some((o: { orderNumber: string }) => o.orderNumber === shopperOrderNumber));

    r = await api("/api/v1/admin/users", { token: adminToken });
    assert.equal(r.status, 200);
    assert.ok(r.data.users.some((u: { userId: string }) => u.userId === shopperId));
    assert.ok(r.data.users.every((u: { passwordHash?: string }) => u.passwordHash === undefined));
  });

  it("admin: product patches validate atomically and update price/tag/availability", async () => {
    // Atomic rejection: valid inStock + invalid price must not partially apply.
    let r = await api("/api/v1/admin/products/9", {
      method: "PATCH",
      token: adminToken,
      body: { inStock: false, price: -5 },
    });
    assert.equal(r.status, 400);
    assert.ok(r.data.errors.Price);
    r = await api("/api/v1/products/9");
    assert.equal(r.data.price, product9Before.price);
    assert.equal(r.data.inStock, product9Before.inStock);

    r = await api("/api/v1/admin/products/9", {
      method: "PATCH",
      token: adminToken,
      body: { inStock: "yes" },
    });
    assert.equal(r.status, 400);
    r = await api("/api/v1/admin/products/9", {
      method: "PATCH",
      token: adminToken,
      body: { tag: 123 },
    });
    assert.equal(r.status, 400);
    r = await api("/api/v1/admin/products/9", {
      method: "PATCH",
      token: adminToken,
      body: { tag: "\u0000\u0001" },
    });
    assert.equal(r.status, 400);

    r = await api("/api/v1/admin/products/9", {
      method: "PATCH",
      token: adminToken,
      body: { price: 1100, tag: "  Limited\nEdition  ", inStock: true },
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.price, 1100);
    assert.equal(r.data.tag, "Limited Edition");
    assert.equal(r.data.inStock, true);

    // Catalog reflects the override.
    r = await api("/api/v1/products/9");
    assert.equal(r.data.price, 1100);
    assert.equal(r.data.tag, "Limited Edition");

    // Shopper's price-drop alert now sees the lower current price.
    r = await api("/api/v1/products/9/price-alert", { token: shopperToken });
    assert.equal(r.status, 200);
    assert.equal(r.data.currentPrice, 1100);
    assert.equal(r.data.targetPrice, 1200);

    // Unknown / cross-tenant product ids → 404.
    r = await api("/api/v1/admin/products/101", {
      method: "PATCH",
      token: adminToken,
      body: { price: 100 },
    });
    assert.equal(r.status, 404);
  });

  it("admin: order fulfillment status updates and filters", async () => {
    let r = await api(`/api/v1/admin/orders/${shopperOrderNumber}/status`, {
      method: "PATCH",
      token: adminToken,
      body: { stageIndex: 99 },
    });
    assert.equal(r.status, 400);
    assert.ok(r.data.errors.StageIndex);

    r = await api("/api/v1/admin/orders/ZG-000000/status", {
      method: "PATCH",
      token: adminToken,
      body: { stageIndex: 1 },
    });
    assert.equal(r.status, 404);

    r = await api(`/api/v1/admin/orders/${shopperOrderNumber}/status`, {
      method: "PATCH",
      token: adminToken,
      body: { stageIndex: 2 },
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.status, "Out for delivery");
    assert.equal(r.data.stageIndex, 2);
    assert.equal(r.data.timeline[2].status, "current");

    // Public tracking reflects the update.
    r = await api(`/api/v1/orders/${shopperOrderNumber}`);
    assert.equal(r.data.status, "Out for delivery");
    assert.equal(r.data.stageIndex, 2);

    // Chattogram cannot patch a Dhaka order.
    r = await api(`/api/v1/admin/orders/${shopperOrderNumber}/status`, {
      method: "PATCH",
      token: adminToken,
      tenant: "zipgrip-chattogram",
      body: { stageIndex: 3 },
    });
    assert.equal(r.status, 404);

    r = await api("/api/v1/admin/orders?status=out%20for%20delivery", { token: adminToken });
    assert.equal(r.status, 200);
    assert.ok(r.data.orders.some((o: { orderNumber: string }) => o.orderNumber === shopperOrderNumber));
    assert.ok(r.data.orders.every((o: { status: string }) => o.status === "Out for delivery"));
  });

  it("admin: role changes follow the permission matrix and protect the last admin", async () => {
    // Invalid inputs.
    let r = await api(`/api/v1/admin/users/${shopperId}/role`, {
      method: "PATCH",
      token: adminToken,
      body: { role: "superuser" },
    });
    assert.equal(r.status, 400);
    r = await api("/api/v1/admin/users/usr_does_not_exist/role", {
      method: "PATCH",
      token: adminToken,
      body: { role: "support" },
    });
    assert.equal(r.status, 404);

    // Promote shopper → support.
    r = await api(`/api/v1/admin/users/${shopperId}/role`, {
      method: "PATCH",
      token: adminToken,
      body: { role: "support" },
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.role, "support");

    r = await api("/api/v1/auth/me", { token: shopperToken });
    assert.equal(r.data.role, "support");

    // Support: can read orders/overview, cannot touch catalog or users.
    r = await api("/api/v1/admin/orders", { token: shopperToken });
    assert.equal(r.status, 200);
    r = await api("/api/v1/admin/overview", { token: shopperToken });
    assert.equal(r.status, 200);
    r = await api("/api/v1/admin/users", { token: shopperToken });
    assert.equal(r.status, 403);
    r = await api("/api/v1/admin/products/12", {
      method: "PATCH",
      token: shopperToken,
      body: { price: 100 },
    });
    assert.equal(r.status, 403);
    r = await api(`/api/v1/admin/users/${shopperId}/role`, {
      method: "PATCH",
      token: shopperToken,
      body: { role: "admin" },
    });
    assert.equal(r.status, 403, "support staff cannot escalate roles");

    // Promote shopper → manager.
    r = await api(`/api/v1/admin/users/${shopperId}/role`, {
      method: "PATCH",
      token: adminToken,
      body: { role: "manager" },
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.role, "manager");

    // Manager: can edit catalog and analytics, cannot manage users.
    r = await api("/api/v1/admin/overview", { token: shopperToken });
    assert.equal(r.status, 200);
    assert.equal(typeof r.data.totalRevenue, "number");
    assert.equal(r.data.userCount, null, "managers lack users:read");
    r = await api("/api/v1/admin/users", { token: shopperToken });
    assert.equal(r.status, 403);
    r = await api(`/api/v1/admin/users/${shopperId}/role`, {
      method: "PATCH",
      token: shopperToken,
      body: { role: "admin" },
    });
    assert.equal(r.status, 403);

    // Restocking via manager clears waiting restock alerts.
    r = await api(`/api/v1/admin/products/${seededRestockAlertProductId}`, {
      method: "PATCH",
      token: shopperToken,
      body: { inStock: true },
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.notifiedCount, 2, "email + SMS restock alerts should be notified");
    r = await api(`/api/v1/admin/products/${seededRestockAlertProductId}`, {
      method: "PATCH",
      token: shopperToken,
      body: { inStock: false },
    });
    assert.equal(r.data.notifiedCount, 0, "alerts are cleared once notified");

    // Back to customer for cleanliness.
    r = await api(`/api/v1/admin/users/${shopperId}/role`, {
      method: "PATCH",
      token: adminToken,
      body: { role: "customer" },
    });
    assert.equal(r.status, 200);

    // The last administrator cannot be demoted.
    r = await api(`/api/v1/admin/users/${adminId}/role`, {
      method: "PATCH",
      token: adminToken,
      body: { role: "manager" },
    });
    assert.equal(r.status, 409);
    assert.match(r.data.title, /last administrator/i);

    r = await api("/api/v1/auth/me", { token: adminToken });
    assert.equal(r.data.role, "admin");
  });

  it("persists state to DATA_FILE, skips demo seed overwrite, and restores it after restart", async () => {
    // Wait for the debounced snapshot to reach disk (all prior mutations flushed).
    interface Snapshot {
      users: Array<{ id: string; email: string }>;
      orders: Array<{ orderNumber: string; stageIndex: number; tenantId: string }>;
      loyalty: Array<[string, { purchasePoints: number; welcomePoints: number; reviewPoints: number }]>;
      productOverrides: Array<{ id: number; tenantId: string; price: number; inStock: boolean }>;
    }
    const readSnapshot = (): Snapshot | null => {
      if (!fs.existsSync(dataFile)) return null;
      try {
        return JSON.parse(fs.readFileSync(dataFile, "utf-8")) as Snapshot;
      } catch {
        return null;
      }
    };
    let snapshot: Snapshot | null = null;
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      const candidate = readSnapshot();
      if (
        candidate &&
        candidate.users.some((u) => u.email === shopperEmail) &&
        candidate.orders.some((o) => o.orderNumber === shopperOrderNumber && o.stageIndex === 2) &&
        candidate.productOverrides.some((o) => o.tenantId === "zipgrip-dhaka" && o.id === 9 && o.price === 1100)
      ) {
        snapshot = candidate;
        break;
      }
      await sleep(100);
    }
    assert.ok(snapshot, "DATA_FILE should flush all mutations to disk");
    const beforeTotals = {
      users: snapshot.users.length,
      orders: snapshot.orders.filter((o) => o.tenantId === "zipgrip-dhaka").length,
    };
    assert.ok(snapshot.orders.some((o) => o.orderNumber === shopperOrderNumber && o.stageIndex === 2));
    assert.ok(
      snapshot.productOverrides.some((o) => o.tenantId === "zipgrip-dhaka" && o.id === 9 && o.price === 1100)
    );
    const persistedLoyalty = snapshot.loyalty.find(([id]) => id === shopperId)?.[1];
    assert.ok(persistedLoyalty && persistedLoyalty.welcomePoints === 250 && persistedLoyalty.reviewPoints === 50);

    // Restart the server against the same DATA_FILE and signing key.
    await server.stop();
    server = await startServer({ mode: "prod", env: baseEnv() });
    assert.match(server.output(), /Loaded persisted state/);

    // Existing access token stays valid because the signing key is stable.
    let r = await api("/api/v1/auth/me", { token: adminToken });
    assert.equal(r.status, 200);
    assert.equal(r.data.email, "owner@zipgrip.test");

    // Admin is still configured; bootstrap stays closed even with the token.
    r = await api("/api/v1/admin/bootstrap-status");
    assert.equal(r.data.adminConfigured, true);
    assert.equal(r.data.envOverride, false);
    assert.equal(r.data.bootstrapAllowed, false);

    // Order status, product override, review and loyalty survive a restart.
    r = await api(`/api/v1/orders/${shopperOrderNumber}`);
    assert.equal(r.status, 200);
    assert.equal(r.data.status, "Out for delivery");
    assert.equal(r.data.total, shopperOrderTotal);

    r = await api("/api/v1/products/9");
    assert.equal(r.data.price, 1100);
    assert.equal(r.data.tag, "Limited Edition");

    r = await api(`/api/v1/products/1/reviews`);
    assert.ok(r.data.reviews.some((rev: { authorName: string; verifiedPurchase: boolean }) => rev.authorName === "Test Shopper" && rev.verifiedPurchase));

    r = await api("/api/v1/auth/login", {
      method: "POST",
      body: { email: shopperEmail, password: "ShopperPass123" },
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.userId, shopperId);
    const freshShopperToken = r.data.accessToken as string;
    r = await api("/api/v1/auth/loyalty", { token: freshShopperToken });
    assert.equal(r.data.pointsBalance, shopperPointsAfterOrder + 50);
    assert.equal(r.data.breakdown.find((b: any) => b.label.includes("review")).points, 50, "review bonus is not granted twice after restart");

    // Seed data was not duplicated or overwritten.
    r = await api("/api/v1/admin/overview", { token: adminToken });
    assert.equal(r.status, 200);
    assert.equal(r.data.userCount, beforeTotals.users);
    assert.equal(r.data.totalOrders, beforeTotals.orders);
    r = await api("/api/v1/orders/ZG-481042");
    assert.equal(r.status, 200, "seeded order should still exist");

    // Demo user persisted and can still sign in.
    r = await api("/api/v1/auth/login", {
      method: "POST",
      body: { email: "amina@zipgrip.com", password: "StrongPass123!" },
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.userId, "usr_amina");
  });

  it("serves Dhaka special zones, caches responses with ETag/304, and enforces Idempotency-Key", async () => {
    // Readiness & operational metadata headers for load balancers
    let r = await api("/health/ready", { tenant: null });
    assert.equal(r.status, 200);
    assert.equal(r.data.status, "ok");
    assert.equal(r.data.primaryCity, "Dhaka");
    assert.equal(r.data.multiHubEnabled, false);
    assert.ok(r.data.activeZones >= 6);
    assert.ok(r.headers.get("x-request-id"));
    assert.ok(r.headers.get("x-instance-id"));
    assert.match(r.headers.get("server-timing") ?? "", /app;dur=/);

    // Default tenant config exposes multi_hub_enabled=false for Dhaka-only rollout
    r = await api("/api/v1/tenants/zipgrip-dhaka/config", { tenant: null });
    assert.equal(r.status, 200);
    assert.equal(r.data.features.multi_hub_enabled, false);
    assert.ok(Array.isArray(r.data.hub.zones) && r.data.hub.zones.length >= 6);

    // /api/v1/hub + ETag / 304 response-first caching
    r = await api("/api/v1/hub");
    assert.equal(r.status, 200);
    assert.equal(r.data.city, "Dhaka");
    const hubEtag = r.headers.get("etag");
    assert.ok(hubEtag, "GET /api/v1/hub should return an ETag");
    const cachedHub = await api("/api/v1/hub", { headers: { "If-None-Match": hubEtag } });
    assert.equal(cachedHub.status, 304);
    assert.equal(cachedHub.headers.get("x-zipgrip-cache"), "HIT");

    // /api/v1/products ETag / 304 caching
    const prodFirst = await api("/api/v1/products");
    assert.equal(prodFirst.status, 200);
    const prodEtag = prodFirst.headers.get("etag");
    assert.ok(prodEtag);
    const prodCached = await api("/api/v1/products", { headers: { "If-None-Match": prodEtag } });
    assert.equal(prodCached.status, 304);

    // Order placed against a Dhaka special zone with Idempotency-Key
    const idemKey = `idem-order-${crypto.randomUUID()}`;
    const zoneOrderBody = makeOrderBody([{ productId: 1, quantity: 1 }], {
      area: "Uttara",
      district: "Dhaka",
      zoneId: "dhaka-uttara",
    });

    const firstOrder = await api("/api/v1/orders", {
      method: "POST",
      headers: { "Idempotency-Key": idemKey },
      body: zoneOrderBody,
    });
    assert.equal(firstOrder.status, 201);
    assert.equal(firstOrder.data.deliveryZoneId, "dhaka-uttara");
    assert.equal(firstOrder.data.deliveryZoneName, "Uttara · Airport");
    assert.equal(firstOrder.data.deliveryFee, 100);

    // Replaying the exact same Idempotency-Key returns the original order with Idempotency-Replayed header
    const replayedOrder = await api("/api/v1/orders", {
      method: "POST",
      headers: { "Idempotency-Key": idemKey },
      body: zoneOrderBody,
    });
    assert.equal(replayedOrder.status, 201);
    assert.equal(replayedOrder.headers.get("idempotency-replayed"), "true");
    assert.equal(replayedOrder.data.orderNumber, firstOrder.data.orderNumber);

    // Reusing the same Idempotency-Key for a different payload returns 409 Conflict
    const conflictOrder = await api("/api/v1/orders", {
      method: "POST",
      headers: { "Idempotency-Key": idemKey },
      body: makeOrderBody([{ productId: 1, quantity: 2 }], { zoneId: "dhaka-uttara" }),
    });
    assert.equal(conflictOrder.status, 409);

    // Malformed Idempotency-Key returns 400 Bad Request
    const badIdem = await api("/api/v1/orders", {
      method: "POST",
      headers: { "Idempotency-Key": "short" },
      body: zoneOrderBody,
    });
    assert.equal(badIdem.status, 400);

    // Invalid zoneId is rejected cleanly with 400 ValidationProblem
    const invalidZone = await api("/api/v1/orders", {
      method: "POST",
      body: makeOrderBody([{ productId: 1, quantity: 1 }], { zoneId: "dhaka-unknown-zone" }),
    });
    assert.equal(invalidZone.status, 400);

    // Admin can dynamically update a special zone fee & toggle active status, invalidating /api/v1/hub ETag
    const patchedHub = await api("/api/v1/admin/hub/zones/dhaka-uttara", {
      method: "PATCH",
      token: adminToken,
      body: { deliveryFee: 110, active: false },
    });
    assert.equal(patchedHub.status, 200);
    const updatedUttara = patchedHub.data.zones.find((z: { id: string }) => z.id === "dhaka-uttara");
    assert.equal(updatedUttara.deliveryFee, 110);
    assert.equal(updatedUttara.active, false);

    // Hub ETag changed after mutation
    const hubAfterPatch = await api("/api/v1/hub", { headers: { "If-None-Match": hubEtag } });
    assert.equal(hubAfterPatch.status, 200);
    assert.notEqual(hubAfterPatch.headers.get("etag"), hubEtag);

    // Paused zone cannot accept new orders
    const pausedZoneOrder = await api("/api/v1/orders", {
      method: "POST",
      body: makeOrderBody([{ productId: 1, quantity: 1 }], { zoneId: "dhaka-uttara" }),
    });
    assert.equal(pausedZoneOrder.status, 400);

    // Re-enable zone and restore fee
    const restoredHub = await api("/api/v1/admin/hub/zones/dhaka-uttara", {
      method: "PATCH",
      token: adminToken,
      body: { deliveryFee: 100, active: true },
    });
    assert.equal(restoredHub.status, 200);
  });
});

// ---------------------------------------------------------------------------
// Future multi-hub rollout flag (ENABLE_MULTI_HUB=true)
// ---------------------------------------------------------------------------

describe("ZipGrip server — future multi-hub feature flag", () => {
  let server: RunningServer;

  before(async () => {
    server = await startServer({
      mode: "prod",
      env: { JWT_SIGNING_KEY: JWT_KEY, ENABLE_MULTI_HUB: "true" },
    });
  });

  after(async () => {
    await server.stop();
  });

  it("enables multi_hub_enabled dynamically when ENABLE_MULTI_HUB=true", async () => {
    const ready = await call(server.baseUrl, "/health/ready", { tenant: null });
    assert.equal(ready.status, 200);
    assert.equal(ready.data.multiHubEnabled, true);

    const cfg = await call(server.baseUrl, "/api/v1/tenants/zipgrip-dhaka/config", { tenant: null });
    assert.equal(cfg.status, 200);
    assert.equal(cfg.data.features.multi_hub_enabled, true);
  });
});

// ---------------------------------------------------------------------------
// Permanent PostgreSQL persistence, schema/index verification & restart test
// ---------------------------------------------------------------------------

describe("ZipGrip server — permanent PostgreSQL persistence and schema audit", () => {
  let server: RunningServer;
  let pgDir: string;
  const pgEnv = () => ({
    JWT_SIGNING_KEY: JWT_KEY,
    ADMIN_BOOTSTRAP_TOKEN: BOOTSTRAP_TOKEN,
    PGDATA_DIR: pgDir,
  });

  before(async () => {
    pgDir = fs.mkdtempSync(path.join(os.tmpdir(), "zipgrip-pgdata-"));
    server = await startServer({ mode: "prod", env: pgEnv() });
  });

  after(async () => {
    await server.stop();
    fs.rmSync(pgDir, { recursive: true, force: true });
  });

  it("persists users, Dhaka zone orders, overrides, and idempotency keys permanently across restarts", async () => {
    const api = <T = any>(pathname: string, opts: CallOptions = {}) =>
      call<T>(server.baseUrl, pathname, opts);

    // 1. Live PostgreSQL readiness check
    let r = await api("/health/ready", { tenant: null });
    assert.equal(r.status, 200);
    assert.equal(r.data.database.engine, "postgresql");
    assert.equal(r.data.database.mode, "pglite-disk");
    assert.equal(r.data.database.status, "ok");
    assert.equal(typeof r.data.database.latencyMs, "number");

    // 2. Bootstrap admin and inspect live PostgreSQL schema & indexes
    r = await api("/api/v1/admin/bootstrap", {
      method: "POST",
      body: {
        fullName: "PG Owner",
        email: "pg-owner@zipgrip.test",
        password: "PgOwnerPass123",
        bootstrapToken: BOOTSTRAP_TOKEN,
      },
    });
    assert.equal(r.status, 201);
    const adminToken = r.data.accessToken as string;

    r = await api("/api/v1/admin/database", { token: adminToken });
    assert.equal(r.status, 200);
    assert.equal(r.data.engine, "postgresql");
    assert.equal(r.data.mode, "pglite-disk");
    assert.match(r.data.version, /PostgreSQL/i);
    assert.ok(r.data.tableCount >= 18, `expected >= 18 normalized tables, got ${r.data.tableCount}`);
    assert.ok(r.data.indexCount >= 25, `expected >= 25 PostgreSQL indexes, got ${r.data.indexCount}`);
    assert.ok(
      r.data.migrations.some((m: { version: string }) => m.version === "001_initial_postgresql_schema")
    );
    assert.equal(r.data.rowCounts.products, 42);
    assert.equal(r.data.rowCounts.delivery_zones, 9);

    // 3. Register a customer, place an idempotent Dhaka special-zone order, and update zone + product
    const email = `pg-shopper-${Date.now()}@zipgrip.test`;
    r = await api("/api/v1/auth/register", {
      method: "POST",
      body: { fullName: "PG Shopper", email, password: "PgShopper123" },
    });
    assert.equal(r.status, 201);
    const shopperToken = r.data.accessToken as string;

    const idemKey = `pg-idem-${crypto.randomUUID()}`;
    const orderPayload = makeOrderBody([{ productId: 1, quantity: 2 }], {
      area: "Dhanmondi",
      district: "Dhaka",
      zoneId: "dhaka-dhanmondi",
    });
    r = await api("/api/v1/orders", {
      method: "POST",
      token: shopperToken,
      headers: { "Idempotency-Key": idemKey },
      body: orderPayload,
    });
    assert.equal(r.status, 201);
    const orderNumber = r.data.orderNumber as string;
    assert.equal(r.data.deliveryZoneId, "dhaka-dhanmondi");

    // Admin updates Dhaka Mirpur zone fee & product 9 price
    r = await api("/api/v1/admin/hub/zones/dhaka-mirpur", {
      method: "PATCH",
      token: adminToken,
      body: { deliveryFee: 95 },
    });
    assert.equal(r.status, 200);

    r = await api("/api/v1/admin/products/9", {
      method: "PATCH",
      token: adminToken,
      body: { price: 1250, tag: "PG Persisted" },
    });
    assert.equal(r.status, 200);

    // Allow post-response idempotency debounce (150ms) to flush cleanly to PostgreSQL before restart
    await sleep(400);

    // 4. Full server restart against the same permanent PGDATA_DIR
    await server.stop();
    server = await startServer({ mode: "prod", env: pgEnv() });
    assert.match(server.output(), /Loaded persisted PostgreSQL state/);

    // 5. Verify EVERY record survived permanently in PostgreSQL
    r = await api(`/api/v1/orders/${orderNumber}`);
    assert.equal(r.status, 200);
    assert.equal(r.data.deliveryZoneId, "dhaka-dhanmondi");
    assert.equal(r.data.items.length, 1);
    assert.equal(r.data.items[0].quantity, 2);

    // Replaying the same Idempotency-Key after restart returns the original order without duplicating it
    r = await api("/api/v1/orders", {
      method: "POST",
      token: shopperToken,
      headers: { "Idempotency-Key": idemKey },
      body: orderPayload,
    });
    assert.equal(r.status, 201);
    assert.equal(r.headers.get("idempotency-replayed"), "true");
    assert.equal(r.data.orderNumber, orderNumber);

    // Product override & Dhaka zone override survived restart
    r = await api("/api/v1/products/9");
    assert.equal(r.status, 200);
    assert.equal(r.data.price, 1250);
    assert.equal(r.data.tag, "PG Persisted");

    r = await api("/api/v1/hub");
    assert.equal(r.status, 200);
    const mirpur = r.data.zones.find((z: { id: string }) => z.id === "dhaka-mirpur");
    assert.equal(mirpur.deliveryFee, 95);

    // Registered user can still log in after restart
    r = await api("/api/v1/auth/login", {
      method: "POST",
      body: { email, password: "PgShopper123" },
    });
    assert.equal(r.status, 200);
  });
});

// ---------------------------------------------------------------------------
// Production hardening without optional secrets
// ---------------------------------------------------------------------------

describe("ZipGrip server — production defaults without optional secrets", () => {
  let server: RunningServer;

  before(async () => {
    server = await startServer({ mode: "prod", env: { JWT_SIGNING_KEY: JWT_KEY } });
  });

  after(async () => {
    await server.stop();
  });

  const api = <T = any>(pathname: string, opts: CallOptions = {}) =>
    call<T>(server.baseUrl, pathname, opts);

  it("does not seed the demo account or allow open admin bootstrap", async () => {
    let r = await api("/api/v1/auth/login", {
      method: "POST",
      body: { email: "amina@zipgrip.com", password: "StrongPass123!" },
    });
    assert.equal(r.status, 401, "demo credentials must not work in production unless DEMO_USER_PASSWORD is set");

    r = await api("/api/v1/admin/bootstrap-status");
    assert.equal(r.status, 200);
    assert.equal(r.data.adminConfigured, false);
    assert.equal(r.data.bootstrapAllowed, false);
    assert.equal(r.data.bootstrapTokenRequired, false);

    r = await api("/api/v1/admin/bootstrap", {
      method: "POST",
      body: { fullName: "Owner", email: "owner@zipgrip.test", password: "OwnerPass123" },
    });
    assert.equal(r.status, 403);

    // Registration still works, but a new customer has no admin access.
    r = await api("/api/v1/auth/register", {
      method: "POST",
      body: { fullName: "Fresh Customer", email: `fresh+${Date.now()}@zipgrip.test`, password: "FreshPass123" },
    });
    assert.equal(r.status, 201);
    r = await api("/api/v1/admin/overview", { token: r.data.accessToken });
    assert.equal(r.status, 403);
  });
});

describe("ZipGrip server — production with environment-seeded administrator", () => {
  let server: RunningServer;

  before(async () => {
    server = await startServer({
      mode: "prod",
      env: {
        JWT_SIGNING_KEY: JWT_KEY,
        ADMIN_EMAIL: "env-owner@zipgrip.test",
        ADMIN_PASSWORD: "EnvOwnerPass123",
      },
    });
  });

  after(async () => {
    await server.stop();
  });

  it("seeds the admin from ADMIN_EMAIL/ADMIN_PASSWORD and closes bootstrap", async () => {
    let r = await call(server.baseUrl, "/api/v1/admin/bootstrap-status");
    assert.equal(r.status, 200);
    assert.equal(r.data.adminConfigured, true);
    assert.equal(r.data.envOverride, true);
    assert.equal(r.data.bootstrapAllowed, false);

    r = await call(server.baseUrl, "/api/v1/admin/bootstrap", {
      method: "POST",
      body: { fullName: "Other Owner", email: "other@zipgrip.test", password: "OtherPass123" },
    });
    assert.equal(r.status, 409);

    r = await call(server.baseUrl, "/api/v1/auth/login", {
      method: "POST",
      body: { email: "env-owner@zipgrip.test", password: "EnvOwnerPass123" },
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.role, "admin");
    r = await call(server.baseUrl, "/api/v1/admin/overview", { token: r.data.accessToken });
    assert.equal(r.status, 200);
    assert.equal(r.data.roleCounts.admin, 1);
  });
});

// ---------------------------------------------------------------------------
// Development mode (Vite middleware + local demo account)
// ---------------------------------------------------------------------------

describe("ZipGrip server — development mode", () => {
  let server: RunningServer;

  before(async () => {
    server = await startServer({ mode: "dev" });
  });

  after(async () => {
    await server.stop();
  });

  const api = <T = any>(pathname: string, opts: CallOptions = {}) =>
    call<T>(server.baseUrl, pathname, opts);

  it("serves the Vite-powered SPA, seeds the demo account and allows local bootstrap", async () => {
    const htmlHeaders = { Accept: "text/html" };
    const root = await api("/", { tenant: null, headers: htmlHeaders });
    assert.equal(root.status, 200);
    assert.match(root.headers.get("content-type") ?? "", /text\/html/);
    assert.match(root.text, /@vite\/client/, "dev mode should inject the Vite client");
    assert.match(root.text, /\/fonts\/instrument-sans-latin\.woff2/);
    assert.doesNotMatch(root.text, /fonts\.(googleapis|gstatic)\.com/);

    const deepLink = await api("/product/1", { tenant: null, headers: htmlHeaders });
    assert.equal(deepLink.status, 200);
    assert.match(deepLink.text, /@vite\/client/);

    const login = await api("/api/v1/auth/login", {
      method: "POST",
      body: { email: "amina@zipgrip.com", password: "StrongPass123!" },
    });
    assert.equal(login.status, 200);
    assert.equal(login.data.userId, "usr_amina");

    const boot = await api("/api/v1/admin/bootstrap-status");
    assert.equal(boot.status, 200);
    assert.equal(boot.data.bootstrapAllowed, true);
    assert.equal(boot.data.bootstrapTokenRequired, false);

    const products = await api("/api/v1/products");
    assert.equal(products.status, 200);
    assert.ok(products.data.length > 0);

    const missingAsset = await api("/assets/does-not-exist.js", { tenant: null });
    assert.equal(missingAsset.status, 404);
  });
});

// ---------------------------------------------------------------------------
// Rate limiting & proxy trust
// ---------------------------------------------------------------------------

describe("ZipGrip server — auth rate limiting and proxy trust", () => {
  let direct: RunningServer;
  let proxied: RunningServer;

  before(async () => {
    direct = await startServer({ mode: "prod", env: { JWT_SIGNING_KEY: JWT_KEY } });
    proxied = await startServer({
      mode: "prod",
      env: { JWT_SIGNING_KEY: JWT_KEY, TRUST_PROXY: "1" },
    });
  });

  after(async () => {
    await direct.stop();
    await proxied.stop();
  });

  it("blocks credential stuffing after 30 attempts even when X-Forwarded-For is rotated", async () => {
    const api = <T = any>(pathname: string, opts: CallOptions = {}) =>
      call<T>(direct.baseUrl, pathname, opts);

    for (let i = 0; i < 30; i += 1) {
      const r = await api("/api/v1/auth/login", {
        method: "POST",
        headers: { "X-Forwarded-For": `10.0.${i}.${(i * 7) % 250}` },
        body: { email: "nobody@zipgrip.test", password: "WrongPass123" },
      });
      assert.equal(r.status, 401, `attempt ${i + 1} should reach the handler`);
    }

    const blocked = await api("/api/v1/auth/login", {
      method: "POST",
      headers: { "X-Forwarded-For": "203.0.113.77" },
      body: { email: "nobody@zipgrip.test", password: "WrongPass123" },
    });
    assert.equal(blocked.status, 429);
    assert.match(blocked.headers.get("content-type") ?? "", /application\/problem\+json/);
    assert.ok(Number(blocked.headers.get("retry-after")) > 0);

    // Spoofing a different forwarded IP does not reset the limiter on a direct connection.
    const stillBlocked = await api("/api/v1/auth/login", {
      method: "POST",
      headers: { "X-Forwarded-For": "198.51.100.200" },
      body: { email: "amina@zipgrip.com", password: "StrongPass123!" },
    });
    assert.equal(stillBlocked.status, 429);

    // Non-sensitive read endpoints keep working.
    const products = await api("/api/v1/products");
    assert.equal(products.status, 200);
    const boot = await api("/api/v1/admin/bootstrap-status");
    assert.equal(boot.status, 200);
  });

  it("uses the forwarded client IP only when TRUST_PROXY is configured", async () => {
    const api = <T = any>(pathname: string, opts: CallOptions = {}) =>
      call<T>(proxied.baseUrl, pathname, opts);

    const clientA = { "X-Forwarded-For": "203.0.113.10" };
    const clientB = { "X-Forwarded-For": "203.0.113.11" };

    for (let i = 0; i < 30; i += 1) {
      const r = await api("/api/v1/auth/login", {
        method: "POST",
        headers: clientA,
        body: { email: "nobody@zipgrip.test", password: "WrongPass123" },
      });
      assert.equal(r.status, 401);
    }
    let r = await api("/api/v1/auth/login", {
      method: "POST",
      headers: clientA,
      body: { email: "nobody@zipgrip.test", password: "WrongPass123" },
    });
    assert.equal(r.status, 429, "client A is limited");

    r = await api("/api/v1/auth/login", {
      method: "POST",
      headers: clientB,
      body: { email: "nobody@zipgrip.test", password: "WrongPass123" },
    });
    assert.equal(r.status, 401, "a different forwarded client keeps its own bucket");

    // With TRUST_PROXY=1 the forwarded proto/host are honoured for OAuth callbacks.
    r = await api("/api/v1/auth/oauth/providers", {
      headers: {
        "X-Forwarded-Host": "shop.zipgrip.example",
        "X-Forwarded-Proto": "https",
      },
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.callbackUrl, "https://shop.zipgrip.example/auth/callback");
  });
});

// ---------------------------------------------------------------------------
// Opt-in Render/QA role test accounts (ENABLE_TEST_ACCOUNTS=true)
// ---------------------------------------------------------------------------

describe("ZipGrip server — opt-in role test accounts (ENABLE_TEST_ACCOUNTS)", () => {
  let enabledServer: RunningServer;
  let disabledServer: RunningServer;

  before(async () => {
    enabledServer = await startServer({
      mode: "prod",
      env: {
        JWT_SIGNING_KEY: JWT_KEY,
        ENABLE_TEST_ACCOUNTS: "true",
        TEST_USERS_PASSWORD: "ZipGripDemo2026!",
      },
    });
    disabledServer = await startServer({
      mode: "prod",
      env: {
        JWT_SIGNING_KEY: JWT_KEY,
      },
    });
  });

  after(async () => {
    await Promise.all([enabledServer.stop(), disabledServer.stop()]);
  });

  it("exposes and authenticates all four user roles when ENABLE_TEST_ACCOUNTS=true and hides them otherwise", async () => {
    const offRes = await call(disabledServer.baseUrl, "/api/v1/auth/test-accounts");
    assert.equal(offRes.status, 200);
    assert.equal(offRes.data.enabled, false);
    assert.deepEqual(offRes.data.accounts, []);

    const onRes = await call(enabledServer.baseUrl, "/api/v1/auth/test-accounts");
    assert.equal(onRes.status, 200);
    assert.equal(onRes.data.enabled, true);
    assert.equal(onRes.data.accounts.length, 4);
    assert.deepEqual(
      onRes.data.accounts.map((a: { role: string }) => a.role),
      ["customer", "support", "manager", "admin"]
    );

    for (const acc of onRes.data.accounts as Array<{
      role: string;
      email: string;
      password: string;
    }>) {
      const login = await call(enabledServer.baseUrl, "/api/v1/auth/login", {
        method: "POST",
        body: { email: acc.email, password: acc.password },
      });
      assert.equal(login.status, 200, `${acc.role} test login should succeed`);
      assert.equal(login.data.role, acc.role);
      assert.equal(login.data.email, acc.email);
      if (acc.role === "admin") {
        assert.ok(login.data.permissions.includes("users:update_role"));
      } else if (acc.role === "manager") {
        assert.ok(login.data.permissions.includes("catalog:write"));
        assert.ok(!login.data.permissions.includes("users:update_role"));
      } else if (acc.role === "support") {
        assert.ok(login.data.permissions.includes("orders:update_status"));
        assert.ok(!login.data.permissions.includes("catalog:write"));
      } else {
        assert.deepEqual(login.data.permissions, []);
      }
    }
  });

  it("enforces Team CRUD safety guards, suspended login block, live stock adjustments, and append-only audit logs", async () => {
    const adminLogin = await call(enabledServer.baseUrl, "/api/v1/auth/login", {
      method: "POST",
      body: { email: "admin@zipgrip.com", password: "ZipGripDemo2026!" },
    });
    assert.equal(adminLogin.status, 200);
    const adminToken = adminLogin.data.accessToken as string;
    const adminId = adminLogin.data.userId as string;

    const supportLogin = await call(enabledServer.baseUrl, "/api/v1/auth/login", {
      method: "POST",
      body: { email: "support@zipgrip.com", password: "ZipGripDemo2026!" },
    });
    const supportToken = supportLogin.data.accessToken as string;

    // Support sees support-scoped SLA cards and cannot adjust stock or manage team
    const supportOverview = await call(enabledServer.baseUrl, "/api/v1/admin/overview", {
      token: supportToken,
    });
    assert.equal(supportOverview.status, 200);
    assert.equal(supportOverview.data.slaScope, "support");
    assert.equal(supportOverview.data.slaMetrics.length, 4);

    const supportStockDeny = await call(enabledServer.baseUrl, "/api/v1/admin/products/1/stock", {
      method: "POST",
      token: supportToken,
      body: { mode: "delta", quantity: 1, reason: "Restock" },
    });
    assert.equal(supportStockDeny.status, 403);

    // Admin creates a new member with capability override
    const created = await call(enabledServer.baseUrl, "/api/v1/admin/users", {
      method: "POST",
      token: adminToken,
      body: {
        fullName: "Mahmudul Hasan",
        email: "mahmud.ops@zipgrip.com",
        role: "support",
        status: "active",
        password: "StaffUser2026!",
        capabilityOverrides: ["inventory.write"],
      },
    });
    assert.equal(created.status, 201);
    const newUserId = created.data.userId as string;
    assert.ok(created.data.permissions.includes("inventory.write"));

    // Safety guard: self-delete & self-suspend blocked with 409
    const selfDel = await call(enabledServer.baseUrl, `/api/v1/admin/users/${adminId}`, {
      method: "DELETE",
      token: adminToken,
    });
    assert.equal(selfDel.status, 409);

    const selfSuspend = await call(enabledServer.baseUrl, `/api/v1/admin/users/${adminId}`, {
      method: "PATCH",
      token: adminToken,
      body: { status: "suspended" },
    });
    assert.equal(selfSuspend.status, 409);

    // Suspend newly created user -> login rejected with 403
    const suspended = await call(enabledServer.baseUrl, `/api/v1/admin/users/${newUserId}`, {
      method: "PATCH",
      token: adminToken,
      body: { status: "suspended", reason: "Temporary leave" },
    });
    assert.equal(suspended.status, 200);
    assert.equal(suspended.data.status, "suspended");

    const blockedLogin = await call(enabledServer.baseUrl, "/api/v1/auth/login", {
      method: "POST",
      body: { email: "mahmud.ops@zipgrip.com", password: "StaffUser2026!" },
    });
    assert.equal(blockedLogin.status, 403);

    // Live stock adjustment requires valid reason and records audit log
    const badStock = await call(enabledServer.baseUrl, "/api/v1/admin/products/1/stock", {
      method: "POST",
      token: adminToken,
      body: { mode: "set", quantity: 10, reason: "InvalidReason" },
    });
    assert.equal(badStock.status, 400);

    const stockOk = await call(enabledServer.baseUrl, "/api/v1/admin/products/1/stock", {
      method: "POST",
      token: adminToken,
      body: { mode: "set", quantity: 3, lowStockThreshold: 6, reason: "Correction", note: "Cycle count" },
    });
    assert.equal(stockOk.status, 200);
    assert.equal(stockOk.data.onHandQty, 3);
    assert.equal(stockOk.data.stockStatus, "low_stock");

    // Delete newly created user & verify audit trail captured every mutation
    const deleted = await call(enabledServer.baseUrl, `/api/v1/admin/users/${newUserId}`, {
      method: "DELETE",
      token: adminToken,
      body: { reason: "Cleanup test account" },
    });
    assert.equal(deleted.status, 200);

    const audit = await call(enabledServer.baseUrl, "/api/v1/admin/audit-logs", {
      token: adminToken,
    });
    assert.equal(audit.status, 200);
    const actions = (audit.data.entries as Array<{ action: string }>).map((e) => e.action);
    assert.ok(actions.includes("user.created"));
    assert.ok(actions.includes("user.suspended"));
    assert.ok(actions.includes("inventory.adjusted"));
    assert.ok(actions.includes("user.deleted"));
  });
});
