import { randomUUID } from 'node:crypto'
import type { PrismaClient } from '../generated/prisma/client.js'
import type { PromotionSettingsUpdateInput } from '../lib/promotionSettingsValidation.js'
import { assertValidHomepageImage } from '../lib/homepageImageValidation.js'
import type { ObjectStorage, StoredBlob } from '../storage/storage.js'
import { BadRequestError } from './adminService.js'

/**
 * Global promotional banner configuration (payment, confirmation and
 * booking-tracking pages).
 *
 * Stored as a single singleton row (`id` = "single") exactly like
 * `homepageSettingsService`. When no row exists yet (e.g. before the first read
 * after a migration) the general-purpose defaults are written so the site has a
 * working, enabled banner without any manual seeding.
 *
 * Only the display fields are ever serialized for the public API — no ids,
 * timestamps or admin data. `imageUrl` is the durable Vercel Blob URL once an
 * admin uploads one; while empty the banner simply renders without an image.
 */

export interface PromotionSettingsDto {
  enabled: boolean
  heading: string
  description: string
  imageUrl: string | null
  imageAlt: string
  websiteUrl: string
  showVisit: boolean
  showCopy: boolean
  showBookmark: boolean
  showOnPayment: boolean
  showOnConfirmation: boolean
  showOnTracking: boolean
}

export interface AdminPromotionSettingsDto extends PromotionSettingsDto {
  /** `custom` once an admin image is stored; `fallback` while none is set. */
  imageSource: 'custom' | 'fallback'
}

export class PromotionStorageError extends Error {
  override readonly name = 'PromotionStorageError' as const
}

/** General-purpose defaults — no campaign or platform-specific targeting. */
export const DEFAULT_PROMOTION_SETTINGS = Object.freeze({
  enabled: true,
  heading: 'Discover more with AURA HOMES',
  description:
    'Explore our full collection of curated homes, destinations and offers on the official AURA HOMES website.',
  imageUrl: '',
  imageAlt: 'AURA HOMES website preview',
  websiteUrl: 'https://aura-homes-bay.vercel.app/',
  showVisit: true,
  showCopy: true,
  showBookmark: true,
  showOnPayment: true,
  showOnConfirmation: true,
  showOnTracking: true,
})

const SINGLE_ROW_ID = 'single'
const IMAGE_KEY_PREFIX = 'promotion/image-'

const MIME_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
}

interface PromotionSettingsRow {
  id: string
  enabled: boolean
  heading: string
  description: string
  imageUrl: string
  imageAlt: string
  websiteUrl: string
  showVisit: boolean
  showCopy: boolean
  showBookmark: boolean
  showOnPayment: boolean
  showOnConfirmation: boolean
  showOnTracking: boolean
  createdAt: Date
  updatedAt: Date
}

function asRow(value: unknown): PromotionSettingsRow {
  return value as PromotionSettingsRow
}

function serialize(row: PromotionSettingsRow): PromotionSettingsDto {
  const imageUrl = row.imageUrl.trim()
  return {
    enabled: row.enabled,
    heading: row.heading,
    description: row.description,
    imageUrl: imageUrl.length > 0 ? imageUrl : null,
    imageAlt: row.imageAlt,
    websiteUrl: row.websiteUrl,
    showVisit: row.showVisit,
    showCopy: row.showCopy,
    showBookmark: row.showBookmark,
    showOnPayment: row.showOnPayment,
    showOnConfirmation: row.showOnConfirmation,
    showOnTracking: row.showOnTracking,
  }
}

function serializeAdmin(row: PromotionSettingsRow): AdminPromotionSettingsDto {
  const settings = serialize(row)
  return {
    ...settings,
    imageSource: settings.imageUrl ? 'custom' : 'fallback',
  }
}

export async function getPromotionSettingsRecord(
  client: PrismaClient
): Promise<PromotionSettingsRow> {
  const row = await client.promotionSettings.findUnique({ where: { id: SINGLE_ROW_ID } })
  if (row) return asRow(row)
  return asRow(
    await client.promotionSettings.upsert({
      where: { id: SINGLE_ROW_ID },
      create: { id: SINGLE_ROW_ID, ...DEFAULT_PROMOTION_SETTINGS },
      update: {},
    })
  )
}

export async function getPromotionSettings(client: PrismaClient): Promise<PromotionSettingsDto> {
  return serialize(await getPromotionSettingsRecord(client))
}

export async function getAdminPromotionSettings(
  client: PrismaClient
): Promise<AdminPromotionSettingsDto> {
  return serializeAdmin(await getPromotionSettingsRecord(client))
}

