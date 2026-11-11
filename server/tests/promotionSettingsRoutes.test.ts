import { test } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { PrismaClient } from '../src/generated/prisma/client.js'
import type { ObjectStorage, StoredBlob } from '../src/storage/storage.js'
import {
  ADMIN_COOKIE_NAME,
  adminConfig,
  issueSession,
  requireConfiguredAdmin,
  requireCsrfHeader,
  sessionCookie,
  type AdminConfig,
} from '../src/lib/adminAuth.js'
import { MAX_IMAGE_BYTES } from '../src/lib/uploadImage.js'
import { DEFAULT_PROMOTION_SETTINGS } from '../src/services/promotionSettingsService.js'

process.env.DATABASE_URL ??= 'postgresql://test:test@127.0.0.1:5432/aura_homes_test'
process.env.ADMIN_USERNAME = 'promotion-admin'
process.env.ADMIN_PASSWORD = 'promotion-pass'
process.env.ADMIN_SESSION_SECRET = 'promotion-secret-123'
process.env.NODE_ENV = 'development'

const [
  { default: adminRouter },
  {
    makeAdminDeletePromotionImageHandler,
    makeAdminGetPromotionSettingsHandler,
    makeAdminUpdatePromotionSettingsHandler,
    makeAdminUploadPromotionImageHandler,
    makePublicPromotionSettingsHandler,
  },
  { uploadImageMiddleware },
] = await Promise.all([
  import('../src/routes/admin.js'),
  import('../src/controllers/promotionSettingsController.js'),
  import('../src/controllers/adminController.js'),
])

const config = adminConfig(process.env) as AdminConfig

type Row = Record<string, unknown>

const VALID_PNG = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADUlEQVQImWNgYGBgAAAABQABh6FO1AAAAABJRU5ErkJggg==',
    'base64'
  )
)

function matches(where: Record<string, unknown> | undefined, row: Row): boolean {
  if (!where) return true
  return Object.entries(where).every(([key, value]) => row[key] === value)
}

class FakePromotionSettingsDb {
  rows: Row[] = []

  promotionSettings: any = {
    findUnique: async ({ where }: any = {}) =>
      this.rows.find((row) => matches(where, row)) ?? null,
    upsert: async ({ where, create, update }: any = {}) => {
      const existing = this.rows.find((row) => matches(where, row))
      if (existing) {
        Object.assign(existing, update)
        existing.updatedAt = new Date()
        return { ...existing }
      }
      const row = {
        id: where.id,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...DEFAULT_PROMOTION_SETTINGS,
        ...create,
      }
      this.rows.push(row)
      return { ...row }
    },
    update: async ({ where, data }: any = {}) => {
      const existing = this.rows.find((row) => matches(where, row))
      if (!existing) throw new Error('No row to update')
      Object.assign(existing, data)
      existing.updatedAt = new Date()
      return { ...existing }
    },
  }
}

class FakeStorage implements ObjectStorage {
  puts: string[] = []
  deletes: string[] = []
  putError: Error | null = null

  async put(key: string): Promise<StoredBlob> {
    this.puts.push(key)
    if (this.putError) throw this.putError
    return { url: `https://unittest12345678.public.blob.vercel-storage.com/${key}`, key }
  }

  async getUrl(key: string): Promise<string | null> {
    return `https://unittest12345678.public.blob.vercel-storage.com/${key}`
  }

  async delete(key: string): Promise<void> {
    this.deletes.push(key)
  }
}

function asClient(fake: FakePromotionSettingsDb): PrismaClient {
  return fake as unknown as PrismaClient
}

function makeRow(overrides: Partial<Row> = {}): Row {
  return {
    id: 'single',
    ...DEFAULT_PROMOTION_SETTINGS,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  }
}

function sessionCookieHeader(): Record<string, string> {
  return { Cookie: sessionCookie(ADMIN_COOKIE_NAME, issueSession(config), config) }
}

