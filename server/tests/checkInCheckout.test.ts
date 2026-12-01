import { test } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { PrismaClient } from '../src/generated/prisma/client.js'
import type { AdminConfig } from '../src/lib/adminAuth.js'
import {
  MAX_NOTE_LENGTH,
  parseCheckInCheckoutOptionCreate,
  parseCheckInCheckoutOptionReorder,
  parseCheckInCheckoutOptionUpdate,
  parseCheckInCheckoutRequest,
  parseCheckInCheckoutSettingsUpdate,
  parseDurationHoursToMinutes,
} from '../src/lib/checkInCheckoutValidation.js'
import {
  CheckInCheckoutError,
  createCheckInCheckoutOption,
  deleteCheckInCheckoutOption,
  getAdminCheckInCheckoutSettings,
  getPublicCheckInCheckoutSettings,
  reorderCheckInCheckoutOptions,
  submitCheckInCheckoutRequest,
  updateCheckInCheckoutOption,
  updateCheckInCheckoutSettings,
} from '../src/services/checkInCheckoutService.js'

// Route/auth wiring is imported dynamically after the env is primed so the
// generated Prisma client and admin session helpers see the test values.
process.env.DATABASE_URL ??= 'postgresql://test:test@127.0.0.1:5432/aura_homes_test'
process.env.ADMIN_USERNAME = 'checkin-admin'
process.env.ADMIN_PASSWORD = 'checkin-pass'
process.env.ADMIN_SESSION_SECRET = 'checkin-secret-123'
process.env.AURA_WHATSAPP_NUMBER = '+91 90000 11111'
process.env.NODE_ENV = 'development'

// ── in-memory Prisma stand-in ───────────────────────────────────────────────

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
  type: 'EARLY_CHECK_IN' | 'LATE_CHECKOUT'
  durationMinutes: number
  label: string
  pricePaise: number
  isActive: boolean
  sortOrder: number
  createdAt: Date
  updatedAt: Date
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

interface BookingRow {
  id: string
  code: string
  checkIn: Date
  checkOut: Date
  status: string
  paymentStatus: string | null
  primaryPhone: string
  property: { name: string }
  guestRecords: Array<{ fullName: string; isPrimary: boolean }>
}

function matches(where: Record<string, unknown> | undefined, row: object): boolean {
  if (!where) return true
  const record = row as Record<string, unknown>
  return Object.entries(where).every(([key, value]) => record[key] === value)
}

function sortRows<TRow extends object>(
  rows: TRow[],
  orderBy?: Array<Record<string, 'asc' | 'desc'>> | Record<string, 'asc' | 'desc'>
): TRow[] {
  if (!orderBy) return [...rows]
  const clauses = Array.isArray(orderBy) ? orderBy : [orderBy]
  return [...rows].sort((left, right) => {
    for (const item of clauses) {
      for (const [key, direction] of Object.entries(item)) {
        const leftValue = (left as Record<string, unknown>)[key]
        const rightValue = (right as Record<string, unknown>)[key]
        if (leftValue === rightValue) continue
        let comparison: number
        if (leftValue instanceof Date && rightValue instanceof Date) {
          comparison = leftValue.getTime() - rightValue.getTime()
        } else if (typeof leftValue === 'number' && typeof rightValue === 'number') {
          comparison = leftValue - rightValue
        } else {
          comparison = String(leftValue).localeCompare(String(rightValue))
        }
        return direction === 'desc' ? -comparison : comparison
      }
    }
    return 0
  })
}

class FakeDb {
  settings: SettingsRow | null = null
  options: OptionRow[] = []
  requests: RequestRow[] = []
  bookings: BookingRow[] = []
  nextId = 1

  private stamp() {
    return new Date(`2026-03-${String(this.nextId).padStart(2, '0')}T00:00:00.000Z`)
  }

