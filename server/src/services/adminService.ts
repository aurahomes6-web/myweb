import { Prisma, type PrismaClient } from '../generated/prisma/client.js'
import {
  AirbnbStatus,
  BookingStatus,
  PaymentStatus,
  type GuestGender,
} from '../generated/prisma/enums.js'
import { addDays, toUtcDate, toDateKey } from '../lib/dateUtils.js'
import { maskAadhaar } from '../lib/bookingValidation.js'
import type { CreateBookingInput, BookingGuestInput } from '../lib/bookingValidation.js'
import type { AirbnbDetailsInput, AirbnbGuestInput } from '../lib/airbnbValidation.js'
import type { PropertyUpdateInput } from '../lib/propertyValidation.js'
import type { BookingDateBlockInput } from '../lib/bookingDateBlockValidation.js'
import type { SpaceConfigInput } from '../lib/spaceValidation.js'
import { propertyDisplayOrderBy } from '../lib/propertyOrder.js'
import {
  collectConflicts,
  anyConflict,
  conflictMessage,
  lockPropertyForNormalBooking,
} from './overlapService.js'
import { consumeCouponInTransaction } from './couponService.js'
import { computeStayPricing } from './pricingService.js'

/**
 * Admin-only booking and Airbnb operations.
 *
 * Every function here assumes the caller is an authenticated admin — full
 * Aadhaar numbers are returned directly in detail serializers. List endpoints
 * mask Aadhaar so accidental copy-paste from browser memory is safe.
 *
 * A fake Prisma client with a working $transaction shim can be passed as the
 * `client` parameter in unit tests.
 */

// ── errors ─────────────────────────────────────────────────────────────────

export class NotFoundError extends Error {
  override readonly name = 'NotFoundError' as const
}
export class ConflictError extends Error {
  override readonly name = 'ConflictError' as const
}
export class BadRequestError extends Error {
  override readonly name = 'BadRequestError' as const
}

const MAX_DATE_BLOCK_TRANSACTION_ATTEMPTS = 3

function isSerializableTransactionFailure(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034'
}

// ── DTOs ───────────────────────────────────────────────────────────────────

interface AdminPropertyRef {
  id: string
  name: string
  slug: string
  shortLabel: string
}

export interface AdminGuestDto {
  id: string
  fullName: string
  aadhaarNumber: string
  aadhaarNumberMasked: string
  gender: GuestGender
  age: number
  phone: string | null
  isPrimary: boolean
}

export interface AdminBookingDto {
  id: string
  code: string
  propertyId: string
  property: AdminPropertyRef
  checkIn: string
  checkOut: string
  nights: number
  guestCount: number
  primaryPhone: string
  notes: string | null
  status: BookingStatus
  paymentStatus: PaymentStatus | null
  utr: string | null
  paymentSubmittedAt: string | null
  paymentAcceptedAt: string | null
  paymentRejectedAt: string | null
  rejectionMessage: string | null
  createdAt: string
  updatedAt: string
  guests: AdminGuestDto[]
}

export interface AdminAirbnbDto {
  id: string
  propertyId: string | null
  property: AdminPropertyRef | null
  reservationNumber: string
  guestName: string
  primaryPhone: string
  checkIn: string
  checkOut: string
  nights: number
  guestCount: number
  status: AirbnbStatus
  notes: string | null
  createdAt: string
  updatedAt: string
  guests: AdminGuestDto[]
}

export interface AdminPropertyImageDto {
  id: string
  kind: string
  sort: number
  url: string
  alt: string
}

export interface AdminSpaceAttributeDto {
  id: string
  label: string
  value: string
  icon: string | null
  sort: number
}

export interface AdminPropertyDto {
  id: string
  slug: string
  name: string
  shortLabel: string
  description: string
  shortDescription: string
  capacity: number
  minGuests: number
  bedrooms: number | null
  beds: number | null
  bathrooms: number | null
  sqft: number | null
  isActive: boolean
  amenities: string[]
  accent: string
  visual: string
  location: string | null
  /** Nightly rate (excluding any promo offer), stored as integer paise. */
  pricePerNightPaise: number
  discountedPricePerNightPaise: number | null
  images: AdminPropertyImageDto[]
  spaceAttributes: AdminSpaceAttributeDto[]
}

