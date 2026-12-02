import { Loader2, MessageSquareQuote, Star } from 'lucide-react'
import SectionHeading from '@/components/ui/SectionHeading'
import Button from '@/components/ui/Button'
import ReviewCard from '@/components/reviews/ReviewCard'
import CustomerReviewCard from '@/components/reviews/CustomerReviewCard'
import ReviewForm from '@/components/reviews/ReviewForm'
import {
  airbnbRatingSnapshot,
  featuredReviews,
  shortReviews,
} from '@/data/reviews'
import { reviewCountLabel } from '@/lib/reviews'
import { useCustomerReviews } from '@/services/reviews'

export default function ReviewsSection() {
  const {
    reviews,
    total,
    averageRating,
    loading,
    loadingMore,
    error,
    loadMore,
    refresh,
  } = useCustomerReviews()

  return (
    <section
      id="reviews"
      aria-label="Guest reviews"
      className="relative overflow-hidden py-20 sm:py-24"
    >
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-purple/35 to-transparent" />
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="absolute -left-24 top-10 h-72 w-72 rounded-full bg-purple/[0.06] blur-3xl" />
        <div className="absolute -right-24 top-56 h-80 w-80 rounded-full bg-forest/30 blur-3xl" />
      </div>

      <div className="relative mx-auto max-w-7xl px-5 sm:px-8">
        <SectionHeading
          eyebrow="Guest reviews"
          title={
            <>
              LOVED BY <span className="text-gradient">OUR GUESTS</span>
            </>
          }
          description="Notes from guests who stayed with us, plus reviews shared directly on this website."
        />

        <div className="grid gap-5 lg:grid-cols-2">
          <aside
            aria-label="Airbnb listing snapshot"
            className="relative overflow-hidden rounded-panel border border-surface-300/45 bg-gradient-to-br from-surface-100/75 via-surface-50/60 to-surface/80 p-7 shadow-card backdrop-blur-sm sm:p-9"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-purple/10 blur-3xl"
            />
            <p className="relative text-[11px] font-medium uppercase tracking-[0.28em] text-text-muted">
              Airbnb listing snapshot
            </p>
            <div className="relative mt-5 flex flex-wrap items-end gap-5">
              <span className="font-display text-6xl font-bold leading-none tabular-nums text-text-primary">
                {airbnbRatingSnapshot.rating}
              </span>
              <div className="pb-1">
                <p className="font-display text-lg font-medium text-text-primary">
                  <span
                    role="img"
                    aria-label={`${airbnbRatingSnapshot.rating} out of 5 from ${airbnbRatingSnapshot.reviewCount} reviews`}
                  >
                    {airbnbRatingSnapshot.rating} <span aria-hidden="true">·</span>{' '}
                    {reviewCountLabel(airbnbRatingSnapshot.reviewCount)}
                  </span>
                </p>
                <p className="mt-1 text-[11px] uppercase tracking-[0.16em] text-text-muted">
                  Shared on Airbnb
                </p>
              </div>
            </div>
            <p className="relative mt-6 border-t border-surface-300/40 pt-5 text-sm leading-relaxed text-text-secondary">
              A rating snapshot from the Airbnb listing when these notes were collected — not a
              live feed. The guest notes below are a curated selection, not all{' '}
              {airbnbRatingSnapshot.reviewCount} reviews.
            </p>
          </aside>

          <aside
            aria-label="Website review summary"
            className="relative overflow-hidden rounded-panel border border-cyan/25 bg-gradient-to-br from-surface-100/75 via-surface-50/60 to-surface/80 p-7 shadow-card backdrop-blur-sm sm:p-9"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-cyan/10 blur-3xl"
            />
            <p className="relative text-[11px] font-medium uppercase tracking-[0.28em] text-text-muted">
              AURA HOMES website reviews
            </p>

            {loading ? (
              <div className="relative mt-6 flex items-center gap-3 text-sm text-text-secondary">
                <Loader2 size={18} className="animate-spin text-cyan-bright" aria-hidden="true" />
                Loading website reviews…
              </div>
            ) : error ? (
              <p className="relative mt-6 text-sm leading-relaxed text-text-secondary">
                Website reviews are temporarily unavailable. The guest notes below are still
                available.
              </p>
            ) : total === 0 ? (
              <div className="relative mt-6">
                <p className="font-display text-2xl font-semibold text-text-primary">
                  No website reviews yet
                </p>
                <p className="mt-2 text-sm leading-relaxed text-text-secondary">
                  Be the first guest to share a review directly on this site.
                </p>
              </div>
            ) : (
              <>
                <div className="relative mt-5 flex flex-wrap items-end gap-5">
                  <span className="font-display text-6xl font-bold leading-none tabular-nums text-text-primary">
                    {averageRating === null ? '—' : averageRating.toFixed(1)}
                  </span>
                  <div className="pb-1">
                    <p
                      role="img"
                      aria-label={`Average ${averageRating ?? 0} out of 5 from ${total} website ${
                        total === 1 ? 'review' : 'reviews'
                      }`}
                      className="font-display text-lg font-medium text-text-primary"
                    >
                      Average <span aria-hidden="true">·</span> {reviewCountLabel(total)}
                    </p>
                    <p className="mt-1 text-[11px] uppercase tracking-[0.16em] text-text-muted">
                      Submitted on this website
                    </p>
                  </div>
                </div>
                <p className="relative mt-6 border-t border-surface-300/40 pt-5 text-sm leading-relaxed text-text-secondary">
                  These are reviews submitted directly on this site, shown as written. Our team
                  may reply below a review.
                </p>
              </>
            )}
          </aside>
        </div>
      </div>

      {/* Curated Airbnb notes, kept in full from the original reviews page. */}
      <div className="relative mx-auto mt-16 max-w-7xl px-5 sm:px-8">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.26em] text-purple-bright">
              Guest stories
            </p>
            <h3 className="mt-2 font-display text-2xl font-semibold tracking-tight text-text-primary">
              Words from our guests
            </h3>
          </div>
          <p className="max-w-md text-sm leading-relaxed text-text-muted">
            Originally shared by guests on Airbnb, with stay details where they were available.
          </p>
        </div>
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {featuredReviews.map((review, index) => (
            <ReviewCard key={review.id} review={review} index={index} />
          ))}
        </div>

        <div className="mb-8 mt-14 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.26em] text-cyan-bright">
              More guest notes
            </p>
            <h3 className="mt-2 font-display text-2xl font-semibold tracking-tight text-text-primary">
              Short stays, warm words
            </h3>
          </div>
          <p className="max-w-md text-sm leading-relaxed text-text-muted">
            More brief notes, also originally shared by guests on Airbnb.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {shortReviews.map((review, index) => (
            <ReviewCard key={review.id} review={review} index={index} variant="compact" />
          ))}
        </div>
      </div>

      {/* Customer reviews submitted on this website + the submission form. */}
      <div className="relative mx-auto mt-16 max-w-7xl px-5 sm:px-8">
        <div className="grid items-start gap-8 lg:grid-cols-[1.25fr_0.75fr]">
          <div>
            <div className="mb-6 flex items-center gap-3">
              <span className="grid h-11 w-11 place-items-center rounded-full bg-cyan/15 text-cyan-bright">
                <MessageSquareQuote size={20} aria-hidden="true" />
              </span>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.26em] text-cyan-bright">
                  From this website
                </p>
                <h3 className="mt-1 font-display text-2xl font-semibold tracking-tight text-text-primary">
                  Recent guest reviews
                </h3>
              </div>
            </div>

            <div aria-live="polite">
              {loading ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  {[0, 1].map((item) => (
                    <div
                      key={item}
                      className="h-52 animate-pulse rounded-card border border-surface-300/40 bg-surface-100/30"
                    />
                  ))}
                </div>
              ) : error ? (
                <div className="rounded-panel border border-surface-300/45 bg-surface-100/35 p-6">
                  <p className="text-sm leading-relaxed text-text-secondary">{error}</p>
                  <Button variant="secondary" size="sm" className="mt-4" onClick={refresh}>
                    Retry
                  </Button>
                </div>
              ) : reviews.length === 0 ? (
                <div className="rounded-panel border border-dashed border-surface-300/55 bg-surface-100/25 p-8 text-center">
                  <Star
                    size={26}
                    className="mx-auto text-cyan/70"
                    aria-hidden="true"
                  />
                  <p className="mt-3 font-display text-lg font-semibold text-text-primary">
                    No website reviews yet
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-text-muted">
                    If you have stayed with us, your words can be the first.
                  </p>
                </div>
              ) : (
                <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    {reviews.map((review) => (
                      <CustomerReviewCard key={review.id} review={review} />
                    ))}
                  </div>
                  {reviews.length < total ? (
                    <div className="mt-6 flex justify-center">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void loadMore()}
                        disabled={loadingMore}
                      >
                        {loadingMore ? (
                          <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                        ) : null}
                        {loadingMore ? 'Loading…' : 'Load more reviews'}
                      </Button>
                    </div>
                  ) : null}
                </>
              )}
            </div>
          </div>

          <ReviewForm onSubmitted={refresh} className="lg:sticky lg:top-24" />
        </div>
      </div>
    </section>
  )
}