  checkInCheckoutSettings: any = {
    findUnique: async ({ where }: any) =>
      this.settings && this.settings.id === where.id ? { ...this.settings } : null,
    upsert: async ({ where, create, update }: any) => {
      if (this.settings) {
        Object.assign(this.settings, update, { updatedAt: this.stamp() })
        return { ...this.settings }
      }
      this.settings = { ...create, createdAt: this.stamp(), updatedAt: this.stamp() }
      return { ...this.settings }
    },
  }

  checkInCheckoutOption: any = {
    findMany: async ({ where, orderBy }: any = {}) =>
      sortRows(this.options.filter((row) => matches(where, row)), orderBy).map((row) => ({ ...row })),
    findFirst: async ({ where, orderBy }: any = {}) =>
      sortRows(this.options.filter((row) => matches(where, row)), orderBy)[0] ?? null,
    findUnique: async ({ where }: any) => {
      const row = this.options.find((option) => matches(where, option))
      return row ? { ...row } : null
    },
    create: async ({ data }: any) => {
      const now = this.stamp()
      const row: OptionRow = {
        id: `option-${this.nextId++}`,
        type: data.type,
        durationMinutes: data.durationMinutes,
        label: data.label,
        pricePaise: data.pricePaise,
        isActive: data.isActive,
        sortOrder: data.sortOrder,
        createdAt: now,
        updatedAt: now,
      }
      this.options.push(row)
      return { ...row }
    },
    update: async ({ where, data }: any) => {
      const row = this.options.find((option) => matches(where, option))
      if (!row) throw new Error('No option to update')
      Object.assign(row, data, { updatedAt: this.stamp() })
      return { ...row }
    },
    delete: async ({ where }: any) => {
      const index = this.options.findIndex((option) => matches(where, option))
      if (index < 0) throw new Error('No option to delete')
      const [row] = this.options.splice(index, 1)
      return row
    },
  }

  checkInCheckoutRequest: any = {
    findUnique: async ({ where }: any) => {
      const row = this.requests.find((request) => matches(where, request))
      return row ? { ...row } : null
    },
    create: async ({ data }: any) => {
      const row: RequestRow = {
        id: `request-${this.nextId++}`,
        bookingId: data.bookingId,
        earlyCheckInOptionId: data.earlyCheckInOptionId,
        earlyCheckInLabel: data.earlyCheckInLabel,
        earlyCheckInDurationMinutes: data.earlyCheckInDurationMinutes,
        earlyCheckInPricePaise: data.earlyCheckInPricePaise,
        lateCheckoutOptionId: data.lateCheckoutOptionId,
        lateCheckoutLabel: data.lateCheckoutLabel,
        lateCheckoutDurationMinutes: data.lateCheckoutDurationMinutes,
        lateCheckoutPricePaise: data.lateCheckoutPricePaise,
        totalPricePaise: data.totalPricePaise,
        note: data.note,
        createdAt: this.stamp(),
      }
      this.requests.push(row)
      return { ...row }
    },
  }

  booking: any = {
    findUnique: async ({ where }: any) => {
      const row = this.bookings.find((booking) => booking.code === where.code)
      return row ? { ...row } : null
    },
  }
}

function asClient(fake: FakeDb): PrismaClient {
  return fake as unknown as PrismaClient
}

function makeBooking(overrides: Partial<BookingRow> = {}): BookingRow {
  return {
    id: 'booking-1',
    code: 'AH123456',
    checkIn: new Date('2026-12-10T00:00:00.000Z'),
    checkOut: new Date('2026-12-12T00:00:00.000Z'),
    status: 'CONFIRMED',
    paymentStatus: 'ACCEPTED',
    primaryPhone: '+91 98765 43210',
    property: { name: 'Aura Cozy Penthouse 1' },
    guestRecords: [{ fullName: 'Asha Verma', isPrimary: true }],
    ...overrides,
  }
}

function makeOption(overrides: Partial<OptionRow> = {}): OptionRow {
  return {
    id: 'option-early',
    type: 'EARLY_CHECK_IN',
    durationMinutes: 90,
    label: 'Early check-in',
    pricePaise: 50000,
    isActive: true,
    sortOrder: 0,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  }
}