export interface AdminPropertySpaceDto {
  minGuests: number
  maxGuests: number
  attributes: AdminSpaceAttributeDto[]
}

export interface AdminBookingDateBlockDto {
  id: string
  propertyId: string
  startDate: string
  endDate: string
}

// ── row shapes (match each query's select/include) ─────────────────────────

interface GuestRow {
  id: string
  fullName: string
  aadhaarNumber: string
  gender: GuestGender
  age: number
  phone?: string | null
  isPrimary?: boolean
}

interface PropertyRefRow {
  id: string
  name: string
  slug: string
  shortLabel: string
}

function propertyRef(row: PropertyRefRow | null): AdminPropertyRef {
  if (!row) throw new ConflictError('Property data missing from join.')
  return { id: row.id, name: row.name, slug: row.slug, shortLabel: row.shortLabel }
}

function nightsBetweenDates(checkIn: Date, checkOut: Date): number {
  return Math.round((checkOut.getTime() - checkIn.getTime()) / (1000 * 60 * 60 * 24))
}

// ── guest serialisation ────────────────────────────────────────────────────

function serializeGuest(guest: GuestRow, fullAadhaar: boolean): AdminGuestDto {
  return {
    id: guest.id,
    fullName: guest.fullName,
    aadhaarNumber: fullAadhaar ? guest.aadhaarNumber : maskAadhaar(guest.aadhaarNumber),
    aadhaarNumberMasked: maskAadhaar(guest.aadhaarNumber),
    gender: guest.gender,
    age: guest.age,
    phone: guest.phone ?? null,
    isPrimary: guest.isPrimary ?? false,
  }
}

// ── blocked-date materialisation ───────────────────────────────────────────

function materializeBlockedDateRows(
  propertyId: string,
  checkIn: string,
  checkOut: string,
  airbnbReservationId: string
): Array<{ propertyId: string; date: Date; reason: string; airbnbReservationId: string }> {
  const rows = []
  for (let key = checkIn; key < checkOut; key = addDays(key, 1)) {
    rows.push({
      propertyId,
      date: toUtcDate(key),
      reason: 'Airbnb reservation',
      airbnbReservationId,
    })
  }
  return rows
}

// ── shared Prisma include objects ──────────────────────────────────────────

const propertyRefInclude = {
  property: { select: { id: true, name: true, slug: true, shortLabel: true } },
} as const

const bookingGuestInclude = {
  guestRecords: {
    select: {
      id: true, fullName: true, aadhaarNumber: true,
      gender: true, age: true, phone: true, isPrimary: true,
    },
  },
} as const

const airbnbGuestInclude = {
  guestRecords: {
    select: { id: true, fullName: true, aadhaarNumber: true, gender: true, age: true },
  },
} as const

const propertyFieldSelect = {
  id: true, slug: true, name: true, shortLabel: true, description: true,
  shortDescription: true, capacity: true, minGuests: true, bedrooms: true, beds: true,
  bathrooms: true, sqft: true, isActive: true, amenities: true, accent: true, visual: true,
  location: true, pricePerNightPaise: true, discountedPricePerNightPaise: true,
  images: {
    orderBy: { sort: 'asc' as const },
    select: { id: true, kind: true, sort: true, url: true, alt: true },
  },
  spaceAttributes: {
    orderBy: { sort: 'asc' as const },
    select: { id: true, label: true, value: true, icon: true, sort: true },
  },
} as const

const spaceAttributeFieldSelect = {
  orderBy: { sort: 'asc' as const },
  select: { id: true, label: true, value: true, icon: true, sort: true },
} as const

// ── BOOKINGS ───────────────────────────────────────────────────────────────

