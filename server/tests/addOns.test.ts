import { test } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { PrismaClient } from '../src/generated/prisma/client.js'
import {
  parseAddOnCategoryCreate,
  parseAddOnCategoryUpdate,
  parseAddOnCreate,
  parseAddOnOrder,
  parseAddOnQuoteAccept,
  parseAddOnQuotePayment,
  parseAddOnReorder,
  parseAddOnUpdate,
  parseAdminAddOnQuote,
  parseAdminAddOnService,
} from '../src/lib/addOnValidation.js'
import {
  AddOnError,
  acceptAddOnPayment,
  acceptAddOnQuote,
  acceptAddOnQuotePayment,
  buildAddOnWhatsAppMessage,
  createAddOn,
  createAddOnCategory,
  deleteAddOn,
  deleteAddOnCategory,
  getPublicAddOnOrder,
  listAdminAddOnCategories,
  listAdminAddOnOrders,
  listAdminAddOns,
  listPublicAddOnCatalogue,
  quoteAddOnOrder,
  rejectAddOnPayment,
  rejectAddOnQuotePayment,
  reorderAddOns,
  resetAddOnImage,
  submitAddOnOrder,
  submitAddOnQuotePayment,
  updateAddOn,
  updateAddOnCategory,
  updateAddOnServiceStatus,
} from '../src/services/addOnService.js'

process.env.DATABASE_URL ??= 'postgresql://test:test@127.0.0.1:5432/aura_homes_test'
process.env.AURA_WHATSAPP_NUMBER = '+91 90000 11111'
process.env.NODE_ENV = 'development'

// ── in-memory Prisma stand-in ───────────────────────────────────────────────

function sortRows(rows: any[], orderBy: any): any[] {
  if (!orderBy) return [...rows]
  const clauses = Array.isArray(orderBy) ? orderBy : [orderBy]
  return [...rows].sort((left, right) => {
    for (const clause of clauses) {
      for (const [key, direction] of Object.entries(clause as Record<string, 'asc' | 'desc'>)) {
        const leftValue = left[key]
        const rightValue = right[key]
        if (leftValue === rightValue) continue
        let comparison: number
        if (leftValue instanceof Date && rightValue instanceof Date) {
          comparison = leftValue.getTime() - rightValue.getTime()
        } else if (typeof leftValue === 'number' && typeof rightValue === 'number') {
          comparison = leftValue - rightValue
        } else {
          comparison = String(leftValue ?? '').localeCompare(String(rightValue ?? ''))
        }
        return direction === 'desc' ? -comparison : comparison
      }
    }
    return 0
  })
}

const DEFAULT_SETTINGS = {
  id: 'single',
  standardCheckInTime: '14:00',
  standardCheckOutTime: '11:00',
  earlyCheckInEnabled: true,
  lateCheckoutEnabled: true,
}

class FakeDb {
  addOns: any[] = []
  categories: any[] = []
  orders: any[] = []
  checkInRequests: any[] = []
  options: any[] = []
  settings: any | null = null
  nextId = 1

  private stamp(): Date {
    return new Date(`2026-06-${String(this.nextId).padStart(2, '0')}T00:00:00.000Z`)
  }

  private matches(where: Record<string, any> | undefined, row: Record<string, any>): boolean {
    if (!where) return true
    return Object.entries(where).every(([key, condition]) => {
      const value = row[key]
      if (key === 'addOns' && condition?.some) {
        return this.addOns.some(
          (addOn) => addOn.categoryId === row.id && this.matches(condition.some, addOn)
        )
      }
      if (
        condition !== null &&
        typeof condition === 'object' &&
        !(condition instanceof Date)
      ) {
        if ('in' in condition) return (condition.in as unknown[]).includes(value)
        if ('not' in condition) return value !== condition.not
        if ('equals' in condition) {
          const expected = condition.equals
          const actual =
            condition.mode === 'insensitive' &&
            typeof expected === 'string' &&
            typeof value === 'string'
              ? value.toLowerCase()
              : value
          const target =
            condition.mode === 'insensitive' && typeof expected === 'string'
              ? expected.toLowerCase()
              : expected
          return actual === target
        }
        return true
      }
      if (condition === null) return value === null || value === undefined
      return value === condition
    })
  }

  private attachAddOn(row: any) {
    const usage = this.orders.reduce(
      (total, order) =>
        total +
        (order.items ?? []).filter((item: any) => item.addOnId === row.id).length,
      0
    )
    return { ...row, _count: { orderItems: usage } }
  }

  private attachOrder(row: any) {
    return { ...row, items: [...(row.items ?? [])] }
  }

  addOnCategory: any = {
    findMany: async ({ where, orderBy }: any = {}) =>
      sortRows(
        this.categories.filter((row) => this.matches(where, row)),
        orderBy
      ).map((row) => ({ ...row })),
    findFirst: async ({ where, orderBy }: any = {}) =>
      sortRows(
        this.categories.filter((row) => this.matches(where, row)),
        orderBy
      ).map((row) => ({ ...row }))[0] ?? null,
    findUnique: async ({ where }: any) => {
      const row = this.categories.find((item) => this.matches(where, item))
      return row ? { ...row } : null
    },
    create: async ({ data }: any) => {
      const row = { id: `cat-${this.nextId++}`, ...data }
      this.categories.push(row)
      return { ...row }
    },
    update: async ({ where, data }: any) => {
      const row = this.categories.find((item) => this.matches(where, item))
      if (!row) throw new Error('category missing')
      Object.assign(row, data)
      return { ...row }
    },
    delete: async ({ where }: any) => {
      const index = this.categories.findIndex((item) => this.matches(where, item))
      if (index < 0) throw new Error('category missing')
      const [row] = this.categories.splice(index, 1)
      return row
    },
  }

