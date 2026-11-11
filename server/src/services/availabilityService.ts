import { prisma } from '../lib/db.js'
import { AirbnbStatus, BookingStatus } from '../generated/prisma/enums.js'
import type { PrismaClient, Property } from '../generated/prisma/client.js'
import { addDays, nightsBetween, toDateKey, toUtcDate, todayKey } from '../lib/dateUtils.js'

export interface AvailabilityParams {
  propertyId: string
  checkIn: string
  checkOut: string
  guests: number
}

export type AvailabilityReason = 'ok' | 'not_found' | 'invalid_dates' | 'guests_exceeded' | 'unavailable' | 'inactive'

export interface AvailabilityResult {
  available: boolean
  nights: number
  reason: AvailabilityReason
}

/** Resolve a property by internal id (UUID/cuid) or public slug. */
export async function resolveProperty(propertyId: string): Promise<Property | null> {
  return prisma.property.findFirst({
    where: { OR: [{ id: propertyId }, { slug: propertyId }] },
  })
}

/**
 * True when a non-cancelled booking already occupies any night of
 * [checkIn, checkOut). Range overlap: a1 < b2 && b1 < a2.
 */
async function hasBookingOverlap(
  propertyId: string,
  checkIn: string,
  checkOut: string
): Promise<boolean> {
  const booking = await prisma.booking.findFirst({
    where: {
      propertyId,
      status: { not: BookingStatus.CANCELLED },
      checkIn: { lt: toUtcDate(checkOut) },
      checkOut: { gt: toUtcDate(checkIn) },
    },
    select: { id: true },
  })
  return booking !== null
}

/** True when an explicitly blocked date falls inside [checkIn, checkOut). */
async function hasBlockedDate(
  propertyId: string,
  checkIn: string,
  checkOut: string
): Promise<boolean> {
  const blocked = await prisma.blockedDate.findFirst({
    where: {
      propertyId,
      date: { gte: toUtcDate(checkIn), lt: toUtcDate(checkOut) },
    },
    select: { id: true },
  })
  return blocked !== null
}

async function hasBookingDateBlock(
  propertyId: string,
  checkIn: string,
  checkOut: string
): Promise<boolean> {
  const block = await prisma.bookingDateBlock.findFirst({
    where: {
      propertyId,
      startDate: { lt: toUtcDate(checkOut) },
      endDate: { gte: toUtcDate(checkIn) },
    },
    select: { id: true },
  })
  return block !== null
}

export async function checkAvailability(params: AvailabilityParams): Promise<AvailabilityResult> {
  const nights = nightsBetween(params.checkIn, params.checkOut)
  if (nights <= 0) {
    return { available: false, nights: 0, reason: 'invalid_dates' }
  }

  const property = await resolveProperty(params.propertyId)
  if (!property) {
    return { available: false, nights, reason: 'not_found' }
  }
  if (!property.isActive) {
    return { available: false, nights, reason: 'inactive' }
  }

  if (params.guests > property.capacity) {
    return { available: false, nights, reason: 'guests_exceeded' }
  }

  if (await hasBookingOverlap(property.id, params.checkIn, params.checkOut)) {
    return { available: false, nights, reason: 'unavailable' }
  }

  if (await hasBlockedDate(property.id, params.checkIn, params.checkOut)) {
    return { available: false, nights, reason: 'unavailable' }
  }

  if (await hasBookingDateBlock(property.id, params.checkIn, params.checkOut)) {
    return { available: false, nights, reason: 'unavailable' }
  }

  return { available: true, nights, reason: 'ok' }
}

/**
 * Every YYYY-MM-DD date within the inclusive [from, to] window that is
 * unavailable (booked by a non-cancelled reservation or explicitly blocked).
 */
export async function getBlockedDates(
  propertyId: string,
  from: string,
  to: string
): Promise<string[]> {
  const property = await resolveProperty(propertyId)
  if (!property || !property.isActive) return []

  const fromDate = toUtcDate(from)
  const toDate = toUtcDate(to)
  const blocked = new Set<string>()

  const explicit = await prisma.blockedDate.findMany({
    where: { propertyId: property.id, date: { gte: fromDate, lte: toDate } },
    select: { date: true },
  })
  for (const row of explicit) {
    blocked.add(toDateKey(row.date))
  }

  const bookingBlocks = await prisma.bookingDateBlock.findMany({
    where: {
      propertyId: property.id,
      startDate: { lte: toDate },
      endDate: { gte: fromDate },
    },
    select: { startDate: true, endDate: true },
  })
  for (const row of bookingBlocks) {
    const start = toDateKey(row.startDate) > from ? toDateKey(row.startDate) : from
    const end = toDateKey(row.endDate) < to ? toDateKey(row.endDate) : to
    for (let key = start; key <= end; key = addDays(key, 1)) blocked.add(key)
  }

  const bookings = await prisma.booking.findMany({
    where: {
      propertyId: property.id,
      status: { not: BookingStatus.CANCELLED },
      checkIn: { lt: toDate },
      checkOut: { gt: fromDate },
    },
    select: { checkIn: true, checkOut: true },
  })

  for (const booking of bookings) {
    const start = toDateKey(booking.checkIn) > from ? toDateKey(booking.checkIn) : from
    const end = toDateKey(booking.checkOut)
    for (let key = start; key < end; key = addDays(key, 1)) {
      if (key <= to) blocked.add(key)
    }
  }

  return [...blocked].sort()
}