async function expectCheckInError(
  run: () => Promise<unknown>,
  code: string
): Promise<void> {
  await assert.rejects(run, (error: unknown) => {
    assert.ok(error instanceof CheckInCheckoutError, 'expected CheckInCheckoutError')
    assert.equal(error.code, code)
    return true
  })
}

// ── validation ──────────────────────────────────────────────────────────────

test('fractional durations convert to exact whole minutes', () => {
  assert.equal(parseDurationHoursToMinutes(1), 60)
  assert.equal(parseDurationHoursToMinutes(1.5), 90)
  assert.equal(parseDurationHoursToMinutes(2.5), 150)
  assert.equal(parseDurationHoursToMinutes('1.5'), 90)
  assert.equal(parseDurationHoursToMinutes(2.25), 135)

  assert.equal(parseDurationHoursToMinutes(1.234), null)
  assert.equal(parseDurationHoursToMinutes(0.1), null)
  assert.equal(parseDurationHoursToMinutes(24.25), null)
  assert.equal(parseDurationHoursToMinutes(0), null)
  assert.equal(parseDurationHoursToMinutes(-1), null)
  assert.equal(parseDurationHoursToMinutes(Number.NaN), null)
  assert.equal(parseDurationHoursToMinutes(''), null)
})

test('settings validation requires HH:mm times and boolean flags', () => {
  assert.deepStrictEqual(
    parseCheckInCheckoutSettingsUpdate({
      standardCheckInTime: '14:00',
      standardCheckOutTime: '11:00',
      earlyCheckInEnabled: true,
      lateCheckoutEnabled: false,
    }),
    {
      ok: true,
      value: {
        standardCheckInTime: '14:00',
        standardCheckOutTime: '11:00',
        earlyCheckInEnabled: true,
        lateCheckoutEnabled: false,
      },
      issues: [],
    }
  )
  assert.equal(
    parseCheckInCheckoutSettingsUpdate({
      standardCheckInTime: '25:00',
      standardCheckOutTime: '11:00',
      earlyCheckInEnabled: true,
      lateCheckoutEnabled: true,
    }).ok,
    false
  )
  assert.equal(
    parseCheckInCheckoutSettingsUpdate({
      standardCheckInTime: '14:00',
      standardCheckOutTime: '11:00',
      earlyCheckInEnabled: 'yes',
      lateCheckoutEnabled: true,
    }).ok,
    false
  )
})

test('option create validation accepts fractional hours and rejects bad prices', () => {
  assert.deepStrictEqual(
    parseCheckInCheckoutOptionCreate({
      type: 'EARLY_CHECK_IN',
      durationHours: 1.5,
      label: '  Early check-in  ',
      pricePaise: 50000,
    }),
    {
      ok: true,
      value: {
        type: 'EARLY_CHECK_IN',
        durationMinutes: 90,
        label: 'Early check-in',
        pricePaise: 50000,
        isActive: true,
      },
      issues: [],
    }
  )
  assert.equal(
    parseCheckInCheckoutOptionCreate({
      type: 'EARLY_CHECK_IN',
      durationHours: 1.234,
      label: 'Bad duration',
      pricePaise: 50000,
    }).ok,
    false
  )
  assert.equal(
    parseCheckInCheckoutOptionCreate({
      type: 'EARLY_CHECK_IN',
      durationHours: 1.5,
      label: 'Bad price',
      pricePaise: 12.5,
    }).ok,
    false
  )
  assert.equal(parseCheckInCheckoutOptionUpdate({}).ok, false)
  assert.deepStrictEqual(parseCheckInCheckoutOptionUpdate({ isActive: false }), {
    ok: true,
    value: { isActive: false },
    issues: [],
  })
})

