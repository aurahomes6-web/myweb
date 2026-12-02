import { useCallback, useEffect, useState } from 'react'
import { API_BASE_URL } from '@/config/api'
import type { ReviewRating } from '@/data/reviews'
import type {
  CustomerReview,
  CustomerReviewList,
  SubmitReviewPayload,
} from '@/types/reviews'

export const REVIEW_PAGE_SIZE = 6

interface ReviewErrorShape {
  error?: string
  message?: string
  details?: Array<{ field: string; message: string }>
}

export class ReviewApiError extends Error {
  status: number
  code: string
  details?: ReviewErrorShape['details']

  constructor(shape: ReviewErrorShape & { status: number }) {
    super(shape.message ?? 'Request failed. Please try again.')
    this.name = 'ReviewApiError'
    this.status = shape.status
    this.code = shape.error ?? 'INTERNAL_ERROR'
    this.details = shape.details
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isRating(value: unknown): value is ReviewRating {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 5
  )
}

function parseReview(value: unknown): CustomerReview {
  if (!isRecord(value)) throw new Error('Invalid review response')

  const { id, customerName, rating, reviewText, adminReply, adminReplyUpdatedAt, createdAt } =
    value
  const hasAdminReply = adminReply === null || typeof adminReply === 'string'
  const hasAdminReplyDate =
    adminReplyUpdatedAt === null || typeof adminReplyUpdatedAt === 'string'

  if (
    typeof id !== 'string' ||
    typeof customerName !== 'string' ||
    !isRating(rating) ||
    typeof reviewText !== 'string' ||
    !hasAdminReply ||
    !hasAdminReplyDate ||
    typeof createdAt !== 'string'
  ) {
    throw new Error('Invalid review response')
  }

  return {
    id,
    customerName,
    rating,
    reviewText,
    adminReply: adminReply as string | null,
    adminReplyUpdatedAt: adminReplyUpdatedAt as string | null,
    createdAt,
  }
}

export function normalizeCustomerReviews(value: unknown): CustomerReviewList {
  if (!isRecord(value) || !Array.isArray(value.reviews)) {
    throw new Error('Invalid review list response')
  }

  const { total, averageRating } = value
  if (
    typeof total !== 'number' ||
    !Number.isInteger(total) ||
    total < 0 ||
    (averageRating !== null &&
      (typeof averageRating !== 'number' || !Number.isFinite(averageRating)))
  ) {
    throw new Error('Invalid review list response')
  }

  return {
    reviews: value.reviews.map(parseReview),
    total,
    averageRating: averageRating as number | null,
  }
}

async function errorFromResponse(response: Response): Promise<ReviewApiError> {
  const json: unknown = await response.json().catch(() => null)
  const body = isRecord(json) ? (json as ReviewErrorShape) : {}
  return new ReviewApiError({
    status: response.status,
    error: body.error,
    message: body.message,
    details: body.details,
  })
}

export function reviewErrorMessage(error: unknown): string {
  if (error instanceof ReviewApiError) {
    if (error.status === 400) {
      return error.details?.[0]?.message ?? error.message
    }
    if (error.status === 404) return 'That review could not be found.'
    if (error.status >= 500) {
      return 'Reviews are temporarily unavailable. Please try again shortly.'
    }
    return error.message
  }
  if (error instanceof TypeError) {
    return 'Could not reach the server. Check your connection and try again.'
  }
  return error instanceof Error
    ? error.message
    : 'Something went wrong. Please try again.'
}

export async function fetchCustomerReviews({
  limit = REVIEW_PAGE_SIZE,
  offset = 0,
}: { limit?: number; offset?: number } = {}): Promise<CustomerReviewList> {
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset) })
  const response = await fetch(`${API_BASE_URL}/api/reviews?${params.toString()}`, {
    cache: 'no-store',
  })
  if (!response.ok) throw await errorFromResponse(response)
  return normalizeCustomerReviews(await response.json())
}

export async function submitCustomerReview(
  payload: SubmitReviewPayload
): Promise<CustomerReview> {
  const response = await fetch(`${API_BASE_URL}/api/reviews`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!response.ok) throw await errorFromResponse(response)

  const json: unknown = await response.json().catch(() => null)
  if (!isRecord(json)) throw new Error('Invalid review response')
  return parseReview(json.review)
}

interface CustomerReviewsState {
  reviews: CustomerReview[]
  total: number
  averageRating: number | null
  loading: boolean
  loadingMore: boolean
  error: string | null
  loadMore: () => Promise<void>
  refresh: () => void
}

export function useCustomerReviews(pageSize = REVIEW_PAGE_SIZE): CustomerReviewsState {
  const [reviews, setReviews] = useState<CustomerReview[]>([])
  const [total, setTotal] = useState(0)
  const [averageRating, setAverageRating] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let active = true
    fetchCustomerReviews({ limit: pageSize, offset: 0 })
      .then((result) => {
        if (!active) return
        setReviews(result.reviews)
        setTotal(result.total)
        setAverageRating(result.averageRating)
      })
      .catch((caught: unknown) => {
        if (!active) return
        setError(reviewErrorMessage(caught))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [pageSize, reloadKey])

  const loadMore = useCallback(async () => {
    if (loadingMore || reviews.length >= total) return
    setLoadingMore(true)
    setError(null)
    try {
      const result = await fetchCustomerReviews({
        limit: pageSize,
        offset: reviews.length,
      })
      setReviews((current) => {
        const seen = new Set(current.map((review) => review.id))
        return [...current, ...result.reviews.filter((review) => !seen.has(review.id))]
      })
      setTotal(result.total)
      setAverageRating(result.averageRating)
    } catch (caught) {
      setError(reviewErrorMessage(caught))
    } finally {
      setLoadingMore(false)
    }
  }, [loadingMore, pageSize, reviews.length, total])

  const refresh = useCallback(() => {
    setLoading(true)
    setError(null)
    setReloadKey((key) => key + 1)
  }, [])

  return {
    reviews,
    total,
    averageRating,
    loading,
    loadingMore,
    error,
    loadMore,
    refresh,
  }
}