// ── admin availability calendar ─────────────────────────────────────────────
//
// Read-only per-day view used by Admin → Block Dates. It reuses exactly the
// same availability rules as `checkAvailability` so the calendar can never
// disagree with the booking engine, but it also reports WHY a date is taken so
// the admin UI can colour-code it and offer the right action:
//
//   - `booked`    → a non-cancelled normal AURA HOMES booking OR an ACTIVE
//                   Airbnb reservation. Both make a normal direct booking
//                   unavailable, so neither is ever shown as green.
//   - `blocked`   → a manual `BookingDateBlock` row (the only removable kind).
//   - `past`      → before today; never selectable.
//   - `available` → free for a new normal booking.
//
// Only non-personal metadata is returned (ids, booking code, status, dates).
// Guest names, phones and Aadhaar are never part of this payload.

export type CalendarDayStatus = 'available' | 'booked' | 'blocked' | 'past'

export interface CalendarBookingInfo {
  id: string
  code: string
  status: string
  checkIn: string
  checkOut: string
}

export interface CalendarAirbnbInfo {
  id: string
  reservationNumber: string
  status: string
  checkIn: string
  checkOut: string
}

export interface CalendarBlockInfo {
  id: string
  startDate: string
  endDate: string
}

export interface CalendarDay {
  date: string
  status: CalendarDayStatus
  booking: CalendarBookingInfo | null
  airbnb: CalendarAirbnbInfo | null
  block: CalendarBlockInfo | null
}

export interface CalendarAvailability {
  propertyId: string
  from: string
  to: string
  days: CalendarDay[]
}

export async function getCalendarAvailability(
  propertyId: string,
  from: string,
  to: string,
  client: PrismaClient = prisma
): Promise<CalendarAvailability | null> {
  const property = await client.property.findFirst({
    where: { OR: [{ id: propertyId }, { slug: propertyId }] },
    select: { id: true },
  })
  if (!property) return null

  const fromDate = toUtcDate(from)
  const toDate = toUtcDate(to)
  const dayAfterTo = addDays(to, 1)

  const bookings = await client.booking.findMany({
    where: {
      propertyId: property.id,
      status: { not: BookingStatus.CANCELLED },
      checkIn: { lte: toDate },
      checkOut: { gt: fromDate },
    },
    select: { id: true, code: true, status: true, checkIn: true, checkOut: true },
    orderBy: [{ checkIn: 'asc' }, { id: 'asc' }],
  })

  const airbnbs = await client.airbnbReservation.findMany({
    where: {
      propertyId: property.id,
      status: AirbnbStatus.ACTIVE,
      checkIn: { lte: toDate },
      checkOut: { gt: fromDate },
    },
    select: { id: true, reservationNumber: true, status: true, checkIn: true, checkOut: true },
    orderBy: [{ checkIn: 'asc' }, { id: 'asc' }],
  })

  const blocks = await client.bookingDateBlock.findMany({
    where: {
      propertyId: property.id,
      startDate: { lte: toDate },
      endDate: { gte: fromDate },
    },
    select: { id: true, startDate: true, endDate: true },
    orderBy: [{ startDate: 'asc' }, { id: 'asc' }],
  })

  const bookingByDate = new Map<string, CalendarBookingInfo>()
  for (const booking of bookings) {
    const info: CalendarBookingInfo = {
      id: booking.id,
      code: booking.code,
      status: booking.status,
      checkIn: toDateKey(booking.checkIn),
      checkOut: toDateKey(booking.checkOut),
    }
    const start = info.checkIn > from ? info.checkIn : from
    const endExclusive = info.checkOut < dayAfterTo ? info.checkOut : dayAfterTo
    for (let key = start; key < endExclusive; key = addDays(key, 1)) {
      if (!bookingByDate.has(key)) bookingByDate.set(key, info)
    }
  }

  const airbnbByDate = new Map<string, CalendarAirbnbInfo>()
  for (const reservation of airbnbs) {
    const info: CalendarAirbnbInfo = {
      id: reservation.id,
      reservationNumber: reservation.reservationNumber,
      status: reservation.status,
      checkIn: toDateKey(reservation.checkIn),
      checkOut: toDateKey(reservation.checkOut),
    }
    const start = info.checkIn > from ? info.checkIn : from
    const endExclusive = info.checkOut < dayAfterTo ? info.checkOut : dayAfterTo
    for (let key = start; key < endExclusive; key = addDays(key, 1)) {
      if (!airbnbByDate.has(key)) airbnbByDate.set(key, info)
    }
  }

  const blockByDate = new Map<string, CalendarBlockInfo>()
  for (const block of blocks) {
    const info: CalendarBlockInfo = {
      id: block.id,
      startDate: toDateKey(block.startDate),
      endDate: toDateKey(block.endDate),
    }
    const start = info.startDate > from ? info.startDate : from
    const end = info.endDate < to ? info.endDate : to
    for (let key = start; key <= end; key = addDays(key, 1)) {
      if (!blockByDate.has(key)) blockByDate.set(key, info)
    }
  }

  const today = todayKey()
  const days: CalendarDay[] = []
  for (let key = from; key <= to; key = addDays(key, 1)) {
    const booking = bookingByDate.get(key) ?? null
    const airbnb = airbnbByDate.get(key) ?? null
    const block = blockByDate.get(key) ?? null
    let status: CalendarDayStatus
    if (booking || airbnb) status = 'booked'
    else if (block) status = 'blocked'
    else if (key < today) status = 'past'
    else status = 'available'
    days.push({ date: key, status, booking, airbnb, block })
  }

  return { propertyId: property.id, from, to, days }
}