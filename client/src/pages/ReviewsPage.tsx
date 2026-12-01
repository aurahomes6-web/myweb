import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { ArrowRight, Calendar, Star } from 'lucide-react'
import SectionHeading from '@/components/ui/SectionHeading'
import ReviewCard from '@/components/reviews/ReviewCard'
import StarRating from '@/components/reviews/StarRating'
import { airbnbRatingSnapshot, featuredReviews, shortReviews } from '@/data/reviews'
import { useReducedMotion } from '@/hooks/useReducedMotion'

const EASE = [0.22, 1, 0.36, 1] as const

export default function ReviewsPage() {
  const reduced = useReducedMotion()

  return (
    <div className="relative overflow-hidden">
      {/* Hero */}
      <section aria-label="Guest review rating" className="relative overflow-hidden pb-16 pt-32 sm:pb-20 sm:pt-36">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          <div className="absolute -left-24 top-10 h-72 w-72 rounded-full bg-purple/[0.07] blur-3xl" />
          <div className="absolute -right-20 top-40 h-80 w-80 rounded-full bg-forest/40 blur-3xl" />
          <Star size={18} strokeWidth={1.2} className="absolute left-[8%] top-32 text-purple/25" />
          <Star size={12} strokeWidth={1.2} className="absolute right-[12%] top-24 text-cyan/30" />
          <Star size={10} strokeWidth={1.2} className="absolute bottom-10 left-[42%] text-purple/20" />
        </div>

        <div className="relative z-10 mx-auto max-w-7xl px-5 sm:px-8">
          <div className="grid items-center gap-14 lg:grid-cols-[1.1fr_0.9fr] lg:gap-16">
            <motion.div
              initial={reduced ? undefined : { opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.7, ease: EASE }}
            >
              <p className="mb-6 flex items-center gap-3 text-xs font-medium tracking-[0.32em] text-purple-bright uppercase">
                <span className="h-px w-8 bg-current opacity-50" />
                Guest reviews
              </p>

              <h1 className="font-display text-[clamp(2.8rem,7vw,5.5rem)] font-bold leading-[0.95] tracking-tight text-text-primary">
                Loved by
                <span className="block text-gradient">our guests</span>
              </h1>

              <p className="mt-7 max-w-xl text-base leading-relaxed text-text-secondary sm:text-lg">
                The notes below were originally shared by guests on Airbnb after staying with us.
                A few words about their stays, in their own words.
              </p>

              <div className="mt-10 flex flex-wrap gap-x-7 gap-y-3 text-xs text-text-muted">
                <span className="inline-flex items-center gap-2">
                  <Star size={14} className="text-purple-bright" aria-hidden="true" />
                  Shared on Airbnb
                </span>
                <span className="h-3 w-px bg-surface-300/60" aria-hidden="true" />
                <span>Curated selection, not all reviews</span>
              </div>
            </motion.div>

            <motion.aside
              initial={reduced ? undefined : { opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.12, duration: 0.7, ease: EASE }}
              className="relative overflow-hidden rounded-panel border border-surface-300/45 bg-gradient-to-br from-surface-100/75 via-surface-50/60 to-surface/80 p-8 shadow-card backdrop-blur-sm sm:p-10"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-purple/10 blur-3xl"
              />

              <p className="relative text-[11px] font-medium tracking-[0.28em] text-text-muted uppercase">
                Airbnb listing snapshot
              </p>

              <div className="relative mt-6 flex flex-wrap items-end gap-5">
                <span className="font-display text-6xl leading-none font-bold tabular-nums text-text-primary">
                  {airbnbRatingSnapshot.rating}
                </span>
                <div className="pb-1">
                  <StarRating rating={5} size={15} />
                  <p className="mt-2 text-[11px] tracking-[0.16em] text-text-muted uppercase">
                    Overall guest rating
                  </p>
                </div>
              </div>

              <p className="relative mt-6 border-t border-surface-300/40 pt-6 font-display text-lg font-medium text-text-primary">
                <span
                  role="img"
                  aria-label={`${airbnbRatingSnapshot.rating} out of 5 from ${airbnbRatingSnapshot.reviewCount} reviews`}
                >
                  {airbnbRatingSnapshot.rating} <span aria-hidden="true">·</span>{' '}
                  {airbnbRatingSnapshot.reviewCount} reviews
                </span>
              </p>

              <p className="relative mt-3 text-sm leading-relaxed text-text-secondary">
                A rating snapshot from the Airbnb listing when these notes were collected — not a
                live feed. The reviews shown here are a selection, not all{' '}
                {airbnbRatingSnapshot.reviewCount} reviews.
              </p>
            </motion.aside>
          </div>
        </div>
      </section>

      {/* Longer reviews */}
      <section aria-label="Featured guest reviews" className="relative overflow-hidden py-20 sm:py-24">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-purple/35 to-transparent" />

        <div className="mx-auto max-w-7xl px-5 sm:px-8">
          <SectionHeading
            eyebrow="Guest stories"
            tone="purple"
            title={
              <>
                WORDS FROM <span className="text-gradient">OUR GUESTS</span>
              </>
            }
            description="A selection of guest reviews originally shared on Airbnb, with stay details where they were available."
          />

          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {featuredReviews.map((review, index) => (
              <ReviewCard key={review.id} review={review} index={index} />
            ))}
          </div>
        </div>
      </section>

      {/* Short notes */}
      <section aria-label="More guest reviews" className="relative overflow-hidden bg-surface-50/50 py-20 sm:py-24">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-cyan/35 to-transparent" />

        <div className="mx-auto max-w-7xl px-5 sm:px-8">
          <SectionHeading
            eyebrow="More guest notes"
            tone="cyan"
            title={
              <>
                SHORT STAYS, <span className="text-gradient">WARM WORDS</span>
              </>
            }
            description="More brief notes, also originally shared by guests on Airbnb."
          />

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {shortReviews.map((review, index) => (
              <ReviewCard key={review.id} review={review} index={index} variant="compact" />
            ))}
          </div>
        </div>
      </section>

      {/* Closing invitation */}
      <section className="relative overflow-hidden py-20 sm:py-24">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          <div className="absolute left-1/2 top-0 h-64 w-[36rem] -translate-x-1/2 rounded-full bg-purple/[0.06] blur-3xl" />
        </div>

        <motion.div
          initial={reduced ? undefined : { opacity: 0, y: 22 }}
          whileInView={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, ease: EASE }}
          viewport={{ once: true, margin: '-60px' }}
          className="relative mx-auto max-w-4xl px-5 text-center sm:px-8"
        >
          <p className="mb-6 text-[11px] font-medium tracking-[0.34em] text-text-secondary uppercase">
            Your turn
          </p>
          <h2 className="font-display text-[clamp(2rem,5vw,3.5rem)] font-bold leading-[1.05] tracking-tight text-text-primary">
            COME STAY WITH US
          </h2>
          <p className="mx-auto mt-5 max-w-lg text-base leading-relaxed text-text-secondary">
            Find the rooftop suite that feels like yours, then make it your own AURA stay.
          </p>

          <div className="mt-9 flex flex-col items-center justify-center gap-3.5 sm:flex-row">
            <Link
              to="/book"
              className="group inline-flex w-full items-center justify-center gap-2.5 rounded-full bg-gradient-to-r from-purple via-magenta to-cyan bg-[length:200%_100%] bg-left px-9 py-4 text-sm font-semibold uppercase tracking-[0.14em] text-ink shadow-glow-purple transition-all duration-300 hover:bg-right hover:shadow-glow-magenta sm:w-auto"
            >
              Check Availability
              <ArrowRight
                size={16}
                className="transition-transform duration-300 group-hover:translate-x-1"
              />
            </Link>
            <Link
              to="/properties"
              className="inline-flex w-full items-center justify-center gap-2.5 rounded-full border border-surface-300/80 px-9 py-4 text-sm font-semibold uppercase tracking-[0.14em] text-text-primary backdrop-blur-sm transition-all duration-300 hover:-translate-y-0.5 hover:border-cyan/45 hover:shadow-glow-cyan sm:w-auto"
            >
              <Calendar size={16} className="text-cyan-bright" />
              Explore Homes
            </Link>
          </div>
        </motion.div>
      </section>
    </div>
  )
}