  addOn: any = {
    findMany: async ({ where, orderBy }: any = {}) =>
      sortRows(
        this.addOns.filter((row) => this.matches(where, row)),
        orderBy
      ).map((row) => this.attachAddOn(row)),
    findFirst: async ({ where, orderBy }: any = {}) =>
      sortRows(
        this.addOns.filter((row) => this.matches(where, row)),
        orderBy
      ).map((row) => this.attachAddOn(row))[0] ?? null,
    findUnique: async ({ where }: any) => {
      const row = this.addOns.find((item) => this.matches(where, item))
      return row ? this.attachAddOn(row) : null
    },
    create: async ({ data }: any) => {
      const now = this.stamp()
      const row = {
        id: `addon-${this.nextId++}`,
        imageUrl: '',
        imageStorageKey: null,
        categoryId: null,
        deletedAt: null,
        createdAt: now,
        updatedAt: now,
        ...data,
      }
      this.addOns.push(row)
      return this.attachAddOn(row)
    },
    update: async ({ where, data }: any) => {
      const row = this.addOns.find((item) => this.matches(where, item))
      if (!row) throw new Error('add-on missing')
      Object.assign(row, data, { updatedAt: this.stamp() })
      return this.attachAddOn(row)
    },
    updateMany: async ({ where, data }: any) => {
      let count = 0
      for (const row of this.addOns) {
        if (this.matches(where, row)) {
          Object.assign(row, data, { updatedAt: this.stamp() })
          count += 1
        }
      }
      return { count }
    },
    delete: async ({ where }: any) => {
      const index = this.addOns.findIndex((item) => this.matches(where, item))
      if (index < 0) throw new Error('add-on missing')
      const [row] = this.addOns.splice(index, 1)
      return row
    },
  }

  addOnOrder: any = {
    findUnique: async ({ where }: any) => {
      const row = this.orders.find((order) => this.matches(where, order))
      return row ? this.attachOrder(row) : null
    },
    findFirst: async ({ where }: any) => {
      const row = this.orders.find((order) => {
        if (!where) return true
        if (where.OR) {
          return where.OR.some((clause: any) =>
            Object.entries(clause).every(([key, value]) => order[key] === value)
          )
        }
        return this.matches(where, order)
      })
      return row ? this.attachOrder(row) : null
    },
    findMany: async ({ where, orderBy }: any = {}) =>
      sortRows(
        this.orders.filter((order) => this.matches(where, order)),
        orderBy
      ).map((order) => this.attachOrder(order)),
    create: async ({ data }: any) => {
      const now = this.stamp()
      const { items, ...rest } = data
      const orderId = `order-${this.nextId++}`
      const orderItems = (items?.create ?? []).map((item: any, index: number) => ({
        id: `item-${this.nextId++}`,
        orderId,
        createdAt: new Date(now.getTime() + index),
        ...item,
      }))
      const row = {
        id: orderId,
        bookingId: null,
        bookingCode: null,
        propertyName: null,
        checkIn: null,
        checkOut: null,
        guestName: null,
        quoteAmountPaise: 0,
        utr: null,
        paymentSubmittedAt: null,
        paymentAcceptedAt: null,
        paymentRejectedAt: null,
        paymentRejectionMessage: null,
        serviceNote: null,
        approvedAt: null,
        rejectedAt: null,
        startedAt: null,
        completedAt: null,
        quoteMessage: null,
        quotedAt: null,
        quoteAcceptedAt: null,
        quoteRejectedAt: null,
        quoteUtr: null,
        quotePaymentStatus: null,
        quotePaymentSubmittedAt: null,
        quotePaymentAcceptedAt: null,
        quotePaymentRejectedAt: null,
        quotePaymentRejectionMessage: null,
        whatsAppMessage: null,
        createdAt: now,
        updatedAt: now,
        ...rest,
        items: orderItems,
      }
      this.orders.push(row)
      return this.attachOrder(row)
    },
    update: async ({ where, data }: any) => {
      const row = this.orders.find((order) => this.matches(where, order))
      if (!row) throw new Error('order missing')
      Object.assign(row, data, { updatedAt: this.stamp() })
      return this.attachOrder(row)
    },
  }

  checkInCheckoutRequest: any = {
    findUnique: async ({ where }: any) => {
      const row = this.checkInRequests.find((request) => this.matches(where, request))
      return row ? { ...row } : null
    },
    create: async ({ data }: any) => {
      const row = {
        id: `request-${this.nextId++}`,
        createdAt: this.stamp(),
        ...data,
      }
      this.checkInRequests.push(row)
      return { ...row }
    },
  }

  checkInCheckoutOption: any = {
    findUnique: async ({ where }: any) => {
      const row = this.options.find((option) => this.matches(where, option))
      return row ? { ...row } : null
    },
  }

  checkInCheckoutSettings: any = {
    findUnique: async () => (this.settings ? { ...this.settings } : null),
    upsert: async () => {
      this.settings = { ...DEFAULT_SETTINGS }
      return { ...this.settings }
    },
  }

  $transaction = async (run: (tx: FakeDb) => Promise<unknown>) => run(this)
}

function asClient(fake: FakeDb): PrismaClient {
  return fake as unknown as PrismaClient
}

function addCategory(fake: FakeDb, name: string, sortOrder = fake.categories.length) {
  const row = { id: `cat-${fake.nextId++}`, name, sortOrder }
  fake.categories.push(row)
  return row
}