function serializeBookingDto(row: unknown, fullAadhaar: boolean): AdminBookingDto {
  const r = row as {
    id: string
    code: string
    propertyId: string
    checkIn: Date
    checkOut: Date
    guestCount: number
    primaryPhone: string
    notes: string | null
    status: BookingStatus
    paymentStatus: PaymentStatus | null
    utr: string | null
    paymentSubmittedAt: Date | null
    paymentAcceptedAt: Date | null
    paymentRejectedAt: Date | null
    rejectionMessage: string | null
    createdAt: Date
    updatedAt: Date
    property: PropertyRefRow | null
    guestRecords: GuestRow[]
  }
  return {
    id: r.id,
    code: r.code,
    propertyId: r.propertyId,
    property: propertyRef(r.property),
    checkIn: toDateKey(r.checkIn),
    checkOut: toDateKey(r.checkOut),
    nights: nightsBetweenDates(r.checkIn, r.checkOut),
    guestCount: r.guestCount,
    primaryPhone: r.primaryPhone,
    notes: r.notes,
    status: r.status,
    paymentStatus: r.paymentStatus,
    utr: r.utr ?? null,
    paymentSubmittedAt: r.paymentSubmittedAt?.toISOString() ?? null,
    paymentAcceptedAt: r.paymentAcceptedAt?.toISOString() ?? null,
    paymentRejectedAt: r.paymentRejectedAt?.toISOString() ?? null,
    rejectionMessage: r.rejectionMessage ?? null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    guests: r.guestRecords.map((g) => serializeGuest(g, fullAadhaar)),
  }
}

export async function listBookings(
  client: PrismaClient,
  status?: BookingStatus
): Promise<AdminBookingDto[]> {
  const bookings = await client.booking.findMany({
    where: status !== undefined && status !== null ? { status } : undefined,
    orderBy: { createdAt: 'desc' },
    include: { ...propertyRefInclude, ...bookingGuestInclude },
  })
  return bookings.map((b) => serializeBookingDto(b, false))
}

export async function getBooking(client: PrismaClient, id: string): Promise<AdminBookingDto> {
  const booking = await client.booking.findUnique({
    where: { id },
    include: { ...propertyRefInclude, ...bookingGuestInclude },
  })
  if (!booking) throw new NotFoundError('Booking not found.')
  return serializeBookingDto(booking, true)
}

export async function updateBooking(
  client: PrismaClient,
  id: string,
  input: CreateBookingInput
): Promise<AdminBookingDto> {
  const existing = await client.booking.findUnique({ where: { id }, select: { id: true } })
  if (!existing) throw new NotFoundError('Booking not found.')

  const property = await client.property.findFirst({
    where: { OR: [{ id: input.propertyId }, { slug: input.propertyId }] },
    select: {
      id: true,
      capacity: true,
      isActive: true,
      pricePerNightPaise: true,
      discountedPricePerNightPaise: true,
    },
  })
  if (!property) throw new NotFoundError('Property not found.')
  if (property.isActive === false) throw new BadRequestError('This home is inactive and cannot accept bookings.')
  if (input.guestCount > property.capacity) {
    throw new BadRequestError(`This property sleeps up to ${property.capacity} guests.`)
  }

  const conflicts = await collectConflicts(client, {
    propertyId: property.id,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
    excludeBookingId: id,
    includeBookingDateBlock: true,
  })
  if (anyConflict(conflicts)) throw new ConflictError(conflictMessage(conflicts))

  // Server-authoritative pricing, identical rules to the public booking path:
  // the rate comes from the database and coupon rules are enforced atomically.
  const nights = nightsBetweenDates(toUtcDate(input.checkIn), toUtcDate(input.checkOut))
  const stayPricing = computeStayPricing(
    property.pricePerNightPaise,
    property.discountedPricePerNightPaise,
    nights
  )

  const booking = await client.$transaction(async (tx) => {
    await tx.guest.deleteMany({ where: { bookingId: id } })
    await tx.couponUsage.deleteMany({ where: { bookingId: id } })

    let couponDiscountPaise = 0
    let couponId: string | null = null
    let couponCode: string | null = null
    if (input.couponCode) {
      const consumed = await consumeCouponInTransaction(tx, input.couponCode, stayPricing.effectivePricePaise)
      couponId = consumed.id
      couponCode = consumed.code
      couponDiscountPaise = consumed.discountPaise
    }
    const discountPaise = stayPricing.propertyDiscountPaise + couponDiscountPaise
    const finalPricePaise = stayPricing.effectivePricePaise - couponDiscountPaise

    const updated = await tx.booking.update({
      where: { id },
      data: {
        propertyId: property.id,
        checkIn: toUtcDate(input.checkIn),
        checkOut: toUtcDate(input.checkOut),
        guestCount: input.guestCount,
        primaryPhone: input.primaryPhone,
        notes: input.notes || null,
        originalPricePaise: stayPricing.originalPricePaise,
        discountPaise,
        finalPricePaise,
        couponId,
        couponCode,
        guestRecords: {
          create: input.guests.map((g: BookingGuestInput, idx: number) => ({
            fullName: g.fullName,
            aadhaarNumber: g.aadhaarNumber,
            gender: g.gender,
            age: g.age,
            phone: g.phone ?? null,
            isPrimary: idx === 0,
          })),
        },
      },
      include: { ...propertyRefInclude, ...bookingGuestInclude },
    })

    if (couponId) {
      await tx.couponUsage.create({ data: { couponId, bookingId: id } })
    }
    return updated
  })
  return serializeBookingDto(booking, true)
}

