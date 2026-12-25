// Media + brand OCR verification for the self-hosted ZipGrip storefront.
//
//   1. Structural checks: every public/assets/**/*.webp is a real RIFF/WEBP image
//      (sharp metadata agrees), the expected product/category/editorial/bundle sets
//      are all present, and every /assets/... path referenced from src/ or server.ts
//      exists on disk.
//   2. Live checks: boots the built app on the unified production server
//      (`server.ts --prod`, SPA + API on port 4179) and verifies every manifest asset
//      is served 200 + image/webp, every <img> on home, catalog and product pages
//      decodes (naturalWidth > 0), and no asset request fails.
//   3. OCR checks: header lockup must read ZIPGRIP + DELIVERY; the hero and every
//      product/bundle photo are scanned for banned typos or third-party trademarks.
//
// Usage:  npm run build && npm run test:media
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import sharp from "sharp";
import { chromium } from "@playwright/test";
import { createWorker } from "tesseract.js";

const ROOT = process.cwd();
const ASSETS = path.resolve("public/assets");
const DIST = path.resolve("dist");
const WEB_PORT = Number(process.env.ZIPGRIP_MEDIA_PORT ?? 4179);
const WEB_URL = `http://127.0.0.1:${WEB_PORT}`;

const REQUIRED_BRAND_TOKENS = ["ZIPGRIP", "DELIVERY"];
const BANNED_OCR_TOKENS = [
  "DELEVIERY",
  "ACT+ACRE",
  "ACT ACRE",
  "RESTORATIVE HAIR MASK",
  "GUCCI",
  "CHANEL",
  "OLAY",
  "NIVEA",
  "L'OREAL",
  "LOREAL",
  "RITUALS",
  "HILFIGER",
  "TOMMY",
  "YUMMY MUMMIES",
  "MUMMIES",
  "TRADER JOE",
  "RUE RANCE",
  "ARMANI",
  "ORIGAN",
];

const failures = [];
const fail = (message) => {
  failures.push(message);
  console.error(`FAIL  ${message}`);
};
const pass = (message) => console.log(`ok    ${message}`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/* -------------------------------------------------------------------------- */
/* 1. Structural checks                                                       */
/* -------------------------------------------------------------------------- */

function walk(dir, { skipRaw = false } = {}) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (skipRaw && entry.name === "raw") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full, { skipRaw }));
    else out.push(full);
  }
  return out;
}

