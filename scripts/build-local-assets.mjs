// Builds the self-hosted WebP media set under public/assets.
//
// Sources
//   - Curated Unsplash CDN photos (photo IDs) for the original catalog / editorial images.
//   - Curated openly licensed photos (Wikimedia Commons, Flickr, StockSnap, Rawpixel)
//     for the remaining catalog images. Raw downloads are cached in public/assets/raw/
//     (git-ignored) and re-fetched on demand, so this script is reproducible from a clean checkout.
//   - Deterministic sharp composites (triptychs) for category cards, editorial, and bundles,
//     built from the product images above.
//
// Run with:  node scripts/build-local-assets.mjs            (build everything)
//            node scripts/build-local-assets.mjs --force    (ignore cached raw downloads)
//            node scripts/build-local-assets.mjs cocoa      (only outputs whose path contains "cocoa")
//
// Writes public/assets/manifest.json and public/assets/CREDITS.md.
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const OUT = path.resolve("public/assets");
const RAW = path.join(OUT, "raw");
const args = process.argv.slice(2);
const force = args.includes("--force");
const only = args.filter((a) => !a.startsWith("--"));

fs.mkdirSync(RAW, { recursive: true });

const UA =
  "ZipGripAssetBuilder/1.0 (local development asset pipeline; Node.js fetch)";

const WEBP = { quality: 80, effort: 5 };
const PAPER = "#f7f4ee";
const WHITE = "#ffffff";

/* -------------------------------------------------------------------------- */
/* Curated photo sources                                                      */
/* -------------------------------------------------------------------------- */

// Original catalog + editorial imagery sourced from Unsplash (Unsplash License).
// https://unsplash.com/license
const unsplashAssets = [
  { out: "products/dutch-process-cocoa-powder.webp", id: "photo-1511381939415-e44015466834", w: 720, h: 540 },
  { out: "products/ceremonial-matcha-green-tea.webp", id: "photo-1515823064-d6e0c04616a7", w: 720, h: 540 },
  { out: "products/everyday-leather-tote.webp", id: "photo-1590874103328-eac38a683ce7", w: 720, h: 540 },
  { out: "products/leather-card-holder.webp", id: "photo-1627123424574-724758594e93", w: 720, h: 540 },
  { out: "products/botanical-scented-candle.webp", id: "photo-1603006905003-be475563bc59", w: 720, h: 540 },
  { out: "products/ceramic-serving-bowl.webp", id: "photo-1578749556568-bc2c40e68b61", w: 720, h: 540 },
  { out: "products/washed-linen-table-runner.webp", id: "photo-1600210492486-724fe5c67fb0", w: 720, h: 540 },
  { out: "products/family-memory-journal.webp", id: "photo-1455390582262-044cdead277a", w: 720, h: 540 },
  { out: "products/fresh-seasonal-bouquet.webp", id: "photo-1490750967868-88aa4486c946", w: 720, h: 540 },
  { out: "products/luxury-gift-box.webp", id: "photo-1513201099705-a9746e1e201f", w: 720, h: 540 },
  { out: "categories/style.webp", id: "photo-1590874103328-eac38a683ce7", w: 900, h: 675 },
  { out: "categories/living.webp", id: "photo-1586023492125-27b2c045efd7", w: 900, h: 675 },
  { out: "categories/momkids.webp", id: "photo-1515488042361-ee00e0ddd4e4", w: 900, h: 675 },
  { out: "categories/gifting.webp", id: "photo-1513201099705-a9746e1e201f", w: 900, h: 675 },
  { out: "editorial/hero-main.webp", id: "photo-1616486338812-3dadae4b4ace", w: 1200, h: 1100 },
  { out: "editorial/shop-all.webp", id: "photo-1519710164239-da123dc03ef4", w: 1400, h: 640 },
  { out: "editorial/journal-family.webp", id: "photo-1544776193-352d25ca82cd", w: 800, h: 600 },
];

