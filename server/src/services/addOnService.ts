import { randomBytes, randomUUID } from 'node:crypto'
import type { PrismaClient } from '../generated/prisma/client.js'
import {
  AddOnItemKind,
  AddOnPaymentStatus,
  AddOnQuoteStatus,
  AddOnServiceStatus,
} from '../generated/prisma/enums.js'
import { formatDateKey, toDateKey } from '../lib/dateUtils.js'
import type {
  AddOnCategoryCreateInput,
  AddOnCategoryUpdateInput,
  AddOnCreateInput,
  AddOnOrderInput,
  AddOnUpdateInput,
  AdminAddOnQuoteInput,
  AdminAddOnServiceInput,
} from '../lib/addOnValidation.js'
import { assertValidHomepageImage } from '../lib/homepageImageValidation.js'
import type { ObjectStorage } from '../storage/storage.js'
import {
  buildWhatsAppUrl,
  CheckInCheckoutError,
  formatDurationMinutes,
  getCheckInCheckoutSettingsRecord,
  resolveOption,
} from './checkInCheckoutService.js'
import { getWhatsAppStatus } from './notificationService.js'
import { formatINR } from './pricingService.js'

/**
 * Dynamic Add-ons catalogue, standalone order submission and admin fulfilment.
 *
 * Security/consistency rules enforced here:
 *   - Customers provide only their name and phone; no Booking ID or booking
 *     verification is required, so Airbnb guests and other standalone customers
 *     can order add-ons directly.
 *   - Every catalogue/extra-time price is read from PostgreSQL at submission
 *     time. Client prices are never accepted.
 *   - Names/descriptions/prices are snapshotted onto order items so later admin
 *     edits never rewrite history.
 *   - Unique `PAY-…` reference plus unique UTR checks prevent replayed
 *     submissions; booking-linked orders remain one-per-booking.
 *   - Add-on payments live on AddOnOrder and never touch Booking.paymentStatus.
 *   - Custom requirements are excluded from the payable total and instead enter
 *     the quotation workflow.
 *   - Early check-in / late checkout are requests subject to manual admin
 *     approval; no CheckInCheckoutRequest or booking modification is created.
 */

const SINGLE_ROW_ID = 'single'
const IMAGE_KEY_PREFIX = 'addons/image-'
const MAX_IMAGE_PIXELS = 40_000_000

export class AddOnError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string
  ) {
    super(message)
    this.name = 'AddOnError'
  }
}

export type AddOnOrderItemKindValue = 'CATALOGUE' | 'EARLY_CHECK_IN' | 'LATE_CHECKOUT'
export type AddOnPaymentStatusValue = 'PENDING' | 'ACCEPTED' | 'REJECTED'
export type AddOnServiceStatusValue =
  | 'PENDING_REVIEW'
  | 'APPROVED'
  | 'REJECTED'
  | 'IN_PROGRESS'
  | 'COMPLETED'
export type AddOnQuoteStatusValue =
  | 'NOT_REQUESTED'
  | 'REQUESTED'
  | 'QUOTED'
  | 'ACCEPTED'
  | 'REJECTED'

export interface AddOnCategoryDto {
  id: string
  name: string
  sortOrder: number
}

export interface AddOnCatalogueDto {
  addOns: AddOnDto[]
  categories: AddOnCategoryDto[]
}

export interface AddOnDto {
  id: string
  name: string
  description: string
  /** Admin-managed category id (null = Uncategorized). */
  categoryId: string | null
  /** Denormalized category label. */
  category: string | null
  /** Integer paise. */
  pricePaise: number
  imageUrl: string | null
  maxQuantity: number | null
}

export interface AdminAddOnDto extends AddOnDto {
  isActive: boolean
  sortOrder: number
  deletedAt: string | null
  usageCount: number
  createdAt: string
  updatedAt: string
}

export interface AddOnOrderItemDto {
  id: string
  kind: AddOnOrderItemKindValue
  addOnId: string | null
  name: string
  description: string | null
  category: string | null
  unitPricePaise: number
  quantity: number
  lineTotalPaise: number
  durationMinutes: number | null
  sourceOptionId: string | null
}

export interface AddOnOrderDto {
  id: string
  reference: string
  /** Null for standalone orders. */
  bookingCode: string | null
  propertyName: string | null
  checkIn: string | null
  checkOut: string | null
  /** Mandatory customer name supplied at checkout. */
  customerName: string
  /** Legacy guest name snapshot on historical booking-linked orders. */
  guestName: string | null
  /** True when placed without a website booking. */
  standalone: boolean
  items: AddOnOrderItemDto[]
  itemsTotalPaise: number
  quoteAmountPaise: number
  totalPaise: number
  customRequirements: string | null
  requiresQuotation: boolean
  paymentStatus: AddOnPaymentStatusValue
  /** Admin-only: full customer phone and UTR. Omitted from public serializations. */
  phone?: string
  utr?: string | null
  paymentSubmittedAt: string | null
  paymentAcceptedAt: string | null
  paymentRejectedAt: string | null
  paymentRejectionMessage: string | null
  serviceStatus: AddOnServiceStatusValue
  serviceNote: string | null
  approvedAt: string | null
  rejectedAt: string | null
  startedAt: string | null
  completedAt: string | null
  quoteStatus: AddOnQuoteStatusValue
  quoteMessage: string | null
  quotedAt: string | null
  quoteAcceptedAt: string | null
  quoteRejectedAt: string | null
  quotePaymentStatus: AddOnPaymentStatusValue | null
  /** Admin-only quote UTR. */
  quoteUtr?: string | null
  quotePaymentSubmittedAt: string | null
  quotePaymentAcceptedAt: string | null
  quotePaymentRejectedAt: string | null
  quotePaymentRejectionMessage: string | null
  createdAt: string
  updatedAt: string
}

