import { useEffect, useMemo, useState } from "react";
import { MapPin, Zap } from "lucide-react";
import {
  formatZoneEta,
  getActiveHubZones,
  getMinActiveZoneFee,
  type TenantConfig,
} from "@/lib/api/catalogMeta";
import { EDITORIAL_MEDIA, PRODUCT_SHOWCASE_MEDIA } from "@/lib/mediaAssets";
import { cn, formatMoney } from "@/lib/utils";
import type { AuthRouteMode } from "@/pages/AuthPage";

interface AuthAnimatedShowcaseProps {
  mode: AuthRouteMode;
  tenant: TenantConfig;
}

const EDITORIAL_REEL = [
  {
    src: PRODUCT_SHOWCASE_MEDIA.luxuryGiftBox,
    world: "Gifts & Flowers",
    label: "Signature Satin Parcel",
  },
  {
    src: EDITORIAL_MEDIA.storyEditorial,
    world: "Curated Living",
    label: "Morning Ritual Edit",
  },
  {
    src: EDITORIAL_MEDIA.journalGourmet,
    world: "Gourmet Kitchen",
    label: "Small-Batch Pantry",
  },
] as const;

const DHAKA_NETWORK_NODES = [
  { id: "uttara", label: "Uttara", x: 222, y: 26, path: "M220,104 Q221,64 222,26", delay: "0s", dur: "3.4s" },
  { id: "gulshan", label: "Gulshan", x: 344, y: 58, path: "M220,104 Q286,74 344,58", delay: "0.7s", dur: "2.9s" },
  { id: "badda", label: "Badda", x: 368, y: 146, path: "M220,104 Q300,122 368,146", delay: "1.4s", dur: "3.2s" },
  { id: "motijheel", label: "Motijheel", x: 238, y: 186, path: "M220,104 Q230,148 238,186", delay: "2.1s", dur: "3.5s" },
  { id: "dhanmondi", label: "Dhanmondi", x: 96, y: 148, path: "M220,104 Q152,126 96,148", delay: "0.4s", dur: "3.1s" },
  { id: "mirpur", label: "Mirpur", x: 98, y: 56, path: "M220,104 Q154,74 98,56", delay: "1.1s", dur: "3.6s" },
] as const;

const COPY_BY_MODE: Record<AuthRouteMode, { headline: string; subtitle: string }> = {
  login: {
    headline: "A little more life, in every little thing.",
    subtitle:
      "Hand-curated lifestyle essentials across six worlds, dispatched same-day through Dhaka's special-zone network.",
  },
  register: {
    headline: "Curated living, precision-delivered across Dhaka.",
    subtitle:
      "One refined destination for pantry, beauty, style, home, family, and gifting — wrapped and delivered in 45–90 minutes.",
  },
  "forgot-password": {
    headline: "Thoughtful parcels, protected end to end.",
    subtitle:
      "Your account, saved addresses, and order history remain encrypted while you restore access.",
  },
};

