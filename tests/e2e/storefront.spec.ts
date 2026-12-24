import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const VIEWPORTS = [
  { name: "mobile-375", width: 375, height: 812 },
  { name: "tablet-768", width: 768, height: 1024 },
  { name: "desktop-1280", width: 1280, height: 720 },
] as const;

const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** Console/page errors that are expected in this environment and must not fail a test. */
const DEFAULT_CONSOLE_ALLOW = [/fonts\.googleapis\.com/i, /fonts\.gstatic\.com/i, /favicon\.ico/i];

function trackPageErrors(page: Page, allowConsole: RegExp[] = []) {
  const issues: string[] = [];
  const allow = [...DEFAULT_CONSOLE_ALLOW, ...allowConsole];
  page.on("pageerror", (err) => issues.push(`pageerror: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    if (allow.some((re) => re.test(text))) return;
    issues.push(`console.error: ${text}`);
  });
  return issues;
}

async function expectNoHorizontalOverflow(page: Page, label: string) {
  const metrics = await page.evaluate(() => {
    const vw = window.innerWidth;
    const offenders = Array.from(document.querySelectorAll<HTMLElement>("body *"))
      .filter((el) => {
        const style = window.getComputedStyle(el);
        if (style.position === "fixed" || style.visibility === "hidden") return false;
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && (rect.right > vw + 1 || rect.left < -1);
      })
      .slice(0, 5)
      .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 48)}`);
    return {
      docScrollWidth: document.documentElement.scrollWidth,
      docClientWidth: document.documentElement.clientWidth,
      bodyScrollWidth: document.body.scrollWidth,
      innerWidth: vw,
      offenders,
    };
  });

  expect(
    metrics.docScrollWidth,
    `${label}: documentElement overflows horizontally (${JSON.stringify(metrics)})`
  ).toBeLessThanOrEqual(metrics.docClientWidth);
  expect(
    metrics.bodyScrollWidth,
    `${label}: body overflows horizontally (${JSON.stringify(metrics)})`
  ).toBeLessThanOrEqual(metrics.innerWidth + 1);
}

/** Scrolls each not-yet-loaded image into view (so native lazy-loading fires) and requires every image to decode. */
async function expectAllImagesDecoded(page: Page, label: string) {
  await expect
    .poll(
      async () => {
        await page.evaluate(async () => {
          const pending = Array.from(document.images).filter(
            (img) => !(img.complete && img.naturalWidth > 0)
          );
          for (const img of pending) {
            img.scrollIntoView({ block: "center" });
            await new Promise((resolve) => window.setTimeout(resolve, 150));
          }
        });
        return page.evaluate(() =>
          Array.from(document.images)
            .filter((img) => !(img.complete && img.naturalWidth > 0))
            .map((img) => img.currentSrc || img.src || "(no src)")
        );
      },
      {
        message: `${label}: images that failed to load`,
        timeout: 20_000,
        intervals: [250, 400, 600, 800, 1000],
      }
    )
    .toEqual([]);
  await page.evaluate(() => window.scrollTo(0, 0));
}

function formatViolations(violations: Awaited<ReturnType<AxeBuilder["analyze"]>>["violations"]) {
  return violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    help: v.help,
    nodes: v.nodes.slice(0, 8).map((n) => `${n.target.join(" ")}${n.any?.[0]?.message ? ` — ${n.any[0].message}` : ""}`),
  }));
}

// ---------------------------------------------------------------------------
// Phase 4 — responsive, media, accessibility at the three required viewports
// ---------------------------------------------------------------------------

