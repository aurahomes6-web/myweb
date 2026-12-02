import type { ReviewRating } from '@/data/reviews'

/** A persisted customer review as returned by the public API. */
export interface CustomerReview {
  id: string
  customerName: string
  rating: ReviewRating
  reviewText: string
  adminReply: string | null
  adminReplyUpdatedAt: string | null
  /** ISO timestamp supplied by the server. */
  createdAt: string
}

export interface CustomerReviewList {
  reviews: CustomerReview[]
  total: number
  /** Average of every persisted review, or null when there are none. */
  averageRating: number | null
}

export interface SubmitReviewPayload {
  customerName: string
  rating: ReviewRating
  reviewText: string
}