export interface AddOnSubmissionResult {
  order: AddOnOrderDto
  whatsAppMessage: string
  whatsAppUrl: string | null
  recipient: string | null
}

export interface AddOnOrderLookupResult {
  order: AddOnOrderDto
  whatsAppMessage: string
  whatsAppUrl: string | null
  recipient: string | null
}

interface AddOnRow {
  id: string
  name: string
  description: string
  categoryId: string | null
  category: string | null
  pricePaise: number
  imageUrl: string
  imageStorageKey: string | null
  isActive: boolean
  maxQuantity: number | null
  sortOrder: number
  deletedAt: Date | null
  createdAt: Date
  updatedAt: Date
  _count?: { orderItems: number }
}

interface OrderItemRow {
  id: string
  orderId: string
  addOnId: string | null
  kind: AddOnItemKind
  name: string
  description: string | null
  category: string | null
  unitPricePaise: number
  quantity: number
  lineTotalPaise: number
  durationMinutes: number | null
  sourceOptionId: string | null
  createdAt: Date
}

interface OrderRow {
  id: string
  reference: string
  bookingId: string | null
  bookingCode: string | null
  primaryPhone: string
  customerName: string
  propertyName: string | null
  checkIn: Date | null
  checkOut: Date | null
  guestName: string | null
  itemsTotalPaise: number
  quoteAmountPaise: number
  totalPaise: number
  paymentStatus: AddOnPaymentStatus
  utr: string | null
  paymentSubmittedAt: Date | null
  paymentAcceptedAt: Date | null
  paymentRejectedAt: Date | null
  paymentRejectionMessage: string | null
  serviceStatus: AddOnServiceStatus
  serviceNote: string | null
  approvedAt: Date | null
  rejectedAt: Date | null
  startedAt: Date | null
  completedAt: Date | null
  customRequirements: string | null
  requiresQuotation: boolean
  quoteStatus: AddOnQuoteStatus
  quoteMessage: string | null
  quotedAt: Date | null
  quoteAcceptedAt: Date | null
  quoteRejectedAt: Date | null
  quoteUtr: string | null
  quotePaymentStatus: AddOnPaymentStatus | null
  quotePaymentSubmittedAt: Date | null
  quotePaymentAcceptedAt: Date | null
  quotePaymentRejectedAt: Date | null
  quotePaymentRejectionMessage: string | null
  whatsAppMessage: string | null
  createdAt: Date
  updatedAt: Date
  items: OrderItemRow[]
}

interface AddOnCategoryRow {
  id: string
  name: string
  sortOrder: number
}

const orderInclude = {
  items: { orderBy: { createdAt: 'asc' as const } },
} as const

const addOnInclude = {
  _count: { select: { orderItems: true } },
} as const

// ── serialization ───────────────────────────────────────────────────────────

function serializeAddOnCategory(row: AddOnCategoryRow): AddOnCategoryDto {
  return { id: row.id, name: row.name, sortOrder: row.sortOrder }
}

function serializeAddOn(row: AddOnRow): AddOnDto {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    categoryId: row.categoryId ?? null,
    category: row.category,
    pricePaise: row.pricePaise,
    imageUrl: row.imageUrl.trim() || null,
    maxQuantity: row.maxQuantity,
  }
}