test.describe("Responsive storefront, local media, and WCAG AA", () => {
  for (const vp of VIEWPORTS) {
    test(`Home, catalog, and product pages hold up at ${vp.name}`, async ({ page }) => {
      const issues = trackPageErrors(page);
      const assetResponses: { path: string; status: number; contentType: string }[] = [];
      page.on("response", (res) => {
        const url = new URL(res.url());
        if (
          url.origin === "http://localhost:3000" &&
          url.pathname.startsWith("/assets/") &&
          url.pathname.endsWith(".webp")
        ) {
          assetResponses.push({
            path: url.pathname,
            status: res.status(),
            contentType: res.headers()["content-type"] ?? "",
          });
        }
      });

      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto("/", { waitUntil: "networkidle" });

      // Hero, brand wordmark, and above-the-fold primary CTA.
      await expect(page.getByRole("heading", { level: 1 })).toContainText("Dhaka Metro");
      await expect(
        page.getByRole("link", { name: "ZIPGRIP.DELIVERY Home" }).first()
      ).toContainText("ZIPGRIP");
      const cta = page.getByTestId("hero-primary-cta");
      await expect(cta).toBeVisible();
      const ctaBox = await cta.boundingBox();
      expect(ctaBox, "hero CTA has a layout box").not.toBeNull();
      expect(ctaBox!.y + ctaBox!.height).toBeLessThanOrEqual(vp.height);

      // Keyboard skip link jumps to the main landmark.
      await page.keyboard.press("Tab");
      const skipLink = page.getByRole("link", { name: "Skip to main content" });
      await expect(skipLink).toBeFocused();
      await page.keyboard.press("Enter");
      await expect
        .poll(() => page.evaluate(() => document.activeElement?.id))
        .toBe("main-content");

      // Home: zero horizontal overflow, every image decodes.
      await expectNoHorizontalOverflow(page, `${vp.name} /`);
      await expectAllImagesDecoded(page, `${vp.name} /`);
      await expect(page.getByTestId("shop-product-grid")).toHaveCount(0);

      // Catalog: overflow + images + live count.
      await page.goto("/shop", { waitUntil: "networkidle" });
      await expect(page.getByTestId("result-count")).toHaveText("21 products to discover");
      await expectNoHorizontalOverflow(page, `${vp.name} /shop`);
      await expectAllImagesDecoded(page, `${vp.name} /shop`);

      // Product detail: overflow + hero image + add-to-bag control.
      await page.goto("/product/1", { waitUntil: "networkidle" });
      await expect(
        page.getByRole("heading", { level: 1, name: "Dutch Process Cocoa Powder" })
      ).toBeVisible();
      await expectNoHorizontalOverflow(page, `${vp.name} /product/1`);
      await expectAllImagesDecoded(page, `${vp.name} /product/1`);

      // Every self-hosted product/category/editorial/bundle image requested by the app is a WebP
      // (200 on first fetch, 304 when the browser revalidates its cache).
      expect(assetResponses.length).toBeGreaterThan(0);
      for (const asset of assetResponses) {
        expect([200, 304], `asset ${asset.path} status`).toContain(asset.status);
        if (asset.status === 200) {
          expect(asset.contentType, `asset ${asset.path}`).toContain("image/webp");
        }
      }

      // WCAG AA audit on the home page.
      await page.goto("/", { waitUntil: "networkidle" });
      const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
      expect(formatViolations(results.violations)).toEqual([]);

      expect(issues).toEqual([]);
    });
  }

  test("Home renders the real API catalog, bundles flag, and per-tenant bags", async ({ page }) => {
    const issues = trackPageErrors(page);
    await page.goto("/", { waitUntil: "networkidle" });

    // Featured products come from GET /api/v1/products (slugs resolve to tenant-scoped ids).
    const featuredLink = page.getByRole("link", { name: "Dutch Process Cocoa Powder", exact: true });
    await expect(featuredLink).toBeVisible();
    await expect(featuredLink).toHaveAttribute("href", "/product/1");

    // Dhaka has bundles_enabled = true: 3 API-driven bundles.
    const bundles = page.getByTestId("bundles-section");
    await expect(bundles).toBeVisible();
    await expect(bundles.getByRole("article")).toHaveCount(3);
    await expect(
      bundles.getByRole("heading", { name: "The Weekend Baker Trio", exact: true })
    ).toBeVisible();
    await expect(bundles).toContainText("৳2,650");
    await expect(bundles).toContainText("৳3,050");

    // Bundle adds its three products to the bag through the API-backed cart.
    const bundlePut = page.waitForResponse(
      (res) =>
        res.url().includes("/api/v1/cart") && res.request().method() === "PUT" && res.ok()
    );
    await bundles
      .getByRole("button", { name: "Add set to bag: The Weekend Baker Trio" })
      .click();
    await bundlePut;
    await expect(page.getByTestId("cart-drawer")).toBeVisible();
    await expect(page.getByTestId("bag-count")).toHaveText("3");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("cart-drawer")).toHaveCount(0);

    // Switching to Chattogram loads its config (bundles_enabled = false → section unmounts).
    await page.getByTestId("tenant-switcher").selectOption("zipgrip-chattogram");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Chattogram Hub");
    await expect(page.getByTestId("bundles-section")).toHaveCount(0);
    await expect(page.getByText("Curated sets")).toHaveCount(0);
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("zipgrip_tenant_id")))
      .toBe("zipgrip-chattogram");
    // Bags are isolated per tenant: Chattogram starts empty.
    await expect(page.getByTestId("bag-count")).toHaveText("0");

    // Switching back re-enables Dhaka's bundles.
    await page.getByTestId("tenant-switcher").selectOption("zipgrip-dhaka");
    await expect(page.getByTestId("bundles-section")).toBeVisible();
    await expect(
      page.getByTestId("bundles-section").getByRole("article")
    ).toHaveCount(3);

    expect(issues).toEqual([]);
  });

  test("Catalog filter, subcategory chip, and search call the real API", async ({ page }) => {
    const issues = trackPageErrors(page);

    const allProductsRequest = page.waitForRequest(
      (req) => req.url().includes("/api/v1/products") && req.method() === "GET"
    );
    await page.goto("/shop", { waitUntil: "networkidle" });
    expect((await allProductsRequest).headers()["x-tenant-id"]).toBe("zipgrip-dhaka");
    await expect(page.getByTestId("result-count")).toHaveText("21 products to discover");
    const grid = page.getByTestId("shop-product-grid");
    await expect(grid.getByRole("article")).toHaveCount(21);
    await expect(grid).toContainText("Celebration Hamper");

    await page.goto("/shop/momkids", { waitUntil: "networkidle" });
    await expect(page.getByTestId("result-count")).toHaveText("5 products to discover");
    await expect(page.getByRole("heading", { level: 1, name: "Mom & Kids" })).toBeVisible();

    await page.getByRole("button", { name: "Mom's Corner", exact: true }).click();
    await expect(page.getByTestId("result-count")).toHaveText("1 products to discover");
    await expect(grid.getByRole("article")).toHaveCount(1);
    await expect(grid).toContainText("Mom's Organiser Tote");
    await expect(page.getByRole("button", { name: "Mom's Corner", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true"
    );

    await page.getByRole("button", { name: "All", exact: true }).click();
    await expect(page.getByTestId("result-count")).toHaveText("5 products to discover");

    // Search is scoped to the active category (Mom & Kids has a "tote" but no "vanilla").
    await page.getByRole("searchbox", { name: "Search" }).fill("tote");
    await expect(page.getByTestId("result-count")).toHaveText("1 products to discover");
    await expect(grid.getByRole("article")).toHaveCount(1);
    await expect(grid).toContainText("Mom's Organiser Tote");
    await expect(page).toHaveURL(/\/shop\/momkids\?q=tote$/);

    // Clear search → full Mom & Kids category returns.
    await page.getByRole("searchbox", { name: "Search" }).fill("");
    await expect(page.getByTestId("result-count")).toHaveText("5 products to discover");

    // The same query at /shop (all categories) finds the pantry item.
    await page.goto("/shop?q=vanilla", { waitUntil: "networkidle" });
    await expect(page.getByRole("searchbox", { name: "Search" })).toHaveValue("vanilla");
    await expect(page.getByTestId("result-count")).toHaveText("1 products to discover");
    await expect(grid.getByRole("article")).toHaveCount(1);
    await expect(grid).toContainText("Madagascar Vanilla Extract");
    await expect(page).toHaveURL(/\/shop\?q=vanilla$/);

    expect(issues).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Cart, persisted bag, and checkout flow
// ---------------------------------------------------------------------------

test("Product detail adds to the API-backed bag and survives reload", async ({ page }) => {
  const issues = trackPageErrors(page);

  await page.goto("/product/1", { waitUntil: "networkidle" });
  await expect(
    page.getByRole("heading", { level: 1, name: "Dutch Process Cocoa Powder" })
  ).toBeVisible();
  await expect(page.getByText("৳850", { exact: true }).first()).toBeVisible();

  const firstPut = page.waitForResponse(
    (res) => res.url().includes("/api/v1/cart") && res.request().method() === "PUT" && res.ok()
  );
  await page.getByRole("button", { name: /^Add to bag/ }).click();
  expect((await firstPut).status()).toBe(200);

  const drawer = page.getByTestId("cart-drawer");
  await expect(drawer).toBeVisible();
  await expect(drawer).toContainText("Dutch Process Cocoa Powder");
  await expect(drawer).toContainText("৳850");

  const secondPut = page.waitForResponse(
    (res) => res.url().includes("/api/v1/cart") && res.request().method() === "PUT" && res.ok()
  );
  await drawer
    .getByRole("button", { name: "Increase quantity of Dutch Process Cocoa Powder" })
    .click();
  const secondPutBody = await (await secondPut).json();
  expect(secondPutBody.items).toEqual([{ productId: 1, quantity: 2 }]);

  await expect(drawer.getByText("৳1,700").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
  await expect(page.getByTestId("bag-count")).toHaveText("2");

  // Full reload: the bag is rehydrated from GET /api/v1/cart, not just localStorage.
  const cartGet = page.waitForResponse(
    (res) => res.url().includes("/api/v1/cart") && res.request().method() === "GET" && res.ok()
  );
  await page.reload({ waitUntil: "networkidle" });
  const cartBody = await (await cartGet).json();
  expect(cartBody.items).toEqual([{ productId: 1, quantity: 2 }]);

  await expect(page.getByTestId("bag-count")).toHaveText("2");
  await page.getByTestId("bag-open-btn").click();
  await expect(page.getByTestId("cart-drawer")).toContainText("৳1,700");
  await expect(page.getByTestId("cart-drawer")).toContainText("Dutch Process Cocoa Powder");

  expect(issues).toEqual([]);
});

test("Checkout validates, charges server-side pricing, posts the order, and clears the bag", async ({
  page,
}) => {
  const issues = trackPageErrors(page);

  await page.goto("/product/1", { waitUntil: "networkidle" });
  const putDone = page.waitForResponse(
    (res) => res.url().includes("/api/v1/cart") && res.request().method() === "PUT" && res.ok()
  );
  await page.getByRole("button", { name: /^Add to bag/ }).click();
  await putDone;
  await page.keyboard.press("Escape");

  await page.goto("/checkout", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { name: "Delivery and payment" })).toBeVisible();

  // Summary is computed from live product prices + tenant delivery fees.
  await expect(page.getByTestId("summary-subtotal")).toHaveText("৳850");
  await expect(page.getByTestId("summary-delivery")).toHaveText("৳80");
  await expect(page.getByTestId("summary-total")).toHaveText("৳930");

  // Only Cash on Delivery is live; online methods are visibly disabled.
  await expect(page.getByRole("radio", { name: "Cash on Delivery" })).toBeChecked();
  await expect(page.getByRole("radio", { name: /bKash/ })).toBeDisabled();
  await expect(page.getByRole("radio", { name: /Card or Online Payment/ })).toBeDisabled();

  // Delivery zone changes the fee live.
  await page.getByRole("radio", { name: /Outside Dhaka Metro/ }).check();
  await expect(page.getByTestId("summary-delivery")).toHaveText("৳130");
  await expect(page.getByTestId("summary-total")).toHaveText("৳980");
  await page.getByRole("radio", { name: /Inside Dhaka Metro/ }).check();
  await expect(page.getByTestId("summary-delivery")).toHaveText("৳80");
  await expect(page.getByTestId("summary-total")).toHaveText("৳930");

  // Invalid submit is blocked client-side with no network call.
  let orderPosts = 0;
  page.on("request", (req) => {
    if (req.url().endsWith("/api/v1/orders") && req.method() === "POST") orderPosts += 1;
  });
  await page.getByTestId("place-order-btn").click();
  await expect(page.locator("#err-name")).toHaveText("Full name is required.");
  await expect(page.locator("#err-phone")).toHaveText("Enter a valid 10+ digit mobile number.");
  await expect(page.locator("#err-address")).toHaveText("Street address is required.");
  await expect(page.locator("#err-area")).toHaveText("Area or Thana is required.");
  await expect(page.locator("#err-district")).toHaveText("Select a delivery district.");
  expect(orderPosts).toBe(0);

  await page.locator("#checkout-name").fill("Amina Rahman");
  await page.locator("#checkout-phone").fill("01712345678");
  await page.locator("#checkout-email").fill("amina@zipgrip.com");
  await page.locator("#checkout-address").fill("House 12, Road 5, Dhanmondi");
  await page.locator("#checkout-area").fill("Dhanmondi");
  await page.locator("#checkout-district").selectOption("Dhaka");

  const orderResponsePromise = page.waitForResponse(
    (res) => res.url().endsWith("/api/v1/orders") && res.request().method() === "POST"
  );
  await page.getByTestId("place-order-btn").click();
  const orderResponse = await orderResponsePromise;
  expect(orderResponse.status()).toBe(201);

  const headers = orderResponse.request().headers();
  expect(headers["x-tenant-id"]).toBe("zipgrip-dhaka");
  expect(headers["x-cart-id"]).toMatch(/^[A-Za-z0-9_-]{16,64}$/);

  const order = await orderResponse.json();
  expect(order.tenantId).toBe("zipgrip-dhaka");
  expect(order.status).toBe("Confirmed");
  expect(order.subtotal).toBe(850);
  expect(order.deliveryFee).toBe(80);
  expect(order.total).toBe(930);
  expect(order.orderNumber).toMatch(/^ZG-\d{6}$/);

  await expect(page.getByTestId("order-success")).toBeVisible();
  await expect(page.getByTestId("order-number")).toHaveText(`Order ${order.orderNumber}`);
  await expect(page.getByTestId("confirm-subtotal")).toHaveText("৳850");
  await expect(page.getByTestId("confirm-delivery")).toHaveText("৳80");
  await expect(page.getByTestId("confirm-total")).toHaveText("৳930");
  await expect(page.getByTestId("bag-count")).toHaveText("0");

  // Server cleared the persisted bag; opening the drawer shows empty state.
  await page.getByTestId("bag-open-btn").click();
  await expect(page.getByTestId("cart-drawer")).toContainText("Your bag is empty");

  // localStorage bag was cleared too.
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("zipgrip_bag_v2:zipgrip-dhaka")))
    .toBe("[]");

  expect(issues).toEqual([]);
});

// ---------------------------------------------------------------------------
// Authentication (JWT in memory + HttpOnly refresh cookie)
// ---------------------------------------------------------------------------

test("Auth modal validates, logs in, refreshes after reload, signs out, and registers", async ({
  page,
}) => {
  // The wrong-password attempt deliberately produces a 401 response; Chrome logs that as a console error.
  const issues = trackPageErrors(page, [/401 \(Unauthorized\)/]);

  await page.goto("/", { waitUntil: "networkidle" });
  await page.getByTestId("auth-open-btn").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Sign in to ZipGrip")).toBeVisible();

  // Client-side validation, and no duplicated alert banner.
  await dialog.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.locator("#auth-email-error")).toHaveText("Please enter a valid email address.");
  await expect(page.locator("#auth-password-error")).toHaveText(
    "Password must be at least 8 characters."
  );
  await expect(dialog.getByRole("alert")).toHaveCount(0);

  // Wrong password → server 401 → single alert with API detail.
  await page.locator("#auth-email").fill("amina@zipgrip.com");
  await page.locator("#auth-password").fill("WrongPass123!");
  const badLogin = page.waitForResponse(
    (res) => res.url().includes("/api/v1/auth/login") && res.status() === 401
  );
  await dialog.getByRole("button", { name: "Sign in", exact: true }).click();
  await badLogin;
  await expect(dialog.getByRole("alert")).toContainText(
    "The email address or password you entered is incorrect."
  );

  // Demo account credentials from the seeded backend.
  await page.locator("#auth-password").fill("StrongPass123!");
  const goodLogin = page.waitForResponse(
    (res) => res.url().includes("/api/v1/auth/login") && res.status() === 200
  );
  await dialog.getByRole("button", { name: "Sign in", exact: true }).click();
  const loginResponse = await goodLogin;
  expect(loginResponse.request().headers()["x-tenant-id"]).toBe("zipgrip-dhaka");
  const session = await loginResponse.json();
  expect(session.email).toBe("amina@zipgrip.com");
  expect(session.userId).toBe("usr_amina");
  expect(String(session.accessToken).split(".")).toHaveLength(3);

  // The refresh cookie is HttpOnly; JS can only see the non-sensitive profile.
  const cookies = await page.context().cookies();
  const refreshCookie = cookies.find((c) => c.name === "zipgrip_refresh");
  expect(refreshCookie, "refresh cookie is set").toBeTruthy();
  expect(refreshCookie!.httpOnly).toBe(true);
  expect(refreshCookie!.sameSite).toBe("Strict");
  expect(refreshCookie!.path).toBe("/api/v1/auth");

  await expect(dialog).toHaveCount(0);
  const signedInButton = page.getByRole("button", { name: "Amina Rahman", exact: true });
  await expect(signedInButton).toBeVisible();

  const stored = await page.evaluate(() => localStorage.getItem("zipgrip_auth_session"));
  expect(stored).not.toBeNull();
  expect(stored).not.toContain("accessToken");
  expect(stored).not.toContain("StrongPass");
  expect(JSON.parse(stored!)).toEqual({
    userId: "usr_amina",
    fullName: "Amina Rahman",
    email: "amina@zipgrip.com",
    tenantId: "zipgrip-dhaka",
  });

  // Reload: the SPA trades the HttpOnly cookie for a fresh access token.
  const refresh = page.waitForResponse(
    (res) => res.url().includes("/api/v1/auth/refresh") && res.request().method() === "POST"
  );
  await page.reload({ waitUntil: "networkidle" });
  expect((await refresh).status()).toBe(200);
  await expect(signedInButton).toBeVisible();

  // Sign out revokes the session server-side and clears local state.
  const logout = page.waitForResponse(
    (res) => res.url().includes("/api/v1/auth/logout") && res.request().method() === "POST"
  );
  await signedInButton.click();
  expect((await logout).status()).toBe(204);
  await expect(page.getByTestId("auth-open-btn")).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("zipgrip_auth_session")))
    .toBeNull();

  // Register a brand-new customer against the real API.
  await page.getByTestId("auth-open-btn").click();
  await dialog.getByRole("button", { name: "Create an account", exact: true }).click();
  await expect(dialog.getByText("Create your account")).toBeVisible();
  const email = `e2e-${Date.now()}@zipgrip.com`;
  await page.locator("#auth-name").fill("E2E Shopper");
  await page.locator("#auth-email").fill(email);
  await page.locator("#auth-password").fill("FreshPass123");
  const register = page.waitForResponse(
    (res) => res.url().includes("/api/v1/auth/register") && res.request().method() === "POST"
  );
  await dialog.getByRole("button", { name: "Create account", exact: true }).click();
  const registerResponse = await register;
  expect(registerResponse.status()).toBe(201);
  const registered = await registerResponse.json();
  expect(registered.email).toBe(email);
  expect(registered.fullName).toBe("E2E Shopper");

  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: "E2E Shopper", exact: true })).toBeVisible();

  expect(issues).toEqual([]);
});