/**
 * Curated openly licensed photos for the rest of the catalog.
 * `crop` is [left, top, width, height] as fractions of the source image.
 * `trim` extracts the photographic subject from a plain white backdrop and centres it.
 */
const curatedAssets = [
  {
    out: "products/dark-chocolate-chips.webp",
    w: 720,
    h: 540,
    raw: "chips-0",
    title: "Milk and chocolate chip cookies",
    creator: "Picdrome Public Domain Pictures",
    source: "Flickr",
    sourceUrl: "https://www.flickr.com/photos/89286953@N08/6858180551",
    license: "CC0 1.0 Public Domain Dedication",
    licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
    downloadUrl: "https://live.staticflickr.com/7206/6858180551_babaac4d46_b.jpg",
    crop: [0.07, 0.0, 0.9, 1.0],
    adaptation: "cropped to 4:3 and resized",
  },
  {
    out: "products/madagascar-vanilla-extract.webp",
    w: 720,
    h: 540,
    raw: "vanilla-1",
    title: "VanillaExtract 1",
    creator: "Itineranttrader",
    source: "Wikimedia Commons",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:VanillaExtract_1.png",
    license: "Public domain",
    licenseUrl: "https://commons.wikimedia.org/wiki/File:VanillaExtract_1.png#Licensing",
    downloadUrl: "https://upload.wikimedia.org/wikipedia/commons/c/c4/VanillaExtract_1.png",
    trim: { heightFrac: 0.86 },
    adaptation: "trimmed, centred on white, and resized",
  },
  {
    out: "products/hydrating-face-serum.webp",
    w: 720,
    h: 540,
    raw: "serum-0",
    title: "Dropper bottle, blank retro label",
    creator: "Rawpixel",
    source: "Rawpixel (public domain)",
    sourceUrl: "https://www.rawpixel.com/image/233",
    license: "CC0 1.0 Public Domain Dedication",
    licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
    downloadUrl:
      "https://images.rawpixel.com/editor_1024/cHJpdmF0ZS9sci9pbWFnZXMvd2Vic2l0ZS8yMDIzLTA0L2JzMjMzLWltYWdlLmpwZw.jpg",
    trim: { heightFrac: 0.86 },
    adaptation: "trimmed, centred on white, and resized",
  },
  {
    out: "products/nourishing-face-cream.webp",
    w: 720,
    h: 540,
    raw: "cream2-0",
    title: "Cream in round container",
    creator: "stux",
    source: "Wikimedia Commons",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Cream_in_round_container.jpg",
    license: "CC0 1.0 Public Domain Dedication",
    licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
    downloadUrl: "https://upload.wikimedia.org/wikipedia/commons/f/f7/Cream_in_round_container.jpg",
    crop: [0.53, 0.07, 0.43, 0.48],
    adaptation: "cropped to the open jar top (excluding the packaging lid) and resized",
  },
  {
    out: "products/signature-eau-de-parfum.webp",
    w: 720,
    h: 540,
    raw: "perf2-0",
    title: "Perfume glass bottle",
    creator: "Santeri Viinamäki",
    source: "Wikimedia Commons",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Perfume_glass_bottle.jpg",
    license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    downloadUrl: "https://upload.wikimedia.org/wikipedia/commons/7/79/Perfume_glass_bottle.jpg",
    crop: [0.0, 0.03, 1.0, 0.97],
    adaptation: "cropped and resized; adapted image shared under CC BY-SA 4.0",
  },
  {
    out: "products/mulberry-silk-scarf.webp",
    w: 720,
    h: 540,
    raw: "scarf-3",
    title: "Silk Scarfs",
    creator: "MyStockPhotos",
    source: "Flickr",
    sourceUrl: "https://www.flickr.com/photos/131896927@N05/47212910452",
    license: "CC0 1.0 Public Domain Dedication",
    licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
    downloadUrl: "https://live.staticflickr.com/65535/47212910452_d8475c5fbb_b.jpg",
    crop: [0.1, 0.0, 0.9, 1.0],
    adaptation: "cropped to 4:3 and resized",
  },
  {
    out: "products/newborn-organic-cotton-set.webp",
    w: 720,
    h: 540,
    raw: "baby-1",
    title: "Baby Clothes",
    creator: "Matt Bango",
    source: "StockSnap",
    sourceUrl: "https://stocksnap.io/photo/baby-clothes-Q2NLOOVQBU",
    license: "CC0 1.0 Public Domain Dedication",
    licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
    downloadUrl: "https://cdn.stocksnap.io/img-thumbs/960w/Q2NLOOVQBU.jpg",
    crop: [0.05, 0.02, 0.9, 0.96],
    adaptation: "cropped to 4:3 and resized",
  },
  {
    out: "products/moms-organiser-tote.webp",
    w: 720,
    h: 540,
    raw: "tote-0",
    title: "Baby bag",
    creator: "anna saccheri",
    source: "Wikimedia Commons",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Baby_bag.jpg",
    license: "CC BY-SA 2.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/2.0/",
    downloadUrl: "https://upload.wikimedia.org/wikipedia/commons/f/ff/Baby_bag.jpg",
    crop: [0.1, 0.1, 0.8, 0.8],
    adaptation: "cropped and resized; adapted image shared under CC BY-SA 2.0",
  },
  {
    out: "products/wooden-learning-blocks.webp",
    w: 720,
    h: 540,
    raw: "blocks2-0",
    title: "Child engages in colorful building activity",
    creator: "Shixart1985",
    source: "Wikimedia Commons",
    sourceUrl:
      "https://commons.wikimedia.org/wiki/File:Child_engages_in_colorful_building_activity.jpg",
    license: "CC BY 2.0",
    licenseUrl: "https://creativecommons.org/licenses/by/2.0/",
    downloadUrl:
      "https://upload.wikimedia.org/wikipedia/commons/8/86/Child_engages_in_colorful_building_activity.jpg",
    crop: [0.02, 0.1, 0.68, 0.78],
    adaptation: "cropped to the play area and resized",
  },
  {
    out: "products/kids-creative-activity-set.webp",
    w: 720,
    h: 540,
    raw: "crayons-3",
    title: "Pastellkreide -- 2025 -- 8665",
    creator: "Dietmar Rabich",
    source: "Wikimedia Commons",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Pastellkreide_--_2025_--_8665.jpg",
    license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    downloadUrl: "https://upload.wikimedia.org/wikipedia/commons/9/92/Pastellkreide_--_2025_--_8665.jpg",
    crop: [0.0, 0.0, 1.0, 1.0],
    adaptation: "cropped to 4:3 and resized; adapted image shared under CC BY-SA 4.0",
  },
  {
    out: "products/celebration-hamper.webp",
    w: 720,
    h: 540,
    raw: "hamper-0",
    title: "Chocolate & Rose Gift Basket",
    creator: "Sannidhishetty",
    source: "Wikimedia Commons",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Chocolate_%26_Rose_Gift_Basket.jpg",
    license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    downloadUrl: "https://upload.wikimedia.org/wikipedia/commons/b/ba/Chocolate_%26_Rose_Gift_Basket.jpg",
    crop: [0.0, 0.05, 1.0, 0.8],
    adaptation: "cropped to 4:3 and resized; adapted image shared under CC BY-SA 4.0",
  },
];