function serializeAdminAddOn(row: AddOnRow): AdminAddOnDto {
  return {
    ...serializeAddOn(row),
    isActive: row.isActive,
    sortOrder: row.sortOrder,
    deletedAt: row.deletedAt?.toISOString() ?? null,
    usageCount: row._count?.orderItems ?? 0,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

function serializeItem(row: OrderItemRow): AddOnOrderItemDto {
  return {
    id: row.id,
    kind: row.kind,
    addOnId: row.addOnId,
    name: row.name,
    description: row.description,
    category: row.category,
    unitPricePaise: row.unitPricePaise,
    quantity: row.quantity,
    lineTotalPaise: row.lineTotalPaise,
    durationMinutes: row.durationMinutes,
    sourceOptionId: row.sourceOptionId,
  }
}

function serializeOrder(row: OrderRow, admin: boolean): AddOnOrderDto {
  const base: AddOnOrderDto = {
    id: row.id,
    reference: row.reference,
    bookingCode: row.bookingCode,
    propertyName: row.propertyName,
    checkIn: row.checkIn ? toDateKey(row.checkIn) : null,
    checkOut: row.checkOut ? toDateKey(row.checkOut) : null,
    customerName: row.customerName,
    guestName: row.guestName,
    standalone: row.bookingId === null,
    items: [...row.items].sort(
      (left, right) => left.createdAt.getTime() - right.createdAt.getTime()
    ).map(serializeItem),
    itemsTotalPaise: row.itemsTotalPaise,
    quoteAmountPaise: row.quoteAmountPaise,
    totalPaise: row.totalPaise,
    customRequirements: row.customRequirements,
    requiresQuotation: row.requiresQuotation,
    paymentStatus: row.paymentStatus,
    paymentSubmittedAt: row.paymentSubmittedAt?.toISOString() ?? null,
    paymentAcceptedAt: row.paymentAcceptedAt?.toISOString() ?? null,
    paymentRejectedAt: row.paymentRejectedAt?.toISOString() ?? null,
    paymentRejectionMessage: row.paymentRejectionMessage,
    serviceStatus: row.serviceStatus,
    serviceNote: row.serviceNote,
    approvedAt: row.approvedAt?.toISOString() ?? null,
    rejectedAt: row.rejectedAt?.toISOString() ?? null,
    startedAt: row.startedAt?.toISOString() ?? null,
    completedAt: row.completedAt?.toISOString() ?? null,
    quoteStatus: row.quoteStatus,
    quoteMessage: row.quoteMessage,
    quotedAt: row.quotedAt?.toISOString() ?? null,
    quoteAcceptedAt: row.quoteAcceptedAt?.toISOString() ?? null,
    quoteRejectedAt: row.quoteRejectedAt?.toISOString() ?? null,
    quotePaymentStatus: row.quotePaymentStatus,
    quotePaymentSubmittedAt: row.quotePaymentSubmittedAt?.toISOString() ?? null,
    quotePaymentAcceptedAt: row.quotePaymentAcceptedAt?.toISOString() ?? null,
    quotePaymentRejectedAt: row.quotePaymentRejectedAt?.toISOString() ?? null,
    quotePaymentRejectionMessage: row.quotePaymentRejectionMessage,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
  if (admin) {
    base.phone = row.primaryPhone
    base.utr = row.utr
    base.quoteUtr = row.quoteUtr
  }
  return base
}

// ── catalogue ───────────────────────────────────────────────────────────────

export async function listPublicAddOnCategories(client: PrismaClient): Promise<AddOnCategoryDto[]> {
  const rows = await client.addOnCategory.findMany({
    where: { addOns: { some: { isActive: true, deletedAt: null } } },
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
  })
  return (rows as unknown as AddOnCategoryRow[]).map(serializeAddOnCategory)
}

export async function listAdminAddOnCategories(client: PrismaClient): Promise<AddOnCategoryDto[]> {
  const rows = await client.addOnCategory.findMany({
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
  })
  return (rows as unknown as AddOnCategoryRow[]).map(serializeAddOnCategory)
}

export async function listPublicAddOnCatalogue(client: PrismaClient): Promise<AddOnCatalogueDto> {
  const [addOns, categories] = await Promise.all([
    listPublicAddOns(client),
    listPublicAddOnCategories(client),
  ])
  return { addOns, categories }
}

export async function createAddOnCategory(
  client: PrismaClient,
  input: AddOnCategoryCreateInput
): Promise<AddOnCategoryDto> {
  const duplicate = await client.addOnCategory.findFirst({
    where: { name: { equals: input.name, mode: 'insensitive' as const } },
    select: { id: true },
  })
  if (duplicate) {
    throw new AddOnError(409, 'CATEGORY_EXISTS', 'A category with that name already exists.')
  }
  let sortOrder = input.sortOrder
  if (sortOrder === undefined) {
    const last = await client.addOnCategory.findFirst({
      orderBy: { sortOrder: 'desc' },
      select: { sortOrder: true },
    })
    sortOrder = (last?.sortOrder ?? -1) + 1
  }
  const created = await client.addOnCategory.create({
    data: { name: input.name, sortOrder },
  })
  return serializeAddOnCategory(created as unknown as AddOnCategoryRow)
}

export async function updateAddOnCategory(
  client: PrismaClient,
  id: string,
  input: AddOnCategoryUpdateInput
): Promise<AddOnCategoryDto> {
  const existing = await client.addOnCategory.findUnique({ where: { id } })
  if (!existing) {
    throw new AddOnError(404, 'CATEGORY_NOT_FOUND', 'That category could not be found.')
  }
  if (input.name !== undefined) {
    const duplicate = await client.addOnCategory.findFirst({
      where: { name: { equals: input.name, mode: 'insensitive' as const }, id: { not: id } },
      select: { id: true },
    })
    if (duplicate) {
      throw new AddOnError(409, 'CATEGORY_EXISTS', 'A category with that name already exists.')
    }
  }
  const updated = await client.addOnCategory.update({ where: { id }, data: input })
  if (input.name !== undefined && input.name !== (existing as unknown as AddOnCategoryRow).name) {
    await client.addOn.updateMany({
      where: { categoryId: id },
      data: { category: input.name },
    })
  }
  return serializeAddOnCategory(updated as unknown as AddOnCategoryRow)
}

export async function deleteAddOnCategory(
  client: PrismaClient,
  id: string
): Promise<{ deleted: true; reassignedCount: number }> {
  const existing = await client.addOnCategory.findUnique({ where: { id }, select: { id: true } })
  if (!existing) {
    throw new AddOnError(404, 'CATEGORY_NOT_FOUND', 'That category could not be found.')
  }
  // Never delete the add-ons: move them to Uncategorized first.
  const reassigned = await client.addOn.updateMany({
    where: { categoryId: id },
    data: { categoryId: null, category: null },
  })
  await client.addOnCategory.delete({ where: { id } })
  return { deleted: true, reassignedCount: reassigned.count }
}

export async function listPublicAddOns(client: PrismaClient): Promise<AddOnDto[]> {
  const rows = await client.addOn.findMany({
    where: { isActive: true, deletedAt: null },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
  })
  return (rows as unknown as AddOnRow[]).map(serializeAddOn)
}

export async function listAdminAddOns(client: PrismaClient): Promise<AdminAddOnDto[]> {
  const rows = await client.addOn.findMany({
    where: { deletedAt: null },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    include: addOnInclude,
  })
  return (rows as unknown as AddOnRow[]).map(serializeAdminAddOn)
}

async function findAddOnRow(client: PrismaClient, id: string): Promise<AddOnRow> {
  const row = await client.addOn.findUnique({
    where: { id },
    include: addOnInclude,
  })
  if (!row || (row as unknown as AddOnRow).deletedAt) {
    throw new AddOnError(404, 'ADDON_NOT_FOUND', 'That add-on could not be found.')
  }
  return row as unknown as AddOnRow
}

async function resolveAddOnCategoryName(
  client: PrismaClient,
  categoryId: string | null
): Promise<string | null> {
  if (categoryId === null) return null
  const category = await client.addOnCategory.findUnique({
    where: { id: categoryId },
    select: { name: true },
  })
  if (!category) {
    throw new AddOnError(400, 'CATEGORY_NOT_FOUND', 'Choose a valid category.')
  }
  return category.name
}

export async function createAddOn(
  client: PrismaClient,
  input: AddOnCreateInput
): Promise<AdminAddOnDto> {
  const categoryId = input.categoryId ?? null
  const categoryName = await resolveAddOnCategoryName(client, categoryId)
  const last = await client.addOn.findFirst({
    where: { deletedAt: null },
    orderBy: { sortOrder: 'desc' },
    select: { sortOrder: true },
  })
  const created = await client.addOn.create({
    data: {
      name: input.name,
      description: input.description,
      categoryId,
      category: categoryName ?? input.category ?? null,
      pricePaise: input.pricePaise,
      isActive: input.isActive,
      maxQuantity: input.maxQuantity,
      sortOrder: (last?.sortOrder ?? -1) + 1,
    },
    include: addOnInclude,
  })
  return serializeAdminAddOn(created as unknown as AddOnRow)
}

export async function updateAddOn(
  client: PrismaClient,
  id: string,
  input: AddOnUpdateInput
): Promise<AdminAddOnDto> {
  await findAddOnRow(client, id)
  const data: Record<string, unknown> = { ...input }
  delete data.categoryId
  if (input.categoryId !== undefined) {
    const categoryId = input.categoryId ?? null
    data.categoryId = categoryId
    data.category = await resolveAddOnCategoryName(client, categoryId)
  }
  const updated = await client.addOn.update({
    where: { id },
    data,
    include: addOnInclude,
  })
  return serializeAdminAddOn(updated as unknown as AddOnRow)
}

export async function deleteAddOn(
  client: PrismaClient,
  id: string,
  storage?: ObjectStorage
): Promise<{ deleted: true; archived: boolean }> {
  const row = await findAddOnRow(client, id)
  const usageCount = row._count?.orderItems ?? 0

  if (usageCount > 0) {
    await client.addOn.update({
      where: { id },
      data: { deletedAt: new Date(), isActive: false },
    })
    return { deleted: true, archived: true }
  }

  await client.addOn.delete({ where: { id } })
  if (storage && row.imageStorageKey) {
    try {
      await storage.delete(row.imageStorageKey)
    } catch {
      console.error('[addons] Failed to delete image blob.', { key: row.imageStorageKey })
    }
  }
  return { deleted: true, archived: false }
}

export async function reorderAddOns(
  client: PrismaClient,
  ids: string[]
): Promise<AdminAddOnDto[]> {
  const rows = await client.addOn.findMany({
    where: { deletedAt: null },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    include: addOnInclude,
  })
  const existingIds = new Set((rows as unknown as AddOnRow[]).map((row) => row.id))
  if (ids.length !== rows.length || ids.some((id) => !existingIds.has(id))) {
    throw new AddOnError(
      400,
      'REORDER_MISMATCH',
      'Reorder every visible add-on exactly once.'
    )
  }

  for (let index = 0; index < ids.length; index += 1) {
    await client.addOn.update({ where: { id: ids[index] }, data: { sortOrder: index } })
  }
  return listAdminAddOns(client)
}

// ── add-on images ───────────────────────────────────────────────────────────

const MIME_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
}

const MANAGED_IMAGE_KEY_PATTERN =
  /^addons\/image-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:avif|gif|jpe?g|png|webp)$/i

function isVercelBlobHost(hostname: string): boolean {
  const suffix = '.public.blob.vercel-storage.com'
  return hostname.endsWith(suffix) && /^[a-z0-9]+$/.test(hostname.slice(0, -suffix.length))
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
    return MANAGED_IMAGE_KEY_PATTERN.test(key) ? { hostname: parsed.hostname, key } : null
  } catch {
    return null
  }
}