test('reorder and request validation reject incomplete or empty selections', () => {
  assert.equal(
    parseCheckInCheckoutOptionReorder({ type: 'EARLY_CHECK_IN', ids: ['a', 'a'] }).ok,
    false
  )
  assert.equal(
    parseCheckInCheckoutOptionReorder({ type: 'EARLY_CHECK_IN', ids: [''] }).ok,
    false
  )
  assert.equal(parseCheckInCheckoutRequest({ primaryPhone: '9876543210' }).ok, false)
  assert.equal(
    parseCheckInCheckoutRequest({
      primaryPhone: '12345',
      earlyCheckInOptionId: 'option-1',
    }).ok,
    false
  )

  const parsed = parseCheckInCheckoutRequest({
    primaryPhone: '9876543210',
    earlyCheckInOptionId: 'option-1',
    note: '  Flight lands at 9 am  ',
  })
  assert.equal(parsed.ok, true)
  if (parsed.ok) {
    assert.equal(parsed.value.note, 'Flight lands at 9 am')
    assert.equal(parsed.value.earlyCheckInOptionId, 'option-1')
    assert.equal(parsed.value.lateCheckoutOptionId, null)
  }

  assert.equal(
    parseCheckInCheckoutRequest({
      primaryPhone: '9876543210',
      lateCheckoutOptionId: 'option-1',
      note: 'x'.repeat(MAX_NOTE_LENGTH + 1),
    }).ok,
    false
  )
})

// ── settings + option service ───────────────────────────────────────────────

test('public settings use safe defaults until an admin saves them', async () => {
  const fake = new FakeDb()

  assert.deepStrictEqual(await getPublicCheckInCheckoutSettings(asClient(fake)), {
    standardCheckInTime: '14:00',
    standardCheckOutTime: '11:00',
    earlyCheckInEnabled: true,
    lateCheckoutEnabled: true,
    earlyCheckInOptions: [],
    lateCheckoutOptions: [],
  })
})

test('settings update persists standard times and enable flags', async () => {
  const fake = new FakeDb()

  const updated = await updateCheckInCheckoutSettings(asClient(fake), {
    standardCheckInTime: '13:30',
    standardCheckOutTime: '10:30',
    earlyCheckInEnabled: false,
    lateCheckoutEnabled: true,
  })

  assert.equal(updated.standardCheckInTime, '13:30')
  assert.equal(updated.standardCheckOutTime, '10:30')
  assert.equal(updated.earlyCheckInEnabled, false)
  assert.equal(updated.lateCheckoutEnabled, true)
  assert.deepStrictEqual(updated.earlyCheckInOptions, [])
})

test('option CRUD stores fractional durations as whole minutes and appends order', async () => {
  const fake = new FakeDb()
  const client = asClient(fake)

  const first = await createCheckInCheckoutOption(client, {
    type: 'EARLY_CHECK_IN',
    durationMinutes: 90,
    label: 'Early check-in',
    pricePaise: 50000,
    isActive: true,
  })
  const second = await createCheckInCheckoutOption(client, {
    type: 'EARLY_CHECK_IN',
    durationMinutes: 150,
    label: 'Extra early',
    pricePaise: 75000,
    isActive: true,
  })

  assert.equal(first.durationMinutes, 90)
  assert.equal(first.durationHours, 1.5)
  assert.equal(first.sortOrder, 0)
  assert.equal(second.durationMinutes, 150)
  assert.equal(second.durationHours, 2.5)
  assert.equal(second.sortOrder, 1)

  const edited = await updateCheckInCheckoutOption(client, first.id, { label: 'Updated label' })
  assert.equal(edited.label, 'Updated label')
  assert.equal(edited.durationMinutes, 90)
  assert.equal(edited.pricePaise, 50000)
})

