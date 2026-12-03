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
  AddOnCreateInput,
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
 * Dynamic Add-ons catalogue, post-booking verification, order submission and
 * admin fulfilment.
 *
 * Security/consistency rules enforced here:
 *   - A booking must exist, be CONFIRMED and have a payment that was not
 *     rejected, and the supplied primary phone must match the booking.
 *   - Every catalogue/extra-time price is read from PostgreSQL at submission
 *     time. Client prices are never accepted.
 *   - Names/descriptions/prices are snapshotted onto order items so later admin
 *     edits never rewrite history.
 *   - One order per booking (unique bookingId) plus a unique `PAY-…` reference
 *     prevents duplicate or replayed submissions.
 *   - Add-on payments live on AddOnOrder and never touch Booking.paymentStatus.
 *   - Custom requirements are excluded from the payable total and instead enter
 *     the quotation workflow.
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

export interface AddOnDto {
  id: string
  name: string
  description: string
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

export interface AddOnBookingSummaryDto {
  code: string
  propertyName: string
  checkIn: string
  checkOut: string
  nights: number
  guestCount: number
  primaryPhoneMasked: string
  eligible: boolean
  eligibilityMessage: string | null
  /** True when an early/late request already exists for this booking. */
  hasCheckInRequest: boolean
  hasExistingOrder: boolean
  existingOrder: {
    reference: string
    paymentStatus: AddOnPaymentStatusValue
    serviceStatus: AddOnServiceStatusValue
    quoteStatus: AddOnQuoteStatusValue
    quoteAmountPaise: number
    quoteMessage: string | null
    quotePaymentStatus: AddOnPaymentStatusValue | null
    itemsTotalPaise: number
    totalPaise: number
    requiresQuotation: boolean
    createdAt: string
  } | null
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
  bookingCode: string
  propertyName: string
  checkIn: string
  checkOut: string
  guestName: string | null
  items: AddOnOrderItemDto[]
  itemsTotalPaise: number
  quoteAmountPaise: number
  totalPaise: number
  customRequirements: string | null
  requiresQuotation: boolean
  paymentStatus: AddOnPaymentStatusValue
  /** Admin-only: full UTR. Omitted from public serializations. */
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
  bookingId: string
  bookingCode: string
  primaryPhone: string
  propertyName: string
  checkIn: Date
  checkOut: Date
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

interface BookingRow {
  id: string
  code: string
  checkIn: Date
  checkOut: Date
  status: string
  paymentStatus: string | null
  primaryPhone: string
  guestCount: number
  property: { name: string } | null
  guestRecords?: Array<{ fullName: string; isPrimary: boolean }>
}

const orderInclude = {
  items: { orderBy: { createdAt: 'asc' as const } },
} as const

const addOnInclude = {
  _count: { select: { orderItems: true } },
} as const

// ── serialization ───────────────────────────────────────────────────────────

function serializeAddOn(row: AddOnRow): AddOnDto {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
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
    checkIn: toDateKey(row.checkIn),
    checkOut: toDateKey(row.checkOut),
    guestName: row.guestName,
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
    base.utr = row.utr
    base.quoteUtr = row.quoteUtr
  }
  return base
}

// ── catalogue ───────────────────────────────────────────────────────────────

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

export async function createAddOn(
  client: PrismaClient,
  input: AddOnCreateInput
): Promise<AdminAddOnDto> {
  const last = await client.addOn.findFirst({
    where: { deletedAt: null },
    orderBy: { sortOrder: 'desc' },
    select: { sortOrder: true },
  })
  const created = await client.addOn.create({
    data: {
      name: input.name,
      description: input.description,
      category: input.category,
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
  const updated = await client.addOn.update({
    where: { id },
    data: input,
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

// ── booking verification + order submission ────────────────────────────────

function normalizePhone(value: string): string {
  return value.replace(/\D/g, '').slice(-10)
}

function primaryGuestName(booking: BookingRow): string | null {
  const primary = booking.guestRecords?.find((guest) => guest.isPrimary)
  return primary?.fullName ?? booking.guestRecords?.[0]?.fullName ?? null
}

function maskPhone(value: string): string {
  const digits = normalizePhone(value)
  return digits.length === 10 ? `••••••${digits.slice(-4)}` : '••••••'
}

function nightsBetween(checkIn: Date, checkOut: Date): number {
  return Math.round((checkOut.getTime() - checkIn.getTime()) / 86_400_000)
}

function eligibility(booking: BookingRow): { eligible: boolean; message: string | null } {
  if (booking.status === 'CANCELLED') {
    return { eligible: false, message: 'This booking has been cancelled.' }
  }
  if (booking.status !== 'CONFIRMED') {
    return {
      eligible: false,
      message: 'Add-ons are only available once the booking is confirmed.',
    }
  }
  if (booking.paymentStatus === 'REJECTED') {
    return {
      eligible: false,
      message: 'Add-ons are unavailable because the booking payment was declined.',
    }
  }
  return { eligible: true, message: null }
}

async function findBookingForAddOns(
  client: PrismaClient,
  rawCode: string
): Promise<BookingRow> {
  const code = rawCode.trim().toUpperCase()
  const booking = (await client.booking.findUnique({
    where: { code },
    include: {
      property: { select: { name: true } },
      guestRecords: { select: { fullName: true, isPrimary: true } },
    },
  })) as unknown as BookingRow | null
  if (!booking) {
    throw new AddOnError(404, 'NOT_FOUND', 'No booking found with that Booking ID.')
  }
  return booking
}

function assertBookingOwnership(booking: BookingRow, primaryPhone: string): void {
  const bookingPhone = normalizePhone(booking.primaryPhone)
  if (normalizePhone(primaryPhone) !== bookingPhone || bookingPhone.length !== 10) {
    throw new AddOnError(403, 'UNAUTHORIZED', 'The contact phone does not match this booking.')
  }
}

export async function verifyAddOnBooking(
  client: PrismaClient,
  code: string,
  primaryPhone: string
): Promise<AddOnBookingSummaryDto> {
  const booking = await findBookingForAddOns(client, code)
  assertBookingOwnership(booking, primaryPhone)

  const [checkInRequest, existingOrder] = await Promise.all([
    client.checkInCheckoutRequest.findUnique({ where: { bookingId: booking.id } }),
    client.addOnOrder.findUnique({
      where: { bookingId: booking.id },
      select: {
        reference: true,
        paymentStatus: true,
        serviceStatus: true,
        quoteStatus: true,
        quoteAmountPaise: true,
        quoteMessage: true,
        quotePaymentStatus: true,
        itemsTotalPaise: true,
        totalPaise: true,
        requiresQuotation: true,
        createdAt: true,
      },
    }),
  ])

  const state = eligibility(booking)
  return {
    code: booking.code,
    propertyName: booking.property?.name ?? 'AURA HOMES',
    checkIn: toDateKey(booking.checkIn),
    checkOut: toDateKey(booking.checkOut),
    nights: nightsBetween(booking.checkIn, booking.checkOut),
    guestCount: booking.guestCount,
    primaryPhoneMasked: maskPhone(booking.primaryPhone),
    eligible: state.eligible,
    eligibilityMessage: state.message,
    hasCheckInRequest: checkInRequest !== null,
    hasExistingOrder: existingOrder !== null,
    existingOrder: existingOrder
      ? {
          reference: existingOrder.reference,
          paymentStatus: existingOrder.paymentStatus as AddOnPaymentStatusValue,
          serviceStatus: existingOrder.serviceStatus as AddOnServiceStatusValue,
          quoteStatus: existingOrder.quoteStatus as AddOnQuoteStatusValue,
          quoteAmountPaise: existingOrder.quoteAmountPaise,
          quoteMessage: existingOrder.quoteMessage,
          quotePaymentStatus:
            existingOrder.quotePaymentStatus as AddOnPaymentStatusValue | null,
          itemsTotalPaise: existingOrder.itemsTotalPaise,
          totalPaise: existingOrder.totalPaise,
          requiresQuotation: existingOrder.requiresQuotation,
          createdAt: existingOrder.createdAt.toISOString(),
        }
      : null,
  }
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
  input: {
    bookingCode: string
    primaryPhone: string
    items: Array<{ addOnId: string; quantity: number }>
    earlyCheckInOptionId: string | null
    lateCheckoutOptionId: string | null
    customRequirements: string | null
    utr: string | null
  }
): Promise<AddOnSubmissionResult> {
  const booking = await findBookingForAddOns(client, input.bookingCode)
  assertBookingOwnership(booking, input.primaryPhone)

  const state = eligibility(booking)
  if (!state.eligible) {
    throw new AddOnError(
      409,
      'BOOKING_NOT_ELIGIBLE',
      state.message ?? 'Add-ons are not available for this booking.'
    )
  }

  const existingOrder = await client.addOnOrder.findUnique({ where: { bookingId: booking.id } })
  if (existingOrder) {
    throw new AddOnError(
      409,
      'ORDER_ALREADY_SUBMITTED',
      'An add-on request has already been submitted for this booking.'
    )
  }

  const existingCheckInRequest = await client.checkInCheckoutRequest.findUnique({
    where: { bookingId: booking.id },
  })

  const settings = await getCheckInCheckoutSettingsRecord(client)
  let earlyOption: Awaited<ReturnType<typeof resolveOption>> | null = null
  let lateOption: Awaited<ReturnType<typeof resolveOption>> | null = null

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

  if ((earlyOption || lateOption) && existingCheckInRequest) {
    throw new AddOnError(
      409,
      'CHECKIN_REQUEST_EXISTS',
      'An early check-in / late checkout request already exists for this booking.'
    )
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
          `“${row.name}” allows at most ${limit} per booking.`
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
  const guestName = primaryGuestName(booking)

  let created: OrderRow
  try {
    created = (await client.$transaction(async (tx) => {
      const db = tx as unknown as PrismaClient

      if ((earlyOption || lateOption) && !existingCheckInRequest) {
        await db.checkInCheckoutRequest.create({
          data: {
            bookingId: booking.id,
            earlyCheckInOptionId: earlyOption?.id ?? null,
            earlyCheckInLabel: earlyOption?.label ?? null,
            earlyCheckInDurationMinutes: earlyOption?.durationMinutes ?? null,
            earlyCheckInPricePaise: earlyOption?.pricePaise ?? null,
            lateCheckoutOptionId: lateOption?.id ?? null,
            lateCheckoutLabel: lateOption?.label ?? null,
            lateCheckoutDurationMinutes: lateOption?.durationMinutes ?? null,
            lateCheckoutPricePaise: lateOption?.pricePaise ?? null,
            totalPricePaise:
              (earlyOption?.pricePaise ?? 0) + (lateOption?.pricePaise ?? 0),
            note: input.customRequirements?.slice(0, 500) ?? null,
          },
        })
      }

      return (await db.addOnOrder.create({
        data: {
          reference,
          bookingId: booking.id,
          bookingCode: booking.code,
          primaryPhone: normalizePhone(booking.primaryPhone),
          propertyName: booking.property?.name ?? 'AURA HOMES',
          checkIn: booking.checkIn,
          checkOut: booking.checkOut,
          guestName,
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
    })) as OrderRow
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new AddOnError(
        409,
        'ORDER_ALREADY_SUBMITTED',
        'An add-on request has already been submitted for this booking.'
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

function assertOrderOwnership(order: OrderRow, primaryPhone: string): void {
  if (normalizePhone(primaryPhone) !== normalizePhone(order.primaryPhone)) {
    throw new AddOnError(403, 'UNAUTHORIZED', 'The contact phone does not match this add-on request.')
  }
}

export async function getPublicAddOnOrder(
  client: PrismaClient,
  reference: string,
  primaryPhone: string
): Promise<AddOnOrderLookupResult> {
  const order = await findOrderByReference(client, reference)
  assertOrderOwnership(order, primaryPhone)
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
  primaryPhone: string
): Promise<AddOnOrderDto> {
  const order = await findOrderByReference(client, reference)
  assertOrderOwnership(order, primaryPhone)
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
  primaryPhone: string,
  utr: string
): Promise<AddOnOrderDto> {
  const order = await findOrderByReference(client, reference)
  assertOrderOwnership(order, primaryPhone)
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
    `Booking ID: ${order.bookingCode}`,
    `Property: ${order.propertyName}`,
    `Check-in: ${formatDateKey(order.checkIn.toISOString().slice(0, 10))}`,
    `Check-out: ${formatDateKey(order.checkOut.toISOString().slice(0, 10))}`,
  ]
  if (order.guestName) lines.push(`Guest: ${order.guestName}`)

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
    'This is a REQUEST, not an approval. Add-ons and extra time are subject to availability and admin confirmation.',
    'Your booking dates, booking status and booking payment remain unchanged until AURA HOMES confirms.'
  )
  return lines.join('\n')
}

export { buildWhatsAppUrl }
