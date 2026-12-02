/** Display helpers shared by the public review cards and the admin review tab. */

export const MAX_REVIEW_NAME_LENGTH = 80
export const MAX_REVIEW_TEXT_LENGTH = 2000
export const MAX_ADMIN_REPLY_LENGTH = 1200

const reviewDateFormatter = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'Asia/Kolkata',
})

export function formatReviewDate(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : reviewDateFormatter.format(date)
}

/** First character of the first two words, e.g. "Asha Rao" → "AR". */
export function reviewInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  const initials = parts
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join('')
  return (initials || '?').toUpperCase()
}

export function reviewCountLabel(count: number): string {
  return `${count} ${count === 1 ? 'review' : 'reviews'}`
}
