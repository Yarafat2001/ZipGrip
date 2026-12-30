import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const VIEWPORTS = [
  { name: "mobile-375", width: 375, height: 812 },
  { name: "tablet-768", width: 768, height: 1024 },
  { name: "desktop-1280", width: 1280, height: 720 },
] as const;

const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** Console/page errors that are expected in this environment and must not fail a test. */
const DEFAULT_CONSOLE_ALLOW = [/favicon\.ico/i];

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
        timeout: 25_000,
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
    nodes: v.nodes
      .slice(0, 8)
      .map((n) => `${n.target.join(" ")}${n.any?.[0]?.message ? ` — ${n.any[0].message}` : ""}`),
  }));
}

// ---------------------------------------------------------------------------
// Responsive storefront, local media, and WCAG AA at the three required viewports
// ---------------------------------------------------------------------------

test.describe("Responsive storefront, local media, and WCAG AA", () => {
  for (const vp of VIEWPORTS) {
    test(`Home, catalog, and product pages hold up at ${vp.name}`, async ({ page }) => {
      const issues = trackPageErrors(page);
      const assetResponses: { path: string; status: number; contentType: string }[] = [];
      page.on("response", (res) => {
        const url = new URL(res.url());
        if (url.pathname.startsWith("/assets/") && url.pathname.endsWith(".webp")) {
          assetResponses.push({
            path: url.pathname,
            status: res.status(),
            contentType: res.headers()["content-type"] ?? "",
          });
        }
      });

      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto("/", { waitUntil: "networkidle" });

      // Hero headline, brand wordmark, and above-the-fold primary CTA.
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        "For all the ways you are."
      );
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

      // Home: zero horizontal overflow, every image decodes, real API catalog is rendered.
      await expectNoHorizontalOverflow(page, `${vp.name} /`);
      await expectAllImagesDecoded(page, `${vp.name} /`);
      await expect(page.getByTestId("featured-products-section")).toBeVisible();
      await expect(page.getByTestId("shop-product-grid")).toHaveCount(0);

      // Catalog: overflow + images + live count.
      await page.goto("/shop", { waitUntil: "networkidle" });
      await expect(page.getByTestId("result-count")).toHaveText("21 products to discover");
      await expectNoHorizontalOverflow(page, `${vp.name} /shop`);
      await expectAllImagesDecoded(page, `${vp.name} /shop`);

      // Product detail: overflow + decoded imagery + add-to-bag control.
      await page.goto("/product/1", { waitUntil: "networkidle" });
      await expect(
        page.getByRole("heading", { level: 1, name: "Dutch Process Cocoa Powder" })
      ).toBeVisible();
      await expect(page.getByRole("button", { name: /^Add to bag/ })).toBeVisible();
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

  test("Home renders the real API catalog, Dhaka special zones badge, bundles, and bag", async ({
    page,
  }) => {
    const issues = trackPageErrors(page);
    await page.goto("/", { waitUntil: "networkidle" });

    // Dhaka-only special-zone operational mode: no multi-hub switcher dropdown; shows Dhaka badge.
    await expect(page.getByTestId("dhaka-zone-badge")).toBeVisible();
    await expect(page.getByTestId("dhaka-zone-badge")).toContainText("Dhaka City");
    await expect(page.getByTestId("tenant-switcher")).toHaveCount(0);

    // Featured products come from GET /api/v1/products (slugs resolve to tenant-scoped ids).
    const featuredLink = page
      .getByRole("link", { name: "Dutch Process Cocoa Powder", exact: true })
      .first();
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

    // Stale multi-city tenant ids in localStorage self-heal cleanly back to Dhaka.
    await page.evaluate(() => localStorage.setItem("zipgrip_tenant_id", "zipgrip-chattogram"));
    await page.reload({ waitUntil: "networkidle" });
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("zipgrip_tenant_id")))
      .toBe("zipgrip-dhaka");
    await expect(page.getByTestId("bundles-section")).toBeVisible();
    await expect(page.getByTestId("bag-count")).toHaveText("3");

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
    await expect(page.getByTestId("result-count")).toHaveText("1 product to discover");
    await expect(grid.getByRole("article")).toHaveCount(1);
    await expect(grid).toContainText("Mom's Organiser Tote");
    await expect(page.getByRole("button", { name: "Mom's Corner", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true"
    );

    await page.getByRole("button", { name: "All", exact: true }).click();
    await expect(page.getByTestId("result-count")).toHaveText("5 products to discover");

    // Search is scoped to the active category (Mom & Kids has a "tote" but no "vanilla").
    await page.getByRole("searchbox", { name: "Search", exact: true }).fill("tote");
    await expect(page.getByTestId("result-count")).toHaveText("1 product to discover");
    await expect(grid.getByRole("article")).toHaveCount(1);
    await expect(grid).toContainText("Mom's Organiser Tote");
    await expect(page).toHaveURL(/\/shop\/momkids\?q=tote$/);

    // Clear search → full Mom & Kids category returns.
    await page.getByRole("searchbox", { name: "Search", exact: true }).fill("");
    await expect(page.getByTestId("result-count")).toHaveText("5 products to discover");

    // The same query at /shop (all categories) finds the pantry item.
    await page.goto("/shop?q=vanilla", { waitUntil: "networkidle" });
    await expect(page.getByRole("searchbox", { name: "Search", exact: true })).toHaveValue("vanilla");
    await expect(page.getByTestId("result-count")).toHaveText("1 product to discover");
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

test("Checkout validates, applies promo + gift wrap, charges server pricing, and clears the bag", async ({
  page,
}) => {
  const issues = trackPageErrors(page);

  // Seed the bag with one Dutch Process Cocoa Powder (৳850).
  await page.goto("/product/1", { waitUntil: "networkidle" });
  const putDone = page.waitForResponse(
    (res) => res.url().includes("/api/v1/cart") && res.request().method() === "PUT" && res.ok()
  );
  await page.getByRole("button", { name: /^Add to bag/ }).click();
  await putDone;
  await expect(page.getByTestId("cart-drawer")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("cart-drawer")).toHaveCount(0);

  await page.goto("/checkout", { waitUntil: "networkidle" });
  await expect(
    page.getByRole("heading", { level: 1, name: "Delivery, gifting, and payment" })
  ).toBeVisible();

  // Summary is computed from live product prices + the selected hub special zone.
  await expect(page.getByTestId("summary-subtotal")).toHaveText("৳850");
  await expect(page.getByTestId("summary-delivery")).toHaveText("৳80");
  await expect(page.getByTestId("summary-total")).toHaveText("৳930");
  await expect(page.getByTestId("checkout-hub-summary")).toContainText("Dhaka Central Hub");
  await expect(page.locator("#checkout-district")).toHaveValue("Dhaka");

  // Only Cash on Delivery is live; online methods are visibly disabled.
  await expect(page.getByRole("radio", { name: "Cash on Delivery" })).toBeChecked();
  await expect(page.getByRole("radio", { name: /bKash/ })).toBeDisabled();
  await expect(page.getByRole("radio", { name: /Card or Online Payment/ })).toBeDisabled();

  // Dhaka special delivery zone changes the fee live.
  await expect(page.getByTestId("special-zones-list")).toBeVisible();
  await page.getByTestId("zone-option-dhaka-uttara").locator("input[type='radio']").check();
  await expect(page.getByTestId("summary-delivery")).toHaveText("৳100");
  await expect(page.getByTestId("summary-total")).toHaveText("৳950");
  await page.getByTestId("zone-option-dhaka-dhanmondi").locator("input[type='radio']").check();
  await expect(page.getByTestId("summary-delivery")).toHaveText("৳80");
  await expect(page.getByTestId("summary-total")).toHaveText("৳930");

  // Clear area so client-side validation exercises required fields with zero network calls.
  await page.locator("#checkout-area").fill("");
  let orderPosts = 0;
  page.on("request", (req) => {
    if (req.url().endsWith("/api/v1/orders") && req.method() === "POST") orderPosts += 1;
  });
  await page.getByTestId("place-order-btn").click();
  await expect(page.locator("#err-name")).toHaveText("Full name is required.");
  await expect(page.locator("#err-phone")).toHaveText("Enter a valid 10+ digit mobile number.");
  await expect(page.locator("#err-address")).toHaveText("Street address is required.");
  await expect(page.locator("#err-area")).toHaveText("Area or Thana is required.");
  expect(orderPosts).toBe(0);

  await page.locator("#checkout-name").fill("Amina Rahman");
  await page.locator("#checkout-phone").fill("01712345678");
  await page.locator("#checkout-email").fill("amina@zipgrip.com");
  await page.locator("#checkout-address").fill("House 12, Road 5, Dhanmondi");
  await page.locator("#checkout-area").fill("Dhanmondi");
  await expect(page.locator("#checkout-district")).toHaveValue("Dhaka");

  // Promo codes are validated by the server; invalid codes surface an inline alert.
  await page.getByTestId("promo-input").fill("NOTACODE");
  const invalidPromo = page.waitForResponse(
    (res) =>
      res.url().endsWith("/api/v1/coupons/validate") && res.request().method() === "POST"
  );
  await page.getByTestId("promo-apply-btn").click();
  expect((await invalidPromo).status()).toBe(200);
  await expect(page.getByTestId("promo-error")).toContainText("is not an active promo code");
  await expect(page.getByTestId("promo-applied-card")).toHaveCount(0);

  // WELCOME10: 10% off (৳85 on ৳850).
  await page.getByTestId("promo-input").fill("WELCOME10");
  const validPromo = page.waitForResponse(
    (res) =>
      res.url().endsWith("/api/v1/coupons/validate") &&
      res.request().method() === "POST" &&
      res.ok()
  );
  await page.getByTestId("promo-apply-btn").click();
  const promoBody = await (await validPromo).json();
  expect(promoBody.valid).toBe(true);
  expect(promoBody.coupon).toMatchObject({ code: "WELCOME10", discountAmount: 85 });
  await expect(page.getByTestId("promo-applied-card")).toContainText("WELCOME10");
  await expect(page.getByTestId("promo-error")).toHaveCount(0);
  await expect(page.getByTestId("summary-discount")).toContainText("৳85");
  await expect(page.getByTestId("summary-total")).toHaveText("৳845");

  // Signature Ribbon gift wrap (+৳180) with a personalised cotton card.
  await page.getByTestId("gift-option-signature_ribbon").click();
  await expect(page.getByTestId("gift-message-composer")).toBeVisible();
  await page.locator("#gift-recipient").fill("Farhana");
  await page.locator("#gift-sender").fill("Amina");
  await page.locator("#gift-message").fill("Happy birthday from all of us!");
  await expect(page.getByTestId("gift-card-preview")).toContainText("To Farhana,");
  await expect(page.getByTestId("gift-card-preview")).toContainText(
    "Happy birthday from all of us!"
  );
  await expect(page.getByTestId("gift-card-preview")).toContainText("Amina");
  await expect(page.getByTestId("summary-gift-fee")).toHaveText("৳180");
  await expect(page.getByTestId("summary-total")).toHaveText("৳1,025");

  const orderResponsePromise = page.waitForResponse(
    (res) => res.url().endsWith("/api/v1/orders") && res.request().method() === "POST"
  );
  await page.getByTestId("place-order-btn").click();
  const orderResponse = await orderResponsePromise;
  expect(orderResponse.status()).toBe(201);
  expect(orderPosts).toBe(1);

  const headers = orderResponse.request().headers();
  expect(headers["x-tenant-id"]).toBe("zipgrip-dhaka");
  expect(headers["x-cart-id"]).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
  expect(headers["idempotency-key"]).toMatch(/^ord_[A-Za-z0-9_.:-]{8,}$/);

  const order = await orderResponse.json();
  expect(order.tenantId).toBe("zipgrip-dhaka");
  expect(order.status).toBe("Confirmed");
  expect(order.deliveryZoneId).toBe("dhaka-dhanmondi");
  expect(order.deliveryZoneName).toBe("Dhanmondi · Mohammadpur");
  expect(order.subtotal).toBe(850);
  expect(order.deliveryFee).toBe(80);
  expect(order.giftWrapFee).toBe(180);
  expect(order.discountAmount).toBe(85);
  expect(order.promoCode).toBe("WELCOME10");
  expect(order.total).toBe(1025);
  expect(order.orderNumber).toMatch(/^ZG-\d{6}(-\d{3})?$/);
  expect(order.giftWrap).toMatchObject({
    style: "signature_ribbon",
    label: "Signature Ribbon Box",
    fee: 180,
    recipientName: "Farhana",
    senderName: "Amina",
    message: "Happy birthday from all of us!",
    hidePrices: true,
  });
  expect(Array.isArray(order.timeline)).toBe(true);
  expect(order.timeline.length).toBeGreaterThan(0);

  await expect(page.getByTestId("order-success")).toBeVisible();
  await expect(page.getByTestId("order-number")).toHaveText(`Order ${order.orderNumber}`);
  await expect(page.getByTestId("confirm-hub-zone")).toContainText("Dhaka Central Hub");
  await expect(page.getByTestId("confirm-zone")).toContainText("Dhanmondi · Mohammadpur");
  await expect(page.getByTestId("confirm-subtotal")).toHaveText("৳850");
  await expect(page.getByTestId("confirm-delivery")).toHaveText("৳80");
  await expect(page.getByTestId("confirm-gift-fee")).toHaveText("৳180");
  await expect(page.getByTestId("confirm-discount-row")).toContainText("WELCOME10");
  await expect(page.getByTestId("confirm-discount")).toContainText("৳85");
  await expect(page.getByTestId("confirm-total")).toHaveText("৳1,025");
  await expect(page.getByTestId("confirm-gift-card")).toContainText("Farhana");
  await expect(page.getByTestId("confirm-gift-card")).toContainText(
    "Happy birthday from all of us!"
  );
  await expect(page.getByTestId("confirm-gift-card")).toContainText("Signature Ribbon Box");
  await expect(page.getByTestId("bag-count")).toHaveText("0");

  // Server cleared the persisted bag; opening the drawer shows empty state.
  await page.getByTestId("bag-open-btn").click();
  await expect(page.getByTestId("cart-drawer")).toContainText("Your bag is empty");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("cart-drawer")).toHaveCount(0);

  // localStorage bag was cleared too.
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("zipgrip_bag_v2:zipgrip-dhaka")))
    .toBe("[]");

  expect(issues).toEqual([]);
});

// ---------------------------------------------------------------------------
// Authentication (JWT in memory + HttpOnly refresh cookie) & account dashboard
// ---------------------------------------------------------------------------

test("Auth validates, logs in, refreshes after reload, signs out, and registers", async ({
  page,
}) => {
  // The wrong-password attempt deliberately produces a 401 response; Chrome logs that as a console error.
  const issues = trackPageErrors(page, [/401 \(Unauthorized\)/]);

  await page.goto("/login", { waitUntil: "networkidle" });
  await expect(page.getByTestId("auth-page-login")).toBeVisible();
  await expect(
    page.getByRole("heading", { level: 1, name: "Sign in to ZipGrip" })
  ).toBeVisible();
  // Left showcase is driven by tenant.hub: Dhaka Central Hub + its special zones.
  await expect(page.getByTestId("auth-hub-showcase")).toBeVisible();
  await expect(page.getByTestId("auth-hub-showcase")).toContainText("Dhaka Central Hub");
  await expect(page.getByTestId("auth-hub-showcase")).toContainText("Same-day cutoff");
  await expect(page.getByTestId("auth-hub-zone-dhaka-gulshan-banani")).toContainText("Gulshan");
  await expect(page.getByTestId("auth-hub-zone-dhaka-gulshan-banani")).toContainText("৳80");
  await expect(page.getByTestId("auth-hub-zone-dhaka-uttara")).toContainText("Uttara");
  await expect(page.getByTestId("auth-hub-zone-dhaka-uttara")).toContainText("৳100");
  await expect(page.getByTestId("auth-hub-showcase")).not.toContainText("Signature Satin Parcel");
  await expect(page.getByTestId("auth-hub-showcase")).not.toContainText("Same-Day Metro Concierge");
  await expect(page.getByTestId("auth-page-login")).toContainText("ZipGrip Dhaka");
  await expect(page.getByTestId("auth-page-login")).not.toContainText("Chattogram");

  // Client-side validation, and no duplicated alert banner.
  await page.getByTestId("auth-submit-btn").click();
  await expect(page.locator("#auth-email-error")).toHaveText(
    "Please enter a valid email address."
  );
  await expect(page.locator("#auth-password-error")).toHaveText(
    "Password must be at least 8 characters."
  );
  await expect(page.getByRole("alert")).toHaveCount(0);

  // Wrong password → server 401 → inline alert with API detail.
  await page.locator("#auth-email").fill("amina@zipgrip.com");
  await page.locator("#auth-password").fill("WrongPass123!");
  const badLogin = page.waitForResponse(
    (res) => res.url().includes("/api/v1/auth/login") && res.status() === 401
  );
  await page.getByTestId("auth-submit-btn").click();
  await badLogin;
  await expect(
    page.getByRole("alert").filter({
      hasText: "The email address or password you entered is incorrect.",
    })
  ).toBeVisible();

  // Demo account credentials from the seeded backend.
  await page.locator("#auth-password").fill("StrongPass123!");
  const goodLogin = page.waitForResponse(
    (res) => res.url().includes("/api/v1/auth/login") && res.status() === 200
  );
  await page.getByTestId("auth-submit-btn").click();
  const loginResponse = await goodLogin;
  expect(loginResponse.request().headers()["x-tenant-id"]).toBe("zipgrip-dhaka");
  const session = await loginResponse.json();
  expect(session.email).toBe("amina@zipgrip.com");
  expect(session.userId).toBe("usr_amina");
  expect(String(session.accessToken).split(".")).toHaveLength(3);

  // Login navigates back to the storefront and flips the header to the profile control.
  await expect(page).toHaveURL(/\/$/);
  const profileButton = page.getByTestId("profile-open-btn");
  await expect(profileButton).toBeVisible();
  await expect(profileButton).toContainText("Amina");
  await expect(profileButton).toHaveAccessibleName(/Amina.*Amina Rahman/i);

  // The refresh cookie is HttpOnly/Lax and scoped to the auth endpoints; JS only sees the profile.
  const cookies = await page.context().cookies();
  const refreshCookie = cookies.find((c) => c.name === "zipgrip_refresh");
  expect(refreshCookie, "refresh cookie is set").toBeTruthy();
  expect(refreshCookie!.httpOnly).toBe(true);
  expect(refreshCookie!.sameSite).toBe("Lax");
  expect(refreshCookie!.path).toBe("/api/v1/auth");

  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("zipgrip_auth_session")))
    .not.toBeNull();
  const stored = await page.evaluate(() => localStorage.getItem("zipgrip_auth_session"));
  expect(stored).not.toContain("accessToken");
  expect(stored).not.toContain("refreshToken");
  expect(stored).not.toContain("StrongPass");
  const storedProfile = JSON.parse(stored!);
  expect(Object.keys(storedProfile).sort()).toEqual([
    "email",
    "fullName",
    "permissions",
    "role",
    "tenantId",
    "userId",
  ]);
  expect(storedProfile).toMatchObject({
    userId: "usr_amina",
    fullName: "Amina Rahman",
    email: "amina@zipgrip.com",
    tenantId: "zipgrip-dhaka",
    role: "customer",
  });
  expect(Array.isArray(storedProfile.permissions)).toBe(true);

  // Reload: the SPA trades the HttpOnly cookie for a fresh access token.
  const refresh = page.waitForResponse(
    (res) => res.url().includes("/api/v1/auth/refresh") && res.request().method() === "POST"
  );
  await page.reload({ waitUntil: "networkidle" });
  expect((await refresh).status()).toBe(200);
  await expect(profileButton).toBeVisible();
  await expect(profileButton).toHaveAccessibleName(/Amina.*Amina Rahman/i);

  // Profile modal: VIP tier badge, loyalty balance, quick reorder, price alerts, and actions.
  await profileButton.click();
  const profileModal = page.getByTestId("profile-modal");
  await expect(profileModal).toBeVisible();
  await expect(profileModal).toContainText("Amina Rahman");
  await expect(page.getByTestId("loyalty-rewards-widget")).toBeVisible();
  await expect(page.getByTestId("vip-tier-badge")).toContainText("1.5× Points");
  await expect(page.getByTestId("vip-tier-label")).toHaveText("Atelier Gold");
  await expect(page.getByTestId("loyalty-points-balance")).toContainText("2,450");
  await expect(page.getByTestId("profile-quick-reorder")).toBeVisible();
  await expect(page.getByTestId("profile-price-alerts")).toBeVisible();
  await expect(page.getByTestId("profile-open-dashboard-btn")).toBeVisible();
  await expect(page.getByTestId("profile-track-orders-btn")).toBeVisible();

  // Sign out revokes the session server-side, closes the modal, and clears local state.
  const logout = page.waitForResponse(
    (res) => res.url().includes("/api/v1/auth/logout") && res.request().method() === "POST"
  );
  await page.getByTestId("profile-signout-btn").click();
  expect((await logout).status()).toBe(204);
  await expect(profileModal).toHaveCount(0);
  await expect(page.getByTestId("auth-open-btn")).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("zipgrip_auth_session")))
    .toBeNull();

  // Guest CTA goes to /login; from there a brand-new customer can register against the real API.
  await page.getByTestId("auth-open-btn").click();
  await expect(page).toHaveURL(/\/login$/);
  await page.getByRole("link", { name: "Create an account", exact: true }).click();
  await expect(page).toHaveURL(/\/register$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Create your account" })
  ).toBeVisible();

  const email = `e2e-${Date.now()}@zipgrip.com`;
  await page.locator("#auth-name").fill("E2E Shopper");
  await page.locator("#auth-email").fill(email);
  await page.locator("#auth-password").fill("FreshPass123");
  await page.locator("#auth-confirm-password").fill("DifferentPass123");
  await page.getByTestId("auth-submit-btn").click();
  await expect(page.locator("#auth-confirm-password-error")).toHaveText(
    "Passwords do not match."
  );

  await page.locator("#auth-confirm-password").fill("FreshPass123");
  const register = page.waitForResponse(
    (res) => res.url().includes("/api/v1/auth/register") && res.request().method() === "POST"
  );
  await page.getByTestId("auth-submit-btn").click();
  const registerResponse = await register;
  expect(registerResponse.status()).toBe(201);
  const registered = await registerResponse.json();
  expect(registered.email).toBe(email);
  expect(registered.fullName).toBe("E2E Shopper");
  expect(registered.role).toBe("customer");

  // Registration signs the shopper in and returns them to the storefront.
  await expect(page).toHaveURL(/\/$/);
  const newProfileButton = page.getByTestId("profile-open-btn");
  await expect(newProfileButton).toBeVisible();
  await expect(newProfileButton).toHaveAccessibleName(/E2E.*E2E Shopper/i);

  // Account dashboard greets the member and exposes rewards + quick reorder.
  await page.goto("/account", { waitUntil: "networkidle" });
  await expect(page.getByTestId("account-dashboard-page")).toBeVisible();
  await expect(
    page.getByRole("heading", { level: 1, name: "Welcome back, E2E Shopper" })
  ).toBeVisible();
  await expect(page.getByTestId("dashboard-quick-reorder")).toBeVisible();
  await expect(page.getByTestId("loyalty-rewards-widget")).toBeVisible();

  expect(issues).toEqual([]);
});

