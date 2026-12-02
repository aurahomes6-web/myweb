import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { PrismaClient } from '../src/generated/prisma/client.js'
import {
  ADMIN_COOKIE_NAME,
  adminConfig,
  issueSession,
  requireConfiguredAdmin,
  requireCsrfHeader,
  sessionCookie,
  type AdminConfig,
} from '../src/lib/adminAuth.js'

process.env.DATABASE_URL ??= 'postgresql://test:test@127.0.0.1:5432/aura_homes_test'
process.env.ADMIN_USERNAME = 'review-admin'
process.env.ADMIN_PASSWORD = 'review-pass'
process.env.ADMIN_SESSION_SECRET = 'review-secret-123'
process.env.NODE_ENV = 'development'

const [
  { default: adminRouter },
  {
    makePublicReviewsHandler,
    makeSubmitReviewHandler,
    makeAdminListReviewsHandler,
    makeAdminReplyReviewHandler,
    makeAdminDeleteReviewHandler,
  },
] = await Promise.all([
  import('../src/routes/admin.js'),
  import('../src/controllers/reviewController.js'),
])

const config = adminConfig(process.env) as AdminConfig
const auth = requireConfiguredAdmin(config)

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

function sessionCookieHeader(): Record<string, string> {
  return { Cookie: sessionCookie(ADMIN_COOKIE_NAME, issueSession(config), config) }
}

async function withServer(app: express.Express, run: (base: string) => Promise<void>) {
  const server: Server = createServer(app)
  await new Promise<void>((resolve) => server.listen(0, resolve))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  try {
    await run(base)
  } finally {
    server.closeAllConnections()
    server.close()
  }
}

function publicApp(fake: FakeReviewDb) {
  const app = express()
  app.use(express.json())
  app.get('/api/reviews', makePublicReviewsHandler(asClient(fake)))
  app.post('/api/reviews', makeSubmitReviewHandler(asClient(fake)))
  return app
}

function adminDataApp(fake: FakeReviewDb) {
  const app = express()
  app.use(express.json())
  app.get('/api/admin/reviews', auth, makeAdminListReviewsHandler(asClient(fake)))
  app.post(
    '/api/admin/reviews/:id/reply',
    requireCsrfHeader,
    auth,
    makeAdminReplyReviewHandler(asClient(fake))
  )
  app.patch(
    '/api/admin/reviews/:id/reply',
    requireCsrfHeader,
    auth,
    makeAdminReplyReviewHandler(asClient(fake))
  )
  app.delete('/api/admin/reviews/:id', requireCsrfHeader, auth, makeAdminDeleteReviewHandler(asClient(fake)))
  return app
}

const guardApp = express()
guardApp.use(express.json())
guardApp.use('/api/admin', adminRouter)
const guardServer = createServer(guardApp)
await new Promise<void>((resolve) => guardServer.listen(0, resolve))
const guardBase = `http://127.0.0.1:${(guardServer.address() as AddressInfo).port}/api/admin`

after(() => {
  guardServer.closeAllConnections()
  guardServer.close()
})

test('GET /api/admin/reviews requires an admin session', async () => {
  const response = await fetch(`${guardBase}/reviews`)
  assert.equal(response.status, 401)
})

test('admin review mutations require the CSRF header before touching data', async () => {
  const withoutCsrf = await fetch(`${guardBase}/reviews/review-1/reply`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...sessionCookieHeader() },
    body: JSON.stringify({ reply: 'Thank you' }),
  })
  assert.equal(withoutCsrf.status, 403)

  const withoutSession = await fetch(`${guardBase}/reviews/review-1/reply`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    body: JSON.stringify({ reply: 'Thank you' }),
  })
  assert.equal(withoutSession.status, 401)

  const deleteWithoutCsrf = await fetch(`${guardBase}/reviews/review-1`, {
    method: 'DELETE',
    headers: sessionCookieHeader(),
  })
  assert.equal(deleteWithoutCsrf.status, 403)
})

