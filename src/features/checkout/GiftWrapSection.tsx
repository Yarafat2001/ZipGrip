import { Gift, EyeOff, Feather } from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  GIFT_WRAP_OPTIONS,
  type GiftWrapPayload,
  type GiftWrapStyle,
} from "@/lib/api/giftWrap";
import { formatMoney, cn } from "@/lib/utils";

const MESSAGE_MAX = 280;

interface GiftWrapSectionProps {
  style: GiftWrapStyle;
  onStyleChange: (style: GiftWrapStyle) => void;
  details: GiftWrapPayload;
  onDetailsChange: (next: GiftWrapPayload) => void;
  currencySymbol: string;
  fieldErrors: Record<string, string>;
}

/**
 * Tactile luxury gift-wrapping selector and custom cotton-card message composer
 * with a live stationery preview matching ZipGrip's navy, gold, and ivory palette.
 */
export function GiftWrapSection({
  style,
  onStyleChange,
  details,
  onDetailsChange,
  currencySymbol,
  fieldErrors,
}: GiftWrapSectionProps) {
  const isGiftSelected = style !== "none";
  const selectedOption = GIFT_WRAP_OPTIONS.find((opt) => opt.id === style) ?? GIFT_WRAP_OPTIONS[0]!;
  const hasPreviewContent =
    details.recipientName.trim().length > 0 ||
    details.message.trim().length > 0 ||
    details.senderName.trim().length > 0;

  return (
    <fieldset
      className="rounded-2xl border border-line bg-surface p-5 shadow-[0_8px_28px_rgba(14,24,40,0.04)] sm:p-7"
      data-testid="gift-wrap-section"
    >
      <legend className="sr-only">4. Luxury gift wrapping</legend>
      <div className="flex items-center gap-3 border-b border-line pb-4">
        <span className="tabular inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-navy font-sans text-xs font-bold text-[#fdfbf7]">
          4
        </span>
        <h2 className="inline-flex items-center gap-2 font-serif text-[22px] font-medium leading-tight text-ink">
          <Gift className="h-5 w-5 text-gold-text" strokeWidth={1.65} aria-hidden="true" />
          Luxury gift wrapping
        </h2>
      </div>
      <p className="mt-3 text-sm leading-relaxed text-secondary">
        Dress your parcel for someone special — include a personalized cotton message card and
        hide pricing on the packing slip.
      </p>

      <div className="mt-5 grid gap-3 sm:grid-cols-3" role="radiogroup" aria-label="Gift wrapping style">
        {GIFT_WRAP_OPTIONS.map((option) => {
          const active = style === option.id;
          return (
            <label
              key={option.id}
              data-testid={`gift-option-${option.id}`}
              className={cn(
                "flex cursor-pointer flex-col rounded-xl border p-4 transition-all duration-200 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-navy",
                active
                  ? "border-navy bg-cream shadow-[0_6px_20px_rgba(23,59,130,0.08)]"
                  : "border-line-strong bg-paper/35 hover:border-navy/40 hover:bg-cream/50"
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <input
                  type="radio"
                  name="giftWrapStyle"
                  value={option.id}
                  checked={active}
                  onChange={() => onStyleChange(option.id)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--zg-accent)]"
                />
                <span className="tabular text-xs font-semibold text-navy">
                  {option.fee === 0 ? "Free" : `+${formatMoney(option.fee, currencySymbol)}`}
                </span>
              </div>

              <span className="mt-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-gold-text">
                {option.tagline}
              </span>
              <span className="mt-1 font-sans text-[17px] font-semibold leading-snug text-navy">
                {option.label}
              </span>
              <span className="mt-1.5 text-xs leading-relaxed text-secondary">
                {option.description}
              </span>
            </label>
          );
        })}
      </div>

      {isGiftSelected && (
        <div
          className="mt-6 space-y-5 border-t border-line pt-6"
          data-testid="gift-message-composer"
        >
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-navy">
            <Feather className="h-3.5 w-3.5 text-gold-text" strokeWidth={1.6} aria-hidden="true" />
            Personalized message card
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="gift-recipient"
                className="mb-1.5 block text-xs font-semibold text-navy"
              >
                To <span className="font-normal text-muted">(optional)</span>
              </label>
              <Input
                id="gift-recipient"
                type="text"
                value={details.recipientName}
                onChange={(e) =>
                  onDetailsChange({ ...details, recipientName: e.target.value })
                }
                placeholder="e.g. Amma, Farah"
                maxLength={80}
                aria-invalid={Boolean(fieldErrors.giftRecipient)}
                aria-describedby="err-gift-recipient"
                className="rounded-none border-line-strong bg-surface"
              />
              <p id="err-gift-recipient" className="mt-1 min-h-4 text-xs text-danger">
                {fieldErrors.giftRecipient ?? ""}
              </p>
            </div>

            <div>
              <label htmlFor="gift-sender" className="mb-1.5 block text-xs font-semibold text-navy">
                From <span className="font-normal text-muted">(optional)</span>
              </label>
              <Input
                id="gift-sender"
                type="text"
                value={details.senderName}
                onChange={(e) => onDetailsChange({ ...details, senderName: e.target.value })}
                placeholder="e.g. With love, Amina"
                maxLength={80}
                aria-invalid={Boolean(fieldErrors.giftSender)}
                aria-describedby="err-gift-sender"
                className="rounded-none border-line-strong bg-surface"
              />
              <p id="err-gift-sender" className="mt-1 min-h-4 text-xs text-danger">
                {fieldErrors.giftSender ?? ""}
              </p>
            </div>
          </div>

          <div>
            <label htmlFor="gift-message" className="mb-1.5 block text-xs font-semibold text-navy">
              Your personal note <span className="font-normal text-muted">(optional)</span>
            </label>
            <textarea
              id="gift-message"
              rows={3}
              value={details.message}
              onChange={(e) =>
                onDetailsChange({ ...details, message: e.target.value.slice(0, MESSAGE_MAX) })
              }
              maxLength={MESSAGE_MAX}
              placeholder="Write a warm birthday wish, thank-you note, or quiet celebration message…"
              aria-invalid={Boolean(fieldErrors.giftMessage)}
              aria-describedby="err-gift-message gift-message-count"
              className="w-full resize-y border border-line-strong bg-surface px-4 py-3 text-sm text-ink placeholder:text-muted focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-navy"
            />
            <div className="mt-1 flex items-center justify-between gap-2 text-[11px]">
              <span id="err-gift-message" className="text-danger">
                {fieldErrors.giftMessage ?? ""}
              </span>
              <span id="gift-message-count" className="tabular text-muted">
                {details.message.length}/{MESSAGE_MAX}
              </span>
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-3 bg-cream/75 px-4 py-3 text-xs text-navy">
            <input
              type="checkbox"
              checked={details.hidePrices}
              onChange={(e) => onDetailsChange({ ...details, hidePrices: e.target.checked })}
              className="h-4 w-4 accent-[var(--zg-accent)]"
            />
            <EyeOff className="h-3.5 w-3.5 shrink-0 text-gold-text" strokeWidth={1.6} aria-hidden="true" />
            <span>
              <strong className="font-semibold">Gift receipt</strong> — omit item prices from the
              enclosed packing slip
            </span>
          </label>

          {/* Live cotton stationery preview card */}
          <div
            className="rounded-xl border border-line-strong bg-surface p-5 sm:p-6"
            data-testid="gift-card-preview"
          >
            <div className="rounded-lg border border-gold/55 px-5 py-6 text-center">
              <p className="text-[9px] font-semibold uppercase tracking-[0.22em] text-gold-text">
                {selectedOption.label}
              </p>
              {hasPreviewContent ? (
                <>
                  {details.recipientName.trim() && (
                    <p className="mt-3 font-sans text-base italic text-navy">
                      To {details.recipientName.trim()},
                    </p>
                  )}
                  {details.message.trim() && (
                    <p className="mx-auto mt-2 max-w-md whitespace-pre-line font-sans text-[17px] italic leading-relaxed text-ink">
                      &ldquo;{details.message.trim()}&rdquo;
                    </p>
                  )}
                  {details.senderName.trim() && (
                    <p className="mt-3 font-sans text-sm text-secondary">
                      — {details.senderName.trim()}
                    </p>
                  )}
                </>
              ) : (
                <p className="mt-3 font-sans text-sm italic text-muted">
                  Your message will appear here on heavyweight cotton cardstock.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </fieldset>
  );
}
