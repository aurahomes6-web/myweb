export const MAX_REVIEW_NAME_LENGTH = 80
export const MAX_REVIEW_TEXT_LENGTH = 2000
export const MAX_ADMIN_REPLY_LENGTH = 1200
export const DEFAULT_REVIEW_PAGE_SIZE = 6
export const MAX_REVIEW_PAGE_SIZE = 50

export interface ReviewIssue {
  field: string
  message: string
}

export interface CreateReviewInput {
  customerName: string
  rating: number
  reviewText: string
}

export interface AdminReplyInput {
  reply: string
}

export interface PublicReviewQuery {
  limit: number
  offset: number
}

type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; issues: ReviewIssue[] }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseTrimmed(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null
  const text = value.trim()
  if (text.length === 0 || text.length > maxLength) return null
  return text
}

/** Accept only whole-number stars inside the public 1–5 boundary. */
export function parseReviewRating(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value)) return null
  return value >= 1 && value <= 5 ? value : null
}

export function parseCreateReview(body: unknown): ValidationResult<CreateReviewInput> {
  if (!isRecord(body)) {
    return { ok: false, issues: [{ field: 'body', message: 'A JSON request body is required.' }] }
  }

  const issues: ReviewIssue[] = []
  const customerName = parseTrimmed(body.customerName, MAX_REVIEW_NAME_LENGTH)
  if (customerName === null) {
    issues.push({
      field: 'customerName',
      message: `Your name is required and must be 1–${MAX_REVIEW_NAME_LENGTH} characters.`,
    })
  }

  const rating = parseReviewRating(body.rating)
  if (rating === null) {
    issues.push({ field: 'rating', message: 'Select a whole-star rating from 1 to 5.' })
  }

  const reviewText = parseTrimmed(body.reviewText, MAX_REVIEW_TEXT_LENGTH)
  if (reviewText === null) {
    issues.push({
      field: 'reviewText',
      message: `Review text is required and must be 1–${MAX_REVIEW_TEXT_LENGTH} characters.`,
    })
  }

  if (issues.length > 0 || customerName === null || rating === null || reviewText === null) {
    return { ok: false, issues }
  }
  return { ok: true, value: { customerName, rating, reviewText } }
}

export function parseAdminReply(body: unknown): ValidationResult<AdminReplyInput> {
  if (!isRecord(body)) {
    return { ok: false, issues: [{ field: 'body', message: 'A JSON request body is required.' }] }
  }

  const reply = parseTrimmed(body.reply, MAX_ADMIN_REPLY_LENGTH)
  if (reply === null) {
    return {
      ok: false,
      issues: [
        {
          field: 'reply',
          message: `The reply is required and must be 1–${MAX_ADMIN_REPLY_LENGTH} characters.`,
        },
      ],
    }
  }
  return { ok: true, value: { reply } }
}

function parseNonNegativeInt(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) ? parsed : null
}

export function parsePublicReviewQuery(query: unknown): ValidationResult<PublicReviewQuery> {
  const record = isRecord(query) ? query : {}
  const issues: ReviewIssue[] = []

  let limit = DEFAULT_REVIEW_PAGE_SIZE
  if (record.limit !== undefined) {
    const parsed = parseNonNegativeInt(record.limit)
    if (parsed === null || parsed < 1 || parsed > MAX_REVIEW_PAGE_SIZE) {
      issues.push({
        field: 'limit',
        message: `Limit must be a whole number from 1 to ${MAX_REVIEW_PAGE_SIZE}.`,
      })
    } else {
      limit = parsed
    }
  }

  let offset = 0
  if (record.offset !== undefined) {
    const parsed = parseNonNegativeInt(record.offset)
    if (parsed === null) {
      issues.push({ field: 'offset', message: 'Offset must be a whole number of 0 or more.' })
    } else {
      offset = parsed
    }
  }

  if (issues.length > 0) return { ok: false, issues }
  return { ok: true, value: { limit, offset } }
}
