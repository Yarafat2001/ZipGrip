import { useMemo, useState } from "react";
import { Check, Copy, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  encodeCode128B,
  triggerBarcodePngDownload,
  triggerBarcodeSvgDownload,
} from "@/lib/barcode";
import { cn } from "@/lib/utils";

interface BarcodeLabelProps {
  value: string;
  title?: string;
  subtitle?: string;
  compact?: boolean;
  showActions?: boolean;
  className?: string;
}

export function BarcodeLabel({
  value,
  title,
  subtitle,
  compact = false,
  showActions = true,
  className,
}: BarcodeLabelProps) {
  const [copied, setCopied] = useState(false);
  const encoded = useMemo(() => encodeCode128B(value), [value]);

  const moduleWidth = compact ? 1.5 : 2;
  const barHeight = compact ? 42 : 64;
  const svgWidth = encoded.totalModules * moduleWidth;

  const handleCopy = () => {
    void navigator.clipboard
      ?.writeText(encoded.value)
      .then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1600);
      })
      .catch(() => undefined);
  };

  const fileBase = encoded.value.toLowerCase().replace(/[^a-z0-9-]+/g, "-");

  return (
    <div
      data-testid="barcode-label"
      className={cn(
        "rounded-xl border border-line bg-surface p-4 text-center",
        compact && "p-3",
        className
      )}
    >
      {title && (
        <p className="mb-2 truncate font-sans text-[12.5px] font-semibold text-navy-deep">
          {title}
        </p>
      )}

      <div className="mx-auto inline-flex max-w-full flex-col items-center overflow-hidden rounded-lg border border-line/80 bg-white px-2 py-2.5">
        <svg
          role="img"
          aria-label={`Code 128 barcode for ${encoded.value}`}
          width={svgWidth}
          height={barHeight}
          viewBox={`0 0 ${svgWidth} ${barHeight}`}
          className="h-auto max-w-full"
        >
          <rect width={svgWidth} height={barHeight} fill="#ffffff" />
          {encoded.bars.map((bar, idx) => (
            <rect
              key={`${bar.x}-${idx}`}
              x={bar.x * moduleWidth}
              y={0}
              width={bar.width * moduleWidth}
              height={barHeight}
              fill="#141722"
            />
          ))}
        </svg>

        <p
          className={cn(
            "tabular mt-1.5 font-sans font-bold tracking-[0.16em] text-[#141722]",
            compact ? "text-[11px]" : "text-[12.5px]"
          )}
        >
          {encoded.value}
        </p>

        {subtitle && (
          <p className="tabular mt-0.5 font-sans text-[11px] font-medium text-[#555866]">
            {subtitle}
          </p>
        )}
      </div>

      {showActions && (
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleCopy}
            className="h-8 px-3 font-sans text-[11.5px]"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {copied ? "Copied SKU" : "Copy SKU"}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => triggerBarcodePngDownload(encoded.value, fileBase, { title, subtitle })}
            className="h-8 px-3 font-sans text-[11.5px]"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            PNG
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => triggerBarcodeSvgDownload(encoded.value, fileBase, { title, subtitle })}
            className="h-8 px-3 font-sans text-[11.5px]"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            SVG
          </Button>
        </div>
      )}
    </div>
  );
}