export async function cancelBooking(client: PrismaClient, id: string): Promise<AdminBookingDto> {
  const existing = await client.booking.findUnique({ where: { id }, select: { id: true } })
  if (!existing) throw new NotFoundError('Booking not found.')

  const booking = await client.booking.update({
    where: { id },
    data: { status: BookingStatus.CANCELLED },
    include: { ...propertyRefInclude, ...bookingGuestInclude },
  })
  return serializeBookingDto(booking , true)
}

// ── AIRBNB RESERVATIONS ────────────────────────────────────────────────────

function serializeAirbnbDto(row: unknown, fullAadhaar: boolean): AdminAirbnbDto {
  const r = row as {
    id: string
    propertyId: string | null
    reservationNumber: string
    guestName: string
    primaryPhone: string
    checkIn: Date
    checkOut: Date
    guestCount: number
    status: AirbnbStatus
    notes: string | null
    createdAt: Date
    updatedAt: Date
    property: PropertyRefRow | null
    guestRecords: GuestRow[]
  }
  return {
    id: r.id,
    propertyId: r.propertyId ?? null,
    property: r.property ? propertyRef(r.property) : null,
    reservationNumber: r.reservationNumber,
    guestName: r.guestName,
    primaryPhone: r.primaryPhone,
    checkIn: toDateKey(r.checkIn),
    checkOut: toDateKey(r.checkOut),
    nights: nightsBetweenDates(r.checkIn, r.checkOut),
    guestCount: r.guestCount,
    status: r.status,
    notes: r.notes,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    guests: r.guestRecords.map((g) => serializeGuest(g, fullAadhaar)),
  }
}

export async function listAirbnb(
  client: PrismaClient,
  includeCancelled = false
): Promise<AdminAirbnbDto[]> {
  const reservations = await client.airbnbReservation.findMany({
    where: includeCancelled ? undefined : { status: AirbnbStatus.ACTIVE },
    orderBy: { createdAt: 'desc' },
    include: { ...propertyRefInclude, ...airbnbGuestInclude },
  })
  return reservations.map(
    (r) => serializeAirbnbDto(r , false)
  )
}

export async function getAirbnb(client: PrismaClient, id: string): Promise<AdminAirbnbDto> {
  const reservation = await client.airbnbReservation.findUnique({
    where: { id },
    include: { ...propertyRefInclude, ...airbnbGuestInclude },
  })
  if (!reservation) throw new NotFoundError('Airbnb reservation not found.')
  return serializeAirbnbDto(reservation , true)
}

export async function createAirbnb(
  client: PrismaClient,
  input: AirbnbDetailsInput & { propertyId: string | null; notes?: string }
): Promise<AdminAirbnbDto> {
  // Unassigned submissions (propertyId null) come from the public WhatsApp
  // flow: they are recorded for the admin dashboard but block no nights yet.
  const property = input.propertyId
    ? await client.property.findFirst({
        where: { OR: [{ id: input.propertyId }, { slug: input.propertyId }] },
        select: { id: true, capacity: true },
      })
    : null
  if (input.propertyId && !property) throw new NotFoundError('Property not found.')
  if (property && input.guestCount > property.capacity) {
    throw new BadRequestError(`This property sleeps up to ${property.capacity} guests.`)
  }

  if (property) {
    const conflicts = await collectConflicts(client, {
      propertyId: property.id,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
    })
    if (anyConflict(conflicts)) throw new ConflictError(conflictMessage(conflicts))
  }

  const reservation = await client.$transaction(async (tx) => {
    const created = await tx.airbnbReservation.create({
      data: {
        propertyId: property?.id ?? null,
        reservationNumber: input.reservationNumber,
        guestName: input.guestName,
        primaryPhone: input.primaryPhone,
        checkIn: toUtcDate(input.checkIn),
        checkOut: toUtcDate(input.checkOut),
        guestCount: input.guestCount,
        notes: input.notes || null,
        guestRecords: {
          create: input.guests.map((g: AirbnbGuestInput) => ({
            fullName: g.fullName,
            aadhaarNumber: g.aadhaarNumber,
            gender: g.gender,
            age: g.age,
          })),
        },
      },
      include: { ...propertyRefInclude, ...airbnbGuestInclude },
    })

    if (property) {
      await tx.blockedDate.createMany({
        data: materializeBlockedDateRows(property.id, input.checkIn, input.checkOut, created.id),
      })
    }

    return created
  })

  return serializeAirbnbDto(reservation , true)
}