function csrfHeaders(headers: Record<string, string> = {}): Record<string, string> {
  return { 'X-Requested-With': 'XMLHttpRequest', ...headers }
}

function jsonHeaders(): Record<string, string> {
  return csrfHeaders({ 'Content-Type': 'application/json', ...sessionCookieHeader() })
}

function fullPayload(overrides: Record<string, unknown> = {}) {
  return {
    enabled: true,
    heading: 'Discover more with AURA HOMES',
    description: 'Explore our full collection of curated homes.',
    websiteUrl: 'https://aura-homes-bay.vercel.app/',
    imageAlt: 'AURA HOMES website preview',
    showVisit: true,
    showCopy: true,
    showBookmark: true,
    showOnPayment: true,
    showOnConfirmation: true,
    showOnTracking: true,
    ...overrides,
  }
}

function imageForm(
  mimetype: string,
  options: { include?: boolean; bytes?: number; content?: Uint8Array<ArrayBuffer> } = {}
): FormData {
  const form = new FormData()
  if (options.include !== false) {
    const content =
      options.content ?? (options.bytes === undefined ? VALID_PNG : new Uint8Array(options.bytes))
    form.append('image', new Blob([content], { type: mimetype }), 'promotion.png')
  }
  return form
}

function makeBehaviorApp(db: FakePromotionSettingsDb, storage: ObjectStorage) {
  const app = express()
  app.use(express.json())
  app.get('/api/promotion-settings', makePublicPromotionSettingsHandler(asClient(db)))
  app.get(
    '/api/admin/promotion-settings',
    requireConfiguredAdmin(config),
    makeAdminGetPromotionSettingsHandler(asClient(db))
  )
  app.put(
    '/api/admin/promotion-settings',
    requireCsrfHeader,
    requireConfiguredAdmin(config),
    makeAdminUpdatePromotionSettingsHandler(asClient(db))
  )
  app.post(
    '/api/admin/promotion-settings/image',
    requireCsrfHeader,
    requireConfiguredAdmin(config),
    uploadImageMiddleware,
    makeAdminUploadPromotionImageHandler(asClient(db), storage)
  )
  app.delete(
    '/api/admin/promotion-settings/image',
    requireCsrfHeader,
    requireConfiguredAdmin(config),
    makeAdminDeletePromotionImageHandler(asClient(db), storage)
  )
  app.use((_error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(500).json({ error: 'INTERNAL_ERROR' })
  })
  return app
}

async function withBehaviorServer(
  db: FakePromotionSettingsDb,
  storage: ObjectStorage,
  run: (base: string) => Promise<void>
) {
  const server = createServer(makeBehaviorApp(db, storage))
  await new Promise<void>((resolve) => server.listen(0, resolve))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  try {
    await run(base)
  } finally {
    server.closeAllConnections()
    server.close()
  }
}

const guardApp = express()
guardApp.use(express.json())
guardApp.use('/api/admin', adminRouter)
const guardServer = createServer(guardApp)
await new Promise<void>((resolve) => guardServer.listen(0, resolve))
const guardBase = `http://127.0.0.1:${(guardServer.address() as AddressInfo).port}/api/admin`

test('GET /api/admin/promotion-settings requires an admin session', async () => {
  const response = await fetch(`${guardBase}/promotion-settings`)
  assert.equal(response.status, 401)
})