test('public submission trims input, persists it, and cannot set admin fields', async () => {
  const fake = new FakeReviewDb()
  await withServer(publicApp(fake), async (base) => {
    const response = await fetch(`${base}/api/reviews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: '  Asha  ',
        rating: 5,
        reviewText: '  A peaceful stay.  ',
        adminReply: 'Injected reply',
        adminReplyUpdatedAt: '2020-01-01T00:00:00.000Z',
      }),
    })

    assert.equal(response.status, 201)
    const body = (await response.json()) as { review: Record<string, unknown> }
    assert.equal(body.review.customerName, 'Asha')
    assert.equal(body.review.rating, 5)
    assert.equal(body.review.reviewText, 'A peaceful stay.')
    assert.equal(body.review.adminReply, null)
    assert.equal(body.review.adminReplyUpdatedAt, null)
    assert.equal(fake.rows[0].adminReply, null)
  })
})

test('public submission rejects invalid fields and rating boundaries', async () => {
  const fake = new FakeReviewDb()
  await withServer(publicApp(fake), async (base) => {
    for (const payload of [
      { customerName: '   ', rating: 5, reviewText: 'Good' },
      { customerName: 'Asha', rating: 0, reviewText: 'Good' },
      { customerName: 'Asha', rating: 6, reviewText: 'Good' },
      { customerName: 'Asha', rating: 5, reviewText: '   ' },
    ]) {
      const response = await fetch(`${base}/api/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      assert.equal(response.status, 400)
      const body = (await response.json()) as { error: string }
      assert.equal(body.error, 'VALIDATION_ERROR')
    }
    assert.equal(fake.rows.length, 0)
  })
})

test('public listing paginates and reports the real count and average', async () => {
  const fake = new FakeReviewDb()
  await withServer(publicApp(fake), async (base) => {
    for (const [customerName, rating] of [
      ['Low', 2],
      ['High', 5],
      ['Middle', 4],
    ] as const) {
      await fetch(`${base}/api/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customerName, rating, reviewText: 'A stay.' }),
      })
    }

    const response = await fetch(`${base}/api/reviews?limit=2&offset=0`)
    assert.equal(response.status, 200)
    const body = (await response.json()) as {
      reviews: Array<{ customerName: string }>
      total: number
      averageRating: number | null
    }
    assert.equal(body.total, 3)
    assert.equal(body.averageRating, 3.67)
    assert.deepStrictEqual(
      body.reviews.map((review) => review.customerName),
      ['Middle', 'High']
    )

    const invalid = await fetch(`${base}/api/reviews?limit=0`)
    assert.equal(invalid.status, 400)
  })
})

test('admins create and edit a reply, then delete a review without touching others', async () => {
  const fake = new FakeReviewDb()

  await withServer(publicApp(fake), async (base) => {
    for (const [customerName, rating] of [
      ['Keep', 3],
      ['Delete', 5],
    ] as const) {
      await fetch(`${base}/api/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customerName, rating, reviewText: 'A stay.' }),
      })
    }
  })

  const deleteId = fake.rows.find((row) => row.customerName === 'Delete')?.id as string
  const keepId = fake.rows.find((row) => row.customerName === 'Keep')?.id as string

  await withServer(adminDataApp(fake), async (base) => {
    const createdReply = await fetch(`${base}/api/admin/reviews/${deleteId}/reply`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        ...sessionCookieHeader(),
      },
      body: JSON.stringify({ reply: '  Thank you!  ' }),
    })
    assert.equal(createdReply.status, 200)
    const createdBody = (await createdReply.json()) as {
      review: { adminReply: string; adminReplyUpdatedAt: string | null }
    }
    assert.equal(createdBody.review.adminReply, 'Thank you!')
    assert.ok(createdBody.review.adminReplyUpdatedAt)

    const editedReply = await fetch(`${base}/api/admin/reviews/${deleteId}/reply`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        ...sessionCookieHeader(),
      },
      body: JSON.stringify({ reply: 'Thank you again!' }),
    })
    assert.equal(editedReply.status, 200)
    const editedBody = (await editedReply.json()) as { review: { adminReply: string } }
    assert.equal(editedBody.review.adminReply, 'Thank you again!')

    const listed = await fetch(`${base}/api/admin/reviews`, {
      headers: sessionCookieHeader(),
    })
    assert.equal(listed.status, 200)
    const listedBody = (await listed.json()) as { reviews: Array<{ adminReply: string | null }> }
    assert.equal(listedBody.reviews.length, 2)

    const deleted = await fetch(`${base}/api/admin/reviews/${deleteId}`, {
      method: 'DELETE',
      headers: { 'X-Requested-With': 'XMLHttpRequest', ...sessionCookieHeader() },
    })
    assert.equal(deleted.status, 200)
    assert.deepStrictEqual(await deleted.json(), { deleted: true })

    const missing = await fetch(`${base}/api/admin/reviews/${deleteId}/reply`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        ...sessionCookieHeader(),
      },
      body: JSON.stringify({ reply: 'Still here?' }),
    })
    assert.equal(missing.status, 404)
  })

  await withServer(publicApp(fake), async (base) => {
    const response = await fetch(`${base}/api/reviews`)
    const body = (await response.json()) as {
      reviews: Array<{ id: string; customerName: string }>
      total: number
      averageRating: number | null
    }
    assert.equal(body.total, 1)
    assert.equal(body.averageRating, 3)
    assert.deepStrictEqual(body.reviews.map((review) => review.customerName), ['Keep'])
    assert.equal(body.reviews.some((review) => review.id === keepId), true)
  })
})