/**
 * Deterministic triptych composites built from the product photos above.
 * Each strip is cover-cropped from the named product and separated by a hairline paper gap.
 */
const compositeAssets = [
  {
    out: "categories/gourmet.webp",
    w: 900,
    h: 675,
    from: [
      "products/dutch-process-cocoa-powder.webp",
      "products/dark-chocolate-chips.webp",
      "products/madagascar-vanilla-extract.webp",
    ],
    description: "Gourmet category triptych: single-origin cocoa, chocolate chips, and vanilla extract.",
  },
  {
    out: "categories/beauty.webp",
    w: 900,
    h: 675,
    from: [
      "products/botanical-scented-candle.webp",
      "products/hydrating-face-serum.webp",
      "products/nourishing-face-cream.webp",
    ],
    description: "Beauty & wellness category triptych: botanical candle, face serum, and face cream.",
  },
  {
    out: "editorial/story-bouquet.webp",
    w: 800,
    h: 600,
    from: ["products/fresh-seasonal-bouquet.webp"],
    description: "Editorial story image cropped from the seasonal bouquet photograph.",
  },
  {
    out: "bundles/weekend-baker.webp",
    w: 900,
    h: 600,
    from: [
      "products/dutch-process-cocoa-powder.webp",
      "products/dark-chocolate-chips.webp",
      "products/madagascar-vanilla-extract.webp",
    ],
    description: "The Weekend Baker Trio bundle artwork: cocoa, chocolate chips, and vanilla.",
  },
  {
    out: "bundles/evening-ritual.webp",
    w: 900,
    h: 600,
    from: [
      "products/botanical-scented-candle.webp",
      "products/hydrating-face-serum.webp",
      "products/nourishing-face-cream.webp",
    ],
    description: "The Evening Ritual bundle artwork: candle, serum, and face cream.",
  },
  {
    out: "bundles/new-arrival.webp",
    w: 900,
    h: 600,
    from: [
      "products/newborn-organic-cotton-set.webp",
      "products/family-memory-journal.webp",
      "products/fresh-seasonal-bouquet.webp",
    ],
    description: "The New Arrival bundle artwork: organic cotton set, memory journal, and bouquet.",
  },
];