test('public settings expose only active options of the matching type', async () => {
  const fake = new FakeDb()
  fake.options = [
    makeOption({ id: 'early-active', type: 'EARLY_CHECK_IN', isActive: true, sortOrder: 0 }),
    makeOption({
      id: 'early-hidden',
      type: 'EARLY_CHECK_IN',
      label: 'Hidden early',
      isActive: false,
      sortOrder: 1,
    }),
    makeOption({
      id: 'late-active',
      type: 'LATE_CHECKOUT',
      label: 'Late checkout',
      durationMinutes: 120,
      pricePaise: 60000,
      isActive: true,
      sortOrder: 2,
    }),
  ]
  const client = asClient(fake)

  let settings = await getPublicCheckInCheckoutSettings(client)
  assert.deepStrictEqual(
    settings.earlyCheckInOptions.map((option) => option.id),
    ['early-active']
  )
  assert.deepStrictEqual(
    settings.lateCheckoutOptions.map((option) => option.id),
    ['late-active']
  )

  await updateCheckInCheckoutOption(client, 'early-active', { isActive: false })
  settings = await getPublicCheckInCheckoutSettings(client)
  assert.deepStrictEqual(settings.earlyCheckInOptions, [])
})

test('reorder rewrites display order and rejects stale id sets', async () => {
  const fake = new FakeDb()
  const client = asClient(fake)
  const first = await createCheckInCheckoutOption(client, {
    type: 'EARLY_CHECK_IN',
    durationMinutes: 60,
    label: 'First',
    pricePaise: 10000,
    isActive: true,
  })
  const second = await createCheckInCheckoutOption(client, {
    type: 'EARLY_CHECK_IN',
    durationMinutes: 90,
    label: 'Second',
    pricePaise: 20000,
    isActive: true,
  })
  const third = await createCheckInCheckoutOption(client, {
    type: 'EARLY_CHECK_IN',
    durationMinutes: 120,
    label: 'Third',
    pricePaise: 30000,
    isActive: true,
  })

  await expectCheckInError(
    () =>
      reorderCheckInCheckoutOptions(client, {
        type: 'EARLY_CHECK_IN',
        ids: [first.id, second.id],
      }),
    'REORDER_MISMATCH'
  )

  const reordered = await reorderCheckInCheckoutOptions(client, {
    type: 'EARLY_CHECK_IN',
    ids: [third.id, first.id, second.id],
  })
  assert.deepStrictEqual(
    reordered.map((option) => ({ id: option.id, sortOrder: option.sortOrder })),
    [
      { id: third.id, sortOrder: 0 },
      { id: first.id, sortOrder: 1 },
      { id: second.id, sortOrder: 2 },
    ]
  )
})

test('delete removes an option and reports missing ones', async () => {
  const fake = new FakeDb()
  const client = asClient(fake)
  const created = await createCheckInCheckoutOption(client, {
    type: 'LATE_CHECKOUT',
    durationMinutes: 120,
    label: 'Late checkout',
    pricePaise: 40000,
    isActive: true,
  })

  assert.deepStrictEqual(await deleteCheckInCheckoutOption(client, created.id), { deleted: true })
  const admin = await getAdminCheckInCheckoutSettings(client)
  assert.deepStrictEqual(admin.lateCheckoutOptions, [])
  await expectCheckInError(() => deleteCheckInCheckoutOption(client, created.id), 'OPTION_NOT_FOUND')
})

// ── request submission ─────────────────────────────────────────────────────

