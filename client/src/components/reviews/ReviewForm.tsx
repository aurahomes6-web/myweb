import { useId, useState, type FormEvent } from 'react'
import { CheckCircle2, Loader2, Send } from 'lucide-react'
import Button from '@/components/ui/Button'
import StarSelector from '@/components/reviews/StarSelector'
import { cn } from '@/lib/cn'
import {
  MAX_REVIEW_NAME_LENGTH,
  MAX_REVIEW_TEXT_LENGTH,
} from '@/lib/reviews'
import { reviewErrorMessage, submitCustomerReview } from '@/services/reviews'
import type { ReviewRating } from '@/data/reviews'

interface ReviewFormProps {
  onSubmitted?: () => void
  className?: string
}

type FieldErrors = {
  customerName?: string
  rating?: string
  reviewText?: string
}

const inputBase =
  'w-full rounded-xl border border-surface-300/70 bg-surface-100/45 px-4 py-2.5 text-sm text-text-primary ' +
  'placeholder:text-text-muted/60 outline-none transition-colors focus:border-purple/50 focus:ring-2 focus:ring-purple/20'

export default function ReviewForm({ onSubmitted, className }: ReviewFormProps) {
  const id = useId()
  const nameId = `${id}-name`
  const textId = `${id}-text`
  const [customerName, setCustomerName] = useState('')
  const [rating, setRating] = useState<ReviewRating | 0>(0)
  const [reviewText, setReviewText] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})

  function clearFieldError(field: keyof FieldErrors) {
    setFieldErrors((current) => {
      if (!current[field]) return current
      const next = { ...current }
      delete next[field]
      return next
    })
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return

    const trimmedName = customerName.trim()
    const trimmedText = reviewText.trim()
    const errors: FieldErrors = {}

    if (!trimmedName) {
      errors.customerName = 'Please enter your name.'
    } else if (trimmedName.length > MAX_REVIEW_NAME_LENGTH) {
      errors.customerName = `Please keep your name to ${MAX_REVIEW_NAME_LENGTH} characters or fewer.`
    }

    if (rating === 0) errors.rating = 'Please choose a star rating.'

    if (!trimmedText) {
      errors.reviewText = 'Please write a few words about your stay.'
    } else if (trimmedText.length > MAX_REVIEW_TEXT_LENGTH) {
      errors.reviewText = `Please keep your review to ${MAX_REVIEW_TEXT_LENGTH} characters or fewer.`
    }

    const selectedRating = rating
    if (Object.keys(errors).length > 0 || selectedRating === 0) {
      setFieldErrors(errors)
      setSuccess(false)
      return
    }

    setSubmitting(true)
    setError(null)
    setSuccess(false)
    try {
      await submitCustomerReview({
        customerName: trimmedName,
        rating: selectedRating,
        reviewText: trimmedText,
      })
      setCustomerName('')
      setRating(0)
      setReviewText('')
      setFieldErrors({})
      setSuccess(true)
      onSubmitted?.()
    } catch (caught) {
      setError(reviewErrorMessage(caught))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className={cn(
        'rounded-panel border border-surface-300/45 bg-gradient-to-br from-surface-100/70 via-surface-50/55 to-surface/80 p-6 shadow-card backdrop-blur-sm sm:p-7',
        className
      )}
      aria-label="Write a review"
    >
      <p className="text-[11px] font-medium uppercase tracking-[0.28em] text-cyan-bright">
        Stayed with us?
      </p>
      <h3 className="mt-2 font-display text-2xl font-semibold tracking-tight text-text-primary">
        Share your stay
      </h3>
      <p className="mt-2 text-sm leading-relaxed text-text-secondary">
        A few honest words help future guests choose their AURA home.
      </p>

      <div className="mt-6 flex flex-col gap-5">
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor={nameId}
            className="text-[11px] font-semibold uppercase tracking-[0.16em] text-text-muted"
          >
            Your name
          </label>
          <input
            id={nameId}
            name="customerName"
            type="text"
            autoComplete="name"
            value={customerName}
            maxLength={MAX_REVIEW_NAME_LENGTH}
            disabled={submitting}
            onChange={(event) => {
              setCustomerName(event.target.value)
              clearFieldError('customerName')
            }}
            aria-invalid={fieldErrors.customerName ? true : undefined}
            aria-describedby={fieldErrors.customerName ? `${nameId}-error` : undefined}
            placeholder="e.g. Asha"
            className={inputBase}
          />
          {fieldErrors.customerName ? (
            <p id={`${nameId}-error`} className="text-xs text-magenta-bright">
              {fieldErrors.customerName}
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-text-muted">
            Your rating
          </span>
          <StarSelector
            value={rating}
            onChange={(value) => {
              setRating(value)
              clearFieldError('rating')
            }}
            disabled={submitting}
          />
          {fieldErrors.rating ? (
            <p className="text-xs text-magenta-bright">{fieldErrors.rating}</p>
          ) : null}
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor={textId}
            className="text-[11px] font-semibold uppercase tracking-[0.16em] text-text-muted"
          >
            Your review
          </label>
          <textarea
            id={textId}
            name="reviewText"
            value={reviewText}
            maxLength={MAX_REVIEW_TEXT_LENGTH}
            disabled={submitting}
            onChange={(event) => {
              setReviewText(event.target.value)
              clearFieldError('reviewText')
            }}
            aria-invalid={fieldErrors.reviewText ? true : undefined}
            aria-describedby={fieldErrors.reviewText ? `${textId}-error` : undefined}
            placeholder="What made your stay memorable?"
            className={cn(inputBase, 'min-h-28 resize-y leading-relaxed')}
          />
          <div className="flex items-start justify-between gap-3">
            {fieldErrors.reviewText ? (
              <p id={`${textId}-error`} className="text-xs text-magenta-bright">
                {fieldErrors.reviewText}
              </p>
            ) : (
              <span />
            )}
            <span className="shrink-0 text-[11px] text-text-muted">
              {reviewText.length}/{MAX_REVIEW_TEXT_LENGTH}
            </span>
          </div>
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="mt-5 rounded-xl border border-magenta/40 bg-magenta/10 px-4 py-3 text-sm text-magenta-bright"
        >
          {error}
        </div>
      ) : null}

      {success ? (
        <div
          role="status"
          className="mt-5 flex items-start gap-2 rounded-xl border border-cyan/35 bg-cyan/10 px-4 py-3 text-sm text-cyan-bright"
        >
          <CheckCircle2 size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>Thank you! Your review has been published.</span>
        </div>
      ) : null}

      <div className="mt-6 flex justify-end">
        <Button type="submit" disabled={submitting} size="sm">
          {submitting ? (
            <Loader2 size={15} className="animate-spin" aria-hidden="true" />
          ) : (
            <Send size={15} aria-hidden="true" />
          )}
          {submitting ? 'Publishing…' : 'Publish review'}
        </Button>
      </div>
    </form>
  )
}