/* -------------------------------------------------------------------------- */
/* Download helpers                                                           */
/* -------------------------------------------------------------------------- */

async function download(url, dest) {
  let lastError;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(120_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const contentType = res.headers.get("content-type") ?? "";
      if (contentType && !/^(image\/|application\/octet-stream|binary\/)/.test(contentType)) {
        throw new Error(`unexpected content-type ${contentType}`);
      }
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 2048) throw new Error(`suspiciously small response (${buf.length} bytes)`);
      fs.writeFileSync(dest, buf);
      return;
    } catch (err) {
      lastError = err;
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
  throw new Error(`download failed for ${url}: ${lastError}`);
}

async function ensureRaw(name, url) {
  const file = path.join(RAW, `${name}.src`);
  if (!force && fs.existsSync(file) && fs.statSync(file).size > 1024) return file;
  await download(url, file);
  console.log("downloaded", name, `${(fs.statSync(file).size / 1024).toFixed(0)} KB`);
  return file;
}

const unsplashUrl = (id, width) =>
  `https://images.unsplash.com/${id}?fm=jpg&fit=max&w=${width}&q=90`;

/* -------------------------------------------------------------------------- */
/* Transforms                                                                 */
/* -------------------------------------------------------------------------- */

async function buildUnsplash(asset) {
  const raw = await ensureRaw(`unsplash-${asset.id}`, unsplashUrl(asset.id, Math.max(asset.w, 1400)));
  const dest = path.join(OUT, asset.out);
  await sharp(raw, { failOn: "none" })
    .rotate()
    .resize(asset.w, asset.h, { fit: "cover", position: "attention" })
    .webp(WEBP)
    .toFile(dest);
  console.log("built", asset.out, `${(fs.statSync(dest).size / 1024).toFixed(0)} KB`);
}

async function trimOnWhite(input, w, h, { heightFrac = 0.84, rightHalf = false } = {}) {
  const { data, info } = await sharp(input, { failOn: "none" })
    .rotate()
    .trim({ threshold: 22 })
    .toBuffer({ resolveWithObject: true });

  let buffer = data;
  let objW = info.width;
  let objH = info.height;
  if (rightHalf) {
    const left = Math.floor(objW / 2);
    objW = objW - left;
    buffer = await sharp(data).extract({ left, top: 0, width: objW, height: objH }).toBuffer();
  }

  const targetH = Math.round(h * heightFrac);
  const targetW = Math.round((objW / objH) * targetH);
  const object = await sharp(buffer)
    .resize(Math.min(targetW, Math.round(w * 0.86)), targetH, { fit: "inside" })
    .png()
    .toBuffer();

  return sharp({ create: { width: w, height: h, channels: 3, background: WHITE } })
    .composite([{ input: object, gravity: "centre" }])
    .webp(WEBP)
    .toBuffer();
}