test('eligible booking submission prices from the database and builds WhatsApp details', async () => {
  const fake = new FakeDb()
  fake.bookings = [makeBooking()]
  fake.options = [
    makeOption({ id: 'early-90', durationMinutes: 90, pricePaise: 50000 }),
    makeOption({
      id: 'late-120',
      type: 'LATE_CHECKOUT',
      durationMinutes: 120,
      label: 'Late checkout',
      pricePaise: 60000,
      sortOrder: 1,
    }),
  ]
  const client = asClient(fake)

  const result = await submitCheckInCheckoutRequest(client, 'ah123456', {
    primaryPhone: '9876543210',
    earlyCheckInOptionId: 'early-90',
    lateCheckoutOptionId: 'late-120',
    note: 'Flight lands at 9 am',
  })

  assert.equal(result.request.bookingCode, 'AH123456')
  assert.equal(result.request.earlyCheckIn?.durationMinutes, 90)
  assert.equal(result.request.earlyCheckIn?.pricePaise, 50000)
  assert.equal(result.request.lateCheckout?.pricePaise, 60000)
  assert.equal(result.request.totalPricePaise, 110000)
  assert.equal(result.request.note, 'Flight lands at 9 am')

  assert.match(result.whatsAppMessage, /AURA HOMES — CHECK-IN \/ CHECK-OUT REQUEST/)
  assert.match(result.whatsAppMessage, /Booking ID: AH123456/)
  assert.match(result.whatsAppMessage, /Property: Aura Cozy Penthouse 1/)
  assert.match(result.whatsAppMessage, /Check-in: 10 Dec 2026 \(standard 2:00 pm\)/)
  assert.match(result.whatsAppMessage, /Check-out: 12 Dec 2026 \(standard 11:00 am\)/)
  assert.match(result.whatsAppMessage, /Guest: Asha Verma/)
  assert.match(result.whatsAppMessage, /Early check-in: Early check-in \(1.5 hours\) — ₹500/)
  assert.match(result.whatsAppMessage, /Late checkout: Late checkout \(2 hours\) — ₹600/)
  assert.match(result.whatsAppMessage, /Estimated extra charge: ₹1,100/)
  assert.match(result.whatsAppMessage, /Customer note: Flight lands at 9 am/)
  assert.match(result.whatsAppMessage, /subject to availability and admin confirmation/)
  assert.match(result.whatsAppMessage, /remain unchanged until AURA HOMES confirms/)

  assert.equal(result.recipient, '919000011111')
  assert.ok(result.whatsAppUrl?.startsWith('https://wa.me/919000011111?text='))
  assert.ok(result.whatsAppUrl?.includes(encodeURIComponent('Booking ID: AH123456')))
})

test('submission never trusts a client price and uses stored values only', async () => {
  const fake = new FakeDb()
  fake.bookings = [makeBooking()]
  fake.options = [makeOption({ id: 'early-90', pricePaise: 12345 })]
  const client = asClient(fake)

  // The input type has no price field at all; a stray value is ignored.
  const result = await submitCheckInCheckoutRequest(client, 'AH123456', {
    primaryPhone: '9876543210',
    earlyCheckInOptionId: 'early-90',
    lateCheckoutOptionId: null,
    note: null,
    ...({ pricePaise: 1 } as Record<string, unknown>),
  })

  assert.equal(result.request.totalPricePaise, 12345)
})

test('submission rejects mismatched phone and ineligible bookings', async () => {
  const fake = new FakeDb()
  fake.bookings = [makeBooking()]
  fake.options = [makeOption({ id: 'early-90' })]
  const client = asClient(fake)
  const base = {
    primaryPhone: '9876543210',
    earlyCheckInOptionId: 'early-90',
    lateCheckoutOptionId: null,
    note: null,
  }

  await expectCheckInError(
    () =>
      submitCheckInCheckoutRequest(client, 'AH123456', {
        ...base,
        primaryPhone: '9999999999',
      }),
    'UNAUTHORIZED'
  )

  fake.bookings = [makeBooking({ status: 'CANCELLED' })]
  await expectCheckInError(
    () => submitCheckInCheckoutRequest(client, 'AH123456', base),
    'BOOKING_NOT_ELIGIBLE'
  )

  fake.bookings = [makeBooking({ paymentStatus: 'REJECTED' })]
  await expectCheckInError(
    () => submitCheckInCheckoutRequest(client, 'AH123456', base),
    'BOOKING_NOT_ELIGIBLE'
  )

  fake.bookings = []
  await expectCheckInError(() => submitCheckInCheckoutRequest(client, 'NOPE', base), 'NOT_FOUND')
})