// ---------------------------------------------------------------------------
// Accessibility audits for overlays and secondary views
// ---------------------------------------------------------------------------

test("WCAG AA audit passes for catalog, cart drawer, auth dialog, and mobile menu", async ({
  page,
}) => {
  const issues = trackPageErrors(page);
  const audit = async (label: string) => {
    const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
    expect(formatViolations(results.violations), `${label} axe violations`).toEqual([]);
  };

  await page.goto("/shop", { waitUntil: "networkidle" });
  await expect(page.getByTestId("result-count")).toHaveText("21 products to discover");
  await audit("catalog");

  // Add an item, then inspect the cart drawer overlay.
  const putDone = page.waitForResponse(
    (res) => res.url().includes("/api/v1/cart") && res.request().method() === "PUT" && res.ok()
  );
  await page.getByRole("button", { name: "Add Dutch Process Cocoa Powder to bag" }).click();
  await putDone;
  await page.getByTestId("bag-open-btn").click();
  await expect(page.getByTestId("cart-drawer")).toBeVisible();
  await audit("cart drawer");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("cart-drawer")).toHaveCount(0);

  // Auth dialog overlay.
  await page.getByTestId("auth-open-btn").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await audit("auth dialog");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // Mobile navigation sheet at 375px.
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole("button", { name: "Open navigation menu" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await audit("mobile menu");
  await expectNoHorizontalOverflow(page, "mobile menu open at 375px");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  expect(issues).toEqual([]);
});
