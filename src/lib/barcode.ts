import type { Product } from "@/lib/api/catalogMeta";

/**
 * Standard ISO/IEC 15417 Code 128 bar-width patterns (indices 0..106).
 * Each string lists alternating bar/space module widths summing to 11 (13 for Stop).
 */
const CODE128_PATTERNS: readonly string[] = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312",
  "132212", "221213", "221312", "231212", "112232", "122132", "122231", "113222",
  "123122", "123221", "223211", "221132", "221231", "213212", "223112", "312131",
  "311222", "321122", "321221", "312212", "322112", "322211", "212123", "212321",
  "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121",
  "313121", "211331", "231131", "213113", "213311", "213131", "311123", "311321",
  "331121", "312113", "312311", "332111", "314111", "221411", "431111", "111224",
  "111422", "121124", "121421", "141122", "141221", "112214", "112412", "122114",
  "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112",
  "421211", "212141", "214121", "412121", "111143", "111341", "131141", "114113",
  "114311", "411113", "411311", "113141", "114131", "311141", "411131", "211412",
  "211214", "211232", "2331112",
];

const START_B_CODE = 104;
const STOP_CODE = 106;

export interface BarcodeBar {
  x: number;
  width: number;
}

export interface EncodedBarcode {
  value: string;
  bars: BarcodeBar[];
  totalModules: number;
}

/** Deterministic storefront SKU/barcode value matching tenant & catalog product id. */
export function getProductSku(tenantId: string, productId: number): string {
  const prefix = tenantId === "zipgrip-chattogram" ? "CTG" : "DHK";
  return `ZG-${prefix}-${String(Math.max(0, Math.trunc(productId))).padStart(4, "0")}`;
}

/**
 * Encodes printable ASCII text (codes 32..126) into ISO/IEC 15417 Code 128-B bar geometry.
 */
export function encodeCode128B(rawValue: string): EncodedBarcode {
  const sanitized = rawValue.replace(/[^\x20-\x7E]/g, "").trim() || "ZG-0000";
  const codes: number[] = [START_B_CODE];
  let checksum = START_B_CODE;

  for (let i = 0; i < sanitized.length; i += 1) {
    const code = sanitized.charCodeAt(i) - 32;
    codes.push(code);
    checksum += code * (i + 1);
  }

  codes.push(checksum % 103);
  codes.push(STOP_CODE);

  const quietZone = 10;
  let cursor = quietZone;
  const bars: BarcodeBar[] = [];

  for (const code of codes) {
    const pattern = CODE128_PATTERNS[code];
    if (!pattern) continue;
    for (let j = 0; j < pattern.length; j += 1) {
      const width = Number(pattern[j]);
      if (j % 2 === 0) {
        bars.push({ x: cursor, width });
      }
      cursor += width;
    }
  }

  return {
    value: sanitized,
    bars,
    totalModules: cursor + quietZone,
  };
}

/** Matches a scanned barcode/SKU string, numeric product id, or slug against the catalog. */
export function findProductByScan(
  rawScan: string,
  products: Product[],
  tenantId: string
): Product | null {
  const normalized = rawScan.trim();
  if (!normalized) return null;
  const upper = normalized.toUpperCase();
  const lower = normalized.toLowerCase();

  // 1. Exact SKU match (ZG-DHK-0001 / ZG-CTG-0001 or cross-hub suffix)
  const exactSku = products.find((p) => getProductSku(tenantId, p.id) === upper);
  if (exactSku) return exactSku;

  const skuIdMatch = upper.match(/^ZG-(?:DHK|CTG)-(\d+)$/);
  if (skuIdMatch) {
    const parsedId = Number.parseInt(skuIdMatch[1] ?? "", 10);
    const byId = products.find((p) => p.id === parsedId);
    if (byId) return byId;
  }

  // 2. Direct numeric ID match
  if (/^\d+$/.test(normalized)) {
    const parsedId = Number.parseInt(normalized, 10);
    const byId = products.find((p) => p.id === parsedId);
    if (byId) return byId;
  }

  // 3. Exact slug or case-insensitive product name match
  return (
    products.find((p) => p.slug.toLowerCase() === lower) ??
    products.find((p) => p.name.toLowerCase() === lower) ??
    null
  );
}

/** Generates a standalone SVG string suitable for download or printing. */
export function buildBarcodeSvgString(
  value: string,
  options?: { title?: string; subtitle?: string; barHeight?: number; moduleWidth?: number }
): string {
  const encoded = encodeCode128B(value);
  const moduleWidth = options?.moduleWidth ?? 2;
  const barHeight = options?.barHeight ?? 68;
  const width = encoded.totalModules * moduleWidth;
  const topPad = options?.title ? 34 : 12;
  const bottomPad = options?.subtitle ? 42 : 28;
  const height = topPad + barHeight + bottomPad;

  const rects = encoded.bars
    .map(
      (b) =>
        `<rect x="${b.x * moduleWidth}" y="${topPad}" width="${b.width * moduleWidth}" height="${barHeight}" fill="#141722" />`
    )
    .join("");

  const escapeXml = (s: string) =>
    s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const titleEl = options?.title
    ? `<text x="${width / 2}" y="22" text-anchor="middle" font-family="Plus Jakarta Sans, Arial, sans-serif" font-size="13" font-weight="600" fill="#141722">${escapeXml(options.title.slice(0, 42))}</text>`
    : "";

  const subtitleEl = options?.subtitle
    ? `<text x="${width / 2}" y="${topPad + barHeight + 34}" text-anchor="middle" font-family="Plus Jakarta Sans, Arial, sans-serif" font-size="11" font-weight="600" fill="#555866">${escapeXml(options.subtitle)}</text>`
    : "";

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<rect width="${width}" height="${height}" rx="8" fill="#ffffff" />`,
    titleEl,
    rects,
    `<text x="${width / 2}" y="${topPad + barHeight + 18}" text-anchor="middle" font-family="Plus Jakarta Sans, monospace" font-size="12" font-weight="700" letter-spacing="2" fill="#141722">${escapeXml(encoded.value)}</text>`,
    subtitleEl,
    `</svg>`,
  ].join("");
}

export function triggerBarcodeSvgDownload(
  value: string,
  filename: string,
  options?: { title?: string; subtitle?: string }
): void {
  const svg = buildBarcodeSvgString(value, options);
  const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename.endsWith(".svg") ? filename : `${filename}.svg`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 500);
}

export function triggerBarcodePngDownload(
  value: string,
  filename: string,
  options?: { title?: string; subtitle?: string }
): void {
  const svg = buildBarcodeSvgString(value, { ...options, moduleWidth: 3, barHeight: 88 });
  const svgBlob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(svgBlob);
  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement("canvas");
    canvas.width = img.width * 2;
    canvas.height = img.height * 2;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.scale(2, 2);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, img.width, img.height);
      ctx.drawImage(img, 0, 0);
      canvas.toBlob((pngBlob) => {
        if (pngBlob) {
          const pngUrl = URL.createObjectURL(pngBlob);
          const anchor = document.createElement("a");
          anchor.href = pngUrl;
          anchor.download = filename.endsWith(".png") ? filename : `${filename}.png`;
          document.body.appendChild(anchor);
          anchor.click();
          anchor.remove();
          window.setTimeout(() => URL.revokeObjectURL(pngUrl), 500);
        }
        URL.revokeObjectURL(url);
      }, "image/png");
    } else {
      URL.revokeObjectURL(url);
    }
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
  };
  img.src = url;
}
