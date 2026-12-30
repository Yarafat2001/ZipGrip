import { useEffect, useMemo, useState } from "react";
import { MapPin, Zap } from "lucide-react";
import {
  formatZoneEta,
  getActiveHubZones,
  getMinActiveZoneFee,
  type DeliveryZone,
  type TenantConfig,
} from "@/lib/api/catalogMeta";
import { EDITORIAL_MEDIA, PRODUCT_SHOWCASE_MEDIA } from "@/lib/mediaAssets";
import { cn, formatMoney } from "@/lib/utils";
import type { AuthRouteMode } from "@/pages/AuthPage";

interface AuthAnimatedShowcaseProps {
  mode: AuthRouteMode;
  tenant: TenantConfig;
}

const REEL_MEDIA = [
  PRODUCT_SHOWCASE_MEDIA.luxuryGiftBox,
  EDITORIAL_MEDIA.storyEditorial,
  EDITORIAL_MEDIA.journalGourmet,
] as const;

const HUB_CENTER = { x: 220, y: 102 } as const;

function shortZoneName(zone: DeliveryZone): string {
  return zone.name.split("·")[0]?.trim() || zone.areas[0] || zone.name;
}

/**
 * Auth-page left showcase: a live operational view of the tenant's city hub and its
 * special delivery zones, driven entirely by `tenant.hub` so hub copy, zone nodes,
 * fees, ETAs and cutoffs follow the backend configuration.
 */
