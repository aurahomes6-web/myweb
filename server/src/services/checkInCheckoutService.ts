import type { PrismaClient } from '../generated/prisma/client.js'
import { formatDateKey } from '../lib/dateUtils.js'
import type {
  CheckInCheckoutOptionCreateInput,
  CheckInCheckoutOptionReorderInput,
  CheckInCheckoutOptionType,
  CheckInCheckoutOptionUpdateInput,
  CheckInCheckoutRequestInput,
  CheckInCheckoutSettingsUpdateInput,
} from '../lib/checkInCheckoutValidation.js'
import { formatINR } from './pricingService.js'
import { getWhatsAppStatus } from './notificationService.js'

/**
 * Post-booking early check-in / late checkout configuration and requests.
 *
 * Ordinary bookings, payments, coupons and Airbnb reservations are never
 * modified here. A customer request is stored as a REQUEST (never an approval)
 * and all money/duration values come from the database at submission time.
 */

const SINGLE_ROW_ID = 'single'

export const DEFAULT_CHECK_IN_CHECKOUT_SETTINGS = Object.freeze({
  standardCheckInTime: '14:00',
  standardCheckOutTime: '11:00',
  earlyCheckInEnabled: true,
  lateCheckoutEnabled: true,
})

export class CheckInCheckoutError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string
  ) {
    super(message)
    this.name = 'CheckInCheckoutError'
  }
}

export interface CheckInCheckoutOptionDto {
  id: string
  type: CheckInCheckoutOptionType
  durationMinutes: number
  /** Decimal hours for display (90 → 1.5). */
  durationHours: number
  label: string
  pricePaise: number
}

export interface AdminCheckInCheckoutOptionDto extends CheckInCheckoutOptionDto {
  isActive: boolean
  sortOrder: number
  createdAt: string
  updatedAt: string
}

export interface CheckInCheckoutSettingsDto {
  standardCheckInTime: string
  standardCheckOutTime: string
  earlyCheckInEnabled: boolean
  lateCheckoutEnabled: boolean
}

export interface PublicCheckInCheckoutSettingsDto extends CheckInCheckoutSettingsDto {
  earlyCheckInOptions: CheckInCheckoutOptionDto[]
  lateCheckoutOptions: CheckInCheckoutOptionDto[]
}

export interface AdminCheckInCheckoutSettingsDto extends CheckInCheckoutSettingsDto {
  earlyCheckInOptions: AdminCheckInCheckoutOptionDto[]
  lateCheckoutOptions: AdminCheckInCheckoutOptionDto[]
}

export interface CheckInCheckoutRequestDto {
  id: string
  bookingCode: string
  createdAt: string
  earlyCheckIn: {
    optionId: string
    label: string
    durationMinutes: number
    pricePaise: number
  } | null
  lateCheckout: {
    optionId: string
    label: string
    durationMinutes: number
    pricePaise: number
  } | null
  totalPricePaise: number
  note: string | null
}

interface SettingsRow {
  id: string
  standardCheckInTime: string
  standardCheckOutTime: string
  earlyCheckInEnabled: boolean
  lateCheckoutEnabled: boolean
  createdAt: Date
  updatedAt: Date
}

interface OptionRow {
  id: string
  type: CheckInCheckoutOptionType
  durationMinutes: number
  label: string
  pricePaise: number
  isActive: boolean
  sortOrder: number
  createdAt: Date
  updatedAt: Date
}

interface BookingRow {
  id: string
  code: string
  checkIn: Date
  checkOut: Date
  status: string
  paymentStatus: string | null
  primaryPhone: string
  property: { name: string } | null
  guestRecords?: Array<{ fullName: string; isPrimary: boolean }>
}

interface RequestRow {
  id: string
  bookingId: string
  earlyCheckInOptionId: string | null
  earlyCheckInLabel: string | null
  earlyCheckInDurationMinutes: number | null
  earlyCheckInPricePaise: number | null
  lateCheckoutOptionId: string | null
  lateCheckoutLabel: string | null
  lateCheckoutDurationMinutes: number | null
  lateCheckoutPricePaise: number | null
  totalPricePaise: number
  note: string | null
  createdAt: Date
}

function asSettings(value: unknown): SettingsRow {
  return value as SettingsRow
}

function asOption(value: unknown): OptionRow {
  return value as OptionRow
}

function asRequest(value: unknown): RequestRow {
  return value as RequestRow
}

function serializeOption(row: OptionRow): CheckInCheckoutOptionDto {
  return {
    id: row.id,
    type: row.type,
    durationMinutes: row.durationMinutes,
    durationHours: Math.round((row.durationMinutes / 60) * 100) / 100,
    label: row.label,
    pricePaise: row.pricePaise,
  }
}