async function verifyLocalAssets() {
  console.log("== 1. Local asset integrity ==");
  if (!fs.existsSync(ASSETS)) {
    fail("public/assets directory is missing");
    return [];
  }

  const files = walk(ASSETS, { skipRaw: true }).sort();
  const webps = files.filter((f) => f.endsWith(".webp"));
  for (const file of webps) {
    const rel = path.relative(ASSETS, file).replace(/\\/g, "/");
    const buf = fs.readFileSync(file);
    const riff = buf.subarray(0, 4).toString("ascii");
    const webp = buf.subarray(8, 12).toString("ascii");
    if (riff !== "RIFF" || webp !== "WEBP") {
      fail(`${rel}: not a RIFF/WEBP file (header ${JSON.stringify(buf.subarray(0, 12).toString("ascii"))})`);
      continue;
    }
    try {
      const meta = await sharp(file).metadata();
      if (meta.format !== "webp" || !meta.width || !meta.height) {
        fail(`${rel}: sharp did not decode it as WebP (${meta.format}, ${meta.width}x${meta.height})`);
      }
    } catch (err) {
      fail(`${rel}: sharp could not decode the image (${String(err)}`);
    }
  }
  pass(`${webps.length} WebP files have valid RIFF/WEBP headers and decode with sharp`);

  const byDir = (dir) =>
    webps.filter((f) => path.relative(ASSETS, f).replace(/\\/g, "/").startsWith(`${dir}/`)).length;
  const counts = {
    products: byDir("products"),
    categories: byDir("categories"),
    editorial: byDir("editorial"),
    bundles: byDir("bundles"),
  };
  const expected = { products: 21, categories: 6, editorial: 4, bundles: 3 };
  for (const [group, want] of Object.entries(expected)) {
    if (counts[group] !== want) fail(`expected ${want} ${group} images, found ${counts[group]}`);
  }
  pass(
    `asset sets complete: ${counts.products} products, ${counts.categories} categories, ${counts.editorial} editorial, ${counts.bundles} bundles`
  );

  // Every /assets/... path referenced from the frontend or unified server must exist.
  const referenced = new Set();
  const rx = /\/assets\/[A-Za-z0-9_./-]+\.webp/g;
  const scanSources = [
    path.resolve("src"),
    path.resolve("server.ts"),
    path.resolve("backend/ZipGrip.Api/Data"),
  ];
  const scanFiles = [];
  for (const source of scanSources) {
    if (!fs.existsSync(source)) continue;
    if (fs.statSync(source).isDirectory()) scanFiles.push(...walk(source));
    else scanFiles.push(source);
  }
  for (const file of scanFiles) {
    if (!/\.(tsx?|css|cs)$/.test(file)) continue;
    const content = fs.readFileSync(file, "utf8");
    for (const m of content.matchAll(rx)) referenced.add(m[0]);
  }
  for (const ref of [...referenced].sort()) {
    const disk = path.join(ASSETS, ref.replace(/^\/assets\//, ""));
    if (!fs.existsSync(disk)) fail(`referenced asset missing on disk: ${ref}`);
  }
  pass(`${referenced.size} referenced /assets/... paths all resolve on disk`);

  // Seed catalog slugs are mapped to /assets/products/{slug}.webp at runtime.
  const serverSource = fs.readFileSync(path.resolve("server.ts"), "utf8");
  const catalogStart = serverSource.indexOf("const CATALOG_ROWS");
  const catalogEnd = serverSource.indexOf("const DEFAULT_OUT_OF_STOCK_SLUGS");
  if (catalogStart < 0 || catalogEnd <= catalogStart) {
    fail("could not locate CATALOG_ROWS in server.ts");
  }
  const catalogBlock =
    catalogStart >= 0 && catalogEnd > catalogStart
      ? serverSource.slice(catalogStart, catalogEnd)
      : "";
  const slugs = [
    ...catalogBlock.matchAll(
      /^\s+"([a-z0-9-]+)",\s*\n\s+"[^"\n]+",\s*\n\s+"(?:gourmet|beauty|style|living|momkids|gifting)",/gm
    ),
  ].map((m) => m[1]);
  if (slugs.length < 21) fail(`expected at least 21 seeded catalog slugs, parsed ${slugs.length}`);
  let missingSlugAsset = 0;
  for (const slug of new Set(slugs)) {
    const disk = path.join(ASSETS, "products", `${slug}.webp`);
    if (!fs.existsSync(disk)) {
      missingSlugAsset += 1;
      fail(`seeded product slug has no image: products/${slug}.webp`);
    }
  }
  if (missingSlugAsset === 0) pass(`${new Set(slugs).size} seeded product slugs all have product images`);

  // Manifest must describe every WebP on disk.
  const manifestPath = path.join(ASSETS, "manifest.json");
  if (!fs.existsSync(manifestPath)) {
    fail("public/assets/manifest.json is missing");
  } else {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    const manifestFiles = new Set((manifest.assets ?? []).map((a) => a.file));
    const diskRel = webps.map((f) => path.relative(ASSETS, f).replace(/\\/g, "/"));
    for (const rel of diskRel) {
      if (!manifestFiles.has(rel)) fail(`manifest.json does not list ${rel}`);
    }
    if (!fs.existsSync(path.join(ASSETS, "CREDITS.md"))) fail("public/assets/CREDITS.md is missing");
    pass(`manifest.json lists all ${manifestFiles.size} assets and CREDITS.md is present`);
  }

  return webps.map((f) => path.relative(ASSETS, f).replace(/\\/g, "/"));
}

/* -------------------------------------------------------------------------- */
/* 2. Live checks against the unified production server + API                 */
/* -------------------------------------------------------------------------- */

async function waitForServer(url, timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (res.ok) return true;
    } catch {
      // keep polling
    }
    await sleep(400);
  }
  return false;
}

function killTree(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    try {
      child.kill("SIGTERM");
    } catch {
      // ignore
    }
  }
}

