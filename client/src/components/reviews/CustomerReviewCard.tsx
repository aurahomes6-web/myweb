import { MessageCircle } from 'lucide-react'
import StarRating from '@/components/reviews/StarRating'
import { formatReviewDate, reviewInitials } from '@/lib/reviews'
import type { CustomerReview } from '@/types/reviews'

interface CustomerReviewCardProps {
  review: CustomerReview
}

export default function CustomerReviewCard({ review }: CustomerReviewCardProps) {
  const created = formatReviewDate(review.createdAt)
  const replyDate = review.adminReplyUpdatedAt
    ? formatReviewDate(review.adminReplyUpdatedAt)
    : ''

  return (
    <article className="relative flex h-full flex-col overflow-hidden rounded-card border border-surface-300/45 bg-surface-100/35 p-5 backdrop-blur-sm transition-colors duration-300 hover:border-cyan/40 hover:bg-surface-100/55 sm:p-6">
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <span
            aria-hidden="true"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-cyan/25 bg-gradient-to-br from-surface-200 to-surface-100 font-display text-sm font-semibold text-cyan-bright"
          >
            {reviewInitials(review.customerName)}
          </span>
          <div className="min-w-0">
            <h3 className="truncate font-display text-base font-semibold tracking-tight text-text-primary">
              {review.customerName}
            </h3>
            <p className="mt-0.5 text-[10px] font-medium uppercase tracking-[0.2em] text-text-muted">
              Website review
            </p>
          </div>
        </div>
        <StarRating rating={review.rating} size={13} className="shrink-0" />
      </div>

      <p className="relative mt-4 flex-1 select-text whitespace-pre-wrap break-words text-sm leading-relaxed text-text-secondary [overflow-wrap:anywhere]">
        {review.reviewText}
      </p>

      {created ? (
        <p className="mt-4 text-[11px] tracking-[0.08em] text-text-muted">
          <time dateTime={review.createdAt}>{created}</time>
        </p>
      ) : null}

      {review.adminReply ? (
        <div className="mt-4 rounded-xl border border-cyan/30 bg-cyan/[0.07] p-4">
          <p className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-cyan-bright">
            <MessageCircle size={13} aria-hidden="true" />
            Reply from AURA HOMES
          </p>
          <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-text-secondary [overflow-wrap:anywhere]">
            {review.adminReply}
          </p>
          {replyDate ? (
            <p className="mt-2 text-[11px] text-text-muted">
              <time dateTime={review.adminReplyUpdatedAt ?? undefined}>{replyDate}</time>
            </p>
          ) : null}
        </div>
      ) : null}
    </article>
  )
}