export async function updatePromotionSettings(
  client: PrismaClient,
  input: PromotionSettingsUpdateInput
): Promise<AdminPromotionSettingsDto> {
  await client.promotionSettings.upsert({
    where: { id: SINGLE_ROW_ID },
    create: { id: SINGLE_ROW_ID, ...DEFAULT_PROMOTION_SETTINGS, ...input },
    update: input,
  })
  return getAdminPromotionSettings(client)
}

const MANAGED_IMAGE_KEY_PATTERN =
  /^promotion\/image-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:avif|gif|jpe?g|png|webp)$/i

function isVercelBlobHost(hostname: string): boolean {
  const suffix = '.public.blob.vercel-storage.com'
  return hostname.endsWith(suffix) && /^[a-z0-9]+$/.test(hostname.slice(0, -suffix.length))
}

function isManagedImageKey(key: string): boolean {
  return MANAGED_IMAGE_KEY_PATTERN.test(key)
}

function managedImageLocation(url: string | null): { hostname: string; key: string } | null {
  if (!url) return null
  try {
    const parsed = new URL(url)
    if (
      parsed.protocol !== 'https:' ||
      parsed.port.length > 0 ||
      !isVercelBlobHost(parsed.hostname) ||
      parsed.username.length > 0 ||
      parsed.password.length > 0
    ) {
      return null
    }
    const key = parsed.pathname.replace(/^\/+/, '')
    return isManagedImageKey(key) ? { hostname: parsed.hostname, key } : null
  } catch {
    return null
  }
}

async function deleteStoredImage(storage: ObjectStorage, key: string): Promise<void> {
  if (!isManagedImageKey(key)) return
  try {
    await storage.delete(key)
  } catch {
    console.error('[promotion] Failed to delete image blob.', { key })
  }
}

async function deleteExistingImage(storage: ObjectStorage, url: string | null): Promise<void> {
  const expected = managedImageLocation(url)
  if (!expected) return
  let ownedUrl: string | null
  try {
    if (!storage.getUrl) {
      console.error('[promotion] Skipped unverified image blob deletion.', { key: expected.key })
      return
    }
    ownedUrl = await storage.getUrl(expected.key)
  } catch {
    console.error('[promotion] Skipped unverified image blob deletion.', { key: expected.key })
    return
  }
  const owned = managedImageLocation(ownedUrl)
  if (!owned || owned.hostname !== expected.hostname) {
    console.error('[promotion] Skipped unverified image blob deletion.', { key: expected.key })
    return
  }
  await deleteStoredImage(storage, expected.key)
}

export async function uploadPromotionImage(
  client: PrismaClient,
  storage: ObjectStorage,
  buffer: Buffer,
  contentType: string
): Promise<AdminPromotionSettingsDto> {
  if (buffer.length === 0) throw new BadRequestError('The uploaded promotion image is empty.')
  const extension = MIME_EXTENSIONS[contentType]
  if (!extension) throw new BadRequestError('Only JPEG, PNG, WebP, GIF and AVIF images are allowed.')
  await assertValidHomepageImage(buffer, contentType)

  const key = `${IMAGE_KEY_PREFIX}${randomUUID()}.${extension}`
  let stored: StoredBlob
  try {
    stored = await storage.put(key, buffer, contentType)
  } catch {
    await deleteStoredImage(storage, key)
    throw new PromotionStorageError(
      'Promotion image storage is unavailable. The previous image stays active.'
    )
  }

  const returnedKey = typeof stored?.key === 'string' ? stored.key.trim() : ''
  const storedUrl = typeof stored?.url === 'string' ? stored.url.trim() : ''
  const storedLocation = managedImageLocation(storedUrl)
  if (returnedKey !== key || !storedLocation || storedLocation.key !== returnedKey) {
    await deleteStoredImage(storage, key)
    throw new PromotionStorageError(
      'Promotion image storage is not configured for persistent browser loading. The previous image stays active.'
    )
  }

  let settings: AdminPromotionSettingsDto
  let previousImageUrl: string | null
  try {
    const current = await getPromotionSettingsRecord(client)
    previousImageUrl = current.imageUrl.trim() || null
    const updated = await client.promotionSettings.update({
      where: { id: SINGLE_ROW_ID },
      data: { imageUrl: storedUrl },
    })
    settings = serializeAdmin(asRow(updated))
  } catch (error) {
    await deleteStoredImage(storage, returnedKey)
    throw error
  }

  await deleteExistingImage(storage, previousImageUrl)
  return settings
}

export async function resetPromotionImage(
  client: PrismaClient,
  storage: ObjectStorage
): Promise<AdminPromotionSettingsDto> {
  const current = await getPromotionSettingsRecord(client)
  const previousImageUrl = current.imageUrl.trim() || null
  const updated = await client.promotionSettings.update({
    where: { id: SINGLE_ROW_ID },
    data: { imageUrl: '' },
  })
  const settings = serializeAdmin(asRow(updated))
  await deleteExistingImage(storage, previousImageUrl)
  return settings
}
