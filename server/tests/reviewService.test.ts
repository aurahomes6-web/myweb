import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { PrismaClient } from '../src/generated/prisma/client.js'
import {
  MAX_REVIEW_TEXT_LENGTH,
  MAX_REVIEW_NAME_LENGTH,
  parseAdminReply,
  parseCreateReview,
  parsePublicReviewQuery,
} from '../src/lib/reviewValidation.js'
import {
  createReview,
  deleteAdminReview,
  listAdminReviews,
  listPublicReviews,
  ReviewNotFoundError,
  setAdminReply,
} from '../src/services/reviewService.js'

type Row = {
  id: string
  customerName: string
  rating: number
  reviewText: string
  adminReply: string | null
  adminReplyUpdatedAt: Date | null
  createdAt: Date
  updatedAt: Date
}

function compare(left: Row, right: Row, orderBy: Record<string, string>[]): number {
  for (const order of orderBy) {
    for (const [key, direction] of Object.entries(order)) {
      const leftValue = left[key as keyof Row]
      const rightValue = right[key as keyof Row]
      if (leftValue === rightValue) continue
      const comparison =
        leftValue instanceof Date && rightValue instanceof Date
          ? leftValue.getTime() - rightValue.getTime()
          : String(leftValue).localeCompare(String(rightValue))
      return direction === 'desc' ? -comparison : comparison
    }
  }
  return 0
}

class FakeReviewDb {
  rows: Row[] = []
  nextId = 1

  review: any = {
    findMany: async ({ orderBy = [], skip = 0, take }: any = {}) => {
      const ordered = [...this.rows].sort((left, right) => compare(left, right, orderBy))
      return ordered.slice(skip, take === undefined ? undefined : skip + take).map((row) => ({ ...row }))
    },
    aggregate: async () => {
      const count = this.rows.length
      const average =
        count === 0 ? null : this.rows.reduce((sum, row) => sum + row.rating, 0) / count
      return { _count: { _all: count }, _avg: { rating: average } }
    },
    findUnique: async ({ where }: any = {}) => {
      const row = this.rows.find((item) => item.id === where.id)
      return row ? { ...row } : null
    },
    create: async ({ data }: any = {}) => {
      const day = this.nextId
      const row: Row = {
        id: `review-${this.nextId++}`,
        customerName: data.customerName,
        rating: data.rating,
        reviewText: data.reviewText,
        adminReply: null,
        adminReplyUpdatedAt: null,
        createdAt: new Date(Date.UTC(2026, 0, day)),
        updatedAt: new Date(Date.UTC(2026, 0, day)),
      }
      this.rows.push(row)
      return { ...row }
    },
    update: async ({ where, data }: any = {}) => {
      const row = this.rows.find((item) => item.id === where.id)
      if (!row) throw new Error('No row to update')
      Object.assign(row, data, { updatedAt: new Date('2026-02-01T00:00:00.000Z') })
      return { ...row }
    },
    delete: async ({ where }: any = {}) => {
      const index = this.rows.findIndex((item) => item.id === where.id)
      if (index < 0) throw new Error('No row to delete')
      const [row] = this.rows.splice(index, 1)
      return { ...row }
    },
  }
}

function asClient(fake: FakeReviewDb): PrismaClient {
  return fake as unknown as PrismaClient
}

test('review validation trims input, enforces rating boundaries, and caps lengths', () => {
  assert.deepStrictEqual(
    parseCreateReview({ customerName: '  Asha  ', rating: 5, reviewText: '  Lovely stay  ' }),
    {
      ok: true,
      value: { customerName: 'Asha', rating: 5, reviewText: 'Lovely stay' },
    }
  )
  assert.equal(parseCreateReview({ customerName: 'Asha', rating: 1, reviewText: 'Good' }).ok, true)
  assert.equal(parseCreateReview({ customerName: 'Asha', rating: 0, reviewText: 'Good' }).ok, false)
  assert.equal(parseCreateReview({ customerName: 'Asha', rating: 6, reviewText: 'Good' }).ok, false)
  assert.equal(parseCreateReview({ customerName: 'Asha', rating: 4.5, reviewText: 'Good' }).ok, false)
  assert.equal(parseCreateReview({ customerName: 'Asha', rating: '5', reviewText: 'Good' }).ok, false)
  assert.equal(parseCreateReview({ customerName: '   ', rating: 5, reviewText: 'Good' }).ok, false)
  assert.equal(parseCreateReview({ customerName: 'Asha', rating: 5, reviewText: '   ' }).ok, false)
  assert.equal(
    parseCreateReview({
      customerName: 'x'.repeat(MAX_REVIEW_NAME_LENGTH + 1),
      rating: 5,
      reviewText: 'Good',
    }).ok,
    false
  )
  assert.equal(
    parseCreateReview({
      customerName: 'Asha',
      rating: 5,
      reviewText: 'x'.repeat(MAX_REVIEW_TEXT_LENGTH + 1),
    }).ok,
    false
  )
  assert.deepStrictEqual(parseAdminReply({ reply: '  Thank you  ' }), {
    ok: true,
    value: { reply: 'Thank you' },
  })
  assert.equal(parseAdminReply({ reply: '   ' }).ok, false)
})