test('submission rejects duplicates, inactive options, wrong types and disabled requests', async () => {
  const fake = new FakeDb()
  fake.bookings = [makeBooking()]
  fake.options = [
    makeOption({ id: 'early-active' }),
    makeOption({ id: 'early-inactive', isActive: false }),
    makeOption({ id: 'late-active', type: 'LATE_CHECKOUT', label: 'Late checkout' }),
  ]
  const client = asClient(fake)
  const base = {
    primaryPhone: '9876543210',
    earlyCheckInOptionId: 'early-active',
    lateCheckoutOptionId: null,
    note: null,
  }

  await submitCheckInCheckoutRequest(client, 'AH123456', base)
  await expectCheckInError(
    () => submitCheckInCheckoutRequest(client, 'AH123456', base),
    'REQUEST_ALREADY_SUBMITTED'
  )

  fake.requests = []
  await expectCheckInError(
    () =>
      submitCheckInCheckoutRequest(client, 'AH123456', {
        ...base,
        earlyCheckInOptionId: 'early-inactive',
      }),
    'OPTION_UNAVAILABLE'
  )

  await expectCheckInError(
    () =>
      submitCheckInCheckoutRequest(client, 'AH123456', {
        ...base,
        earlyCheckInOptionId: 'late-active',
      }),
    'OPTION_UNAVAILABLE'
  )

  await expectCheckInError(
    () =>
      submitCheckInCheckoutRequest(client, 'AH123456', {
        ...base,
        earlyCheckInOptionId: null,
        lateCheckoutOptionId: null,
      }),
    'OPTION_REQUIRED'
  )

  await updateCheckInCheckoutSettings(client, {
    standardCheckInTime: '14:00',
    standardCheckOutTime: '11:00',
    earlyCheckInEnabled: false,
    lateCheckoutEnabled: false,
  })
  await expectCheckInError(
    () => submitCheckInCheckoutRequest(client, 'AH123456', base),
    'REQUESTS_DISABLED'
  )
})

// ── HTTP routes ─────────────────────────────────────────────────────────────

const [{ default: adminRouter }, controllers, adminAuth] = await Promise.all([
  import('../src/routes/admin.js'),
  import('../src/controllers/checkInCheckoutController.js'),
  import('../src/lib/adminAuth.js'),
])

const adminConfig = adminAuth.adminConfig(process.env) as AdminConfig
const sessionHeaders = (): Record<string, string> => ({
  Cookie: adminAuth.sessionCookie(adminAuth.ADMIN_COOKIE_NAME, adminAuth.issueSession(adminConfig), adminConfig),
})