async function deleteExistingImage(storage: ObjectStorage, url: string | null): Promise<void> {
  const expected = managedImageLocation(url)
  if (!expected) return
  try {
    if (!storage.getUrl) return
    const ownedUrl = await storage.getUrl(expected.key)
    const owned = managedImageLocation(ownedUrl)
    if (!owned || owned.hostname !== expected.hostname) return
    await storage.delete(expected.key)
  } catch {
    console.error('[addons] Skipped unverified image blob deletion.', { key: expected.key })
  }
}

export async function uploadAddOnImage(
  client: PrismaClient,
  storage: ObjectStorage,
  id: string,
  buffer: Buffer,
  contentType: string
): Promise<AdminAddOnDto> {
  const row = await findAddOnRow(client, id)
  if (buffer.length === 0) throw new AddOnError(400, 'EMPTY_IMAGE', 'The uploaded image is empty.')
  const extension = MIME_EXTENSIONS[contentType]
  if (!extension) {
    throw new AddOnError(400, 'INVALID_IMAGE', 'Only JPEG, PNG, WebP, GIF and AVIF images are allowed.')
  }
  try {
    await assertValidHomepageImage(buffer, contentType)
  } catch {
    throw new AddOnError(400, 'INVALID_IMAGE', 'The uploaded file is not a valid image.')
  }

  const key = `${IMAGE_KEY_PREFIX}${randomUUID()}.${extension}`
  const stored = await storage.put(key, buffer, contentType)
  const returnedKey = typeof stored?.key === 'string' ? stored.key.trim() : ''
  const storedUrl = typeof stored?.url === 'string' ? stored.url.trim() : ''
  const location = managedImageLocation(storedUrl)
  if (returnedKey !== key || !location || location.key !== returnedKey) {
    try {
      await storage.delete(key)
    } catch {
      // best effort cleanup
    }
    throw new AddOnError(
      503,
      'STORAGE_UNAVAILABLE',
      'Add-on image storage is not configured for persistent browser loading.'
    )
  }

  let updated: AddOnRow
  try {
    updated = (await client.addOn.update({
      where: { id },
      data: { imageUrl: storedUrl, imageStorageKey: returnedKey },
      include: addOnInclude,
    })) as unknown as AddOnRow
  } catch (error) {
    try {
      await storage.delete(returnedKey)
    } catch {
      // best effort cleanup
    }
    throw error
  }

  await deleteExistingImage(storage, row.imageUrl.trim() || null)
  return serializeAdminAddOn(updated)
}