export async function updateAirbnb(
  client: PrismaClient,
  id: string,
  input: AirbnbDetailsInput & { propertyId: string | null; notes?: string }
): Promise<AdminAirbnbDto> {
  const existing = await client.airbnbReservation.findUnique({
    where: { id },
    select: { id: true },
  })
  if (!existing) throw new NotFoundError('Airbnb reservation not found.')

  // propertyId null un-assigns a submission: validations and blocked nights
  // only apply once a home is chosen. Assigning or moving a reservation to a
  // home replaces its blocked nights and re-checks availability there.
  const property = input.propertyId
    ? await client.property.findFirst({
        where: { OR: [{ id: input.propertyId }, { slug: input.propertyId }] },
        select: { id: true, capacity: true },
      })
    : null
  if (input.propertyId && !property) throw new NotFoundError('Property not found.')
  if (property && input.guestCount > property.capacity) {
    throw new BadRequestError(`This property sleeps up to ${property.capacity} guests.`)
  }

  if (property) {
    const conflicts = await collectConflicts(client, {
      propertyId: property.id,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      excludeAirbnbId: id,
    })
    if (anyConflict(conflicts)) throw new ConflictError(conflictMessage(conflicts))
  }

  const reservation = await client.$transaction(async (tx) => {
    await tx.blockedDate.deleteMany({ where: { airbnbReservationId: id } })

    const updated = await tx.airbnbReservation.update({
      where: { id },
      data: {
        propertyId: property?.id ?? null,
        reservationNumber: input.reservationNumber,
        guestName: input.guestName,
        primaryPhone: input.primaryPhone,
        checkIn: toUtcDate(input.checkIn),
        checkOut: toUtcDate(input.checkOut),
        guestCount: input.guestCount,
        notes: input.notes || null,
        guestRecords: {
          deleteMany: {},
          create: input.guests.map((g: AirbnbGuestInput) => ({
            fullName: g.fullName,
            aadhaarNumber: g.aadhaarNumber,
            gender: g.gender,
            age: g.age,
          })),
        },
      },
      include: { ...propertyRefInclude, ...airbnbGuestInclude },
    })

    if (property) {
      await tx.blockedDate.createMany({
        data: materializeBlockedDateRows(property.id, input.checkIn, input.checkOut, updated.id),
      })
    }

    return updated
  })

  return serializeAirbnbDto(reservation , true)
}

export async function cancelAirbnb(client: PrismaClient, id: string): Promise<AdminAirbnbDto> {
  const existing = await client.airbnbReservation.findUnique({
    where: { id },
    select: { id: true, status: true },
  })
  if (!existing) throw new NotFoundError('Airbnb reservation not found.')
  if (existing.status !== AirbnbStatus.ACTIVE) {
    throw new ConflictError('This reservation is already cancelled.')
  }

  const reservation = await client.$transaction(async (tx) => {
    await tx.blockedDate.deleteMany({ where: { airbnbReservationId: id } })
    return tx.airbnbReservation.update({
      where: { id },
      data: { status: AirbnbStatus.CANCELLED },
      include: { ...propertyRefInclude, ...airbnbGuestInclude },
    })
  })

  return serializeAirbnbDto(reservation , true)
}

export async function deleteAirbnb(client: PrismaClient, id: string): Promise<{ deleted: true }> {
  const existing = await client.airbnbReservation.findUnique({
    where: { id },
    select: { id: true },
  })
  if (!existing) throw new NotFoundError('Airbnb reservation not found.')
  // Cascading delete removes the reservation's blocked-date rows.
  await client.airbnbReservation.delete({ where: { id } })
  return { deleted: true }
}

