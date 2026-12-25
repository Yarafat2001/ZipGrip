import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Star } from "lucide-react";
import {
  fetchProductReviews,
  submitProductReview,
  type ProductReviewsResponse,
} from "@/lib/api/reviews";
import { ApiProblemError } from "@/lib/api/problemDetails";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useTenant } from "@/features/tenant/TenantContext";
import { useAuth } from "@/features/auth/AuthContext";
import { cn } from "@/lib/utils";

const RATING_LABELS: Record<number, string> = {
  1: "Not for me",
  2: "Below expectations",
  3: "Good everyday find",
  4: "Very pleased",
  5: "Loved it",
};

function formatReviewDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(new Date(iso));
  } catch {
    return "";
  }
}

export function StarRow({
  rating,
  size = "sm",
  label,
}: {
  rating: number;
  size?: "sm" | "md";
  label?: string;
}) {
  const iconClass = size === "md" ? "h-4 w-4" : "h-3.5 w-3.5";
  return (
    <span
      className="inline-flex items-center gap-0.5"
      aria-label={label ?? `${rating.toFixed(1)} out of 5 stars`}
    >
      {[1, 2, 3, 4, 5].map((star) => {
        const filled = rating >= star - 0.25;
        return (
          <Star
            key={star}
            className={cn(
              iconClass,
              filled ? "fill-gold text-[#d9ae00]" : "fill-transparent text-[#d8d0bc]"
            )}
            strokeWidth={1.6}
            aria-hidden="true"
          />
        );
      })}
    </span>
  );
}