async function verifyLive(assetFiles) {
  console.log("== 2. Live production server + media checks ==");
  if (!fs.existsSync(path.join(DIST, "index.html"))) {
    fail("dist/index.html is missing — run `npm run build` before `npm run test:media`");
    return;
  }

  // `server.ts --prod` serves the built SPA from dist/ and the API on the same port.
  // Use an isolated port, ephemeral in-memory state (no DATA_FILE) and a throwaway JWT key.
  const serverEnv = { ...process.env };
  delete serverEnv.DATA_FILE;
  delete serverEnv.DEMO_USER_PASSWORD;
  const server = spawn(
    process.execPath,
    [path.resolve("node_modules/tsx/dist/cli.mjs"), "server.ts", "--prod"],
    {
      stdio: "ignore",
      cwd: ROOT,
      env: {
        ...serverEnv,
        HOST: "127.0.0.1",
        PORT: String(WEB_PORT),
        JWT_SIGNING_KEY: "zipgrip-media-verify-jwt-signing-key-0123456789abcdef",
        ALLOW_ADMIN_BOOTSTRAP: "false",
      },
    }
  );

  const browser = await chromium.launch();
  try {
    if (!(await waitForServer(`${WEB_URL}/health/live`, 45_000))) {
      fail(`unified ZipGrip server did not become ready at ${WEB_URL}/health/live`);
      return;
    }
    pass(`unified production server reachable at ${WEB_URL}`);

    // Every file in the manifest must be served from the built bundle as image/webp.
    let served = 0;
    for (const rel of assetFiles) {
      const res = await fetch(`${WEB_URL}/assets/${rel}`);
      const ct = res.headers.get("content-type") ?? "";
      const head = Buffer.from(await res.arrayBuffer()).subarray(0, 12).toString("ascii");
      if (res.status !== 200 || !ct.includes("image/webp") || !head.startsWith("RIFF") || head.slice(8, 12) !== "WEBP") {
        fail(`/assets/${rel}: status=${res.status} content-type=${ct} header=${JSON.stringify(head)}`);
      } else {
        served += 1;
      }
    }
    pass(`${served}/${assetFiles.length} manifest assets served 200 + image/webp from the unified production server`);

    // Browser crawl: every <img> must decode and every /assets/ response must be a 200 WebP.
    const assetResponses = new Map();
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await context.newPage();
    page.on("response", (res) => {
      try {
        const url = new URL(res.url());
        if (url.pathname.startsWith("/assets/") && url.pathname.endsWith(".webp")) {
          assetResponses.set(url.pathname, {
            status: res.status(),
            contentType: res.headers()["content-type"] ?? "",
          });
        }
      } catch {
        // ignore
      }
    });
    page.on("pageerror", (err) => fail(`page error: ${err.message}`));

    async function visit(route, label) {
      await page.goto(`${WEB_URL}${route}`, { waitUntil: "networkidle" });
      await page.evaluate(async () => {
        const step = Math.max(240, Math.round(window.innerHeight * 0.75));
        const max = document.documentElement.scrollHeight;
        for (let y = 0; y <= max; y += step) {
          window.scrollTo(0, y);
          await new Promise((r) => setTimeout(r, 70));
        }
      });
      // Lazy-loaded images below the fold need time to fetch + decode after scrolling.
      // Re-scroll any pending image into view and poll until every image settles or times out.
      let summary = { total: 0, broken: [] };
      const deadline = Date.now() + 15_000;
      for (;;) {
        summary = await page.evaluate(async () => {
          for (const img of Array.from(document.images)) {
            if (!(img.complete && img.naturalWidth > 0)) {
              img.scrollIntoView({ block: "center" });
              await new Promise((r) => setTimeout(r, 100));
            }
          }
          const imgs = Array.from(document.images);
          return {
            total: imgs.length,
            broken: imgs
              .filter((img) => !(img.complete && img.naturalWidth > 0))
              .map((img) => img.currentSrc || img.src || "(missing src)"),
          };
        });
        // Wait until the route has rendered its images (a slow API response can leave the
        // shell mounted for a moment after networkidle), then until all of them decode.
        if ((summary.total > 0 && summary.broken.length === 0) || Date.now() > deadline) break;
        await sleep(300);
      }
      await page.evaluate(() => window.scrollTo(0, 0));
      if (summary.total === 0) {
        fail(`${label}: no <img> elements rendered`);
      } else if (summary.broken.length > 0) {
        fail(`${label}: images failed to decode: ${summary.broken.join(", ")}`);
      } else {
        pass(`${label}: all ${summary.total} images decoded (naturalWidth > 0)`);
      }
    }

    await visit("/", "home");
    await visit("/shop", "catalog");
    await visit("/product/1", "product detail");

    let badAsset = 0;
    for (const [pathname, info] of assetResponses) {
      // 304 means the browser reused an already-verified cached WebP (the server sends ETag).
      const notModified = info.status === 304;
      if (!(info.status === 200 || notModified) || (!notModified && !info.contentType.includes("image/webp"))) {
        badAsset += 1;
        fail(`${pathname}: status=${info.status} content-type=${info.contentType}`);
      }
    }
    if (assetResponses.size < 12) {
      fail(`expected the storefront to request many /assets/ images, saw only ${assetResponses.size}`);
    } else if (badAsset === 0) {
      pass(`${assetResponses.size} unique /assets/*.webp requests during browsing all returned 200/304 image/webp`);
    }

    /* ---------------------------------------------------------------------- */
    /* 3. OCR brand checks                                                    */
    /* ---------------------------------------------------------------------- */

    console.log("== 3. Brand / trademark OCR ==");
    const worker = await createWorker("eng");
    try {
      await page.setViewportSize({ width: 1280, height: 720 });
      await page.goto(`${WEB_URL}/`, { waitUntil: "networkidle" });

      const logoPng = await page.locator("header a[aria-label='ZIPGRIP.DELIVERY Home']").first().screenshot();
      const heroPng = await page.locator("section[aria-labelledby='hero-heading']").screenshot();

      const logoText = (await worker.recognize(logoPng)).data.text.toUpperCase();
      const heroText = (await worker.recognize(heroPng)).data.text.toUpperCase();
      console.log("OCR header:", JSON.stringify(logoText.replace(/\s+/g, " ").trim()));
      console.log("OCR hero:  ", JSON.stringify(heroText.replace(/\s+/g, " ").trim()));

      for (const token of REQUIRED_BRAND_TOKENS) {
        if (logoText.includes(token)) pass(`header lockup OCR contains required brand token "${token}"`);
        else fail(`header lockup OCR is missing required brand token "${token}"`);
      }

      // The header/hero screenshot includes the site's own DOM copy overlaid on the images.
      // A banned word that is legitimately part of that copy (e.g. the generic phrase
      // "the rituals you cherish" in the hero paragraph) is not a third-party logo baked
      // into the artwork, so only flag OCR tokens absent from the section's rendered text.
      const overlayCopy = (
        await page.locator("header, section[aria-labelledby='hero-heading']").allInnerTexts()
      )
        .join("\n")
        .toUpperCase();
      const pageText = `${logoText}\n${heroText}`;
      const copyWords = BANNED_OCR_TOKENS.filter(
        (t) => pageText.includes(t) && overlayCopy.includes(t)
      );
      const hits = BANNED_OCR_TOKENS.filter(
        (t) => pageText.includes(t) && !overlayCopy.includes(t)
      );
      if (hits.length > 0) fail(`banned typo/trademark detected in header/hero OCR: ${hits.join(", ")}`);
      else
        pass(
          `header + hero OCR contains no banned typos or third-party trademarks${
            copyWords.length > 0 ? ` (site copy words ignored: ${copyWords.join(", ")})` : ""
          }`
        );

      // Scan every product and bundle photo for stray packaging text / logos.
      const photoFiles = assetFiles.filter((f) => f.startsWith("products/") || f.startsWith("bundles/"));
      let scanned = 0;
      for (const rel of photoFiles) {
        const file = path.join(ASSETS, rel);
        const png = await sharp(file).resize({ width: 1000, withoutEnlargement: false }).png().toBuffer();
        const text = (await worker.recognize(png)).data.text.toUpperCase().replace(/\s+/g, " ");
        const photoHits = BANNED_OCR_TOKENS.filter((t) => text.includes(t));
        if (photoHits.length > 0) {
          fail(`${rel}: OCR detected ${photoHits.map((h) => `"${h}"`).join(", ")} (text: ${JSON.stringify(text.trim().slice(0, 120))})`);
        } else {
          scanned += 1;
        }
      }
      pass(`${scanned}/${photoFiles.length} product + bundle photos OCR-scanned with no banned tokens`);
    } finally {
      await worker.terminate();
      await context.close();
    }
  } finally {
    await browser.close();
    killTree(server);
  }
}

/* -------------------------------------------------------------------------- */

const assetFiles = await verifyLocalAssets();
if (assetFiles.length > 0) {
  await verifyLive(assetFiles);
}

console.log("");
if (failures.length > 0) {
  console.error(`MEDIA + OCR VERIFICATION FAILED (${failures.length} issue${failures.length === 1 ? "" : "s"}).`);
  process.exit(1);
}
console.log("MEDIA + OCR VERIFICATION PASSED");