export async function resetAddOnImage(
  client: PrismaClient,
  storage: ObjectStorage,
  id: string
): Promise<AdminAddOnDto> {
  const row = await findAddOnRow(client, id)
  const previous = row.imageUrl.trim() || null
  const updated = (await client.addOn.update({
    where: { id },
    data: { imageUrl: '', imageStorageKey: null },
    include: addOnInclude,
  })) as unknown as AddOnRow
  await deleteExistingImage(storage, previous)
  return serializeAdminAddOn(updated)
}

// ── standalone order submission ─────────────────────────────────────────────

function normalizePhone(value: string): string {
  return value.replace(/\D/g, '').slice(-10)
}

interface PlannedItem {
  addOnId: string | null
  kind: AddOnItemKind
  name: string
  description: string | null
  category: string | null
  unitPricePaise: number
  quantity: number
  lineTotalPaise: number
  durationMinutes: number | null
  sourceOptionId: string | null
}

function makeReference(): string {
  return `PAY-${randomBytes(8).toString('hex').toUpperCase()}`
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  )
}

async function assertUtrUnused(
  client: PrismaClient,
  utr: string,
  ignoreOrderId?: string
): Promise<void> {
  const used = await client.addOnOrder.findFirst({
    where: {
      OR: [{ utr }, { quoteUtr: utr }],
      ...(ignoreOrderId ? { id: { not: ignoreOrderId } } : {}),
    },
    select: { id: true },
  })
  if (used) {
    throw new AddOnError(
      409,
      'DUPLICATE_UTR',
      'That UTR has already been used for an add-on payment. Enter the new transfer reference.'
    )
  }
}