// ── DATABASE CLEANUP ────────────────────────────────────────────────────────
//
// Destructive, admin-only maintenance operations (behind auth + CSRF + an
// explicit confirmation phrase at the route layer). They delete test/direct
// bookings, Airbnb reservations and blocked dates, but NEVER touch the
// Property rows or their configuration, and never drop tables/databases.

export interface CleanupResult {
  deletedBookings: number
  deletedGuests: number
  deletedReservations: number
  deletedAirbnbGuests: number
  deletedBlockedDates: number
}

function emptyCleanupResult(): CleanupResult {
  return {
    deletedBookings: 0,
    deletedGuests: 0,
    deletedReservations: 0,
    deletedAirbnbGuests: 0,
    deletedBlockedDates: 0,
  }
}

/** Delete all direct bookings and their guest records. Properties are kept. */
export async function clearBookings(client: PrismaClient): Promise<CleanupResult> {
  return client.$transaction(async (tx) => {
    const guests = await tx.guest.deleteMany({})
    const bookings = await tx.booking.deleteMany({})
    return { ...emptyCleanupResult(), deletedBookings: bookings.count, deletedGuests: guests.count }
  })
}

/** Delete all Airbnb reservations, their guest records and their blocked nights. */
export async function clearAirbnb(client: PrismaClient): Promise<CleanupResult> {
  return client.$transaction(async (tx) => {
    const guests = await tx.airbnbGuest.deleteMany({})
    const blocked = await tx.blockedDate.deleteMany({ where: { airbnbReservationId: { not: null } } })
    const reservations = await tx.airbnbReservation.deleteMany({})
    return {
      ...emptyCleanupResult(),
      deletedReservations: reservations.count,
      deletedAirbnbGuests: guests.count,
      deletedBlockedDates: blocked.count,
    }
  })
}

/** Delete only the blocked nights generated by Airbnb reservations. */
export async function clearAirbnbBlockedDates(client: PrismaClient): Promise<CleanupResult> {
  return client.$transaction(async (tx) => {
    const blocked = await tx.blockedDate.deleteMany({ where: { airbnbReservationId: { not: null } } })
    return { ...emptyCleanupResult(), deletedBlockedDates: blocked.count }
  })
}

/** Delete every booking-related row (bookings, guests, Airbnb, all blocked dates) while preserving the properties. */
export async function clearAllBookingData(client: PrismaClient): Promise<CleanupResult> {
  return client.$transaction(async (tx) => {
    const guests = await tx.guest.deleteMany({})
    const airbnbGuests = await tx.airbnbGuest.deleteMany({})
    const blocked = await tx.blockedDate.deleteMany({})
    const bookings = await tx.booking.deleteMany({})
    const reservations = await tx.airbnbReservation.deleteMany({})
    return {
      deletedBookings: bookings.count,
      deletedGuests: guests.count,
      deletedReservations: reservations.count,
      deletedAirbnbGuests: airbnbGuests.count,
      deletedBlockedDates: blocked.count,
    }
  })
}

// ── PROPERTIES ─────────────────────────────────────────────────────────────

export async function listProperties(client: PrismaClient): Promise<AdminPropertyDto[]> {
  const properties = await client.property.findMany({
    orderBy: propertyDisplayOrderBy,
    select: propertyFieldSelect,
  })
  return properties.map(serializePropertyRow)
}

function serializeSpaceAttribute(
  attr: { id: string; label: string; value: string; icon: string | null; sort: number }
): AdminSpaceAttributeDto {
  return {
    id: attr.id,
    label: attr.label,
    value: attr.value,
    icon: attr.icon ?? null,
    sort: attr.sort,
  }
}

