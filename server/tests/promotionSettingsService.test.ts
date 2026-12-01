import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { PrismaClient } from '../src/generated/prisma/client.js'
import {
  normalizeWebsiteUrl,
  parsePromotionSettingsUpdate,
  type PromotionSettingsUpdateInput,
} from '../src/lib/promotionSettingsValidation.js'
import {
  DEFAULT_PROMOTION_SETTINGS,
  getAdminPromotionSettings,
  getPromotionSettings,
  getPromotionSettingsRecord,
  resetPromotionImage,
  updatePromotionSettings,
  uploadPromotionImage,
} from '../src/services/promotionSettingsService.js'
import type { ObjectStorage, StoredBlob } from '../src/storage/storage.js'

type Row = Record<string, unknown>

const VALID_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADUlEQVQImWNgYGBgAAAABQABh6FO1AAAAABJRU5ErkJggg==',
  'base64'
)

function matches(where: Record<string, unknown> | undefined, row: Row): boolean {
  if (!where) return true
  return Object.entries(where).every(([key, value]) => row[key] === value)
}

class FakePromotionSettingsDb {
  rows: Row[] = []
  events: string[] = []
  failUpdates = false

  get propertyImage(): never {
    throw new Error('Promotion settings must not access PropertyImage')
  }

  promotionSettings: any = {
    findUnique: async ({ where }: any = {}) =>
      this.rows.find((row) => matches(where, row)) ?? null,
    upsert: async ({ where, create, update }: any = {}) => {
      const existing = this.rows.find((row) => matches(where, row))
      if (existing) {
        Object.assign(existing, update)
        existing.updatedAt = new Date()
        this.events.push('persist')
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
      this.events.push('persist')
      return { ...row }
    },
    update: async ({ where, data }: any = {}) => {
      if (this.failUpdates) throw new Error('database unavailable')
      const existing = this.rows.find((row) => matches(where, row))
      if (!existing) throw new Error('No row to update')
      Object.assign(existing, data)
      existing.updatedAt = new Date()
      this.events.push('persist')
      return { ...existing }
    },
  }
}

class FakeStorage implements ObjectStorage {
  puts: string[] = []
  deletes: string[] = []
  putError: Error | null = null
  putResult: { url: string; key: string } | null = null
  deleteError: Error | null = null
  getUrlError: Error | null = null
  urlForKey: (key: string) => string = (key) =>
    `https://unittest12345678.public.blob.vercel-storage.com/${key}`
  ownedUrlForKey: (key: string) => string | null = (key) => this.urlForKey(key)
  storedKeyForKey: (key: string) => string = (key) => key

  constructor(private readonly events?: string[]) {}

  async put(key: string): Promise<StoredBlob> {
    this.puts.push(key)
    this.events?.push(`put:${key}`)
    if (this.putError) throw this.putError
    if (this.putResult) return this.putResult
    return { url: this.urlForKey(key), key: this.storedKeyForKey(key) }
  }

  async getUrl(key: string): Promise<string | null> {
    if (this.getUrlError) throw this.getUrlError
    return this.ownedUrlForKey(key)
  }