export function ProductReviews({
  productId,
  productName,
}: {
  productId: number;
  productName: string;
}) {
  const { tenantId } = useTenant();
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [starFilter, setStarFilter] = useState<number | null>(null);
  const [formOpen, setFormOpen] = useState(false);

  const [authorName, setAuthorName] = useState(user?.fullName ?? "");
  const [rating, setRating] = useState(5);
  const [hoveredRating, setHoveredRating] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [comment, setComment] = useState("");
  const [formError, setFormError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  useEffect(() => {
    if (user?.fullName && !authorName) {
      setAuthorName(user.fullName);
    }
  }, [user?.fullName, authorName]);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["reviews", tenantId, productId],
    queryFn: () => fetchProductReviews(tenantId, productId),
    staleTime: 30_000,
  });

  const submitMutation = useMutation({
    mutationFn: () =>
      submitProductReview(tenantId, productId, {
        authorName: authorName.trim(),
        rating,
        title: title.trim(),
        comment: comment.trim(),
      }),
    onSuccess: (created) => {
      queryClient.setQueryData<ProductReviewsResponse>(
        ["reviews", tenantId, productId],
        (prev) => ({
          summary: created.summary,
          reviews: [created.review, ...(prev?.reviews ?? [])],
        })
      );
      setTitle("");
      setComment("");
      setRating(5);
      setStarFilter(null);
      setFormError("");
      setSuccessMsg("Thank you — your review has been shared.");
      setFormOpen(false);
    },
    onError: (err) => {
      if (err instanceof ApiProblemError) {
        const problemWithErrors = err.problem as {
          errors?: Record<string, string[]>;
          detail?: string | null;
          title?: string | null;
        };
        if (problemWithErrors.errors && typeof problemWithErrors.errors === "object") {
          const first = Object.values(problemWithErrors.errors).flat().find(
            (msg): msg is string => typeof msg === "string" && msg.length > 0
          );
          if (first) {
            setFormError(first);
            return;
          }
        }
        setFormError(
          problemWithErrors.detail || problemWithErrors.title || "Could not submit your review."
        );
      } else {
        setFormError("We couldn't submit your review right now. Please try again.");
      }
    },
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setSuccessMsg("");
    const trimmedName = authorName.trim();
    const trimmedComment = comment.trim();
    if (trimmedName.length < 2 || trimmedName.length > 80) {
      setFormError("Please enter your name (2–80 characters).");
      return;
    }
    if (rating < 1 || rating > 5) {
      setFormError("Please choose a star rating from 1 to 5.");
      return;
    }
    if (trimmedComment.length < 10) {
      setFormError("Please write at least 10 characters about your experience.");
      return;
    }
    setFormError("");
    submitMutation.mutate();
  };

  const summary = data?.summary;
  const allReviews = data?.reviews ?? [];
  const visibleReviews =
    starFilter === null ? allReviews : allReviews.filter((r) => r.rating === starFilter);
  const displayRating = hoveredRating ?? rating;

  return (
    <section
      id="reviews"
      aria-labelledby="reviews-heading"
      className="mt-16 border-t border-line pt-14 sm:mt-20 sm:pt-16"
    >
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="kicker-editorial text-gold-text">Customer reflections</p>
          <h2
            id="reviews-heading"
            className="mt-2 font-sans text-[clamp(1.85rem,3.4vw,2.6rem)] font-semibold leading-[1.12] text-navy"
          >
            Reviews for {productName}
          </h2>
        </div>
        <Button
          type="button"
          variant={formOpen ? "secondary" : "gold"}
          size="md"
          data-testid="toggle-review-form-btn"
          onClick={() => {
            setFormOpen((v) => !v);
            setSuccessMsg("");
            setFormError("");
          }}
        >
          {formOpen ? "Close review form" : "Write a review"}
        </Button>
      </div>

      {successMsg && (
        <div
          role="status"
          aria-live="polite"
          className="mt-6 flex items-center gap-2 border border-line-strong bg-cream px-5 py-3.5 text-sm font-medium text-navy"
        >
          <Check className="h-4 w-4 shrink-0 text-navy" strokeWidth={2} aria-hidden="true" />
          {successMsg}
        </div>
      )}

      {isLoading ? (
        <div className="mt-8 grid gap-8 md:grid-cols-[300px_1fr]" role="status" aria-live="polite">
          <div className="h-52 animate-pulse bg-cream" />
          <div className="space-y-4">
            <div className="h-24 animate-pulse bg-cream" />
            <div className="h-24 animate-pulse bg-cream" />
          </div>
          <span className="sr-only">Loading customer reviews…</span>
        </div>
      ) : isError ? (
        <div role="alert" className="mt-8 border border-line bg-cream px-6 py-10 text-center">
          <p className="font-sans font-semibold text-xl text-navy">Reviews couldn&apos;t be loaded</p>
          <p className="mt-1 text-sm text-secondary">Please try again in a moment.</p>
          <Button variant="primary" size="sm" className="mt-4" onClick={() => void refetch()}>
            Retry reviews
          </Button>
        </div>
      ) : (
        <div className="mt-10 grid gap-10 lg:grid-cols-[330px_1fr] lg:gap-14">
          {/* Summary & 5-star to 1-star interactive breakdown */}
          <aside className="border-b border-line pb-8 lg:border-b-0 lg:border-r lg:pr-10 lg:pb-0">
            <div className="flex items-baseline gap-3">
              <span
                className="tabular font-sans text-5xl font-semibold leading-none text-navy"
                data-testid="average-rating-value"
              >
                {summary && summary.totalCount > 0 ? summary.averageRating.toFixed(1) : "—"}
              </span>
              <div>
                <StarRow
                  rating={summary?.averageRating ?? 0}
                  size="md"
                  label={`${summary?.averageRating.toFixed(1) ?? "0"} out of 5 average rating`}
                />
                <p className="tabular mt-1 text-xs text-muted">
                  Based on {summary?.totalCount ?? 0}{" "}
                  {(summary?.totalCount ?? 0) === 1 ? "review" : "reviews"}
                </p>
              </div>
            </div>

            <div className="mt-7 space-y-2.5" role="group" aria-label="Filter reviews by star rating">
              {(summary?.breakdown ?? [5, 4, 3, 2, 1].map((s) => ({ stars: s, count: 0, percentage: 0 }))).map(
                (row) => {
                  const isActive = starFilter === row.stars;
                  return (
                    <button
                      key={row.stars}
                      type="button"
                      onClick={() => setStarFilter(isActive ? null : row.stars)}
                      aria-pressed={isActive}
                      data-testid={`rating-bar-${row.stars}`}
                      className={cn(
                        "group flex w-full items-center gap-3 py-1 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy",
                        isActive ? "text-navy" : "text-secondary hover:text-navy"
                      )}
                    >
                      <span className="tabular inline-flex w-10 shrink-0 items-center gap-1 text-xs font-semibold">
                        {row.stars}
                        <Star
                          className="h-3 w-3 fill-gold text-[#d9ae00]"
                          strokeWidth={1.5}
                          aria-hidden="true"
                        />
                      </span>
                      <span className="h-2 flex-1 overflow-hidden bg-cream">
                        <span
                          className={cn(
                            "block h-full transition-all duration-300",
                            isActive ? "bg-navy" : "bg-gold"
                          )}
                          style={{ width: `${row.percentage}%` }}
                        />
                      </span>
                      <span className="tabular w-8 shrink-0 text-right text-xs text-muted">
                        {row.count}
                      </span>
                    </button>
                  );
                }
              )}
            </div>

            {starFilter !== null && (
              <button
                type="button"
                onClick={() => setStarFilter(null)}
                className="mt-4 text-xs font-semibold text-navy underline underline-offset-4 hover:text-gold-text focus-visible:outline-2 focus-visible:outline-navy"
              >
                Show all ratings
              </button>
            )}
          </aside>

          {/* Right column: Submission form + editorial review feed */}
          <div>
            {formOpen && (
              <form
                onSubmit={handleSubmit}
                data-testid="review-submit-form"
                className="mb-10 bg-cream p-6 sm:p-8"
                noValidate
              >
                <h3 className="font-sans text-2xl font-semibold text-navy">Share your experience</h3>
                <p className="mt-1 text-xs text-muted">
                  Your note helps others choose thoughtfully.
                </p>

                <fieldset className="mt-5">
                  <legend className="text-xs font-semibold uppercase tracking-[0.1em] text-navy">
                    Your rating
                  </legend>
                  <div className="mt-2 flex flex-wrap items-center gap-3">
                    <div
                      className="inline-flex items-center gap-1"
                      role="radiogroup"
                      aria-label="Star rating"
                      onMouseLeave={() => setHoveredRating(null)}
                    >
                      {[1, 2, 3, 4, 5].map((value) => {
                        const selected = rating === value;
                        const active = value <= displayRating;
                        return (
                          <button
                            key={value}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            aria-label={`${value} ${value === 1 ? "star" : "stars"}`}
                            data-testid={`review-star-input-${value}`}
                            onClick={() => setRating(value)}
                            onMouseEnter={() => setHoveredRating(value)}
                            className="inline-flex h-10 w-10 items-center justify-center rounded-full transition-transform hover:scale-110 focus-visible:outline-2 focus-visible:outline-navy"
                          >
                            <Star
                              className={cn(
                                "h-6 w-6 transition-colors",
                                active ? "fill-gold text-[#d4a800]" : "fill-transparent text-[#c8bfaa]"
                              )}
                              strokeWidth={1.6}
                              aria-hidden="true"
                            />
                          </button>
                        );
                      })}
                    </div>
                    <span className="font-sans text-sm italic text-navy">
                      {RATING_LABELS[displayRating]}
                    </span>
                  </div>
                </fieldset>

                <div className="mt-5 grid gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="review-author"
                      className="block text-xs font-semibold uppercase tracking-[0.08em] text-navy"
                    >
                      Your name
                    </label>
                    <Input
                      id="review-author"
                      type="text"
                      value={authorName}
                      onChange={(e) => setAuthorName(e.target.value)}
                      placeholder="e.g. Nusrat J."
                      maxLength={80}
                      required
                      className="mt-1.5 rounded-none border-line-strong bg-surface"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="review-title"
                      className="block text-xs font-semibold uppercase tracking-[0.08em] text-navy"
                    >
                      Headline <span className="font-normal lowercase text-muted">(optional)</span>
                    </label>
                    <Input
                      id="review-title"
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="Short summary"
                      maxLength={100}
                      className="mt-1.5 rounded-none border-line-strong bg-surface"
                    />
                  </div>
                </div>

                <div className="mt-4">
                  <label
                    htmlFor="review-comment"
                    className="block text-xs font-semibold uppercase tracking-[0.08em] text-navy"
                  >
                    Your review
                  </label>
                  <textarea
                    id="review-comment"
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    rows={4}
                    maxLength={1000}
                    required
                    placeholder="Tell us how you liked the quality, texture, packaging, or gifting experience…"
                    className="mt-1.5 w-full resize-y border border-line-strong bg-surface px-4 py-3 text-sm text-ink placeholder:text-muted focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-navy"
                  />
                  <div className="tabular mt-1 flex justify-between text-[11px] text-muted">
                    <span>Minimum 10 characters</span>
                    <span>{comment.length}/1000</span>
                  </div>
                </div>

                {formError && (
                  <p role="alert" className="mt-3 text-xs font-medium text-danger">
                    {formError}
                  </p>
                )}

                <div className="mt-5 flex flex-wrap items-center gap-3">
                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    disabled={submitMutation.isPending}
                    data-testid="review-submit-btn"
                  >
                    {submitMutation.isPending ? "Publishing…" : "Publish review"}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="md"
                    onClick={() => setFormOpen(false)}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            )}

            {visibleReviews.length === 0 ? (
              <div className="border border-line bg-cream px-6 py-12 text-center">
                <p className="font-sans font-semibold text-xl text-navy">
                  {starFilter !== null
                    ? `No ${starFilter}-star reviews yet`
                    : "Be the first to share a note"}
                </p>
                <p className="mt-1 text-sm text-secondary">
                  {starFilter !== null
                    ? "Try clearing the rating filter to read other customer reflections."
                    : "Share how this find fits into your kitchen, ritual, or gifting."}
                </p>
                {starFilter !== null ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    className="mt-4"
                    onClick={() => setStarFilter(null)}
                  >
                    Show all reviews
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    size="sm"
                    className="mt-4"
                    onClick={() => setFormOpen(true)}
                  >
                    Write a review
                  </Button>
                )}
              </div>
            ) : (
              <ul className="divide-y divide-line" data-testid="reviews-list">
                {visibleReviews.map((review) => (
                  <li key={review.id} className="py-6 first:pt-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <StarRow rating={review.rating} label={`${review.rating} out of 5 stars`} />
                        <span className="text-xs font-semibold text-navy">{review.authorName}</span>
                        {review.verifiedPurchase && (
                          <span className="text-[11px] text-gold-text">· Verified buyer</span>
                        )}
                      </div>
                      <span className="tabular text-xs text-muted">
                        {formatReviewDate(review.createdAtUtc)}
                      </span>
                    </div>

                    {review.title && (
                      <h3 className="mt-2.5 font-sans text-lg font-semibold text-navy">
                        {review.title}
                      </h3>
                    )}
                    <p className="mt-1.5 text-[14px] leading-[1.8] text-secondary">
                      {review.comment}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
