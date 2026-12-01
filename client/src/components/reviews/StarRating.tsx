import { Star } from 'lucide-react'
import type { ReviewRating } from '@/data/reviews'
import { cn } from '@/lib/cn'

interface StarRatingProps {
  rating: ReviewRating
  size?: number
  className?: string
}

export default function StarRating({ rating, size = 14, className }: StarRatingProps) {
  return (
    <span
      role="img"
      aria-label={`${rating} out of 5 stars`}
      className={cn('inline-flex items-center gap-0.5 text-purple-bright', className)}
    >
      {Array.from({ length: 5 }, (_, index) => (
        <Star
          key={index}
          size={size}
          strokeWidth={1.6}
          fill={index < rating ? 'currentColor' : 'none'}
          className={index < rating ? undefined : 'text-surface-300/80'}
          aria-hidden="true"
        />
      ))}
    </span>
  )
}
