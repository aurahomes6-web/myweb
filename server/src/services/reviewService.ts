import type { PrismaClient } from '../generated/prisma/client.js'
import type { CreateReviewInput, PublicReviewQuery } from '../lib/reviewValidation.js'

interface ReviewRow {
  id: string
  customerName: string
  rating: number
  reviewText: string
  adminReply: string | null
  adminReplyUpdatedAt: Date | null
  createdAt: Date
  updatedAt: Date
}

export interface PublicReview {
  id: string
  customerName: string
  rating: number
  reviewText: string
  adminReply: string | null
  adminReplyUpdatedAt: string | null
  createdAt: string
}

export interface AdminReview extends PublicReview {
  updatedAt: string
}

export interface PublicReviewList {
  reviews: PublicReview[]
  total: number
  /** Average of every persisted review, or null when the table is empty. */
  averageRating: number | null
}

export class ReviewNotFoundError extends Error {
  override readonly name = 'ReviewNotFoundError' as const
}

const reviewOrderBy = [{ createdAt: 'desc' as const }, { id: 'desc' as const }]

function serialize(row: ReviewRow): PublicReview {
  return {
    id: row.id,
    customerName: row.customerName,
    rating: row.rating,
    reviewText: row.reviewText,
    adminReply: row.adminReply,
    adminReplyUpdatedAt: row.adminReplyUpdatedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  }
}

function serializeAdmin(row: ReviewRow): AdminReview {
  return { ...serialize(row), updatedAt: row.updatedAt.toISOString() }
}

export async function listPublicReviews(
  client: PrismaClient,
  query: PublicReviewQuery
): Promise<PublicReviewList> {
  const [rows, stats] = await Promise.all([
    client.review.findMany({
      orderBy: reviewOrderBy,
      skip: query.offset,
      take: query.limit,
    }),
    client.review.aggregate({
      _count: { _all: true },
      _avg: { rating: true },
    }),
  ])

  const average = stats._avg.rating
  return {
    reviews: rows.map(serialize),
    total: stats._count._all,
    // Two decimals is enough for a star summary and avoids float noise.
    averageRating: average === null ? null : Math.round(average * 100) / 100,
  }
}

export async function createReview(
  client: PrismaClient,
  input: CreateReviewInput
): Promise<PublicReview> {
  const row = await client.review.create({
    data: {
      customerName: input.customerName,
      rating: input.rating,
      reviewText: input.reviewText,
    },
  })
  return serialize(row)
}

export async function listAdminReviews(client: PrismaClient): Promise<AdminReview[]> {
  const rows = await client.review.findMany({ orderBy: reviewOrderBy })
  return rows.map(serializeAdmin)
}

/**
 * Create or edit the single admin reply attached to a review. The reply text
 * and its timestamp are always written together so the public card can show
 * when the reply was last updated.
 */
export async function setAdminReply(
  client: PrismaClient,
  id: string,
  reply: string
): Promise<AdminReview> {
  const existing = await client.review.findUnique({ where: { id }, select: { id: true } })
  if (!existing) throw new ReviewNotFoundError('Review not found.')

  const row = await client.review.update({
    where: { id },
    data: { adminReply: reply, adminReplyUpdatedAt: new Date() },
  })
  return serializeAdmin(row)
}

export async function deleteAdminReview(
  client: PrismaClient,
  id: string
): Promise<{ deleted: true }> {
  const existing = await client.review.findUnique({ where: { id }, select: { id: true } })
  if (!existing) throw new ReviewNotFoundError('Review not found.')

  await client.review.delete({ where: { id } })
  return { deleted: true }
}