export function AuthAnimatedShowcase({ mode, tenant }: AuthAnimatedShowcaseProps) {
  const [reelIndex, setReelIndex] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setReelIndex((prev) => (prev + 1) % EDITORIAL_REEL.length);
    }, 5600);
    return () => window.clearInterval(timer);
  }, []);

  const activeZones = useMemo(() => getActiveHubZones(tenant), [tenant]);
  const fastestZone = activeZones[0] ?? null;
  const startingFee = getMinActiveZoneFee(tenant);
  const zoneAreaNames = useMemo(
    () => activeZones.slice(0, 6).map((z) => z.areas[0] ?? z.name),
    [activeZones]
  );

  const activeSlide = EDITORIAL_REEL[reelIndex] ?? EDITORIAL_REEL[0];
  const copy = COPY_BY_MODE[mode];

  return (
    <>
      {/* Compact Animated Brand Strip for Mobile & Tablet (< lg) */}
      <div className="relative overflow-hidden border-b border-line bg-[#081326] px-5 py-4 text-[#fdfbf7] lg:hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full bg-[#f0c400]/16 blur-2xl animate-auth-orb"
        />
        <div className="relative z-10 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 font-sans text-[11px] font-semibold text-[#f5dc78]">
              <span className="h-1.5 w-3 rounded-full bg-[#f0c400]" aria-hidden="true" />
              {tenant.name}
            </span>
            <p className="mt-1 font-serif text-lg font-normal leading-snug text-[#fdfbf7]">
              {copy.headline}
            </p>
          </div>
          <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-[#f0c400]/40 shadow-md">
            <img
              src={activeSlide.src}
              alt=""
              width={48}
              height={48}
              decoding="async"
              className="h-full w-full object-cover"
            />
          </div>
        </div>
      </div>

      {/* Desktop Core-Concept Animated Brand Showcase (lg+) */}
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-gradient-to-br from-[#081326] via-[#0e2144] to-[#071122] p-6 text-[#fdfbf7] dark:border-r dark:border-[#2d2720] lg:flex lg:col-span-6 xl:p-7">
        {/* Precision Architectural Drafting Grid & Subtle Studio Light */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-30"
          style={{
            backgroundImage:
              "linear-gradient(to right, rgba(255,255,255,0.05) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.05) 1px, transparent 1px)",
            backgroundSize: "36px 36px",
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-16 top-6 h-56 w-56 rounded-full bg-[#f0c400]/12 blur-3xl animate-auth-orb"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-14 bottom-12 h-64 w-64 rounded-full bg-[#2456b8]/28 blur-3xl animate-auth-orb"
        />

        {/* Top Bar: Flagship Brand Identity + Live Dispatch Telemetry */}
        <div className="relative z-10 flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/18 bg-[#0b1830]/80 px-3 py-1 font-sans text-xs font-medium text-[#fdfbf7]">
            <span className="h-1.5 w-3.5 rounded-full bg-[#f0c400]" aria-hidden="true" />
            {tenant.name}
          </span>

          <span className="inline-flex items-center gap-1.5 font-sans text-[11px] font-medium text-[#e7e1d4]/90">
            <span className="relative flex h-2 w-2" aria-hidden="true">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#f0c400] opacity-70" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-[#f0c400]" />
            </span>
            Dhaka Express Network
          </span>
        </div>

        {/* Centerpiece: Animated Dhaka Zone Constellation + Living Editorial Parcel Reel */}
        <div className="relative z-10 my-2.5 flex flex-1 flex-col justify-center">
          <div className="relative mx-auto w-full max-w-[440px]">
            {/* Bespoke Animated SVG Dhaka Special-Zone Delivery Constellation */}
            <svg
              viewBox="0 0 440 212"
              className="h-auto w-full overflow-visible"
              role="img"
              aria-label="Animated ZipGrip Dhaka special-zone express delivery network"
            >
              <defs>
                <radialGradient id="zgCoreGlow" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#f0c400" stopOpacity="0.28" />
                  <stop offset="65%" stopColor="#1f4ea8" stopOpacity="0.12" />
                  <stop offset="100%" stopColor="#081326" stopOpacity="0" />
                </radialGradient>
                <linearGradient id="zgArcGold" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#f0c400" stopOpacity="0.85" />
                  <stop offset="100%" stopColor="#fdfbf7" stopOpacity="0.35" />
                </linearGradient>
              </defs>

              {/* Ambient glow & pulsing precision telemetry rings */}
              <circle cx="220" cy="104" r="96" fill="url(#zgCoreGlow)" />
              <circle
                cx="220"
                cy="104"
                r="52"
                fill="none"
                stroke="rgba(240,196,0,0.22)"
                strokeWidth="1"
              />
              <circle
                cx="220"
                cy="104"
                r="82"
                fill="none"
                stroke="rgba(255,255,255,0.1)"
                strokeWidth="1"
                strokeDasharray="3 5"
              />
              <circle
                cx="220"
                cy="104"
                r="62"
                fill="none"
                stroke="rgba(240,196,0,0.34)"
                strokeWidth="1.2"
                className="animate-auth-radar"
              />

              {/* Curved Dhaka express routes + animated parcel light pulses */}
              {DHAKA_NETWORK_NODES.map((node) => (
                <g key={node.id}>
                  <path
                    d={node.path}
                    fill="none"
                    stroke="rgba(255,255,255,0.14)"
                    strokeWidth="1.25"
                  />
                  <path
                    d={node.path}
                    fill="none"
                    stroke="url(#zgArcGold)"
                    strokeWidth="1.5"
                    className="animate-auth-route"
                  />
                  {/* Glowing parcel packet traveling along the zone curve */}
                  <circle r="3" fill="#f0c400">
                    <animateMotion
                      dur={node.dur}
                      begin={node.delay}
                      repeatCount="indefinite"
                      path={node.path}
                    />
                  </circle>

                  {/* Zone beacon node */}
                  <circle
                    cx={node.x}
                    cy={node.y}
                    r="6.5"
                    fill="rgba(240,196,0,0.16)"
                    className="animate-auth-beacon"
                    style={{ animationDelay: node.delay }}
                  />
                  <circle cx={node.x} cy={node.y} r="3" fill="#f5dc78" />
                  <text
                    x={node.x}
                    y={node.y < 100 ? node.y - 11 : node.y + 16}
                    textAnchor="middle"
                    fill="#ece6da"
                    fontSize="10.5"
                    fontWeight="500"
                    fontFamily="Instrument Sans, sans-serif"
                  >
                    {node.label}
                  </text>
                </g>
              ))}
            </svg>

            {/* Central Living Editorial Parcel Medallion anchored over network hub */}
            <div className="pointer-events-none absolute left-1/2 top-[49%] -translate-x-1/2 -translate-y-1/2">
              <div className="relative h-[86px] w-[86px] overflow-hidden rounded-2xl border-2 border-[#f0c400]/70 bg-[#0b1830] shadow-[0_14px_36px_rgba(4,10,24,0.65)]">
                {EDITORIAL_REEL.map((slide, idx) => (
                  <img
                    key={slide.label}
                    src={slide.src}
                    alt=""
                    width={86}
                    height={86}
                    decoding="async"
                    className={cn(
                      "absolute inset-0 h-full w-full object-cover transition-opacity duration-1000 ease-out hero-slow-zoom",
                      idx === reelIndex ? "opacity-100" : "opacity-0"
                    )}
                  />
                ))}
                <span
                  aria-hidden="true"
                  className="absolute bottom-1 right-1 flex h-5 w-5 items-center justify-center rounded-md bg-[#f0c400] text-[#0b162c] shadow"
                >
                  <Zap className="h-3 w-3 fill-current" strokeWidth={2.2} />
                </span>
              </div>
            </div>
          </div>

          {/* Quiet Active Reel Caption + Executive Valuation KPI Strip */}
          <div className="mt-2 flex items-center justify-center gap-2 font-sans text-[11px] text-[#ded8cc]/90">
            <span className="font-semibold text-[#f5dc78]">{activeSlide.world}</span>
            <span aria-hidden="true" className="text-white/35">
              ·
            </span>
            <span>{activeSlide.label}</span>
          </div>

          <dl className="mt-3.5 grid grid-cols-3 divide-x divide-white/15 border-y border-white/14 py-2.5 text-center">
            <div className="px-2">
              <dt className="font-sans text-[10.5px] text-[#d4cec2]/80">Express ETA</dt>
              <dd className="tabular mt-0.5 font-sans text-sm font-semibold text-[#fdfbf7]">
                {fastestZone ? formatZoneEta(fastestZone) : "45–90 min"}
              </dd>
            </div>
            <div className="px-2">
              <dt className="font-sans text-[10.5px] text-[#d4cec2]/80">Dhaka Zones</dt>
              <dd className="tabular mt-0.5 font-sans text-sm font-semibold text-[#f5dc78]">
                {activeZones.length} Active
              </dd>
            </div>
            <div className="px-2">
              <dt className="font-sans text-[10.5px] text-[#d4cec2]/80">Curated Catalog</dt>
              <dd className="tabular mt-0.5 font-sans text-sm font-semibold text-[#fdfbf7]">
                6 Worlds
              </dd>
            </div>
          </dl>
        </div>

        {/* Bottom Editorial Statement & Live Dhaka Special-Zone Footer */}
        <div className="relative z-10">
          <h2 className="font-serif text-[1.48rem] font-normal leading-[1.15] tracking-[-0.02em] text-[#fdfbf7] xl:text-[1.66rem]">
            {copy.headline}
          </h2>
          <p className="mt-1 max-w-md font-sans text-[12px] leading-relaxed text-[#e5dfd3]/88">
            {copy.subtitle}
          </p>

          {activeZones.length > 0 && (
            <div
              data-testid="auth-dhaka-zones-preview"
              className="mt-3 border-t border-white/15 pt-2.5"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-sans font-semibold text-[#fdfbf7]">
                  <MapPin className="h-3.5 w-3.5 text-[#f5dc78]" strokeWidth={1.9} aria-hidden="true" />
                  {tenant.regionLabel} · {activeZones.length} Active Zones
                </span>
                <span className="tabular font-sans font-medium text-[#f5dc78]">
                  From {formatMoney(startingFee, tenant.currencySymbol)}
                  {fastestZone ? ` · ${formatZoneEta(fastestZone)}` : ""}
                </span>
              </div>
              <p className="mt-1 font-sans text-[11.5px] text-[#dad4c8]/85">
                {zoneAreaNames.join(" · ")}
              </p>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