// ---------------------------------------------------------------------------
// Wishlist, order tracking, and concierge
// ---------------------------------------------------------------------------

test("Wishlist toggle, header count, and wishlist page persist", async ({ page }) => {
  const issues = trackPageErrors(page);

  await page.goto("/product/8", { waitUntil: "networkidle" });
  await expect(
    page.getByRole("heading", { level: 1, name: "Everyday Leather Tote" })
  ).toBeVisible();

  const toggle = page.getByTestId("wishlist-toggle-detail");
  await expect(toggle).toHaveAttribute("aria-label", "Save Everyday Leather Tote to wishlist");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-label", "Remove Everyday Leather Tote from wishlist");
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("wishlist-count")).toHaveText("1");

  await page.goto("/wishlist", { waitUntil: "networkidle" });
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toContainText("Saved wishlist");
  await expect(heading).toContainText("(1)");
  await expect(page.getByText("Everyday Leather Tote").first()).toBeVisible();
  await expect(page.getByText("৳4,800").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Move all to bag" })).toBeVisible();

  await page.getByRole("button", { name: "Clear all" }).click();
  await expect(
    page.getByRole("heading", { level: 2, name: "Your wishlist is empty" })
  ).toBeVisible();

  expect(issues).toEqual([]);
});

test("Order tracking resolves sample deliveries and reports unknown orders", async ({ page }) => {
  // The unknown-order lookup intentionally produces a 404; Chrome logs that as a console error.
  const issues = trackPageErrors(page, [/404 \(Not Found\)/]);

  await page.goto("/", { waitUntil: "networkidle" });
  await page.getByTestId("footer-track-order-btn").click();
  await expect(page.getByTestId("order-tracking-modal")).toBeVisible();

  const samples = page.getByTestId("sample-orders-list");
  await expect(samples).toBeVisible();
  await expect(samples.getByRole("button", { name: "ZG-482190" })).toBeVisible();

  const sampleResponse = page.waitForResponse(
    (res) =>
      res.url().includes("/api/v1/orders/ZG-482190") &&
      res.request().method() === "GET" &&
      res.ok()
  );
  await samples.getByRole("button", { name: "ZG-482190" }).click();
  await sampleResponse;
  await expect(page.getByTestId("tracking-details")).toBeVisible();
  await expect(page.getByTestId("tracking-status")).toHaveText("Out for delivery");
  await expect(page.getByTestId("tracking-timeline")).toBeVisible();

  // Unknown order → friendly not-found state with the tenant name.
  await page.getByTestId("track-order-input").fill("ZG-999999");
  const notFound = page.waitForResponse(
    (res) =>
      res.url().includes("/api/v1/orders/ZG-999999") && res.request().method() === "GET"
  );
  await page.getByTestId("track-order-submit").click();
  expect((await notFound).status()).toBe(404);
  const error = page.getByTestId("tracking-error");
  await expect(error).toBeVisible();
  await expect(error).toContainText("Order not found");
  await expect(error).toContainText(
    "No order matching ZG-999999 was found under ZipGrip Dhaka."
  );

  await page.keyboard.press("Escape");
  await expect(page.getByTestId("order-tracking-modal")).toHaveCount(0);

  expect(issues).toEqual([]);
});