export function AuthAnimatedShowcase({ mode, tenant }: AuthAnimatedShowcaseProps) {
  const [reelIndex, setReelIndex] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setReelIndex((prev) => prev + 1);
    }, 5600);
    return () => window.clearInterval(timer);
  }, []);

  const hub = tenant.hub;
  const activeZones = useMemo(() => getActiveHubZones(tenant), [tenant]);
  const fastestZone = useMemo(() => {
    return activeZones.reduce<DeliveryZone | null>(
      (best, zone) => (!best || zone.etaMinMinutes < best.etaMinMinutes ? zone : best),
      null
    );
  }, [activeZones]);
  const startingFee = getMinActiveZoneFee(tenant);
  const hubLive = hub.active && activeZones.length > 0;
  const zoneAreaNames = useMemo(
    () => activeZones.slice(0, 6).map((zone) => shortZoneName(zone)),
    [activeZones]
  );

  // Reel captions are operational zone facts (never generic product branding).
  const reelSlides = useMemo(
    () =>
      REEL_MEDIA.map((src, index) => ({
        src,
        zone: activeZones[index] ?? null,
      })),
    [activeZones]
  );
  const activeSlideIndex = reelSlides.length > 0 ? reelIndex % reelSlides.length : 0;
  const activeSlide = reelSlides[activeSlideIndex]!;

  const networkNodes = useMemo(() => {
    const zones = activeZones.slice(0, 6);
    const count = Math.max(zones.length, 1);
    return zones.map((zone, index) => {
      const angle = -Math.PI / 2 + (index * 2 * Math.PI) / count;
      const x = HUB_CENTER.x + 152 * Math.cos(angle);
      const y = HUB_CENTER.y + 72 * Math.sin(angle);
      const midX = (HUB_CENTER.x + x) / 2 + (y - HUB_CENTER.y) * 0.22;
      const midY = (HUB_CENTER.y + y) / 2 - (x - HUB_CENTER.x) * 0.22;
      return {
        id: zone.id,
        label: shortZoneName(zone),
        x,
        y,
        path: `M${HUB_CENTER.x},${HUB_CENTER.y} Q${midX.toFixed(1)},${midY.toFixed(1)} ${x.toFixed(1)},${y.toFixed(1)}`,
        delay: `${(index * 0.55).toFixed(2)}s`,
        dur: `${(2.8 + (index % 3) * 0.35).toFixed(2)}s`,
      };
    });
  }, [activeZones]);

  const copy = useMemo(() => {
    const zoneLabel = activeZones.length === 1 ? "special zone" : "special zones";
    if (mode === "register") {
      return {
        headline: `One hub in ${hub.city}. ${activeZones.length} special ${activeZones.length === 1 ? "zone" : "zones"} within reach.`,
        subtitle: `${hub.name} dispatches across ${hub.regionLabel} from ${formatMoney(startingFee, tenant.currencySymbol)}, with same-day cutoffs up to ${hub.sameDayCutoff}.`,
      };
    }
    if (mode === "forgot-password") {
      return {
        headline: "Account recovery, protected end to end.",
        subtitle: `Restore access to your saved ${hub.city} zones, bag, and order history securely.`,
      };
    }
    return {
      headline: "One city hub. Every special zone within reach.",
      subtitle: `${hub.name} operates ${activeZones.length} ${zoneLabel} across ${hub.regionLabel} with live zone pricing and a ${hub.sameDayCutoff} same-day cutoff.`,
    };
  }, [mode, hub, activeZones.length, startingFee, tenant.currencySymbol]);

  const slideWorld = activeSlide.zone
    ? `Special zone · ${formatMoney(activeSlide.zone.deliveryFee, tenant.currencySymbol)}`
    : "Hub status";
  const slideLabel = activeSlide.zone
    ? `${shortZoneName(activeSlide.zone)} · ${formatZoneEta(activeSlide.zone)}`
    : `${hub.name} · ${hubLive ? "Live dispatch" : "Standby"}`;

  return (
    <>
      {/* Compact Hub Strip for Mobile & Tablet (< lg) */}
      <div
        data-testid="auth-hub-showcase-mobile"
        className="relative overflow-hidden border-b border-line bg-[#081326] px-5 py-4 text-[#fdfbf7] lg:hidden"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full bg-[#f0c400]/16 blur-2xl animate-auth-orb"
        />
        <div className="relative z-10 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 font-sans text-[11px] font-semibold text-[#f5dc78]">
              <span className="h-1.5 w-3 rounded-full bg-[#f0c400]" aria-hidden="true" />
              {tenant.name} · {hub.name}
            </span>
            <p className="mt-1 font-serif text-lg font-normal leading-snug text-[#fdfbf7]">
              {copy.headline}
            </p>
            <p className="mt-1.5 font-sans text-[11.5px] leading-relaxed text-[#ded8cc]/90">
              {activeZones.length} {activeZones.length === 1 ? "special zone" : "special zones"} · From{" "}
              {formatMoney(startingFee, tenant.currencySymbol)}
              {fastestZone ? ` · ${formatZoneEta(fastestZone)}` : ""} · Cutoff {hub.sameDayCutoff}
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
        {zoneAreaNames.length > 0 && (
          <p className="relative z-10 mt-2 font-sans text-[11px] leading-relaxed text-[#e7e1d4]/85">
            {zoneAreaNames.slice(0, 4).join(" · ")}
            {zoneAreaNames.length > 4 ? ` +${zoneAreaNames.length - 4}` : ""}
          </p>
        )}
      </div>

      {/* Desktop Hub Control Showcase (lg+) */}
      <aside
        data-testid="auth-hub-showcase"
        className="relative hidden flex-col justify-between overflow-hidden bg-gradient-to-br from-[#081326] via-[#0e2144] to-[#071122] p-6 text-[#fdfbf7] dark:border-r dark:border-[#2d2720] lg:flex lg:col-span-6 xl:p-7"
      >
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

        {/* Top Bar: Tenant + Hub Identity and Live Operational Status */}
        <div className="relative z-10 flex items-center justify-between gap-3">
          <span
            data-testid="auth-hub-badge"
            className="inline-flex min-w-0 items-center gap-2 rounded-full border border-white/18 bg-[#0b1830]/80 px-3 py-1 font-sans text-xs font-medium text-[#fdfbf7]"
          >
            <span className="h-1.5 w-3 shrink-0 rounded-full bg-[#f0c400]" aria-hidden="true" />
            <span className="truncate">
              {tenant.name} · {hub.name}
            </span>
          </span>

          <span className="inline-flex shrink-0 items-center gap-1.5 font-sans text-[11px] font-medium text-[#e7e1d4]/90">
            <span className="relative flex h-2 w-2" aria-hidden="true">
              {hubLive && (
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#f0c400] opacity-70" />
              )}
              <span
                className={cn(
                  "relative inline-flex h-2 w-2 rounded-full",
                  hubLive ? "bg-[#f0c400]" : "bg-[#8f9bb3]"
                )}
              />
            </span>
            {hub.city} Hub · {hubLive ? "Live dispatch" : "Standby"}
          </span>
        </div>

        {/* Centerpiece: Hub Constellation of Special Zones + Zone Operations Reel */}
        <div className="relative z-10 my-2 flex flex-1 flex-col justify-center">
          <div className="relative mx-auto w-full max-w-[420px]">
            <svg
              viewBox="0 0 440 208"
              className="h-auto w-full overflow-visible"
              role="img"
              aria-label={`${hub.name} special-zone dispatch network across ${hub.regionLabel}`}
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
              <circle cx={HUB_CENTER.x} cy={HUB_CENTER.y} r="96" fill="url(#zgCoreGlow)" />
              <circle
                cx={HUB_CENTER.x}
                cy={HUB_CENTER.y}
                r="52"
                fill="none"
                stroke="rgba(240,196,0,0.22)"
                strokeWidth="1"
              />
              <circle
                cx={HUB_CENTER.x}
                cy={HUB_CENTER.y}
                r="82"
                fill="none"
                stroke="rgba(255,255,255,0.1)"
                strokeWidth="1"
                strokeDasharray="3 5"
              />
              <circle
                cx={HUB_CENTER.x}
                cy={HUB_CENTER.y}
                r="62"
                fill="none"
                stroke="rgba(240,196,0,0.34)"
                strokeWidth="1.2"
                className="animate-auth-radar"
              />

              {/* Hub-to-zone routes with animated dispatch pulses */}
              {networkNodes.map((node) => (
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
                  <circle r="3" fill="#f0c400">
                    <animateMotion
                      dur={node.dur}
                      begin={node.delay}
                      repeatCount="indefinite"
                      path={node.path}
                    />
                  </circle>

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
                    y={node.y < HUB_CENTER.y ? node.y - 11 : node.y + 16}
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

            {/* Central Hub Medallion cycling through active-zone operations */}
            <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
              <div className="relative h-[84px] w-[84px] overflow-hidden rounded-2xl border-2 border-[#f0c400]/70 bg-[#0b1830] shadow-[0_14px_36px_rgba(4,10,24,0.65)]">
                {reelSlides.map((slide, idx) => (
                  <img
                    key={slide.src}
                    src={slide.src}
                    alt=""
                    width={84}
                    height={84}
                    decoding="async"
                    className={cn(
                      "absolute inset-0 h-full w-full object-cover transition-opacity duration-1000 ease-out hero-slow-zoom",
                      idx === activeSlideIndex ? "opacity-100" : "opacity-0"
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

          {/* Active Zone Operations Caption */}
          <div className="mt-1.5 flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 font-sans text-[11px] text-[#ded8cc]/90">
            <span className="font-semibold text-[#f5dc78]">{slideWorld}</span>
            <span aria-hidden="true" className="text-white/35">
              ·
            </span>
            <span>{slideLabel}</span>
          </div>

          {/* Hub Operating KPIs */}
          <dl className="mt-3 grid grid-cols-3 divide-x divide-white/15 border-y border-white/14 py-2.5 text-center">
            <div className="min-w-0 px-2">
              <dt className="font-sans text-[10.5px] text-[#d4cec2]/80">Hub hours</dt>
              <dd className="tabular mt-0.5 font-sans text-[12.5px] font-semibold leading-tight text-[#fdfbf7]">
                {hub.operatingHours}
              </dd>
            </div>
            <div className="min-w-0 px-2">
              <dt className="font-sans text-[10.5px] text-[#d4cec2]/80">Same-day cutoff</dt>
              <dd className="tabular mt-0.5 font-sans text-sm font-semibold text-[#f5dc78]">
                {hub.sameDayCutoff}
              </dd>
            </div>
            <div className="min-w-0 px-2">
              <dt className="font-sans text-[10.5px] text-[#d4cec2]/80">Special zones</dt>
              <dd className="tabular mt-0.5 font-sans text-sm font-semibold text-[#fdfbf7]">
                {activeZones.length} active
              </dd>
            </div>
          </dl>
        </div>

        {/* Bottom: Hub Statement & Live Special-Zone Directory */}
        <div className="relative z-10">
          <h2 className="font-serif text-[1.42rem] font-normal leading-[1.15] tracking-[-0.02em] text-[#fdfbf7] xl:text-[1.58rem]">
            {copy.headline}
          </h2>
          <p className="mt-1 max-w-md font-sans text-[11.5px] leading-relaxed text-[#e5dfd3]/88">
            {copy.subtitle}
          </p>

          <div
            data-testid="auth-hub-zones"
            className="mt-2.5 border-t border-white/15 pt-2.5"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 text-xs">
              <span className="inline-flex items-center gap-1.5 font-sans font-semibold text-[#fdfbf7]">
                <MapPin className="h-3.5 w-3.5 text-[#f5dc78]" strokeWidth={1.9} aria-hidden="true" />
                {hub.name} · {hub.regionLabel}
              </span>
              <span className="tabular font-sans text-[11px] font-medium text-[#f5dc78]">
                From {formatMoney(startingFee, tenant.currencySymbol)}
                {fastestZone ? ` · ${formatZoneEta(fastestZone)}` : ""}
              </span>
            </div>

            {activeZones.length > 0 ? (
              <ul className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1">
                {activeZones.slice(0, 6).map((zone) => (
                  <li
                    key={zone.id}
                    data-testid={`auth-hub-zone-${zone.id}`}
                    className="flex items-center justify-between gap-2 font-sans text-[10.5px] leading-snug"
                  >
                    <span className="truncate text-[#ece6da]">{shortZoneName(zone)}</span>
                    <span className="tabular shrink-0 font-semibold text-[#f5dc78]">
                      {formatMoney(zone.deliveryFee, tenant.currencySymbol)} · {zone.etaMinMinutes}–
                      {zone.etaMaxMinutes}m
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1.5 font-sans text-[11px] text-[#ded8cc]/85">
                No special zones are active at {hub.name} right now.
              </p>
            )}

            <p className="mt-1.5 truncate font-sans text-[10px] text-[#cfc9bd]/80">
              {hub.address} · Open {hub.operatingHours}
            </p>
          </div>
        </div>
      </aside>
    </>
  );
}
