import { motion } from 'framer-motion'
import { Star } from 'lucide-react'
import type { GuestReview } from '@/data/reviews'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import { cn } from '@/lib/cn'
import StarRating from '@/components/reviews/StarRating'

interface ReviewCardProps {
  review: GuestReview
  index: number
  variant?: 'featured' | 'compact'
}

export default function ReviewCard({ review, index, variant = 'featured' }: ReviewCardProps) {
  const reduced = useReducedMotion()
  const compact = variant === 'compact'

  return (
    <motion.article
      initial={reduced ? undefined : { opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      whileHover={reduced ? undefined : { y: -3 }}
      transition={{
        duration: 0.5,
        delay: Math.min(index, 6) * 0.07,
        ease: [0.22, 1, 0.36, 1],
      }}
      viewport={{ once: true, margin: '-50px' }}
      className={cn(
        'group relative flex h-full flex-col overflow-hidden rounded-card border border-surface-300/45',
        'bg-surface-100/35 backdrop-blur-sm transition-[border-color,background-color,box-shadow] duration-300',
        'hover:border-purple/40 hover:bg-surface-100/60 hover:shadow-card-hover',
        compact ? 'p-5 sm:p-6' : 'p-6 sm:p-7'
      )}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-10 -top-12 h-28 w-28 rounded-full bg-purple/[0.07] opacity-50 blur-2xl transition-opacity duration-300 group-hover:opacity-100"
      />

      <div className="relative flex items-start justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <span
            aria-hidden="true"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-purple/25 bg-gradient-to-br from-surface-200 to-surface-100 font-display text-sm font-semibold text-purple-bright"
          >
            {review.guestName.charAt(0).toUpperCase()}
          </span>
          <div className="min-w-0">
            <h3 className="truncate font-display text-base font-semibold tracking-tight text-text-primary">
              {review.guestName}
            </h3>
            <p className="mt-0.5 text-[10px] font-medium tracking-[0.2em] text-text-muted uppercase">
              Airbnb guest
            </p>
          </div>
        </div>
        <StarRating rating={review.rating} size={compact ? 12 : 14} className="shrink-0" />
      </div>

      {review.stay && (
        <div className="relative mt-5 border-y border-surface-300/30 py-3 text-xs leading-relaxed text-text-muted">
          <span className="block">{review.stay.dates} · {review.stay.nights}</span>
          <span className="mt-0.5 block break-words">{review.stay.property}</span>
        </div>
      )}

      <blockquote
        className={cn(
          'relative mt-5 flex-1 select-text text-text-secondary',
          compact ? 'text-sm leading-relaxed' : 'text-[15px] leading-[1.75]'
        )}
      >
        {review.paragraphs.map((paragraph, paragraphIndex) => (
          <p key={paragraphIndex} className={paragraphIndex > 0 ? 'mt-4' : undefined}>
            {paragraphIndex === 0 && '“'}
            {paragraph}
            {paragraphIndex === review.paragraphs.length - 1 && '”'}
          </p>
        ))}
      </blockquote>

      {!compact && (
        <div aria-hidden="true" className="relative mt-6 flex items-center gap-3">
          <span className="h-px flex-1 bg-gradient-to-r from-surface-300/60 to-transparent" />
          <Star size={12} strokeWidth={1.5} className="text-purple/50" />
        </div>
      )}
    </motion.article>
  )
}
