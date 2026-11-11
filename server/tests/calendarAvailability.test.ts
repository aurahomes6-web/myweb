import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { PrismaClient } from '../src/generated/prisma/client.js'
import { toUtcDate } from '../src/lib/dateUtils.js'
import { getCalendarAvailability } from '../src/services/availabilityService.js'

// ── minimal in-memory Prisma stand-in ──────────────────────────────────────

function matches(where: Record<string, any> | undefined, row: Record<string, any>): boolean {
  if (!where) return true
  for (const [key, cond] of Object.entries(where)) {
    if (key === 'OR') {
      if (!(cond as unknown[]).some((c) => matches(c as Record<string, any>, row))) return false
      continue
    }
    const value = row[key]
    if (cond !== null && typeof cond === 'object' && !(cond instanceof Date)) {
      const op = cond as Record<string, any>
      if ('not' in op && value === op.not) return false
      if ('lt' in op && !(value < op.lt)) return false
      if ('lte' in op && !(value <= op.lte)) return false
      if ('gt' in op && !(value > op.gt)) return false
      if ('gte' in op && !(value >= op.gte)) return false
      continue
    }
    if (cond === null) {
      if (value !== null && value !== undefined) return false
    } else if (value !== cond) {
      return false
    }
  }
  return true
}

function project(rows: Array<Record<string, any>>, select?: Record<string, boolean>) {
  if (!select) return rows.map((r) => ({ ...r }))
  return rows.map((r) => {
    const out: Record<string, any> = {}
    for (const key of Object.keys(select)) out[key] = r[key]
    return out
  })
}

class FakeDb {
  properties: Array<Record<string, any>> = []
  bookings: Array<Record<string, any>> = []
  airbnbs: Array<Record<string, any>> = []
  bookingDateBlocks: Array<Record<string, any>> = []

  property: any = {
    findFirst: async ({ where, select }: any = {}) =>
      project(this.properties.filter((r) => matches(where, r)).slice(0, 1), select)[0] ?? null,
  }
  booking: any = {
    findMany: async ({ where, select }: any = {}) =>
      project(this.bookings.filter((r) => matches(where, r)), select),
  }
  airbnbReservation: any = {
    findMany: async ({ where, select }: any = {}) =>
      project(this.airbnbs.filter((r) => matches(where, r)), select),
  }
  bookingDateBlock: any = {
    findMany: async ({ where, select }: any = {}) =>
      project(this.bookingDateBlocks.filter((r) => matches(where, r)), select),
  }
}

function asClient(fake: FakeDb): PrismaClient {
  return fake as unknown as PrismaClient
}

function seedProperty(fake: FakeDb, id = 'prop-1', slug = 'aura-cozy-penthouse-1') {
  fake.properties.push({ id, slug, name: `Property ${id}` })
}

function seedBooking(
  fake: FakeDb,
  overrides: Record<string, any> = {}
) {
  fake.bookings.push({
    id: overrides.id ?? 'booking-1',
    code: overrides.code ?? 'AURA-1001',
    propertyId: overrides.propertyId ?? 'prop-1',
    status: overrides.status ?? 'CONFIRMED',
    checkIn: toUtcDate(overrides.checkIn ?? '2026-11-10'),
    checkOut: toUtcDate(overrides.checkOut ?? '2026-11-13'),
  })
}

function seedAirbnb(fake: FakeDb, overrides: Record<string, any> = {}) {
  fake.airbnbs.push({
    id: overrides.id ?? 'airbnb-1',
    reservationNumber: overrides.reservationNumber ?? 'HMY123',
    propertyId: overrides.propertyId ?? 'prop-1',
    status: overrides.status ?? 'ACTIVE',
    checkIn: toUtcDate(overrides.checkIn ?? '2026-11-20'),
    checkOut: toUtcDate(overrides.checkOut ?? '2026-11-22'),
  })
}

function seedBlock(fake: FakeDb, overrides: Record<string, any> = {}) {
  fake.bookingDateBlocks.push({
    id: overrides.id ?? 'block-1',
    propertyId: overrides.propertyId ?? 'prop-1',
    startDate: toUtcDate(overrides.startDate ?? '2026-11-05'),
    endDate: toUtcDate(overrides.endDate ?? '2026-11-06'),
  })
}