function serializeAdminOption(row: OptionRow): AdminCheckInCheckoutOptionDto {
  return {
    ...serializeOption(row),
    isActive: row.isActive,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

function serializeSettings(row: SettingsRow): CheckInCheckoutSettingsDto {
  return {
    standardCheckInTime: row.standardCheckInTime,
    standardCheckOutTime: row.standardCheckOutTime,
    earlyCheckInEnabled: row.earlyCheckInEnabled,
    lateCheckoutEnabled: row.lateCheckoutEnabled,
  }
}

function sortOptions(rows: OptionRow[]): OptionRow[] {
  return [...rows].sort((left, right) => {
    if (left.sortOrder !== right.sortOrder) return left.sortOrder - right.sortOrder
    return left.createdAt.getTime() - right.createdAt.getTime() || left.id.localeCompare(right.id)
  })
}

export function formatDurationMinutes(minutes: number): string {
  const hours = minutes / 60
  const text = Number.isInteger(hours) ? String(hours) : String(Math.round(hours * 100) / 100)
  return `${text} hour${hours === 1 ? '' : 's'}`
}

/** Format an `HH:mm` Asia/Kolkata wall-clock value for humans. */
export function formatIndiaTime(time: string): string {
  const [hours, minutes] = time.split(':').map(Number)
  const date = new Date(
    `2000-01-01T${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:00+05:30`
  )
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date)
}

export async function getCheckInCheckoutSettingsRecord(
  client: PrismaClient
): Promise<SettingsRow> {
  const row = await client.checkInCheckoutSettings.findUnique({ where: { id: SINGLE_ROW_ID } })
  if (row) return asSettings(row)
  return asSettings(
    await client.checkInCheckoutSettings.upsert({
      where: { id: SINGLE_ROW_ID },
      create: { id: SINGLE_ROW_ID, ...DEFAULT_CHECK_IN_CHECKOUT_SETTINGS },
      update: {},
    })
  )
}

async function listOptionRows(client: PrismaClient, type?: CheckInCheckoutOptionType) {
  const rows = await client.checkInCheckoutOption.findMany({
    ...(type ? { where: { type } } : {}),
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
  })
  return sortOptions(rows.map(asOption))
}

export async function getPublicCheckInCheckoutSettings(
  client: PrismaClient
): Promise<PublicCheckInCheckoutSettingsDto> {
  const settings = serializeSettings(await getCheckInCheckoutSettingsRecord(client))
  const options = await listOptionRows(client)
  return {
    ...settings,
    earlyCheckInOptions: options
      .filter((option) => option.type === 'EARLY_CHECK_IN' && option.isActive)
      .map(serializeOption),
    lateCheckoutOptions: options
      .filter((option) => option.type === 'LATE_CHECKOUT' && option.isActive)
      .map(serializeOption),
  }
}

export async function getAdminCheckInCheckoutSettings(
  client: PrismaClient
): Promise<AdminCheckInCheckoutSettingsDto> {
  const settings = serializeSettings(await getCheckInCheckoutSettingsRecord(client))
  const options = await listOptionRows(client)
  return {
    ...settings,
    earlyCheckInOptions: options
      .filter((option) => option.type === 'EARLY_CHECK_IN')
      .map(serializeAdminOption),
    lateCheckoutOptions: options
      .filter((option) => option.type === 'LATE_CHECKOUT')
      .map(serializeAdminOption),
  }
}

export async function updateCheckInCheckoutSettings(
  client: PrismaClient,
  input: CheckInCheckoutSettingsUpdateInput
): Promise<AdminCheckInCheckoutSettingsDto> {
  await client.checkInCheckoutSettings.upsert({
    where: { id: SINGLE_ROW_ID },
    create: { id: SINGLE_ROW_ID, ...DEFAULT_CHECK_IN_CHECKOUT_SETTINGS, ...input },
    update: input,
  })
  return getAdminCheckInCheckoutSettings(client)
}

export async function createCheckInCheckoutOption(
  client: PrismaClient,
  input: CheckInCheckoutOptionCreateInput
): Promise<AdminCheckInCheckoutOptionDto> {
  const last = await client.checkInCheckoutOption.findFirst({
    where: { type: input.type },
    orderBy: { sortOrder: 'desc' },
    select: { sortOrder: true },
  })
  const sortOrder = (last?.sortOrder ?? -1) + 1
  const created = await client.checkInCheckoutOption.create({
    data: {
      type: input.type,
      durationMinutes: input.durationMinutes,
      label: input.label,
      pricePaise: input.pricePaise,
      isActive: input.isActive,
      sortOrder,
    },
  })
  return serializeAdminOption(asOption(created))
}

async function findOption(client: PrismaClient, id: string): Promise<OptionRow> {
  const row = await client.checkInCheckoutOption.findUnique({ where: { id } })
  if (!row) {
    throw new CheckInCheckoutError(404, 'OPTION_NOT_FOUND', 'That option could not be found.')
  }
  return asOption(row)
}

export async function updateCheckInCheckoutOption(
  client: PrismaClient,
  id: string,
  input: CheckInCheckoutOptionUpdateInput
): Promise<AdminCheckInCheckoutOptionDto> {
  await findOption(client, id)
  const updated = await client.checkInCheckoutOption.update({
    where: { id },
    data: input,
  })
  return serializeAdminOption(asOption(updated))
}

export async function deleteCheckInCheckoutOption(
  client: PrismaClient,
  id: string
): Promise<{ deleted: true }> {
  await findOption(client, id)
  await client.checkInCheckoutOption.delete({ where: { id } })
  return { deleted: true }
}

export async function reorderCheckInCheckoutOptions(
  client: PrismaClient,
  input: CheckInCheckoutOptionReorderInput
): Promise<AdminCheckInCheckoutOptionDto[]> {
  const rows = await listOptionRows(client, input.type)
  const existingIds = new Set(rows.map((row) => row.id))
  if (input.ids.length !== rows.length || input.ids.some((id) => !existingIds.has(id))) {
    throw new CheckInCheckoutError(
      400,
      'REORDER_MISMATCH',
      'Reorder every option of this type exactly once.'
    )
  }

  for (let index = 0; index < input.ids.length; index += 1) {
    await client.checkInCheckoutOption.update({
      where: { id: input.ids[index] },
      data: { sortOrder: index },
    })
  }
  return (await listOptionRows(client, input.type)).map(serializeAdminOption)
}

function normalizePhone(value: string): string {
  return value.replace(/\D/g, '').slice(-10)
}

function findPrimaryGuestName(booking: BookingRow): string | null {
  const primary = booking.guestRecords?.find((guest) => guest.isPrimary)
  return primary?.fullName ?? booking.guestRecords?.[0]?.fullName ?? null
}

export function buildCheckInCheckoutWhatsAppMessage(
  booking: BookingRow,
  settings: CheckInCheckoutSettingsDto,
  request: RequestRow
): string {
  const lines: string[] = [
    'AURA HOMES — CHECK-IN / CHECK-OUT REQUEST',
    '',
    `Booking ID: ${booking.code}`,
    `Property: ${booking.property?.name ?? 'AURA HOMES'}`,
    `Check-in: ${formatDateKey(booking.checkIn.toISOString().slice(0, 10))} (standard ${formatIndiaTime(settings.standardCheckInTime)})`,
    `Check-out: ${formatDateKey(booking.checkOut.toISOString().slice(0, 10))} (standard ${formatIndiaTime(settings.standardCheckOutTime)})`,
  ]

  const guestName = findPrimaryGuestName(booking)
  if (guestName) lines.push(`Guest: ${guestName}`)

  lines.push('', 'Requested extra time:')
  if (request.earlyCheckInOptionId && request.earlyCheckInLabel) {
    lines.push(
      `- Early check-in: ${request.earlyCheckInLabel} (${formatDurationMinutes(request.earlyCheckInDurationMinutes ?? 0)}) — ${formatINR(request.earlyCheckInPricePaise ?? 0)}`
    )
  }
  if (request.lateCheckoutOptionId && request.lateCheckoutLabel) {
    lines.push(
      `- Late checkout: ${request.lateCheckoutLabel} (${formatDurationMinutes(request.lateCheckoutDurationMinutes ?? 0)}) — ${formatINR(request.lateCheckoutPricePaise ?? 0)}`
    )
  }
  lines.push(`Estimated extra charge: ${formatINR(request.totalPricePaise)}`)

  if (request.note) lines.push('', `Customer note: ${request.note}`)

  lines.push(
    '',
    'This is a REQUEST, not an approval. The extra time is subject to availability and admin confirmation.',
    'Your booking dates, standard timings, status and payment amount remain unchanged until AURA HOMES confirms.'
  )
  return lines.join('\n')
}

export function buildWhatsAppUrl(recipient: string, message: string): string | null {
  const digits = recipient.replace(/\D/g, '')
  if (!digits) return null
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`
}

function serializeRequest(row: RequestRow, code: string): CheckInCheckoutRequestDto {
  return {
    id: row.id,
    bookingCode: code,
    createdAt: row.createdAt.toISOString(),
    earlyCheckIn:
      row.earlyCheckInOptionId && row.earlyCheckInLabel && row.earlyCheckInDurationMinutes !== null
        ? {
            optionId: row.earlyCheckInOptionId,
            label: row.earlyCheckInLabel,
            durationMinutes: row.earlyCheckInDurationMinutes,
            pricePaise: row.earlyCheckInPricePaise ?? 0,
          }
        : null,
    lateCheckout:
      row.lateCheckoutOptionId && row.lateCheckoutLabel && row.lateCheckoutDurationMinutes !== null
        ? {
            optionId: row.lateCheckoutOptionId,
            label: row.lateCheckoutLabel,
            durationMinutes: row.lateCheckoutDurationMinutes,
            pricePaise: row.lateCheckoutPricePaise ?? 0,
          }
        : null,
    totalPricePaise: row.totalPricePaise,
    note: row.note,
  }
}

export async function resolveOption(
  client: PrismaClient,
  id: string,
  type: CheckInCheckoutOptionType,
  enabled: boolean,
  label: string
): Promise<OptionRow> {
  if (!enabled) {
    throw new CheckInCheckoutError(
      400,
      'REQUESTS_DISABLED',
      `${label} requests are not available for this booking.`
    )
  }
  const row = await client.checkInCheckoutOption.findUnique({ where: { id } })
  if (!row || row.type !== type || !row.isActive) {
    throw new CheckInCheckoutError(
      400,
      'OPTION_UNAVAILABLE',
      `That ${label.toLowerCase()} option is no longer available.`
    )
  }
  return asOption(row)
}

export interface SubmitRequestResult {
  request: CheckInCheckoutRequestDto
  whatsAppMessage: string
  whatsAppUrl: string | null
  recipient: string | null
}

export async function submitCheckInCheckoutRequest(
  client: PrismaClient,
  code: string,
  input: CheckInCheckoutRequestInput
): Promise<SubmitRequestResult> {
  const normalized = code.trim().toUpperCase()
  const booking = (await client.booking.findUnique({
    where: { code: normalized },
    include: {
      property: { select: { name: true } },
      guestRecords: { select: { fullName: true, isPrimary: true } },
    },
  })) as unknown as BookingRow | null

  if (!booking) {
    throw new CheckInCheckoutError(
      404,
      'NOT_FOUND',
      'No booking found with that Booking ID.'
    )
  }

  if (booking.status !== 'CONFIRMED' || booking.paymentStatus === 'REJECTED') {
    throw new CheckInCheckoutError(
      409,
      'BOOKING_NOT_ELIGIBLE',
      'Early check-in and late checkout requests are only available for confirmed bookings.'
    )
  }

  if (
    normalizePhone(input.primaryPhone) !== normalizePhone(booking.primaryPhone) ||
    normalizePhone(booking.primaryPhone).length !== 10
  ) {
    throw new CheckInCheckoutError(
      403,
      'UNAUTHORIZED',
      'The contact phone does not match this booking.'
    )
  }

  const existing = await client.checkInCheckoutRequest.findUnique({
    where: { bookingId: booking.id },
  })
  if (existing) {
    throw new CheckInCheckoutError(
      409,
      'REQUEST_ALREADY_SUBMITTED',
      'A request has already been submitted for this booking.'
    )
  }

  const settingsRow = await getCheckInCheckoutSettingsRecord(client)
  const settings = serializeSettings(settingsRow)

  const earlyOption = input.earlyCheckInOptionId
    ? await resolveOption(
        client,
        input.earlyCheckInOptionId,
        'EARLY_CHECK_IN',
        settings.earlyCheckInEnabled,
        'Early check-in'
      )
    : null
  const lateOption = input.lateCheckoutOptionId
    ? await resolveOption(
        client,
        input.lateCheckoutOptionId,
        'LATE_CHECKOUT',
        settings.lateCheckoutEnabled,
        'Late checkout'
      )
    : null

  if (!earlyOption && !lateOption) {
    throw new CheckInCheckoutError(
      400,
      'OPTION_REQUIRED',
      'Choose early check-in, late checkout, or both.'
    )
  }

  const totalPricePaise =
    (earlyOption?.pricePaise ?? 0) + (lateOption?.pricePaise ?? 0)

  let created: RequestRow
  try {
    created = asRequest(
      await client.checkInCheckoutRequest.create({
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
          totalPricePaise,
          note: input.note,
        },
      })
    )
  } catch (error) {
    // The unique bookingId is the final guard against a double-click race.
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: unknown }).code === 'P2002'
    ) {
      throw new CheckInCheckoutError(
        409,
        'REQUEST_ALREADY_SUBMITTED',
        'A request has already been submitted for this booking.'
      )
    }
    throw error
  }

  const whatsAppMessage = buildCheckInCheckoutWhatsAppMessage(booking, settings, created)
  const status = getWhatsAppStatus()
  const recipient = status.recipient ?? null
  return {
    request: serializeRequest(created, booking.code),
    whatsAppMessage,
    whatsAppUrl: recipient ? buildWhatsAppUrl(recipient, whatsAppMessage) : null,
    recipient,
  }
}