test('public review query defaults to the first page and validates limits', () => {
  assert.deepStrictEqual(parsePublicReviewQuery({}), { ok: true, value: { limit: 6, offset: 0 } })
  assert.deepStrictEqual(parsePublicReviewQuery({ limit: '10', offset: '6' }), {
    ok: true,
    value: { limit: 10, offset: 6 },
  })
  assert.equal(parsePublicReviewQuery({ limit: '0' }).ok, false)
  assert.equal(parsePublicReviewQuery({ limit: '51' }).ok, false)
  assert.equal(parsePublicReviewQuery({ offset: '-1' }).ok, false)
})

test('public listing returns newest reviews, total count, and the persisted average', async () => {
  const fake = new FakeReviewDb()
  for (const rating of [5, 4, 3]) {
    await createReview(asClient(fake), {
      customerName: `Guest ${rating}`,
      rating,
      reviewText: 'A comfortable stay.',
    })
  }

  const firstPage = await listPublicReviews(asClient(fake), { limit: 2, offset: 0 })
  assert.equal(firstPage.total, 3)
  assert.equal(firstPage.averageRating, 4)
  assert.deepStrictEqual(
    firstPage.reviews.map((review) => review.customerName),
    ['Guest 3', 'Guest 4']
  )
  assert.deepStrictEqual(
    Object.keys(firstPage.reviews[0]).sort(),
    ['adminReply', 'adminReplyUpdatedAt', 'createdAt', 'customerName', 'id', 'rating', 'reviewText']
  )

  const secondPage = await listPublicReviews(asClient(fake), { limit: 2, offset: 2 })
  assert.deepStrictEqual(
    secondPage.reviews.map((review) => review.customerName),
    ['Guest 5']
  )
})

test('admins can create and edit a reply without changing the review', async () => {
  const fake = new FakeReviewDb()
  const created = await createReview(asClient(fake), {
    customerName: 'Asha',
    rating: 4,
    reviewText: 'Lovely rooftop.',
  })

  const replied = await setAdminReply(asClient(fake), created.id, 'Thank you, Asha!')
  assert.equal(replied.adminReply, 'Thank you, Asha!')
  assert.ok(replied.adminReplyUpdatedAt)
  assert.equal(replied.rating, 4)
  assert.equal(replied.reviewText, 'Lovely rooftop.')

  const edited = await setAdminReply(asClient(fake), created.id, 'Thank you again!')
  assert.equal(edited.adminReply, 'Thank you again!')
  assert.equal((await listAdminReviews(asClient(fake)))[0].adminReply, 'Thank you again!')

  await assert.rejects(
    setAdminReply(asClient(fake), 'missing', 'Hello'),
    ReviewNotFoundError
  )
})

test('deleting a review removes it from the public count and average', async () => {
  const fake = new FakeReviewDb()
  const five = await createReview(asClient(fake), {
    customerName: 'Five',
    rating: 5,
    reviewText: 'Excellent.',
  })
  await createReview(asClient(fake), {
    customerName: 'Three',
    rating: 3,
    reviewText: 'Fine.',
  })

  assert.deepStrictEqual(await deleteAdminReview(asClient(fake), five.id), { deleted: true })
  const remaining = await listPublicReviews(asClient(fake), { limit: 6, offset: 0 })
  assert.equal(remaining.total, 1)
  assert.equal(remaining.averageRating, 3)
  assert.deepStrictEqual(remaining.reviews.map((review) => review.customerName), ['Three'])

  await assert.rejects(deleteAdminReview(asClient(fake), five.id), ReviewNotFoundError)
})