export async function submitAddOnOrder(
  client: PrismaClient,
  input: AddOnOrderInput
): Promise<AddOnSubmissionResult> {
  const customerName = input.customerName
  const phone = normalizePhone(input.phone)

  let earlyOption: Awaited<ReturnType<typeof resolveOption>> | null = null
  let lateOption: Awaited<ReturnType<typeof resolveOption>> | null = null
  if (input.earlyCheckInOptionId || input.lateCheckoutOptionId) {
    const settings = await getCheckInCheckoutSettingsRecord(client)
    try {
      if (input.earlyCheckInOptionId) {
        earlyOption = await resolveOption(
          client,
          input.earlyCheckInOptionId,
          'EARLY_CHECK_IN',
          settings.earlyCheckInEnabled,
          'Early check-in'
        )
      }
      if (input.lateCheckoutOptionId) {
        lateOption = await resolveOption(
          client,
          input.lateCheckoutOptionId,
          'LATE_CHECKOUT',
          settings.lateCheckoutEnabled,
          'Late checkout'
        )
      }
    } catch (error) {
      if (error instanceof CheckInCheckoutError) {
        throw new AddOnError(error.status, error.code, error.message)
      }
      throw error
    }
  }

  const catalogueItems: PlannedItem[] = []
  if (input.items.length > 0) {
    const ids = input.items.map((item) => item.addOnId)
    const rows = (await client.addOn.findMany({
      where: { id: { in: ids }, isActive: true, deletedAt: null },
    })) as unknown as AddOnRow[]
    const byId = new Map(rows.map((row) => [row.id, row]))

    for (const requested of input.items) {
      const row = byId.get(requested.addOnId)
      if (!row) {
        throw new AddOnError(
          409,
          'ADDON_UNAVAILABLE',
          'One of the selected add-ons is no longer available. Refresh and choose again.'
        )
      }
      const limit = row.maxQuantity ?? 20
      if (requested.quantity > limit) {
        throw new AddOnError(
          400,
          'QUANTITY_EXCEEDED',
          `“${row.name}” allows at most ${limit} per order.`
        )
      }
      catalogueItems.push({
        addOnId: row.id,
        kind: AddOnItemKind.CATALOGUE,
        name: row.name,
        description: row.description || null,
        category: row.category,
        unitPricePaise: row.pricePaise,
        quantity: requested.quantity,
        lineTotalPaise: row.pricePaise * requested.quantity,
        durationMinutes: null,
        sourceOptionId: null,
      })
    }
  }

  const extraItems: PlannedItem[] = []
  if (earlyOption) {
    extraItems.push({
      addOnId: null,
      kind: AddOnItemKind.EARLY_CHECK_IN,
      name: earlyOption.label,
      description: 'Early check-in before the standard check-in time',
      category: 'Stay timing',
      unitPricePaise: earlyOption.pricePaise,
      quantity: 1,
      lineTotalPaise: earlyOption.pricePaise,
      durationMinutes: earlyOption.durationMinutes,
      sourceOptionId: earlyOption.id,
    })
  }
  if (lateOption) {
    extraItems.push({
      addOnId: null,
      kind: AddOnItemKind.LATE_CHECKOUT,
      name: lateOption.label,
      description: 'Late checkout after the standard checkout time',
      category: 'Stay timing',
      unitPricePaise: lateOption.pricePaise,
      quantity: 1,
      lineTotalPaise: lateOption.pricePaise,
      durationMinutes: lateOption.durationMinutes,
      sourceOptionId: lateOption.id,
    })
  }

  const plannedItems = [...catalogueItems, ...extraItems]
  const itemsTotalPaise = plannedItems.reduce((sum, item) => sum + item.lineTotalPaise, 0)
  const requiresQuotation = input.customRequirements !== null

  let utr: string | null = null
  if (itemsTotalPaise > 0) {
    if (!input.utr) {
      throw new AddOnError(
        400,
        'UTR_REQUIRED',
        'Pay the add-on total via UPI and enter the 12–22 character UTR.'
      )
    }
    await assertUtrUnused(client, input.utr)
    utr = input.utr
  }

  const reference = makeReference()
  const now = new Date()

  let created: OrderRow
  try {
    created = (await client.addOnOrder.create({
      data: {
        reference,
        bookingId: null,
        bookingCode: null,
        primaryPhone: phone,
        customerName,
        propertyName: null,
        checkIn: null,
        checkOut: null,
        guestName: null,
        itemsTotalPaise,
        quoteAmountPaise: 0,
        totalPaise: itemsTotalPaise,
        paymentStatus: AddOnPaymentStatus.PENDING,
        utr,
        paymentSubmittedAt: itemsTotalPaise > 0 ? now : null,
        serviceStatus: AddOnServiceStatus.PENDING_REVIEW,
        customRequirements: input.customRequirements,
        requiresQuotation,
        quoteStatus: requiresQuotation
          ? AddOnQuoteStatus.REQUESTED
          : AddOnQuoteStatus.NOT_REQUESTED,
        items: {
          create: plannedItems.map((item) => ({
            addOnId: item.addOnId,
            kind: item.kind,
            name: item.name,
            description: item.description,
            category: item.category,
            unitPricePaise: item.unitPricePaise,
            quantity: item.quantity,
            lineTotalPaise: item.lineTotalPaise,
            durationMinutes: item.durationMinutes,
            sourceOptionId: item.sourceOptionId,
          })),
        },
      },
      include: orderInclude,
    })) as unknown as OrderRow
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new AddOnError(
        409,
        'ORDER_CONFLICT',
        'That payment reference is already in use. Please submit your request again.'
      )
    }
    throw error
  }

  const whatsAppMessage = buildAddOnWhatsAppMessage(created)
  const saved = (await client.addOnOrder.update({
    where: { id: created.id },
    data: { whatsAppMessage },
    include: orderInclude,
  })) as unknown as OrderRow

  const status = getWhatsAppStatus()
  const recipient = status.recipient ?? null
  return {
    order: serializeOrder(saved, false),
    whatsAppMessage,
    whatsAppUrl: recipient ? buildWhatsAppUrl(recipient, whatsAppMessage) : null,
    recipient,
  }
}

// ── quote acceptance / payment (customer) ──────────────────────────────────

async function findOrderByReference(
  client: PrismaClient,
  reference: string
): Promise<OrderRow> {
  const normalized = reference.trim()
  const row = (await client.addOnOrder.findUnique({
    where: { reference: normalized },
    include: orderInclude,
  })) as unknown as OrderRow | null
  if (!row) {
    throw new AddOnError(404, 'ORDER_NOT_FOUND', 'No add-on request found for that reference.')
  }
  return row
}

function assertOrderOwnership(order: OrderRow, phone: string): void {
  if (normalizePhone(phone) !== normalizePhone(order.primaryPhone)) {
    throw new AddOnError(403, 'UNAUTHORIZED', 'The contact phone does not match this add-on request.')
  }
}

export async function getPublicAddOnOrder(
  client: PrismaClient,
  reference: string,
  phone: string
): Promise<AddOnOrderLookupResult> {
  const order = await findOrderByReference(client, reference)
  assertOrderOwnership(order, phone)
  const message = buildAddOnWhatsAppMessage(order)
  const status = getWhatsAppStatus()
  const recipient = status.recipient ?? null
  return {
    order: serializeOrder(order, false),
    whatsAppMessage: message,
    whatsAppUrl: recipient ? buildWhatsAppUrl(recipient, message) : null,
    recipient,
  }
}

export async function acceptAddOnQuote(
  client: PrismaClient,
  reference: string,
  phone: string
): Promise<AddOnOrderDto> {
  const order = await findOrderByReference(client, reference)
  assertOrderOwnership(order, phone)
  if (order.quoteStatus !== AddOnQuoteStatus.QUOTED) {
    throw new AddOnError(409, 'QUOTE_NOT_AVAILABLE', 'There is no quotation waiting for acceptance.')
  }
  if (order.quoteAmountPaise <= 0) {
    throw new AddOnError(409, 'QUOTE_NOT_AVAILABLE', 'The quotation has no payable amount.')
  }
  const updated = (await client.addOnOrder.update({
    where: { id: order.id },
    data: { quoteStatus: AddOnQuoteStatus.ACCEPTED, quoteAcceptedAt: new Date() },
    include: orderInclude,
  })) as unknown as OrderRow
  return serializeOrder(updated, false)
}