function statusFor(days: Array<{ date: string; status: string }>, date: string): string {
  return days.find((d) => d.date === date)?.status ?? 'missing'
}

// ── tests ──────────────────────────────────────────────────────────────────

test('calendar availability returns null for an unknown property', async () => {
  const fake = new FakeDb()
  const result = await getCalendarAvailability('nope', '2026-11-01', '2026-11-30', asClient(fake))
  assert.equal(result, null)
})

test('calendar availability resolves a property by slug as well as id', async () => {
  const fake = new FakeDb()
  seedProperty(fake)
  const result = await getCalendarAvailability(
    'aura-cozy-penthouse-1',
    '2026-11-01',
    '2026-11-03',
    asClient(fake)
  )
  assert.ok(result)
  assert.equal(result?.propertyId, 'prop-1')
})

test('calendar availability marks free future dates available and past dates neutral', async () => {
  const fake = new FakeDb()
  seedProperty(fake)
  const past = await getCalendarAvailability('prop-1', '2000-01-01', '2000-01-03', asClient(fake))
  assert.ok(past)
  assert.deepEqual(
    past.days.map((d) => d.status),
    ['past', 'past', 'past']
  )

  const future = await getCalendarAvailability('prop-1', '2999-12-30', '2999-12-31', asClient(fake))
  assert.ok(future)
  assert.deepEqual(
    future.days.map((d) => d.status),
    ['available', 'available']
  )
})

test('calendar availability marks pending and confirmed bookings booked, cancelled bookings free', async () => {
  const fake = new FakeDb()
  seedProperty(fake)
  seedBooking(fake, { id: 'b1', code: 'AURA-1', checkIn: '2999-01-01', checkOut: '2999-01-03', status: 'PENDING' })
  seedBooking(fake, { id: 'b2', code: 'AURA-2', checkIn: '2999-01-05', checkOut: '2999-01-07', status: 'CONFIRMED' })
  seedBooking(fake, { id: 'b3', code: 'AURA-3', checkIn: '2999-01-09', checkOut: '2999-01-11', status: 'CANCELLED' })

  const result = await getCalendarAvailability('prop-1', '2999-01-01', '2999-01-12', asClient(fake))
  assert.ok(result)
  assert.equal(statusFor(result.days, '2999-01-01'), 'booked')
  assert.equal(statusFor(result.days, '2999-01-05'), 'booked')
  // CANCELLED releases the dates.
  assert.equal(statusFor(result.days, '2999-01-09'), 'available')
})

test('calendar availability exposes only non-personal booking metadata', async () => {
  const fake = new FakeDb()
  seedProperty(fake)
  seedBooking(fake, { id: 'b1', code: 'AURA-77', checkIn: '2999-02-01', checkOut: '2999-02-03', status: 'CONFIRMED' })
  const result = await getCalendarAvailability('prop-1', '2999-02-01', '2999-02-05', asClient(fake))
  assert.ok(result)
  const day = result.days.find((d) => d.date === '2999-02-01')
  assert.ok(day)
  assert.equal(day?.status, 'booked')
  assert.deepEqual(day?.booking, {
    id: 'b1',
    code: 'AURA-77',
    status: 'CONFIRMED',
    checkIn: '2999-02-01',
    checkOut: '2999-02-03',
  })
  assert.equal(JSON.stringify(day).includes('aadhaar'), false)
  assert.equal(JSON.stringify(day).includes('phone'), false)
})

test('calendar availability treats an ACTIVE Airbnb reservation as booked and a cancelled one as free', async () => {
  const fake = new FakeDb()
  seedProperty(fake)
  seedAirbnb(fake, { id: 'a1', reservationNumber: 'HMY1', checkIn: '2999-03-01', checkOut: '2999-03-03', status: 'ACTIVE' })
  seedAirbnb(fake, { id: 'a2', reservationNumber: 'HMY2', checkIn: '2999-03-05', checkOut: '2999-03-07', status: 'CANCELLED' })

  const result = await getCalendarAvailability('prop-1', '2999-03-01', '2999-03-08', asClient(fake))
  assert.ok(result)
  assert.equal(statusFor(result.days, '2999-03-01'), 'booked')
  const airbnbDay = result.days.find((d) => d.date === '2999-03-01')
  assert.equal(airbnbDay?.airbnb?.reservationNumber, 'HMY1')
  assert.equal(airbnbDay?.booking, null)
  assert.equal(statusFor(result.days, '2999-03-05'), 'available')
})