function serializePropertyRow(p: Record<string, unknown>): AdminPropertyDto {
  return {
    id: p.id as string,
    slug: p.slug as string,
    name: p.name as string,
    shortLabel: p.shortLabel as string,
    description: p.description as string,
    shortDescription: p.shortDescription as string,
     capacity: p.capacity as number,
     minGuests: (p.minGuests as number | undefined) ?? 1,
     bedrooms: (p.bedrooms as number | null) ?? null,
     beds: (p.beds as number | null) ?? null,
     bathrooms: (p.bathrooms as number | null) ?? null,
     sqft: (p.sqft as number | null) ?? null,
     isActive: (p.isActive as boolean | undefined) ?? true,
     amenities: p.amenities as string[],
    accent: p.accent as string,
    visual: p.visual as string,
    location: (p.location as string | null) ?? null,
    pricePerNightPaise: p.pricePerNightPaise as number,
    discountedPricePerNightPaise: (p.discountedPricePerNightPaise as number | null) ?? null,
    images: ((p.images as Array<Record<string, unknown>> | null) ?? []).map((img) => ({
      id: img.id as string,
      kind: img.kind as string,
      sort: img.sort as number,
      url: img.url as string,
      alt: (img.alt as string | null) ?? '',
    })),
    spaceAttributes: ((p.spaceAttributes as Array<Record<string, unknown>> | null) ?? []).map(
      (attr) => serializeSpaceAttribute({
        id: attr.id as string,
        label: attr.label as string,
        value: attr.value as string,
        icon: (attr.icon as string | null) ?? null,
        sort: attr.sort as number,
      })
    ),
  }
}

export async function updateProperty(
  client: PrismaClient,
  id: string,
  input: PropertyUpdateInput
): Promise<AdminPropertyDto> {
  const property = await client.property.findUnique({ where: { id }, select: { id: true } })
  if (!property) throw new NotFoundError('Property not found.')

  const updated = await client.property.update({
    where: { id },
    data: {
      name: input.name,
      shortLabel: input.shortLabel,
      description: input.description,
       shortDescription: input.shortDescription,
       capacity: input.capacity,
       ...(input.bedrooms === undefined ? {} : { bedrooms: input.bedrooms }),
       ...(input.beds === undefined ? {} : { beds: input.beds }),
       ...(input.bathrooms === undefined ? {} : { bathrooms: input.bathrooms }),
       ...(input.sqft === undefined ? {} : { sqft: input.sqft }),
       isActive: input.isActive ?? true,
       amenities: input.amenities,
      accent: input.accent,
      visual: input.visual,
      location: input.location,
      pricePerNightPaise: input.pricePerNightPaise,
      discountedPricePerNightPaise: input.discountedPricePerNightPaise,
    },
    select: propertyFieldSelect,
  })
  return serializePropertyRow(updated)
}

export async function listBookingDateBlocks(
  client: PrismaClient,
  propertyId: string
): Promise<AdminBookingDateBlockDto[]> {
  const property = await client.property.findUnique({ where: { id: propertyId }, select: { id: true } })
  if (!property) throw new NotFoundError('Property not found.')
  const blocks = await client.bookingDateBlock.findMany({
    where: { propertyId },
    orderBy: [{ startDate: 'asc' }, { endDate: 'asc' }],
    select: { id: true, propertyId: true, startDate: true, endDate: true },
  })
  return blocks.map((block) => ({
    id: block.id,
    propertyId: block.propertyId,
    startDate: toDateKey(block.startDate),
    endDate: toDateKey(block.endDate),
  }))
}

export async function createBookingDateBlock(
  client: PrismaClient,
  propertyId: string,
  input: BookingDateBlockInput
): Promise<AdminBookingDateBlockDto> {
  const startDate = toUtcDate(input.startDate)
  const endDate = toUtcDate(input.endDate)
  for (let attempt = 0; attempt < MAX_DATE_BLOCK_TRANSACTION_ATTEMPTS; attempt++) {
    try {
      const block = await client.$transaction(
        async (tx) => {
          await lockPropertyForNormalBooking(tx, propertyId)
          const property = await tx.property.findUnique({ where: { id: propertyId }, select: { id: true } })
          if (!property) throw new NotFoundError('Property not found.')
          const overlapping = await tx.bookingDateBlock.findFirst({
            where: {
              propertyId,
              startDate: { lte: endDate },
              endDate: { gte: startDate },
            },
            select: { id: true },
          })
          if (overlapping) throw new ConflictError('This date range overlaps an existing normal-booking block.')
          // Backend is the source of truth: a manual block must never be
          // created over dates already held by a non-cancelled normal booking.
          // Airbnb reservations are deliberately NOT consulted here — manual
          // BookingDateBlock rows never affect Airbnb availability.
          const overlappingBooking = await tx.booking.findFirst({
            where: {
              propertyId,
              status: { not: BookingStatus.CANCELLED },
              checkIn: { lte: endDate },
              checkOut: { gt: startDate },
            },
            select: { id: true },
          })
          if (overlappingBooking) {
            throw new ConflictError('This date range is already occupied by a booking and cannot be blocked.')
          }
          return tx.bookingDateBlock.create({
            data: { propertyId, startDate, endDate },
            select: { id: true, propertyId: true, startDate: true, endDate: true },
          })
        },
        { isolationLevel: 'Serializable', maxWait: 5000, timeout: 15000 }
      )
      return {
        id: block.id,
        propertyId: block.propertyId,
        startDate: toDateKey(block.startDate),
        endDate: toDateKey(block.endDate),
      }
    } catch (error) {
      if (!isSerializableTransactionFailure(error) || attempt >= MAX_DATE_BLOCK_TRANSACTION_ATTEMPTS - 1) {
        throw error
      }
    }
  }
  throw new Error('Unable to create the booking date block.')
}

