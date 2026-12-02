import { Star } from 'lucide-react'
import type { ReviewRating } from '@/data/reviews'
import { cn } from '@/lib/cn'

interface StarSelectorProps {
  value: ReviewRating | 0
  onChange: (value: ReviewRating) => void
  disabled?: boolean
  className?: string
}

const stars: ReviewRating[] = [1, 2, 3, 4, 5]

/**
 * A native-button rating selector. Each star is its own tab stop so keyboard
 * users can choose any rating without implementing a roving tabindex.
 */
export default function StarSelector({
  value,
  onChange,
  disabled = false,
  className,
}: StarSelectorProps) {
  return (
    <div
      role="radiogroup"
      aria-label="Your rating"
      className={cn('inline-flex items-center gap-1.5', className)}
    >
      {stars.map((star) => {
        const selected = value === star
        return (
          <button
            key={star}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={`Select ${star} ${star === 1 ? 'star' : 'stars'}`}
            disabled={disabled}
            onClick={() => onChange(star)}
            className={cn(
              'grid h-10 w-10 place-items-center rounded-full border transition-all duration-200',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-bright',
              'disabled:cursor-not-allowed disabled:opacity-60',
              selected
                ? 'border-purple/60 bg-purple/15 text-purple-bright'
                : 'border-surface-300/50 text-text-muted hover:border-purple/40 hover:text-purple-bright'
            )}
          >
            <Star
              size={19}
              strokeWidth={1.6}
              fill={star <= value ? 'currentColor' : 'none'}
              aria-hidden="true"
            />
          </button>
        )
      })}
    </div>
  )
}