  async delete(key: string): Promise<void> {
    this.deletes.push(key)
    this.events?.push(`delete:${key}`)
    if (this.deleteError) throw this.deleteError
  }
}

function asClient(fake: FakePromotionSettingsDb): PrismaClient {
  return fake as unknown as PrismaClient
}

function row(overrides: Partial<Row> = {}): Row {
  return {
    id: 'single',
    ...DEFAULT_PROMOTION_SETTINGS,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  }
}

function validInput(overrides: Partial<PromotionSettingsUpdateInput> = {}): PromotionSettingsUpdateInput {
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

const PUBLIC_KEYS = [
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
]

test('getPromotionSettings creates one default singleton when the row is missing', async () => {
  const fake = new FakePromotionSettingsDb()
  const first = await getPromotionSettings(asClient(fake))
  const second = await getPromotionSettings(asClient(fake))

  assert.equal(fake.rows.length, 1)
  assert.deepStrictEqual(first, { ...DEFAULT_PROMOTION_SETTINGS, imageUrl: null })
  assert.deepStrictEqual(second, first)
})

test('getPromotionSettings returns exactly the display fields with a null image when unset', async () => {
  const fake = new FakePromotionSettingsDb()
  fake.rows.push(row())

  const settings = await getPromotionSettings(asClient(fake))

  assert.deepStrictEqual(Object.keys(settings).sort(), PUBLIC_KEYS)
  assert.equal(settings.imageUrl, null)
  assert.equal(settings.enabled, true)
})

test('getAdminPromotionSettings adds only the imageSource flag', async () => {
  const fake = new FakePromotionSettingsDb()
  fake.rows.push(row())

  const settings = await getAdminPromotionSettings(asClient(fake))

  assert.deepStrictEqual(Object.keys(settings).sort(), [...PUBLIC_KEYS, 'imageSource'].sort())
  assert.equal(settings.imageSource, 'fallback')

  fake.rows[0].imageUrl = 'https://unittest12345678.public.blob.vercel-storage.com/promotion/image-11111111-1111-4111-8111-111111111111.png'
  const withImage = await getAdminPromotionSettings(asClient(fake))
  assert.equal(withImage.imageSource, 'custom')
})

test('updatePromotionSettings persists every field across requests', async () => {
  const fake = new FakePromotionSettingsDb()
  fake.rows.push(row())

  const saved = await updatePromotionSettings(
    asClient(fake),
    validInput({ enabled: false, heading: 'New heading', showOnTracking: false })
  )
  const publicSettings = await getPromotionSettings(asClient(fake))

  assert.equal(saved.enabled, false)
  assert.equal(saved.heading, 'New heading')
  assert.equal(publicSettings.showOnTracking, false)
  assert.equal(publicSettings.heading, 'New heading')
  assert.equal(fake.rows.length, 1)
})

test('promotion validation accepts a full payload and rejects bad switches', () => {
  assert.equal(parsePromotionSettingsUpdate(validInput()).ok, true)

  const missingSwitch = validInput() as unknown as Record<string, unknown>
  delete missingSwitch.showCopy
  assert.equal(parsePromotionSettingsUpdate(missingSwitch).ok, false)

  const wrongType = { ...validInput(), enabled: 'yes' }
  assert.equal(parsePromotionSettingsUpdate(wrongType).ok, false)

  assert.equal(parsePromotionSettingsUpdate({}).ok, false)
  assert.equal(parsePromotionSettingsUpdate(null).ok, false)
})

test('promotion validation enforces required copy and the length limits', () => {
  assert.equal(parsePromotionSettingsUpdate(validInput({ heading: '   ' })).ok, false)
  assert.equal(parsePromotionSettingsUpdate(validInput({ heading: 'x'.repeat(121) })).ok, false)
  assert.equal(parsePromotionSettingsUpdate(validInput({ description: '' })).ok, false)
  assert.equal(
    parsePromotionSettingsUpdate(validInput({ description: 'x'.repeat(401) })).ok,
    false
  )
  assert.equal(parsePromotionSettingsUpdate(validInput({ imageAlt: 'x'.repeat(161) })).ok, false)
})

test('website URL must be an absolute http(s) URL', () => {
  assert.equal(normalizeWebsiteUrl('https://aura-homes-bay.vercel.app/'), 'https://aura-homes-bay.vercel.app/')
  assert.equal(normalizeWebsiteUrl('javascript:alert(1)'), null)
  assert.equal(normalizeWebsiteUrl('data:text/html,x'), null)
  assert.equal(normalizeWebsiteUrl('/relative'), null)
  assert.equal(normalizeWebsiteUrl('not a url'), null)

  const parsed = parsePromotionSettingsUpdate(validInput({ websiteUrl: 'javascript:alert(1)' }))
  assert.equal(parsed.ok, false)
  if (!parsed.ok) {
    assert.equal(parsed.issues.some((issue) => issue.field === 'websiteUrl'), true)
  }
})

test('malformed or mismatched image content is rejected before storage or persistence', async () => {
  const fake = new FakePromotionSettingsDb()
  fake.rows.push(
    row({
      imageUrl:
        'https://unittest12345678.public.blob.vercel-storage.com/promotion/image-11111111-1111-4111-8111-111111111111.png',
    })
  )
  const storage = new FakeStorage()

  await assert.rejects(
    uploadPromotionImage(asClient(fake), storage, Buffer.from('not an image'), 'image/png'),
    /not a valid/i
  )
  await assert.rejects(
    uploadPromotionImage(asClient(fake), storage, VALID_PNG, 'image/jpeg'),
    /not a valid/i
  )

  assert.equal(
    fake.rows[0].imageUrl,
    'https://unittest12345678.public.blob.vercel-storage.com/promotion/image-11111111-1111-4111-8111-111111111111.png'
  )
  assert.deepStrictEqual(storage.puts, [])
  assert.deepStrictEqual(storage.deletes, [])
})

test('uploadPromotionImage persists first and deletes the old managed blob afterward', async () => {
  const events: string[] = []
  const fake = new FakePromotionSettingsDb()
  fake.events = events
  fake.rows.push(
    row({
      imageUrl:
        'https://unittest12345678.public.blob.vercel-storage.com/promotion/image-11111111-1111-4111-8111-111111111111.png',
    })
  )
  const storage = new FakeStorage(events)

  const settings = await uploadPromotionImage(asClient(fake), storage, VALID_PNG, 'image/png')

  assert.equal(settings.imageSource, 'custom')
  assert.match(
    settings.imageUrl ?? '',
    /^https:\/\/unittest12345678\.public\.blob\.vercel-storage\.com\/promotion\/image-/
  )
  assert.deepStrictEqual(storage.deletes, [
    'promotion/image-11111111-1111-4111-8111-111111111111.png',
  ])
  assert.ok(
    events.indexOf('persist') <
      events.indexOf('delete:promotion/image-11111111-1111-4111-8111-111111111111.png')
  )
})

test('storage failure keeps the previous promotion image active', async () => {
  const fake = new FakePromotionSettingsDb()
  fake.rows.push(
    row({
      imageUrl:
        'https://unittest12345678.public.blob.vercel-storage.com/promotion/image-11111111-1111-4111-8111-111111111111.png',
    })
  )
  const storage = new FakeStorage()
  storage.putError = new Error('blob unavailable')

  await assert.rejects(
    uploadPromotionImage(asClient(fake), storage, VALID_PNG, 'image/png'),
    /storage is unavailable/i
  )

  assert.equal(
    fake.rows[0].imageUrl,
    'https://unittest12345678.public.blob.vercel-storage.com/promotion/image-11111111-1111-4111-8111-111111111111.png'
  )
  assert.deepStrictEqual(storage.deletes, storage.puts)
})

test('database failure cleans up the new blob and preserves the previous image', async () => {
  const fake = new FakePromotionSettingsDb()
  fake.rows.push(
    row({
      imageUrl:
        'https://unittest12345678.public.blob.vercel-storage.com/promotion/image-11111111-1111-4111-8111-111111111111.png',
    })
  )
  fake.failUpdates = true
  const storage = new FakeStorage()

  await assert.rejects(
    uploadPromotionImage(asClient(fake), storage, VALID_PNG, 'image/png'),
    /database unavailable/
  )

  assert.equal(
    fake.rows[0].imageUrl,
    'https://unittest12345678.public.blob.vercel-storage.com/promotion/image-11111111-1111-4111-8111-111111111111.png'
  )
  assert.equal(storage.puts.length, 1)
  assert.deepStrictEqual(storage.deletes, [storage.puts[0]])
})

test('non-persistent storage URLs are rejected and the uploaded blob is removed', async () => {
  for (const urlForKey of [
    (key: string) => `/promotion/${key}`,
    (key: string) => `data:image/png;base64,${key}`,
    (key: string) => `blob:https://unittest12345678.public.blob.vercel-storage.com/${key}`,
    (key: string) => `memory://${key}`,
    (key: string) => `https://cdn.example/${key}`,
    (key: string) =>
      `https://user:password@unittest12345678.public.blob.vercel-storage.com/${key}`,
    (key: string) =>
      `https://unittest12345678.public.blob.vercel-storage.com:444/${key}`,
    (key: string) => `https://unittest12345678.public.blob.vercel-storage.com/homepage/${key}`,
  ]) {
    const fake = new FakePromotionSettingsDb()
    fake.rows.push(
      row({
        imageUrl:
          'https://unittest12345678.public.blob.vercel-storage.com/promotion/image-11111111-1111-4111-8111-111111111111.png',
      })
    )
    const storage = new FakeStorage()
    storage.urlForKey = urlForKey

    await assert.rejects(
      uploadPromotionImage(asClient(fake), storage, VALID_PNG, 'image/png'),
      /not configured/i
    )

    assert.equal(
      fake.rows[0].imageUrl,
      'https://unittest12345678.public.blob.vercel-storage.com/promotion/image-11111111-1111-4111-8111-111111111111.png'
    )
    assert.deepStrictEqual(storage.deletes, [storage.puts[0]])
  }
})

test('resetPromotionImage clears the image and deletes the managed blob after persisting', async () => {
  const events: string[] = []
  const fake = new FakePromotionSettingsDb()
  fake.events = events
  fake.rows.push(
    row({
      imageUrl:
        'https://unittest12345678.public.blob.vercel-storage.com/promotion/image-22222222-2222-4222-8222-222222222222.webp',
    })
  )
  const storage = new FakeStorage(events)

  const settings = await resetPromotionImage(asClient(fake), storage)

  assert.equal(settings.imageUrl, null)
  assert.equal(settings.imageSource, 'fallback')
  assert.equal(fake.rows[0].imageUrl, '')
  assert.deepStrictEqual(storage.deletes, [
    'promotion/image-22222222-2222-4222-8222-222222222222.webp',
  ])
  assert.ok(
    events.indexOf('persist') <
      events.indexOf('delete:promotion/image-22222222-2222-4222-8222-222222222222.webp')
  )
})

test('reset does not delete a matching key owned by a different Blob store', async () => {
  const fake = new FakePromotionSettingsDb()
  const key = 'promotion/image-22222222-2222-4222-8222-222222222222.webp'
  fake.rows.push(row({ imageUrl: `https://otherstore12345678.public.blob.vercel-storage.com/${key}` }))
  const storage = new FakeStorage()

  const settings = await resetPromotionImage(asClient(fake), storage)

  assert.equal(settings.imageUrl, null)
  assert.deepStrictEqual(storage.deletes, [])
})

test('reset does not delete objects outside the promotion image namespace', async () => {
  const fake = new FakePromotionSettingsDb()
  fake.rows.push(
    row({
      imageUrl:
        'https://unittest12345678.public.blob.vercel-storage.com/promotion/image-invalid.png',
    })
  )
  const storage = new FakeStorage()

  const settings = await resetPromotionImage(asClient(fake), storage)

  assert.equal(settings.imageUrl, null)
  assert.deepStrictEqual(storage.deletes, [])
})

test('cleanup failures are logged without provider details and do not undo reset', async (t) => {
  const fake = new FakePromotionSettingsDb()
  const key = 'promotion/image-22222222-2222-4222-8222-222222222222.webp'
  fake.rows.push(
    row({ imageUrl: `https://unittest12345678.public.blob.vercel-storage.com/${key}` })
  )
  const storage = new FakeStorage()
  const secret = 'vercel_blob_rw_do_not_log'
  storage.deleteError = new Error(`delete failed for ${secret}`)
  const logged: unknown[][] = []
  t.mock.method(console, 'error', (...values: unknown[]) => logged.push(values))

  const settings = await resetPromotionImage(asClient(fake), storage)

  assert.equal(settings.imageUrl, null)
  assert.equal(fake.rows[0].imageUrl, '')
  assert.deepStrictEqual(storage.deletes, [key])
  assert.equal(logged.length, 1)
  assert.equal(JSON.stringify(logged).includes(secret), false)
})

test('getPromotionSettingsRecord returns the stored singleton across service operations', async () => {
  const fake = new FakePromotionSettingsDb()
  const created = await getPromotionSettingsRecord(asClient(fake))
  await updatePromotionSettings(asClient(fake), validInput({ heading: 'Saved heading' }))
  const readBack = await getPromotionSettingsRecord(asClient(fake))

  assert.equal(created.id, 'single')
  assert.equal(readBack.id, 'single')
  assert.equal(readBack.heading, 'Saved heading')
  assert.equal(fake.rows.length, 1)
})