test('admin routes require an admin session and the CSRF header', async () => {
  const guardApp = express()
  guardApp.use(express.json())
  guardApp.use('/api/admin', adminRouter)
  const server = createServer(guardApp)
  await new Promise<void>((resolve) => server.listen(0, resolve))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/admin`

  try {
    const noSession = await fetch(`${base}/check-in-checkout-settings`)
    assert.equal(noSession.status, 401)

    const noCsrf = await fetch(`${base}/check-in-checkout-options`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...sessionHeaders() },
      body: JSON.stringify({ type: 'EARLY_CHECK_IN', durationHours: 1.5, label: 'Early', pricePaise: 50000 }),
    })
    assert.equal(noCsrf.status, 403)

    const noSessionMutate = await fetch(`${base}/check-in-checkout-options`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify({ type: 'EARLY_CHECK_IN', durationHours: 1.5, label: 'Early', pricePaise: 50000 }),
    })
    assert.equal(noSessionMutate.status, 401)
  } finally {
    server.closeAllConnections()
    server.close()
  }
})

test('public and admin handlers return the expected payloads through HTTP', async () => {
  const fake = new FakeDb()
  fake.bookings = [makeBooking()]
  const client = asClient(fake)

  const app = express()
  app.use(express.json())
  app.get('/api/check-in-checkout', controllers.makePublicCheckInCheckoutSettingsHandler(client))
  app.post(
    '/api/check-in-checkout/requests/:code',
    controllers.makeSubmitCheckInCheckoutRequestHandler(client)
  )
  app.get(
    '/api/admin/check-in-checkout-settings',
    controllers.makeAdminGetCheckInCheckoutSettingsHandler(client)
  )
  app.put(
    '/api/admin/check-in-checkout-settings',
    controllers.makeAdminUpdateCheckInCheckoutSettingsHandler(client)
  )
  app.post(
    '/api/admin/check-in-checkout-options',
    controllers.makeAdminCreateCheckInCheckoutOptionHandler(client)
  )
  app.put(
    '/api/admin/check-in-checkout-options/reorder',
    controllers.makeAdminReorderCheckInCheckoutOptionsHandler(client)
  )
  app.patch(
    '/api/admin/check-in-checkout-options/:id',
    controllers.makeAdminUpdateCheckInCheckoutOptionHandler(client)
  )
  app.delete(
    '/api/admin/check-in-checkout-options/:id',
    controllers.makeAdminDeleteCheckInCheckoutOptionHandler(client)
  )

  const server = createServer(app)
  await new Promise<void>((resolve) => server.listen(0, resolve))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

  try {
    const settingsResponse = await fetch(`${base}/api/check-in-checkout`)
    assert.equal(settingsResponse.status, 200)
    const settingsBody = (await settingsResponse.json()) as any
    assert.equal(settingsBody.settings.standardCheckInTime, '14:00')
    assert.deepStrictEqual(settingsBody.settings.earlyCheckInOptions, [])

    const settingsPut = await fetch(`${base}/api/admin/check-in-checkout-settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        standardCheckInTime: '13:00',
        standardCheckOutTime: '10:00',
        earlyCheckInEnabled: true,
        lateCheckoutEnabled: true,
      }),
    })
    assert.equal(settingsPut.status, 200)
    const settingsPutBody = (await settingsPut.json()) as any
    assert.equal(settingsPutBody.settings.standardCheckInTime, '13:00')

    const createResponse = await fetch(`${base}/api/admin/check-in-checkout-options`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'EARLY_CHECK_IN',
        durationHours: 1.5,
        label: 'Early check-in',
        pricePaise: 50000,
      }),
    })
    assert.equal(createResponse.status, 201)
    const created = ((await createResponse.json()) as any).option
    assert.equal(created.durationMinutes, 90)
    assert.equal(created.durationHours, 1.5)
    assert.equal(created.isActive, true)

    const updateResponse = await fetch(
      `${base}/api/admin/check-in-checkout-options/${created.id}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pricePaise: 55000 }),
      }
    )
    assert.equal(updateResponse.status, 200)
    assert.equal(((await updateResponse.json()) as any).option.pricePaise, 55000)

    const submitResponse = await fetch(`${base}/api/check-in-checkout/requests/AH123456`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        primaryPhone: '9876543210',
        earlyCheckInOptionId: created.id,
      }),
    })
    assert.equal(submitResponse.status, 201)
    const submitBody = (await submitResponse.json()) as any
    assert.equal(submitBody.request.totalPricePaise, 55000)
    assert.match(submitBody.whatsAppMessage, /Booking ID: AH123456/)
    assert.ok(submitBody.whatsAppUrl.startsWith('https://wa.me/919000011111?text='))

    const reorderResponse = await fetch(
      `${base}/api/admin/check-in-checkout-options/reorder`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'EARLY_CHECK_IN', ids: [created.id] }),
      }
    )
    assert.equal(reorderResponse.status, 200)
    assert.deepStrictEqual(((await reorderResponse.json()) as any).options.map((o: any) => o.id), [
      created.id,
    ])

    const deleteResponse = await fetch(
      `${base}/api/admin/check-in-checkout-options/${created.id}`,
      { method: 'DELETE' }
    )
    assert.equal(deleteResponse.status, 200)
    assert.deepStrictEqual(await deleteResponse.json(), { deleted: true })

    const missingSubmit = await fetch(`${base}/api/check-in-checkout/requests/UNKNOWN`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        primaryPhone: '9876543210',
        earlyCheckInOptionId: 'missing',
      }),
    })
    assert.equal(missingSubmit.status, 404)
  } finally {
    server.closeAllConnections()
    server.close()
  }
})