export async function submitAddOnQuotePayment(
  client: PrismaClient,
  reference: string,
  phone: string,
  utr: string
): Promise<AddOnOrderDto> {
  const order = await findOrderByReference(client, reference)
  assertOrderOwnership(order, phone)
  if (order.quoteStatus !== AddOnQuoteStatus.ACCEPTED) {
    throw new AddOnError(
      409,
      'QUOTE_NOT_ACCEPTED',
      'Accept the quotation before paying for it.'
    )
  }
  if (order.quoteAmountPaise <= 0) {
    throw new AddOnError(409, 'QUOTE_NOT_AVAILABLE', 'The quotation has no payable amount.')
  }
  if (
    order.quotePaymentStatus === AddOnPaymentStatus.PENDING ||
    order.quotePaymentStatus === AddOnPaymentStatus.ACCEPTED
  ) {
    throw new AddOnError(
      409,
      'QUOTE_PAYMENT_ALREADY_SUBMITTED',
      'A quotation payment has already been submitted for this request.'
    )
  }
  if (order.utr && order.utr === utr) {
    throw new AddOnError(
      409,
      'DUPLICATE_UTR',
      'That UTR was already used for the add-on payment. Enter the new transfer reference.'
    )
  }
  await assertUtrUnused(client, utr, order.id)

  const updated = (await client.addOnOrder.update({
    where: { id: order.id },
    data: {
      quoteUtr: utr,
      quotePaymentStatus: AddOnPaymentStatus.PENDING,
      quotePaymentSubmittedAt: new Date(),
      quotePaymentRejectedAt: null,
      quotePaymentRejectionMessage: null,
    },
    include: orderInclude,
  })) as unknown as OrderRow
  return serializeOrder(updated, false)
}

// ── admin order management ─────────────────────────────────────────────────

export async function listAdminAddOnOrders(client: PrismaClient): Promise<AddOnOrderDto[]> {
  const rows = (await client.addOnOrder.findMany({
    orderBy: { createdAt: 'desc' },
    include: orderInclude,
  })) as unknown as OrderRow[]
  return rows.map((row) => serializeOrder(row, true))
}

async function findOrderById(client: PrismaClient, id: string): Promise<OrderRow> {
  const row = (await client.addOnOrder.findUnique({
    where: { id },
    include: orderInclude,
  })) as unknown as OrderRow | null
  if (!row) throw new AddOnError(404, 'ORDER_NOT_FOUND', 'That add-on request could not be found.')
  return row
}

export async function acceptAddOnPayment(
  client: PrismaClient,
  id: string
): Promise<AddOnOrderDto> {
  const order = await findOrderById(client, id)
  if (order.totalPaise <= 0) {
    throw new AddOnError(409, 'NO_PAYMENT_DUE', 'This add-on request has no payment due.')
  }
  if (order.paymentStatus !== AddOnPaymentStatus.PENDING) {
    throw new AddOnError(409, 'PAYMENT_NOT_PENDING', 'Only pending add-on payments can be accepted.')
  }
  const updated = (await client.addOnOrder.update({
    where: { id },
    data: { paymentStatus: AddOnPaymentStatus.ACCEPTED, paymentAcceptedAt: new Date() },
    include: orderInclude,
  })) as unknown as OrderRow
  return serializeOrder(updated, true)
}

export async function rejectAddOnPayment(
  client: PrismaClient,
  id: string,
  rejectionMessage: string | null
): Promise<AddOnOrderDto> {
  const order = await findOrderById(client, id)
  if (order.paymentStatus !== AddOnPaymentStatus.PENDING) {
    throw new AddOnError(409, 'PAYMENT_NOT_PENDING', 'Only pending add-on payments can be rejected.')
  }
  const updated = (await client.addOnOrder.update({
    where: { id },
    data: {
      paymentStatus: AddOnPaymentStatus.REJECTED,
      paymentRejectedAt: new Date(),
      paymentRejectionMessage: rejectionMessage,
    },
    include: orderInclude,
  })) as unknown as OrderRow
  return serializeOrder(updated, true)
}

export async function updateAddOnServiceStatus(
  client: PrismaClient,
  id: string,
  input: AdminAddOnServiceInput
): Promise<AddOnOrderDto> {
  await findOrderById(client, id)
  const now = new Date()
  const data: Record<string, unknown> = {
    serviceStatus: input.status,
    serviceNote: input.note,
  }
  if (input.status === 'APPROVED') {
    data.approvedAt = now
    data.rejectedAt = null
  } else if (input.status === 'REJECTED') {
    data.rejectedAt = now
  } else if (input.status === 'IN_PROGRESS') {
    data.startedAt = now
  } else if (input.status === 'COMPLETED') {
    data.completedAt = now
  }
  const updated = (await client.addOnOrder.update({
    where: { id },
    data,
    include: orderInclude,
  })) as unknown as OrderRow
  return serializeOrder(updated, true)
}