test("Concierge answers with grounded fallback when GEMINI_API_KEY is absent and lists guides", async ({
  page,
}) => {
  // Without GEMINI_API_KEY the chat endpoint returns 503 (with a grounded fallback payload),
  // which Chrome logs as a console error. Live-key environments return 200 instead.
  const issues = trackPageErrors(page, [/503 \(Service Unavailable\)/]);

  await page.goto("/", { waitUntil: "networkidle" });
  // The knowledge query is enabled as soon as the concierge panel opens.
  const knowledgeResponse = page.waitForResponse(
    (res) =>
      res.url().includes("/api/v1/concierge/knowledge") &&
      res.request().method() === "GET" &&
      res.ok()
  );
  await page.getByTestId("concierge-open-btn").click();
  const knowledgeBody = await (await knowledgeResponse).json();
  expect(Array.isArray(knowledgeBody.manuals)).toBe(true);
  const panel = page.getByTestId("concierge-panel");
  await expect(panel).toBeVisible();
  await expect(page.getByTestId("concierge-tab-chat")).toBeVisible();
  await expect(page.getByTestId("concierge-tab-knowledge")).toBeVisible();

  await page.getByTestId("concierge-input").fill("gift under 2000");
  const chatResponsePromise = page.waitForResponse(
    (res) => res.url().endsWith("/api/v1/concierge/chat") && res.request().method() === "POST"
  );
  await page.getByTestId("concierge-send-btn").click();
  const chatResponse = await chatResponsePromise;
  const chatStatus = chatResponse.status();
  expect([200, 503]).toContain(chatStatus);

  const messages = page.getByTestId("concierge-messages");
  await expect(messages).toContainText("gift under 2000");

  if (chatStatus === 503) {
    await expect(messages).toContainText(/Live AI generation requires .*GEMINI_API_KEY/);
    await expect(page.getByTestId("concierge-recommendations")).toBeVisible();
  } else {
    const chatBody = await chatResponse.json();
    expect(typeof chatBody.reply).toBe("string");
    expect(chatBody.reply.length).toBeGreaterThan(0);
    await expect(messages).toContainText(chatBody.reply.slice(0, 60));
  }

  // Knowledge tab shows the live product guides + availability summary loaded from the API above.
  await page.getByTestId("concierge-tab-knowledge").click();
  const knowledgePanel = page.getByTestId("concierge-knowledge-panel");
  await expect(knowledgePanel).toBeVisible();
  await expect(knowledgePanel).toContainText("Product Guides & Availability");
  await expect(knowledgePanel).toContainText("live stock for ZipGrip Dhaka");

  await page.getByTestId("concierge-close-btn").click();
  await expect(panel).toHaveCount(0);

  expect(issues).toEqual([]);
});