function addAddOn(fake: FakeDb, overrides: Record<string, unknown> = {}) {
  const now = new Date('2026-01-01T00:00:00.000Z')
  const row = {
    id: `addon-${fake.nextId++}`,
    name: 'Airport pickup',
    description: 'One-way pickup for two guests.',
    categoryId: null,
    category: 'Transport',
    pricePaise: 150000,
    imageUrl: '',
    imageStorageKey: null,
    isActive: true,
    maxQuantity: 2,
    sortOrder: fake.addOns.length,
    deletedAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
  fake.addOns.push(row)
  return row
}

function addOption(fake: FakeDb, overrides: Record<string, unknown> = {}) {
  const row = {
    id: `option-${fake.nextId++}`,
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
  fake.options.push(row)
  return row
}

function orderInput(overrides: Record<string, unknown> = {}) {
  return {
    customerName: 'Asha Verma',
    phone: '9876543210',
    items: [],
    earlyCheckInOptionId: null,
    lateCheckoutOptionId: null,
    customRequirements: null,
    utr: null,
    ...overrides,
  } as any
}

async function expectAddOnError(run: () => Promise<unknown>, code: string) {
  await assert.rejects(run, (error: unknown) => {
    assert.ok(error instanceof AddOnError, 'expected AddOnError')
    assert.equal(error.code, code)
    return true
  })
}

// ── validation ──────────────────────────────────────────────────────────────

test('catalogue validation trims, limits and rejects invalid prices or quantities', () => {
  const parsed = parseAddOnCreate({
    name: '  Airport pickup  ',
    description: '  One way  ',
    categoryId: 'cat-1',
    pricePaise: 150000,
    maxQuantity: 4,
    isActive: true,
  })
  assert.equal(parsed.ok, true)
  if (parsed.ok) {
    assert.equal(parsed.value.name, 'Airport pickup')
    assert.equal(parsed.value.description, 'One way')
    assert.equal(parsed.value.categoryId, 'cat-1')
    assert.equal(parsed.value.maxQuantity, 4)
  }

  assert.equal(parseAddOnCreate({ name: '', pricePaise: 100 }).ok, false)
  assert.equal(parseAddOnCreate({ name: 'Bad', pricePaise: 12.5 }).ok, false)
  assert.equal(parseAddOnCreate({ name: 'Bad', pricePaise: 100, maxQuantity: 0 }).ok, false)
  assert.equal(parseAddOnCreate({ name: 'Bad', pricePaise: 100, categoryId: '' }).ok, true)
  assert.equal(parseAddOnUpdate({}).ok, false)
  const unassigned = parseAddOnUpdate({ categoryId: '  ' })
  assert.equal(unassigned.ok, true)
  if (unassigned.ok) assert.equal(unassigned.value.categoryId, null)
  assert.equal(parseAddOnReorder({ ids: ['a', 'a'] }).ok, false)
  assert.equal(parseAddOnReorder({ ids: ['a', 'b'] }).ok, true)

  assert.equal(parseAddOnCategoryCreate({ name: '  Electronics  ' }).ok, true)
  assert.equal(parseAddOnCategoryCreate({ name: '   ' }).ok, false)
  assert.equal(parseAddOnCategoryCreate({ name: 'Electronics', sortOrder: -1 }).ok, false)
  assert.equal(parseAddOnCategoryUpdate({}).ok, false)
  assert.equal(parseAddOnCategoryUpdate({ name: 'Gadgets' }).ok, true)
})

test('order validation requires only customer name and Indian phone (no booking ID)', () => {
  assert.equal(parseAddOnOrder({}).ok, false)
  assert.equal(parseAddOnOrder({ customerName: 'Asha Verma' }).ok, false)
  assert.equal(parseAddOnOrder({ phone: '9876543210' }).ok, false)
  assert.equal(
    parseAddOnOrder({
      customerName: 'Asha Verma',
      phone: '9876543210',
      items: [{ addOnId: 'a', quantity: 1 }, { addOnId: 'a', quantity: 2 }],
    }).ok,
    false
  )
  assert.equal(
    parseAddOnOrder({
      customerName: 'Asha Verma',
      phone: '9876543210',
      items: [{ addOnId: 'a', quantity: 0 }],
    }).ok,
    false
  )
  assert.equal(
    parseAddOnOrder({
      customerName: 'Asha Verma',
      phone: '9876543210',
      items: [],
      customRequirements: 'Need a celebration setup.',
      utr: 'short',
    }).ok,
    false
  )

  const customOnly = parseAddOnOrder({
    name: '  Asha Verma  ',
    primaryPhone: '98765 43210',
    items: [],
    customRequirements: '  Need a celebration setup.  ',
  })
  assert.equal(customOnly.ok, true)
  if (customOnly.ok) {
    assert.equal(customOnly.value.customerName, 'Asha Verma')
    assert.equal(customOnly.value.phone, '98765 43210')
    assert.equal(customOnly.value.customRequirements, 'Need a celebration setup.')
    assert.equal(customOnly.value.utr, null)
    assert.equal('bookingCode' in customOnly.value, false)
  }

  const withUtr = parseAddOnOrder({
    customerName: 'Asha Verma',
    phone: '9876543210',
    items: [{ addOnId: 'a', quantity: 1 }],
    utr: ' 408216918253 ',
  })
  assert.equal(withUtr.ok, true)
  if (withUtr.ok) assert.equal(withUtr.value.utr, '408216918253')

  assert.equal(parseAddOnQuoteAccept({ phone: '123' }).ok, false)
  assert.equal(parseAddOnQuoteAccept({ primaryPhone: '9876543210' }).ok, true)
  assert.equal(parseAddOnQuotePayment({ phone: '9876543210', utr: 'x' }).ok, false)
  assert.equal(parseAdminAddOnQuote({ amountPaise: 0 }).ok, false)
  assert.equal(parseAdminAddOnQuote({ amountPaise: 250000, message: '  Quote  ' }).ok, true)
  assert.equal(parseAdminAddOnService({ status: 'NOPE' }).ok, false)
  assert.equal(parseAdminAddOnService({ status: 'APPROVED' }).ok, true)
})

// ── dynamic categories ──────────────────────────────────────────────────────

test('category CRUD prevents duplicates, syncs rename and never deletes add-ons', async () => {
  const fake = new FakeDb()
  const client = asClient(fake)
  const category = await createAddOnCategory(client, { name: 'Electronics' })
  const addOn = await createAddOn(client, {
    name: 'Portable speaker',
    description: 'Bluetooth speaker',
    categoryId: category.id,
    pricePaise: 200000,
    isActive: true,
    maxQuantity: null,
  })
  assert.equal(addOn.categoryId, category.id)
  assert.equal(addOn.category, 'Electronics')

  await expectAddOnError(
    () => createAddOnCategory(client, { name: 'electronics' }),
    'CATEGORY_EXISTS'
  )
  // Renaming to a brand-new name succeeds and syncs add-ons.
  const renamed = await updateAddOnCategory(client, category.id, { name: 'Gadgets' })
  assert.equal(renamed.name, 'Gadgets')
  assert.equal(fake.addOns[0].category, 'Gadgets')

  const second = await createAddOnCategory(client, { name: 'Decorations' })
  await expectAddOnError(
    () => updateAddOnCategory(client, second.id, { name: 'gAdGeTs' }),
    'CATEGORY_EXISTS'
  )

  const removed = await deleteAddOnCategory(client, category.id)
  assert.deepEqual(removed, { deleted: true, reassignedCount: 1 })
  assert.equal(fake.addOns.length, 1)
  assert.equal(fake.addOns[0].categoryId, null)
  assert.equal(fake.addOns[0].category, null)
  assert.equal((await listAdminAddOns(client))[0].name, 'Portable speaker')
})

test('public categories include only categories with active add-ons, ordered by sortOrder', async () => {
  const fake = new FakeDb()
  const client = asClient(fake)
  assert.deepEqual((await listPublicAddOnCatalogue(client)).categories, [])

  const decorations = addCategory(fake, 'Decorations', 0)
  const gadgets = addCategory(fake, 'Gadgets', 1)
  const electronics = addCategory(fake, 'Electronics', 2)
  addAddOn(fake, { categoryId: decorations.id, category: 'Decorations', isActive: true })
  addAddOn(fake, { categoryId: gadgets.id, category: 'Gadgets', isActive: false })
  addAddOn(fake, {
    categoryId: electronics.id,
    category: 'Electronics',
    isActive: true,
    deletedAt: new Date('2026-02-01T00:00:00.000Z'),
  })
  addAddOn(fake, { categoryId: null, category: null, isActive: true })

  const catalogue = await listPublicAddOnCatalogue(client)
  assert.deepEqual(
    catalogue.categories.map((item) => item.name),
    ['Decorations']
  )
  assert.equal(catalogue.addOns.length, 2)
  assert.equal((await listAdminAddOnCategories(client)).length, 3)

  fake.addOns[1].isActive = true
  const withTwo = await listPublicAddOnCatalogue(client)
  assert.deepEqual(
    withTwo.categories.map((item) => item.name),
    ['Decorations', 'Gadgets']
  )
})

test('add-on creation validates categoryId and legacy labels stay intact', async () => {
  const fake = new FakeDb()
  const client = asClient(fake)
  const category = addCategory(fake, 'Electronics')

  await expectAddOnError(
    () =>
      createAddOn(client, {
        name: 'Speaker',
        description: '',
        categoryId: 'missing-cat',
        pricePaise: 100000,
        isActive: true,
        maxQuantity: null,
      }),
    'CATEGORY_NOT_FOUND'
  )

  const legacy = addAddOn(fake, { categoryId: null, category: 'Vintage' })
  const updated = await updateAddOn(client, legacy.id, { pricePaise: 175000 })
  assert.equal(updated.category, 'Vintage')
  assert.equal(updated.categoryId, null)

  const reassigned = await updateAddOn(client, legacy.id, { categoryId: category.id })
  assert.equal(reassigned.categoryId, category.id)
  assert.equal(reassigned.category, 'Electronics')
})

// ── catalogue CRUD ──────────────────────────────────────────────────────────

test('catalogue CRUD exposes inactive rows to admins but only active rows publicly', async () => {
  const fake = new FakeDb()
  const client = asClient(fake)
  const category = addCategory(fake, 'Transport')

  const first = await createAddOn(client, {
    name: 'Airport pickup',
    description: 'One way',
    categoryId: category.id,
    pricePaise: 150000,
    isActive: true,
    maxQuantity: 2,
  })
  const second = await createAddOn(client, {
    name: 'Celebration setup',
    description: 'Decorations',
    categoryId: null,
    pricePaise: 250000,
    isActive: false,
    maxQuantity: null,
  })

  assert.equal(first.sortOrder, 0)
  assert.equal(second.sortOrder, 1)
  assert.equal((await listPublicAddOnCatalogue(client)).addOns.map((item) => item.id).join(','), first.id)
  assert.equal((await listAdminAddOns(client)).length, 2)

  await updateAddOn(client, first.id, { pricePaise: 175000, isActive: false })
  assert.deepEqual((await listPublicAddOnCatalogue(client)).addOns, [])
  assert.deepEqual((await listPublicAddOnCatalogue(client)).categories, [])

  const reordered = await reorderAddOns(client, [second.id, first.id])
  assert.deepEqual(
    reordered.map((item) => ({ id: item.id, sortOrder: item.sortOrder })),
    [
      { id: second.id, sortOrder: 0 },
      { id: first.id, sortOrder: 1 },
    ]
  )
  await expectAddOnError(() => reorderAddOns(client, [second.id]), 'REORDER_MISMATCH')
})

test('unused add-ons delete permanently; used add-ons archive without touching snapshots', async () => {
  const fake = new FakeDb()
  const client = asClient(fake)
  const unused = addAddOn(fake, { name: 'Unused' })
  const used = addAddOn(fake, { name: 'Used' })
  fake.orders.push({
    id: 'order-existing',
    items: [
      {
        id: 'item-existing',
        addOnId: used.id,
        name: 'Used',
        unitPricePaise: 150000,
        quantity: 1,
        lineTotalPaise: 150000,
        createdAt: new Date(),
      },
    ],
  })

  assert.deepEqual(await deleteAddOn(client, unused.id), { deleted: true, archived: false })
  assert.equal(fake.addOns.length, 1)

  assert.deepEqual(await deleteAddOn(client, used.id), { deleted: true, archived: true })
  assert.equal(fake.addOns[0].deletedAt instanceof Date, true)
  assert.equal(fake.addOns[0].isActive, false)
  assert.equal(fake.orders[0].items[0].name, 'Used')
  assert.equal(fake.orders[0].items[0].unitPricePaise, 150000)
  assert.equal(fake.orders[0].items[0].lineTotalPaise, 150000)
  await expectAddOnError(() => resetAddOnImage(client, {} as any, used.id), 'ADDON_NOT_FOUND')
})

// ── standalone order submission ─────────────────────────────────────────────

test('standalone submission needs only name and phone, snapshots server prices and no booking', async () => {
  const fake = new FakeDb()
  const addOn = addAddOn(fake, { category: 'Transport' })
  const client = asClient(fake)

  await expectAddOnError(
    () =>
      submitAddOnOrder(
        client,
        orderInput({ items: [{ addOnId: addOn.id, quantity: 2 }], utr: null })
      ),
    'UTR_REQUIRED'
  )

  const result = await submitAddOnOrder(
    client,
    orderInput({
      phone: '+91 98765 43210',
      items: [{ addOnId: addOn.id, quantity: 2 }],
      utr: '408216918253',
    })
  )

  assert.match(result.order.reference, /^PAY-[0-9A-F]{16}$/)
  assert.equal(result.order.customerName, 'Asha Verma')
  assert.equal(result.order.standalone, true)
  assert.equal(result.order.bookingCode, null)
  assert.equal(result.order.propertyName, null)
  assert.equal(result.order.checkIn, null)
  assert.equal(result.order.checkOut, null)
  assert.equal(result.order.itemsTotalPaise, 300000)
  assert.equal(result.order.totalPaise, 300000)
  assert.equal(result.order.paymentStatus, 'PENDING')
  assert.equal(result.order.serviceStatus, 'PENDING_REVIEW')
  assert.equal(result.order.requiresQuotation, false)
  assert.equal(result.order.items[0].name, 'Airport pickup')
  assert.equal(result.order.items[0].unitPricePaise, 150000)
  assert.equal(result.order.items[0].lineTotalPaise, 300000)
  assert.equal(result.order.items[0].quantity, 2)
  assert.equal(result.order.phone, undefined)
  assert.equal(result.order.utr, undefined)
  assert.equal(fake.checkInRequests.length, 0)

  addOn.name = 'Renamed later'
  addOn.pricePaise = 999999
  const adminOrders = await listAdminAddOnOrders(client)
  assert.equal(adminOrders[0].items[0].name, 'Airport pickup')
  assert.equal(adminOrders[0].items[0].unitPricePaise, 150000)
  assert.equal(adminOrders[0].phone, '9876543210')
  assert.equal(adminOrders[0].utr, '408216918253')

  assert.match(result.whatsAppMessage, /Customer: Asha Verma/)
  assert.match(result.whatsAppMessage, /Phone: 9876543210/)
  assert.doesNotMatch(result.whatsAppMessage, /Booking ID:/)
  assert.match(result.whatsAppMessage, /Airport pickup/)
  assert.match(result.whatsAppMessage, /408216918253/)
  assert.ok(result.whatsAppUrl?.startsWith('https://wa.me/919000011111?text='))
})

test('multiple standalone orders are allowed and UTRs cannot be reused', async () => {
  const fake = new FakeDb()
  const addOn = addAddOn(fake, { maxQuantity: 1 })
  const client = asClient(fake)

  await expectAddOnError(
    () =>
      submitAddOnOrder(
        client,
        orderInput({
          items: [{ addOnId: addOn.id, quantity: 2 }],
          utr: '408216918253',
        })
      ),
    'QUANTITY_EXCEEDED'
  )

  await expectAddOnError(
    () =>
      submitAddOnOrder(
        client,
        orderInput({
          items: [{ addOnId: addAddOn(fake, { isActive: false }).id, quantity: 1 }],
          utr: '408216918253',
        })
      ),
    'ADDON_UNAVAILABLE'
  )

  const first = await submitAddOnOrder(
    client,
    orderInput({ customerName: 'Airbnb Guest', items: [{ addOnId: addOn.id, quantity: 1 }], utr: '408216918253' })
  )
  const second = await submitAddOnOrder(
    client,
    orderInput({ customerName: 'Another Guest', items: [{ addOnId: addOn.id, quantity: 1 }], utr: '508216918253' })
  )
  assert.notEqual(first.order.reference, second.order.reference)
  assert.equal(fake.orders.length, 2)

  await expectAddOnError(
    () =>
      submitAddOnOrder(
        client,
        orderInput({ items: [{ addOnId: addOn.id, quantity: 1 }], utr: '408216918253' })
      ),
    'DUPLICATE_UTR'
  )
})

test('custom-only requests create no payment due and enter the quotation workflow', async () => {
  const fake = new FakeDb()
  const client = asClient(fake)

  const result = await submitAddOnOrder(
    client,
    orderInput({ customRequirements: 'Need a birthday cake and decoration.' })
  )

  assert.equal(result.order.itemsTotalPaise, 0)
  assert.equal(result.order.totalPaise, 0)
  assert.equal(result.order.paymentStatus, 'PENDING')
  assert.equal(result.order.utr, undefined)
  assert.equal(result.order.requiresQuotation, true)
  assert.equal(result.order.quoteStatus, 'REQUESTED')
  assert.equal(result.order.customRequirements, 'Need a birthday cake and decoration.')
  assert.match(result.whatsAppMessage, /Quotation notice/)
  assert.match(result.whatsAppMessage, /birthday cake/)
  assert.doesNotMatch(result.whatsAppMessage, /UTR:/)
})

test('early check-in and late checkout are priced requests pending manual admin approval', async () => {
  const fake = new FakeDb()
  const early = addOption(fake, { id: 'early-1', type: 'EARLY_CHECK_IN' })
  const late = addOption(fake, {
    id: 'late-1',
    type: 'LATE_CHECKOUT',
    label: 'Late checkout',
    durationMinutes: 120,
    pricePaise: 60000,
  })
  const client = asClient(fake)

  const result = await submitAddOnOrder(
    client,
    orderInput({
      earlyCheckInOptionId: early.id,
      lateCheckoutOptionId: late.id,
      utr: '408216918253',
    })
  )

  assert.equal(result.order.itemsTotalPaise, 110000)
  assert.equal(result.order.items.length, 2)
  assert.equal(result.order.items[0].kind, 'EARLY_CHECK_IN')
  assert.equal(result.order.items[0].durationMinutes, 90)
  assert.equal(result.order.items[1].kind, 'LATE_CHECKOUT')
  assert.equal(result.order.items[1].durationMinutes, 120)
  assert.equal(result.order.serviceStatus, 'PENDING_REVIEW')
  // Requests only: no booking or CheckInCheckoutRequest is created or modified.
  assert.equal(fake.checkInRequests.length, 0)
  assert.match(result.whatsAppMessage, /subject to availability and manual admin confirmation/)

  fake.settings = { ...DEFAULT_SETTINGS, earlyCheckInEnabled: false }
  await expectAddOnError(
    () =>
      submitAddOnOrder(
        client,
        orderInput({ earlyCheckInOptionId: early.id, utr: '508216918253' })
      ),
    'REQUESTS_DISABLED'
  )
})

test('historical booking-linked orders keep booking details in WhatsApp messages', () => {
  const message = buildAddOnWhatsAppMessage({
    reference: 'PAY-0123456789ABCDEF',
    customerName: 'Asha Verma',
    primaryPhone: '9876543210',
    bookingCode: 'AH123456',
    propertyName: 'Aura Cozy Penthouse 1',
    checkIn: new Date('2026-12-10T00:00:00.000Z'),
    checkOut: new Date('2026-12-12T00:00:00.000Z'),
    guestName: 'Asha Verma',
    items: [],
    itemsTotalPaise: 0,
    totalPaise: 0,
    paymentStatus: 'PENDING',
    quoteAmountPaise: 0,
    quoteStatus: 'NOT_REQUESTED',
    customRequirements: null,
    utr: null,
    quoteUtr: null,
    quotePaymentStatus: null,
  } as any)
  assert.match(message, /Customer: Asha Verma/)
  assert.match(message, /Booking ID: AH123456/)
  assert.match(message, /Property: Aura Cozy Penthouse 1/)
})

// ── quotations + payments ───────────────────────────────────────────────────

test('quotation, acceptance and quote payment are separate from the priced add-on payment', async () => {
  const fake = new FakeDb()
  const addOn = addAddOn(fake)
  const client = asClient(fake)

  const result = await submitAddOnOrder(
    client,
    orderInput({
      items: [{ addOnId: addOn.id, quantity: 1 }],
      customRequirements: 'Add a cake.',
      utr: '408216918253',
    })
  )
  const reference = result.order.reference

  const quoted = await quoteAddOnOrder(client, result.order.id, {
    amountPaise: 50000,
    message: 'Cake and decoration included.',
  })
  assert.equal(quoted.quoteStatus, 'QUOTED')
  assert.equal(quoted.quoteAmountPaise, 50000)
  assert.equal(quoted.totalPaise, 200000)
  assert.equal(quoted.paymentStatus, 'PENDING')

  await expectAddOnError(
    () => submitAddOnQuotePayment(client, reference, '9876543210', '608216918253'),
    'QUOTE_NOT_ACCEPTED'
  )

  const accepted = await acceptAddOnQuote(client, reference, '9876543210')
  assert.equal(accepted.quoteStatus, 'ACCEPTED')
  assert.equal(accepted.paymentStatus, 'PENDING')

  const paid = await submitAddOnQuotePayment(client, reference, '9876543210', '608216918253')
  assert.equal(paid.quotePaymentStatus, 'PENDING')
  assert.equal(paid.paymentStatus, 'PENDING')
  assert.equal(paid.utr, undefined)
  assert.equal(paid.quoteUtr, undefined)

  const adminOrder = (await listAdminAddOnOrders(client))[0]
  assert.equal(adminOrder.utr, '408216918253')
  assert.equal(adminOrder.quoteUtr, '608216918253')

  await expectAddOnError(
    () => submitAddOnQuotePayment(client, reference, '9876543210', '708216918253'),
    'QUOTE_PAYMENT_ALREADY_SUBMITTED'
  )

  const acceptedPayment = await acceptAddOnQuotePayment(client, adminOrder.id)
  assert.equal(acceptedPayment.quotePaymentStatus, 'ACCEPTED')
  assert.equal(acceptedPayment.paymentStatus, 'PENDING')

  await expectAddOnError(
    () => rejectAddOnQuotePayment(client, adminOrder.id, 'Nothing pending'),
    'QUOTE_PAYMENT_NOT_PENDING'
  )
  const afterRejectAttempt = (await listAdminAddOnOrders(client))[0]
  assert.equal(afterRejectAttempt.quotePaymentStatus, 'ACCEPTED')
  assert.equal(afterRejectAttempt.quotePaymentRejectionMessage, null)
})

test('admin payment and service statuses are independent and timed', async () => {
  const fake = new FakeDb()
  const addOn = addAddOn(fake)
  const client = asClient(fake)
  const result = await submitAddOnOrder(
    client,
    orderInput({ items: [{ addOnId: addOn.id, quantity: 1 }], utr: '408216918253' })
  )
  const id = result.order.id

  const accepted = await acceptAddOnPayment(client, id)
  assert.equal(accepted.paymentStatus, 'ACCEPTED')
  assert.ok(accepted.paymentAcceptedAt)
  assert.equal(accepted.serviceStatus, 'PENDING_REVIEW')

  const approved = await updateAddOnServiceStatus(client, id, {
    status: 'APPROVED',
    note: 'Confirmed with the guest.',
  })
  assert.equal(approved.serviceStatus, 'APPROVED')
  assert.equal(approved.serviceNote, 'Confirmed with the guest.')
  assert.ok(approved.approvedAt)
  assert.equal(approved.paymentStatus, 'ACCEPTED')

  const inProgress = await updateAddOnServiceStatus(client, id, { status: 'IN_PROGRESS', note: null })
  assert.ok(inProgress.startedAt)
  const completed = await updateAddOnServiceStatus(client, id, { status: 'COMPLETED', note: null })
  assert.ok(completed.completedAt)

  await expectAddOnError(() => rejectAddOnPayment(client, id, 'late'), 'PAYMENT_NOT_PENDING')
})

test('zero-total and unpaid quotation orders do not pretend a payment is due', async () => {
  const fake = new FakeDb()
  const client = asClient(fake)
  const result = await submitAddOnOrder(client, orderInput({ customRequirements: 'Only custom.' }))

  await expectAddOnError(() => acceptAddOnPayment(client, result.order.id), 'NO_PAYMENT_DUE')
  assert.match(buildAddOnWhatsAppMessage(fake.orders[0]), /No add-on payment|Quotation notice/)
})

test('public order lookup verifies phone ownership and returns the saved WhatsApp message', async () => {
  const fake = new FakeDb()
  const client = asClient(fake)
  const result = await submitAddOnOrder(
    client,
    orderInput({ customRequirements: 'Airport pickup quote please.' })
  )

  await expectAddOnError(
    () => getPublicAddOnOrder(client, result.order.reference, '9999999999'),
    'UNAUTHORIZED'
  )

  const lookup = await getPublicAddOnOrder(client, result.order.reference, '9876543210')
  assert.equal(lookup.order.reference, result.order.reference)
  assert.equal(lookup.order.customerName, 'Asha Verma')
  assert.match(lookup.whatsAppMessage, /Airport pickup quote please/)
  assert.ok(lookup.whatsAppUrl)
  assert.equal(lookup.order.utr, undefined)
})

// ── HTTP handlers ───────────────────────────────────────────────────────────

const controllers = await import('../src/controllers/addOnController.js')

test('public add-on HTTP handlers validate input and return the saved order and WhatsApp URL', async () => {
  const fake = new FakeDb()
  const category = addCategory(fake, 'Transport')
  const addOn = addAddOn(fake, { categoryId: category.id, category: 'Transport' })
  const client = asClient(fake)

  const app = express()
  app.use(express.json())
  app.get('/api/add-ons', controllers.makeListAddOnsHandler(client))
  app.post('/api/add-ons/orders', controllers.makeSubmitAddOnOrderHandler(client))
  app.post('/api/add-ons/orders/:reference/lookup', controllers.makeLookupAddOnOrderHandler(client))
  app.post('/api/add-ons/orders/:reference/quote/accept', controllers.makeAcceptAddOnQuoteHandler(client))
  app.post(
    '/api/add-ons/orders/:reference/quote/payment',
    controllers.makeSubmitAddOnQuotePaymentHandler(client)
  )

  const server = createServer(app)
  await new Promise<void>((resolve) => server.listen(0, resolve))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

  try {
    const catalogue = await fetch(`${base}/api/add-ons`)
    assert.equal(catalogue.status, 200)
    const catalogueBody = (await catalogue.json()) as any
    assert.equal(catalogueBody.addOns[0].pricePaise, 150000)
    assert.deepEqual(
      catalogueBody.categories.map((item: any) => item.name),
      ['Transport']
    )

    const missingName = await fetch(`${base}/api/add-ons/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9876543210', items: [{ addOnId: addOn.id, quantity: 1 }] }),
    })
    assert.equal(missingName.status, 400)

    const submitted = await fetch(`${base}/api/add-ons/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: 'Asha Verma',
        phone: '9876543210',
        items: [{ addOnId: addOn.id, quantity: 1 }],
        customRequirements: 'Also add a cake.',
        utr: '408216918253',
      }),
    })
    assert.equal(submitted.status, 201)
    const submittedBody = (await submitted.json()) as any
    assert.equal(submittedBody.order.itemsTotalPaise, 150000)
    assert.equal(submittedBody.order.standalone, true)
    assert.ok(submittedBody.whatsAppUrl.startsWith('https://wa.me/919000011111?text='))
    assert.equal(submittedBody.order.utr, undefined)
    const reference = submittedBody.order.reference as string

    const duplicateUtr = await fetch(`${base}/api/add-ons/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: 'Asha Verma',
        phone: '9876543210',
        items: [{ addOnId: addOn.id, quantity: 1 }],
        utr: '408216918253',
      }),
    })
    assert.equal(duplicateUtr.status, 409)

    const lookup = await fetch(`${base}/api/add-ons/orders/${reference}/lookup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9876543210' }),
    })
    assert.equal(lookup.status, 200)

    await quoteAddOnOrder(client, submittedBody.order.id, { amountPaise: 50000, message: 'Cake quote' })
    const accepted = await fetch(`${base}/api/add-ons/orders/${reference}/quote/accept`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9876543210' }),
    })
    assert.equal(accepted.status, 200)
    assert.equal(((await accepted.json()) as any).order.quoteStatus, 'ACCEPTED')

    const quotePayment = await fetch(`${base}/api/add-ons/orders/${reference}/quote/payment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9876543210', utr: '608216918253' }),
    })
    assert.equal(quotePayment.status, 200)
    assert.equal(((await quotePayment.json()) as any).order.quotePaymentStatus, 'PENDING')
  } finally {
    server.closeAllConnections()
    server.close()
  }
})

test('admin category and add-on HTTP handlers expose catalogue and order management payloads', async () => {
  const fake = new FakeDb()
  const client = asClient(fake)

  const app = express()
  app.use(express.json())
  app.get('/api/admin/add-ons/categories', controllers.makeAdminListAddOnCategoriesHandler(client))
  app.post('/api/admin/add-ons/categories', controllers.makeAdminCreateAddOnCategoryHandler(client))
  app.patch('/api/admin/add-ons/categories/:id', controllers.makeAdminUpdateAddOnCategoryHandler(client))
  app.delete('/api/admin/add-ons/categories/:id', controllers.makeAdminDeleteAddOnCategoryHandler(client))
  app.get('/api/admin/add-ons', controllers.makeAdminListAddOnsHandler(client))
  app.post('/api/admin/add-ons', controllers.makeAdminCreateAddOnHandler(client))
  app.patch('/api/admin/add-ons/:id', controllers.makeAdminUpdateAddOnHandler(client))
  app.delete('/api/admin/add-ons/:id', controllers.makeAdminDeleteAddOnHandler(client))
  app.get('/api/admin/add-on-orders', controllers.makeAdminListAddOnOrdersHandler(client))
  app.post(
    '/api/admin/add-on-orders/:id/payment/accept',
    controllers.makeAdminAcceptAddOnPaymentHandler(client)
  )
  app.patch(
    '/api/admin/add-on-orders/:id/service',
    controllers.makeAdminUpdateAddOnServiceHandler(client)
  )
  app.post('/api/admin/add-on-orders/:id/quote', controllers.makeAdminQuoteAddOnOrderHandler(client))

  const server = createServer(app)
  await new Promise<void>((resolve) => server.listen(0, resolve))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

  try {
    const categoryResponse = await fetch(`${base}/api/admin/add-ons/categories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '  Electronics  ' }),
    })
    assert.equal(categoryResponse.status, 201)
    const category = ((await categoryResponse.json()) as any).category
    assert.equal(category.name, 'Electronics')

    const duplicateCategory = await fetch(`${base}/api/admin/add-ons/categories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'electronics' }),
    })
    assert.equal(duplicateCategory.status, 409)

    const renamedCategory = await fetch(`${base}/api/admin/add-ons/categories/${category.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Gadgets' }),
    })
    assert.equal(renamedCategory.status, 200)
    assert.equal(((await renamedCategory.json()) as any).category.name, 'Gadgets')

    const createdResponse = await fetch(`${base}/api/admin/add-ons`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Breakfast',
        description: 'Two plates',
        categoryId: category.id,
        pricePaise: 50000,
        isActive: true,
      }),
    })
    assert.equal(createdResponse.status, 201)
    const created = ((await createdResponse.json()) as any).addOn
    assert.equal(created.name, 'Breakfast')
    assert.equal(created.category, 'Gadgets')
    assert.equal(created.usageCount, 0)

    const updatedResponse = await fetch(`${base}/api/admin/add-ons/${created.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pricePaise: 60000 }),
    })
    assert.equal(updatedResponse.status, 200)
    assert.equal(((await updatedResponse.json()) as any).addOn.pricePaise, 60000)

    const order = await submitAddOnOrder(
      client,
      orderInput({
        items: [{ addOnId: created.id, quantity: 1 }],
        customRequirements: 'Add flowers.',
        utr: '408216918253',
      })
    )

    const listResponse = await fetch(`${base}/api/admin/add-on-orders`)
    assert.equal(listResponse.status, 200)
    const listed = ((await listResponse.json()) as any).orders[0]
    assert.equal(listed.customerName, 'Asha Verma')
    assert.equal(listed.phone, '9876543210')
    assert.equal(listed.standalone, true)
    assert.equal(listed.utr, '408216918253')
    assert.equal(listed.requiresQuotation, true)

    const acceptResponse = await fetch(
      `${base}/api/admin/add-on-orders/${order.order.id}/payment/accept`,
      { method: 'POST' }
    )
    assert.equal(acceptResponse.status, 200)
    assert.equal(((await acceptResponse.json()) as any).order.paymentStatus, 'ACCEPTED')

    const serviceResponse = await fetch(
      `${base}/api/admin/add-on-orders/${order.order.id}/service`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'APPROVED', note: 'Approved by admin' }),
      }
    )
    assert.equal(serviceResponse.status, 200)
    assert.equal(((await serviceResponse.json()) as any).order.serviceStatus, 'APPROVED')

    const quoteResponse = await fetch(
      `${base}/api/admin/add-on-orders/${order.order.id}/quote`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amountPaise: 75000, message: 'Flowers quote' }),
      }
    )
    assert.equal(quoteResponse.status, 200)
    const quoted = ((await quoteResponse.json()) as any).order
    assert.equal(quoted.quoteStatus, 'QUOTED')
    assert.equal(quoted.totalPaise, 135000)

    const deleteResponse = await fetch(`${base}/api/admin/add-ons/${created.id}`, {
      method: 'DELETE',
    })
    assert.equal(deleteResponse.status, 200)
    assert.equal(((await deleteResponse.json()) as any).archived, true)

    const deleteCategoryResponse = await fetch(
      `${base}/api/admin/add-ons/categories/${category.id}`,
      { method: 'DELETE' }
    )
    assert.equal(deleteCategoryResponse.status, 200)
    assert.equal(((await deleteCategoryResponse.json()) as any).reassignedCount, 1)
    assert.equal(fake.addOns[0].categoryId, null)
    assert.equal(fake.addOns[0].category, null)
  } finally {
    server.closeAllConnections()
    server.close()
  }
})