export async function deleteBookingDateBlock(
  client: PrismaClient,
  propertyId: string,
  blockId: string
): Promise<void> {
  const result = await client.bookingDateBlock.deleteMany({ where: { id: blockId, propertyId } })
  if (result.count === 0) throw new NotFoundError('Booking date block not found.')
}

// ── THE SPACE ───────────────────────────────────────────────────────────────

export async function getPropertySpace(client: PrismaClient, id: string): Promise<AdminPropertySpaceDto> {
  const property = await client.property.findUnique({
    where: { id },
    select: {
      id: true,
      minGuests: true,
      capacity: true,
      spaceAttributes: spaceAttributeFieldSelect,
    },
  })
  if (!property) throw new NotFoundError('Property not found.')
  return {
    minGuests: property.minGuests,
    // Existing booking/availability features continue to read `capacity`; the
    // admin-facing maximum for THE SPACE is kept in lock step with it.
    maxGuests: property.capacity,
    attributes: property.spaceAttributes.map(serializeSpaceAttribute),
  }
}

/**
 * Replace a property's whole THE SPACE configuration atomically.
 *
 * The payload is the full desired document (capacity range + ordered attribute
 * list), so this supports add / edit / delete / reorder in one save: existing
 * attribute rows are replaced by the new ordered set and `capacity` is synced
 * to `maxGuests` so the booking/availability logic never drifts.
 */
export async function updatePropertySpace(
  client: PrismaClient,
  id: string,
  input: SpaceConfigInput
): Promise<AdminPropertySpaceDto> {
  await client.$transaction(async (tx) => {
    const property = await tx.property.findUnique({ where: { id }, select: { id: true } })
    if (!property) throw new NotFoundError('Property not found.')

    await tx.property.update({
      where: { id },
      data: { minGuests: input.minGuests, capacity: input.maxGuests },
    })
    await tx.propertySpaceAttribute.deleteMany({ where: { propertyId: id } })
    if (input.attributes.length > 0) {
      await tx.propertySpaceAttribute.createMany({
        data: input.attributes.map((attribute, index) => ({
          propertyId: id,
          label: attribute.label,
          value: attribute.value,
          icon: attribute.icon,
          sort: index,
        })),
      })
    }
  })

  return getPropertySpace(client, id)
}

export async function deleteProperty(client: PrismaClient, id: string): Promise<{ deleted: true }> {
  const property = await client.property.findUnique({ where: { id }, select: { id: true } })
  if (!property) throw new NotFoundError('Property not found.')

  const [bookingCount, airbnbCount, blockedCount, imageCount, wageCount] = await Promise.all([
    client.booking.count({ where: { propertyId: id } }),
    client.airbnbReservation.count({ where: { propertyId: id } }),
    client.blockedDate.count({ where: { propertyId: id, airbnbReservationId: null } }),
    client.propertyImage.count({ where: { propertyId: id } }),
    client.workWageEntry.count({ where: { propertyId: id } }),
  ])
  if (bookingCount > 0 || airbnbCount > 0 || blockedCount > 0 || imageCount > 0) {
    throw new ConflictError(
      'This property still has bookings, Airbnb reservations, blocked dates, or photos.'
    )
  }
  if (wageCount > 0) {
    throw new ConflictError(
      'This property has historical worker wage entries. Wage history is never deleted, so the property cannot be removed.'
    )
  }

  await client.property.delete({ where: { id } })
  return { deleted: true }
}