test('PUT /api/admin/promotion-settings requires the CSRF header', async () => {
  const response = await fetch(`${guardBase}/promotion-settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...sessionCookieHeader() },
    body: JSON.stringify(fullPayload()),
  })
  assert.equal(response.status, 403)
})

test('PUT /api/admin/promotion-settings requires an admin session', async () => {
  const response = await fetch(`${guardBase}/promotion-settings`, {
    method: 'PUT',
    headers: csrfHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(fullPayload()),
  })
  assert.equal(response.status, 401)
})

test('POST /api/admin/promotion-settings/image requires the CSRF header', async () => {
  const response = await fetch(`${guardBase}/promotion-settings/image`, {
    method: 'POST',
    headers: sessionCookieHeader(),
    body: imageForm('image/png'),
  })
  assert.equal(response.status, 403)
})

test('DELETE /api/admin/promotion-settings/image requires the CSRF header', async () => {
  const response = await fetch(`${guardBase}/promotion-settings/image`, {
    method: 'DELETE',
    headers: sessionCookieHeader(),
  })
  assert.equal(response.status, 403)
})

test('GET /api/promotion-settings returns only safe public display fields', async () => {
  const db = new FakePromotionSettingsDb()
  const storage = new FakeStorage()
  await withBehaviorServer(db, storage, async (base) => {
    const response = await fetch(`${base}/api/promotion-settings`)
    assert.equal(response.status, 200)
    const body = (await response.json()) as Record<string, unknown>
    assert.deepStrictEqual(Object.keys(body).sort(), [
      'description',
      'enabled',
      'heading',
      'imageAlt',
      'imageUrl',
      'showBookmark',
      'showCopy',
      'showOnConfirmation',
      'showOnPayment',
      'showOnTracking',
      'showVisit',
      'websiteUrl',
    ])
    assert.deepStrictEqual(body, { ...DEFAULT_PROMOTION_SETTINGS, imageUrl: null })
  })
})

test('GET /api/admin/promotion-settings returns the settings with an imageSource flag', async () => {
  const db = new FakePromotionSettingsDb()
  const storage = new FakeStorage()
  await withBehaviorServer(db, storage, async (base) => {
    const response = await fetch(`${base}/api/admin/promotion-settings`, {
      headers: sessionCookieHeader(),
    })
    assert.equal(response.status, 200)
    const body = (await response.json()) as {
      settings: { imageSource: string; imageUrl: null }
    }
    assert.equal(body.settings.imageSource, 'fallback')
    assert.equal(body.settings.imageUrl, null)
  })
})

test('PUT /api/admin/promotion-settings updates every field and persists it across requests', async () => {
  const db = new FakePromotionSettingsDb()
  const storage = new FakeStorage()
  await withBehaviorServer(db, storage, async (base) => {
    const response = await fetch(`${base}/api/admin/promotion-settings`, {
      method: 'PUT',
      headers: jsonHeaders(),
      body: JSON.stringify(
        fullPayload({ enabled: false, heading: 'New heading', showOnTracking: false })
      ),
    })
    assert.equal(response.status, 200)
    const body = (await response.json()) as {
      settings: { enabled: boolean; heading: string; showOnTracking: boolean }
    }
    assert.equal(body.settings.enabled, false)
    assert.equal(body.settings.heading, 'New heading')
    assert.equal(body.settings.showOnTracking, false)

    const publicResponse = await fetch(`${base}/api/promotion-settings`)
    const publicBody = (await publicResponse.json()) as {
      enabled: boolean
      heading: string
      showOnTracking: boolean
    }
    assert.equal(publicBody.enabled, false)
    assert.equal(publicBody.heading, 'New heading')
    assert.equal(publicBody.showOnTracking, false)
  })
})

test('PUT /api/admin/promotion-settings rejects a non-http website URL', async () => {
  const db = new FakePromotionSettingsDb()
  const storage = new FakeStorage()
  await withBehaviorServer(db, storage, async (base) => {
    const response = await fetch(`${base}/api/admin/promotion-settings`, {
      method: 'PUT',
      headers: jsonHeaders(),
      body: JSON.stringify(fullPayload({ websiteUrl: 'javascript:alert(1)' })),
    })
    assert.equal(response.status, 400)
    const body = (await response.json()) as { error: string; details: Array<{ field: string }> }
    assert.equal(body.error, 'VALIDATION_ERROR')
    assert.deepStrictEqual(body.details.map((detail) => detail.field), ['websiteUrl'])
  })
})

test('PUT /api/admin/promotion-settings reports every invalid field', async () => {
  const db = new FakePromotionSettingsDb()
  const storage = new FakeStorage()
  await withBehaviorServer(db, storage, async (base) => {
    const response = await fetch(`${base}/api/admin/promotion-settings`, {
      method: 'PUT',
      headers: jsonHeaders(),
      body: JSON.stringify(
        fullPayload({ heading: '', description: '', enabled: 'yes', websiteUrl: '' })
      ),
    })
    assert.equal(response.status, 400)
    const body = (await response.json()) as { details: Array<{ field: string }> }
    assert.deepStrictEqual(body.details.map((detail) => detail.field).sort(), [
      'description',
      'enabled',
      'heading',
      'websiteUrl',
    ])
  })
})

test('POST /api/admin/promotion-settings/image uploads and exposes the custom image', async () => {
  const db = new FakePromotionSettingsDb()
  const storage = new FakeStorage()
  await withBehaviorServer(db, storage, async (base) => {
    const response = await fetch(`${base}/api/admin/promotion-settings/image`, {
      method: 'POST',
      headers: csrfHeaders(sessionCookieHeader()),
      body: imageForm('image/png'),
    })
    assert.equal(response.status, 200)
    const body = (await response.json()) as {
      settings: { imageUrl: string; imageSource: string }
    }
    assert.match(
      body.settings.imageUrl,
      /^https:\/\/unittest12345678\.public\.blob\.vercel-storage\.com\/promotion\/image-/
    )
    assert.equal(body.settings.imageSource, 'custom')
    assert.equal(db.rows.length, 1)

    const publicResponse = await fetch(`${base}/api/promotion-settings`)
    const publicBody = (await publicResponse.json()) as { imageUrl: string }
    assert.equal(publicBody.imageUrl, body.settings.imageUrl)
  })
})

test('POST /api/admin/promotion-settings/image rejects a missing image', async () => {
  const db = new FakePromotionSettingsDb()
  const storage = new FakeStorage()
  await withBehaviorServer(db, storage, async (base) => {
    const response = await fetch(`${base}/api/admin/promotion-settings/image`, {
      method: 'POST',
      headers: csrfHeaders(sessionCookieHeader()),
      body: imageForm('image/png', { include: false }),
    })
    assert.equal(response.status, 400)
    const body = (await response.json()) as { error: string; details: Array<{ field: string }> }
    assert.equal(body.error, 'VALIDATION_ERROR')
    assert.deepStrictEqual(body.details.map((detail) => detail.field), ['image'])
  })
})

test('POST /api/admin/promotion-settings/image rejects non-image MIME types', async () => {
  const db = new FakePromotionSettingsDb()
  const storage = new FakeStorage()
  await withBehaviorServer(db, storage, async (base) => {
    const response = await fetch(`${base}/api/admin/promotion-settings/image`, {
      method: 'POST',
      headers: csrfHeaders(sessionCookieHeader()),
      body: imageForm('text/plain'),
    })
    assert.equal(response.status, 400)
    const body = (await response.json()) as { error: string }
    assert.equal(body.error, 'INVALID_IMAGE')
    assert.equal(db.rows.length, 0)
  })
})

test('POST /api/admin/promotion-settings/image rejects corrupt or mismatched content', async () => {
  const db = new FakePromotionSettingsDb()
  db.rows.push(
    makeRow({
      imageUrl:
        'https://unittest12345678.public.blob.vercel-storage.com/promotion/image-11111111-1111-4111-8111-111111111111.png',
    })
  )
  const storage = new FakeStorage()
  const forms = [
    imageForm('image/png', { content: new TextEncoder().encode('not an image') }),
    imageForm('image/jpeg'),
  ]

  await withBehaviorServer(db, storage, async (base) => {
    for (const body of forms) {
      const response = await fetch(`${base}/api/admin/promotion-settings/image`, {
        method: 'POST',
        headers: csrfHeaders(sessionCookieHeader()),
        body,
      })
      assert.equal(response.status, 400)
      const payload = (await response.json()) as { error: string; message: string }
      assert.equal(payload.error, 'VALIDATION_ERROR')
      assert.match(payload.message, /not a valid/i)
    }
  })

  assert.equal(
    db.rows[0].imageUrl,
    'https://unittest12345678.public.blob.vercel-storage.com/promotion/image-11111111-1111-4111-8111-111111111111.png'
  )
  assert.deepStrictEqual(storage.puts, [])
  assert.deepStrictEqual(storage.deletes, [])
})

test('POST /api/admin/promotion-settings/image rejects images over 10 MB', async () => {
  const db = new FakePromotionSettingsDb()
  const storage = new FakeStorage()
  await withBehaviorServer(db, storage, async (base) => {
    const response = await fetch(`${base}/api/admin/promotion-settings/image`, {
      method: 'POST',
      headers: csrfHeaders(sessionCookieHeader()),
      body: imageForm('image/png', { bytes: MAX_IMAGE_BYTES + 1 }),
    })
    assert.equal(response.status, 400)
    const body = (await response.json()) as { error: string; message: string }
    assert.equal(body.error, 'INVALID_IMAGE')
    assert.match(body.message, /10 MB or smaller/i)
  })
})

test('failed promotion image upload preserves the previously active image', async () => {
  const db = new FakePromotionSettingsDb()
  db.rows.push(
    makeRow({
      imageUrl: 'https://unittest12345678.public.blob.vercel-storage.com/promotion/image-old.jpg',
    })
  )
  const storage = new FakeStorage()
  storage.putError = new Error('blob unavailable')

  await withBehaviorServer(db, storage, async (base) => {
    const response = await fetch(`${base}/api/admin/promotion-settings/image`, {
      method: 'POST',
      headers: csrfHeaders(sessionCookieHeader()),
      body: imageForm('image/png'),
    })
    assert.equal(response.status, 503)
    const body = (await response.json()) as { error: string; message: string }
    assert.equal(body.error, 'STORAGE_UNAVAILABLE')
    assert.match(body.message, /storage is unavailable/i)

    const publicResponse = await fetch(`${base}/api/promotion-settings`)
    const publicBody = (await publicResponse.json()) as { imageUrl: string }
    assert.equal(
      publicBody.imageUrl,
      'https://unittest12345678.public.blob.vercel-storage.com/promotion/image-old.jpg'
    )
  })
})

test('DELETE /api/admin/promotion-settings/image clears the image and deletes the blob', async () => {
  const db = new FakePromotionSettingsDb()
  db.rows.push(
    makeRow({
      imageUrl:
        'https://unittest12345678.public.blob.vercel-storage.com/promotion/image-22222222-2222-4222-8222-222222222222.webp',
    })
  )
  const storage = new FakeStorage()

  await withBehaviorServer(db, storage, async (base) => {
    const response = await fetch(`${base}/api/admin/promotion-settings/image`, {
      method: 'DELETE',
      headers: csrfHeaders(sessionCookieHeader()),
    })
    assert.equal(response.status, 200)
    const body = (await response.json()) as {
      settings: { imageUrl: null; imageSource: string }
    }
    assert.equal(body.settings.imageUrl, null)
    assert.equal(body.settings.imageSource, 'fallback')
    assert.deepStrictEqual(storage.deletes, [
      'promotion/image-22222222-2222-4222-8222-222222222222.webp',
    ])

    const publicResponse = await fetch(`${base}/api/promotion-settings`)
    const publicBody = (await publicResponse.json()) as { imageUrl: null }
    assert.equal(publicBody.imageUrl, null)
  })
})

test('teardown stops the admin guard server', () => {
  guardServer.closeAllConnections()
  guardServer.close()
})