async function buildCurated(asset) {
  const raw = await ensureRaw(asset.raw, asset.downloadUrl);
  const dest = path.join(OUT, asset.out);

  if (asset.trim) {
    const buf = await trimOnWhite(raw, asset.w, asset.h, asset.trim);
    fs.writeFileSync(dest, buf);
  } else {
    let pipeline = sharp(raw, { failOn: "none" }).rotate();
    if (asset.crop) {
      const meta = await pipeline.metadata();
      const [fx, fy, fw, fh] = asset.crop;
      const left = Math.max(0, Math.round(meta.width * fx));
      const top = Math.max(0, Math.round(meta.height * fy));
      const width = Math.min(meta.width - left, Math.round(meta.width * fw));
      const height = Math.min(meta.height - top, Math.round(meta.height * fh));
      pipeline = sharp(await pipeline.toBuffer()).extract({ left, top, width, height });
    }
    await pipeline
      .resize(asset.w, asset.h, { fit: "cover", position: "attention" })
      .webp(WEBP)
      .toFile(dest);
  }
  console.log("built", asset.out, `${(fs.statSync(dest).size / 1024).toFixed(0)} KB`);
}

const STRIP_GAP = 6;

async function buildComposite(asset) {
  const dest = path.join(OUT, asset.out);
  const { w, h, from } = asset;
  const strips = from.map((rel) => path.join(OUT, rel));
  for (const strip of strips) {
    if (!fs.existsSync(strip)) throw new Error(`composite input missing: ${strip}`);
  }

  if (strips.length === 1) {
    await sharp(strips[0]).resize(w, h, { fit: "cover" }).webp(WEBP).toFile(dest);
  } else {
    const gap = STRIP_GAP;
    const stripWidth = Math.floor((w - gap * (strips.length - 1)) / strips.length);
    const layers = [];
    let x = 0;
    for (let i = 0; i < strips.length; i += 1) {
      const width = i === strips.length - 1 ? w - x : stripWidth;
      const buf = await sharp(strips[i]).resize(width, h, { fit: "cover", position: "attention" }).png().toBuffer();
      layers.push({ input: buf, left: x, top: 0 });
      x += width + gap;
    }
    await sharp({ create: { width: w, height: h, channels: 3, background: PAPER } })
      .composite(layers)
      .webp(WEBP)
      .toFile(dest);
  }
  console.log("built", asset.out, `${(fs.statSync(dest).size / 1024).toFixed(0)} KB`);
}

/* -------------------------------------------------------------------------- */
/* Run                                                                        */
/* -------------------------------------------------------------------------- */

const wanted = (out) => only.length === 0 || only.some((needle) => out.includes(needle));

const productsFirst = curatedAssets.filter((a) => wanted(a.out));
const unsplashWanted = unsplashAssets.filter((a) => wanted(a.out));
const compositesWanted = compositeAssets.filter((a) => wanted(a.out));

for (const asset of unsplashWanted) {
  await buildUnsplash(asset);
}
for (const asset of productsFirst) {
  await buildCurated(asset);
}
for (const asset of compositesWanted) {
  await buildComposite(asset);
}

/* -------------------------------------------------------------------------- */
/* Manifest + CREDITS.md                                                      */
/* -------------------------------------------------------------------------- */