export async function quoteAddOnOrder(
  client: PrismaClient,
  id: string,
  input: AdminAddOnQuoteInput
): Promise<AddOnOrderDto> {
  const order = await findOrderById(client, id)
  if (!order.requiresQuotation) {
    throw new AddOnError(
      409,
      'QUOTE_NOT_REQUESTED',
      'This add-on request did not ask for a custom quotation.'
    )
  }
  if (
    order.quoteStatus === AddOnQuoteStatus.ACCEPTED &&
    order.quotePaymentStatus === AddOnPaymentStatus.ACCEPTED
  ) {
    throw new AddOnError(409, 'QUOTE_ALREADY_PAID', 'The accepted quotation has already been paid.')
  }
  const updated = (await client.addOnOrder.update({
    where: { id },
    data: {
      quoteAmountPaise: input.amountPaise,
      quoteMessage: input.message,
      quoteStatus: AddOnQuoteStatus.QUOTED,
      quotedAt: new Date(),
      quoteAcceptedAt: null,
      quoteRejectedAt: null,
      totalPaise: order.itemsTotalPaise + input.amountPaise,
    },
    include: orderInclude,
  })) as unknown as OrderRow
  return serializeOrder(updated, true)
}

export async function acceptAddOnQuotePayment(
  client: PrismaClient,
  id: string
): Promise<AddOnOrderDto> {
  const order = await findOrderById(client, id)
  if (order.quotePaymentStatus !== AddOnPaymentStatus.PENDING) {
    throw new AddOnError(
      409,
      'QUOTE_PAYMENT_NOT_PENDING',
      'Only pending quotation payments can be accepted.'
    )
  }
  const updated = (await client.addOnOrder.update({
    where: { id },
    data: {
      quotePaymentStatus: AddOnPaymentStatus.ACCEPTED,
      quotePaymentAcceptedAt: new Date(),
    },
    include: orderInclude,
  })) as unknown as OrderRow
  return serializeOrder(updated, true)
}

export async function rejectAddOnQuotePayment(
  client: PrismaClient,
  id: string,
  rejectionMessage: string | null
): Promise<AddOnOrderDto> {
  const order = await findOrderById(client, id)
  if (order.quotePaymentStatus !== AddOnPaymentStatus.PENDING) {
    throw new AddOnError(
      409,
      'QUOTE_PAYMENT_NOT_PENDING',
      'Only pending quotation payments can be rejected.'
    )
  }
  const updated = (await client.addOnOrder.update({
    where: { id },
    data: {
      quotePaymentStatus: AddOnPaymentStatus.REJECTED,
      quotePaymentRejectedAt: new Date(),
      quotePaymentRejectionMessage: rejectionMessage,
    },
    include: orderInclude,
  })) as unknown as OrderRow
  return serializeOrder(updated, true)
}

// ── WhatsApp ────────────────────────────────────────────────────────────────

const PAYMENT_STATUS_LABEL: Record<AddOnPaymentStatusValue, string> = {
  PENDING: 'Pending verification',
  ACCEPTED: 'Verified and accepted',
  REJECTED: 'Rejected — please contact AURA HOMES',
}

export function buildAddOnWhatsAppMessage(order: OrderRow): string {
  const lines: string[] = [
    'AURA HOMES — ADD-ON REQUEST',
    '',
    `Customer: ${order.customerName}`,
    `Phone: ${order.primaryPhone}`,
  ]
  if (order.bookingCode) {
    lines.push('', `Booking ID: ${order.bookingCode}`)
    if (order.propertyName) lines.push(`Property: ${order.propertyName}`)
    if (order.checkIn) {
      lines.push(`Check-in: ${formatDateKey(order.checkIn.toISOString().slice(0, 10))}`)
    }
    if (order.checkOut) {
      lines.push(`Check-out: ${formatDateKey(order.checkOut.toISOString().slice(0, 10))}`)
    }
    if (order.guestName && order.guestName !== order.customerName) {
      lines.push(`Guest: ${order.guestName}`)
    }
  }

  lines.push('', 'Selected add-ons:')
  if (order.items.length === 0) {
    lines.push('- No priced add-ons selected')
  }
  for (const item of order.items) {
    const duration = item.durationMinutes
      ? ` (${formatDurationMinutes(item.durationMinutes)})`
      : ''
    const quantity = item.quantity > 1 ? ` × ${item.quantity}` : ''
    lines.push(
      `- ${item.name}${duration}${quantity} — ${formatINR(item.lineTotalPaise)}`
    )
  }

  lines.push('', `Add-ons total: ${formatINR(order.itemsTotalPaise)}`)
  lines.push(`Payment reference: ${order.reference}`)
  if (order.totalPaise > 0) {
    lines.push(`Payment status: ${PAYMENT_STATUS_LABEL[order.paymentStatus]}`)
    if (order.utr) lines.push(`UTR: ${order.utr}`)
  } else {
    lines.push('Payment status: No payment due for the selected priced add-ons')
  }

  if (order.customRequirements) {
    lines.push('', 'Other requirements:', order.customRequirements)
    lines.push(
      '',
      'Quotation notice: the other requirements need a custom quotation. No payment has been made for them yet; AURA HOMES will confirm availability and share a separate quote.'
    )
  }

  if (order.quoteAmountPaise > 0) {
    lines.push('', `Quotation amount: ${formatINR(order.quoteAmountPaise)}`)
    lines.push(`Quotation status: ${order.quoteStatus.replaceAll('_', ' ').toLowerCase()}`)
    if (order.quoteUtr) {
      lines.push(`Quotation UTR: ${order.quoteUtr}`)
      if (order.quotePaymentStatus) {
        lines.push(`Quotation payment: ${PAYMENT_STATUS_LABEL[order.quotePaymentStatus]}`)
      }
    }
  }

  lines.push(
    '',
    'This is a REQUEST, not an approval. Add-ons and early check-in / late checkout are subject to availability and manual admin confirmation.'
  )
  if (order.bookingCode) {
    lines.push(
      'Your booking dates, booking status and booking payment remain unchanged until AURA HOMES confirms.'
    )
  }
  return lines.join('\n')
}

export { buildWhatsAppUrl }