// ---------------------------------------------------------------------------
// Admin console (first-run claim on a fresh server, or the configured state)
// ---------------------------------------------------------------------------

test("Operations Hub claims the first administrator and exposes capability-gated tabs, SLA KPIs, stock controls, and Team CRUD", async ({ page }) => {
  const issues = trackPageErrors(page);

  await page.goto("/admin", { waitUntil: "networkidle" });
  await expect(
    page.getByRole("heading", { level: 1, name: "Operations Hub" })
  ).toBeVisible();

  const bootstrapForm = page.getByTestId("admin-bootstrap-form");
  const disabledNotice = page.getByTestId("admin-bootstrap-disabled");
  const signInRequired = page.getByRole("heading", {
    level: 2,
    name: "Sign in to continue",
    exact: true,
  });
  await expect(bootstrapForm.or(disabledNotice).or(signInRequired).first()).toBeVisible();

  let claimed = false;
  if (await bootstrapForm.isVisible()) {
    await page.locator("#admin-setup-name").fill("E2E Administrator");
    await page.locator("#admin-setup-email").fill(`admin-${Date.now()}@zipgrip.com`);
    await page.locator("#admin-setup-password").fill("AdminPass123!");
    const bootstrapResponse = page.waitForResponse(
      (res) =>
        res.url().endsWith("/api/v1/admin/bootstrap") && res.request().method() === "POST"
    );
    await page.getByRole("button", { name: "Create administrator account" }).click();
    expect((await bootstrapResponse).status()).toBe(201);
    await expect(bootstrapForm).toHaveCount(0);
    claimed = true;
  }

  const hasTabs = claimed || (await page.getByTestId("admin-tab-overview").isVisible());
  if (hasTabs) {
    await expect(page.getByTestId("profile-open-btn")).toBeVisible();
    await expect(page.getByTestId("role-sla-kpi-strip")).toBeVisible();
    await expect(page.getByTestId("admin-tab-orders")).toBeVisible();
    await expect(page.getByTestId("admin-tab-catalog")).toBeVisible();
    await expect(page.getByTestId("admin-tab-users")).toBeVisible();

    // Verify zero horizontal overflow and WCAG AA on Operations Hub across 3 viewports
    for (const vp of [
      { width: 1280, height: 720 },
      { width: 768, height: 1024 },
      { width: 375, height: 812 },
    ]) {
      await page.setViewportSize(vp);
      await expectNoHorizontalOverflow(page, `Operations Hub overview at ${vp.width}x${vp.height}`);
    }
    await page.setViewportSize({ width: 1280, height: 720 });
    const opsAxe = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
    expect(formatViolations(opsAxe.violations), "Operations Hub axe violations").toEqual([]);

    await page.getByTestId("admin-tab-overview").click();
    await expect(page.getByText("Total orders", { exact: true })).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Active accounts by role" })
    ).toBeVisible();

    await page.getByTestId("admin-tab-orders").click();
    await expect(
      page.getByRole("heading", { name: /^Storefront orders \(\d+\)$/ })
    ).toBeVisible();

    await page.getByTestId("admin-tab-catalog").click();
    await expect(
      page.getByRole("heading", { name: "Manage catalog (21 items)" })
    ).toBeVisible();
    await expect(page.getByTestId("stock-pill-1")).toBeVisible();

    // Quick-adjust stock (+1 with Restock reason)
    const beforeQtyText = await page.getByTestId("stock-qty-1").innerText();
    const beforeQty = Number.parseInt(beforeQtyText.trim(), 10);
    const stockRes = page.waitForResponse(
      (res) =>
        res.url().endsWith("/api/v1/admin/products/1/stock") && res.request().method() === "POST"
    );
    await page.getByTestId("stock-inc-1").click();
    expect((await stockRes).status()).toBe(200);
    await expect(page.getByTestId("stock-qty-1")).toHaveText(String(beforeQty + 1));

    await page.getByTestId("admin-tab-zones").click();
    await expect(page.getByTestId("admin-zones-panel")).toBeVisible();
    await expect(page.getByTestId("admin-zones-panel")).toContainText("Gulshan · Banani · Baridhara");

    await page.getByTestId("admin-tab-users").click();
    await expect(page.getByTestId("team-management-panel")).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Assigned role" })).toBeVisible();
    await expect(page.getByText("E2E Administrator").first()).toBeVisible();

    // Invite a new team member via modal and verify audit log records it
    const inviteEmail = `support-e2e-${Date.now()}@zipgrip.com`;
    await page.getByTestId("team-invite-btn").click();
    await expect(page.getByTestId("team-invite-dialog")).toBeVisible();
    await page.locator("#invite-name").fill("Nusrat Jahan");
    await page.locator("#invite-email").fill(inviteEmail);
    const createRes = page.waitForResponse(
      (res) => res.url().endsWith("/api/v1/admin/users") && res.request().method() === "POST"
    );
    await page.getByRole("button", { name: "Save member" }).click();
    expect((await createRes).status()).toBe(201);
    await expect(page.getByTestId(`team-row-${inviteEmail}`)).toBeVisible();
    await expect(page.getByTestId("admin-audit-log-panel")).toContainText("Nusrat Jahan");
  } else if (await signInRequired.isVisible()) {
    // A reused server whose administrator was already claimed in an earlier run.
    await expect(
      page.getByRole("link", { name: "Sign in", exact: true }).first()
    ).toBeVisible();
  } else {
    await expect(disabledNotice).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Administrator setup is locked" })
    ).toBeVisible();
  }

  expect(issues).toEqual([]);
});