if (only.length === 0) {
  const sourceFor = (out) => {
    const u = unsplashAssets.find((a) => a.out === out);
    if (u) {
      return {
        kind: "photo",
        title: `Unsplash photo ${u.id}`,
        creator: "Unsplash contributor",
        source: "Unsplash",
        sourceUrl: `https://images.unsplash.com/${u.id}`,
        license: "Unsplash License",
        licenseUrl: "https://unsplash.com/license",
      };
    }
    const c = curatedAssets.find((a) => a.out === out);
    if (c) {
      return {
        kind: "photo",
        title: c.title,
        creator: c.creator,
        source: c.source,
        sourceUrl: c.sourceUrl,
        license: c.license,
        licenseUrl: c.licenseUrl,
        adaptation: c.adaptation,
      };
    }
    const comp = compositeAssets.find((a) => a.out === out);
    if (comp) {
      return {
        kind: "composite",
        title: comp.description,
        derivedFrom: comp.from,
        license: "Derived from the sources listed for its input images",
      };
    }
    return { kind: "unknown" };
  };

  const walk = (dir) => {
    const files = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "raw") continue;
        files.push(...walk(full));
      } else if (entry.name.endsWith(".webp")) {
        files.push(full);
      }
    }
    return files;
  };

  const files = walk(OUT).sort();
  const entries = [];
  for (const file of files) {
    const rel = path.relative(OUT, file).replace(/\\/g, "/");
    const meta = await sharp(file).metadata();
    entries.push({
      file: rel,
      width: meta.width,
      height: meta.height,
      format: meta.format,
      bytes: fs.statSync(file).size,
      ...sourceFor(rel),
    });
  }

  const manifest = {
    builtAt: new Date().toISOString(),
    generator: "scripts/build-local-assets.mjs",
    count: entries.length,
    assets: entries,
  };
  fs.writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");

  const lines = [
    "# Media credits",
    "",
    "All images in this folder are self-hosted WebP files generated by `scripts/build-local-assets.mjs`.",
    "The tables below record where each source photograph came from and the license it carries.",
    "Openly licensed photos were cropped, resized, colour-neutralised only by re-encoding, and (for",
    "the triptych artwork) composited; those adaptations are shared under the same license as the",
    "source where the license requires it (CC BY / CC BY-SA).",
    "",
    "## Photographs",
    "",
    "| File | Title | Creator | Source | License |",
    "| --- | --- | --- | --- | --- |",
  ];

  for (const e of entries.filter((x) => x.kind === "photo")) {
    const sourceLink = e.sourceUrl ? `[${e.source}](${e.sourceUrl})` : e.source;
    const licenseLink = e.licenseUrl ? `[${e.license}](${e.licenseUrl})` : e.license;
    const creator = (e.creator || "Unknown").replace(/\|/g, "\\|");
    lines.push(`| \`${e.file}\` | ${e.title.replace(/\|/g, "\\|")} | ${creator} | ${sourceLink} | ${licenseLink} |`);
  }

  lines.push(
    "",
    "## Composites",
    "",
    "These images are deterministic sharp triptychs (three cover-cropped strips separated by a",
    "6px paper-coloured hairline) built from the product photos above.",
    "",
    "| File | Description | Built from |",
    "| --- | --- | --- |"
  );
  for (const e of entries.filter((x) => x.kind === "composite")) {
    lines.push(
      `| \`${e.file}\` | ${e.title.replace(/\|/g, "\\|")} | ${e.derivedFrom
        .map((f) => `\`${f}\``)
        .join(", ")} |`
    );
  }
  lines.push(
    "",
    "## License notes",
    "",
    "- **CC0 1.0 / Public domain**: no attribution legally required; credits are provided as a courtesy.",
    "- **CC BY 2.0 / CC BY-SA 2.0 / CC BY-SA 4.0**: attribution is required and the adapted image is",
    "  redistributed under the same license. See the linked license deeds for full terms.",
    "- **Unsplash License**: free to use, including commercially, without attribution; credits are",
    "  listed for provenance.",
    ""
  );
  fs.writeFileSync(path.join(OUT, "CREDITS.md"), lines.join("\n"));
  console.log(`manifest: ${entries.length} assets written to public/assets/manifest.json`);
  console.log("credits:  public/assets/CREDITS.md");
}