test('calendar availability marks manual BookingDateBlock dates blocked with the removable range', async () => {
  const fake = new FakeDb()
  seedProperty(fake)
  seedBlock(fake, { id: 'blk-9', startDate: '2999-04-10', endDate: '2999-04-12' })
  const result = await getCalendarAvailability('prop-1', '2999-04-09', '2999-04-14', asClient(fake))
  assert.ok(result)
  assert.equal(statusFor(result.days, '2999-04-09'), 'available')
  assert.equal(statusFor(result.days, '2999-04-10'), 'blocked')
  assert.equal(statusFor(result.days, '2999-04-12'), 'blocked')
  assert.equal(statusFor(result.days, '2999-04-13'), 'available')
  assert.deepEqual(result.days.find((d) => d.date === '2999-04-11')?.block, {
    id: 'blk-9',
    startDate: '2999-04-10',
    endDate: '2999-04-12',
  })
})

test('calendar availability handles adjacent ranges: half-open booking leaves its check-out day free', async () => {
  const fake = new FakeDb()
  seedProperty(fake)
  // Booking occupies the nights 15, 16 and 17; the 18th (check-out) is free.
  seedBooking(fake, { checkIn: '2999-05-15', checkOut: '2999-05-18' })
  const result = await getCalendarAvailability('prop-1', '2999-05-14', '2999-05-19', asClient(fake))
  assert.ok(result)
  assert.equal(statusFor(result.days, '2999-05-14'), 'available')
  assert.equal(statusFor(result.days, '2999-05-15'), 'booked')
  assert.equal(statusFor(result.days, '2999-05-17'), 'booked')
  assert.equal(statusFor(result.days, '2999-05-18'), 'available')
  assert.equal(statusFor(result.days, '2999-05-19'), 'available')
})

test('calendar availability gives bookings precedence when a manual block overlaps one', async () => {
  const fake = new FakeDb()
  seedProperty(fake)
  seedBooking(fake, { checkIn: '2999-06-10', checkOut: '2999-06-12' })
  seedBlock(fake, { startDate: '2999-06-10', endDate: '2999-06-15' })
  const result = await getCalendarAvailability('prop-1', '2999-06-09', '2999-06-16', asClient(fake))
  assert.ok(result)
  assert.equal(statusFor(result.days, '2999-06-10'), 'booked')
  assert.equal(statusFor(result.days, '2999-06-11'), 'booked')
  assert.equal(statusFor(result.days, '2999-06-12'), 'blocked')
  assert.equal(statusFor(result.days, '2999-06-15'), 'blocked')
})

test('calendar availability never mixes records from other properties', async () => {
  const fake = new FakeDb()
  seedProperty(fake, 'prop-1', 'aura-cozy-penthouse-1')
  seedProperty(fake, 'prop-2', 'aura-cozy-penthouse-2')
  seedBooking(fake, { id: 'b-other', propertyId: 'prop-2', checkIn: '2999-07-01', checkOut: '2999-07-05' })
  seedBlock(fake, { id: 'blk-other', propertyId: 'prop-2', startDate: '2999-07-06', endDate: '2999-07-08' })
  seedAirbnb(fake, { id: 'a-other', propertyId: 'prop-2', checkIn: '2999-07-09', checkOut: '2999-07-11' })

  const result = await getCalendarAvailability('prop-1', '2999-07-01', '2999-07-12', asClient(fake))
  assert.ok(result)
  for (const day of result.days) {
    assert.equal(day.status, 'available', `${day.date} must be free for prop-1`)
    assert.equal(day.booking, null)
    assert.equal(day.block, null)
    assert.equal(day.airbnb, null)
  }
})

test('calendar availability clamps a record that only partially overlaps the window', async () => {
  const fake = new FakeDb()
  seedProperty(fake)
  seedBooking(fake, { checkIn: '2999-08-28', checkOut: '2999-09-04' })
  const result = await getCalendarAvailability('prop-1', '2999-09-01', '2999-09-02', asClient(fake))
  assert.ok(result)
  assert.deepEqual(
    result.days.map((d) => [d.date, d.status]),
    [
      ['2999-09-01', 'booked'],
      ['2999-09-02', 'booked'],
    ]
  )
})