// ---------------------------------------------------------------------------
// Accessibility audits for catalog, cart drawer, auth page, checkout, and mobile menu
// ---------------------------------------------------------------------------

test("WCAG AA audit passes for catalog, cart drawer, auth, checkout, and mobile menu", async ({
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

  // Checkout page with a real item in the bag (promo panel + gift wrap + payment radios).
  await page.goto("/checkout", { waitUntil: "networkidle" });
  await expect(
    page.getByRole("heading", { level: 1, name: "Delivery, gifting, and payment" })
  ).toBeVisible();
  await expect(page.getByTestId("summary-subtotal")).toHaveText("৳850");
  await audit("checkout");

  // Auth page (guest header CTA routes to /login).
  await page.getByTestId("auth-open-btn").click();
  await expect(page.getByTestId("auth-page-login")).toBeVisible();
  await audit("auth page");

  // Mobile navigation sheet at 375px.
  await page.goto("/", { waitUntil: "networkidle" });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole("button", { name: "Open navigation menu" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await audit("mobile menu");
  await expectNoHorizontalOverflow(page, "mobile menu open at 375px");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  expect(issues).toEqual([]);
});

test("Dark mode persists and passes WCAG AA across home, catalog, cart drawer, and auth", async ({
  page,
}) => {
  const issues = trackPageErrors(page);
  const audit = async (label: string) => {
    const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
    expect(formatViolations(results.violations), `${label} dark-mode axe violations`).toEqual([]);
  };

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/", { waitUntil: "networkidle" });

  // Toggle dark mode via header switch and confirm document tokens & persistence.
  const themeBtn = page.getByTestId("theme-toggle-btn");
  await themeBtn.click();
  await expect(themeBtn).toHaveAttribute("aria-checked", "true");
  await expect
    .poll(() =>
      page.evaluate(() => ({
        theme: document.documentElement.dataset.theme,
        hasDarkClass: document.documentElement.classList.contains("dark"),
        bg: getComputedStyle(document.body).backgroundColor,
      }))
    )
    .toEqual({
      theme: "dark",
      hasDarkClass: true,
      bg: "rgb(15, 13, 11)",
    });

  await audit("home");

  await page.goto("/shop", { waitUntil: "networkidle" });
  await expect(page.getByTestId("result-count")).toHaveText("21 products to discover");
  await audit("catalog");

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

  await page.goto("/login", { waitUntil: "networkidle" });
  await expect(page.getByTestId("auth-page-login")).toBeVisible();
  await audit("login");

  await page.goto("/register", { waitUntil: "networkidle" });
  await expect(page.getByTestId("auth-page-register")).toBeVisible();
  await audit("register");

  expect(issues).toEqual([]);
});
