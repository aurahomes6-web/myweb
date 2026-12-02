import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { PrismaClient } from '../src/generated/prisma/client.js'
import { BadRequestError, ConflictError } from '../src/services/adminService.js'
import {
  confirmWorkCompletion,
  createSettlement,
  createWageCategory,
  createWorker,
  deleteWageCategory,
  getWageSettings,
  getWorkStatus,
  listIncompleteWork,
  listSettlements,
  listWageCategories,
  listWageEntries,
  listWorkers,
  setScopeWageCategory,
  updateWageCategory,
  updateWorker,
} from '../src/services/wageService.js'
import { parseSettlement, parseWageFilter } from '../src/lib/wageValidation.js'

// ── an in-memory stand-in for the worker/wage tables ────────────────────────

type Row = Record<string, any>

const NOW = new Date('2026-12-02T10:00:00.000Z')

function withRelations(
  row: Row,
  workers: Row[],
  properties: Row[],
  categories: Row[]
): Row {
  return {
    ...row,
    worker: workers.find((worker) => worker.id === row.workerId) ?? null,
    property: row.propertyId
      ? properties.find((property) => property.id === row.propertyId) ?? null
      : null,
    wageCategory: categories.find((category) => category.id === row.wageCategoryId) ?? null,
  }
}

class FakeWageDb {
  properties: Row[] = [
    { id: 'p1', name: 'Aura Cozy Penthouse 1', slug: 'aura-cozy-penthouse-1', sortOrder: 1 },
    { id: 'p2', name: 'Aura Cozy Penthouse 2', slug: 'aura-cozy-penthouse-2', sortOrder: 2 },
    { id: 'p3', name: 'Aura Cozy Penthouse 3', slug: 'aura-cozy-penthouse-3', sortOrder: 3 },
  ]
  workers: Row[] = []
  categories: Row[] = []
  settings: Row[] = []
  checklistItems: Row[] = [
    { id: 'a1', propertyId: 'p1', title: 'Sweep floors', isActive: true, deletedAt: null, sortOrder: 0 },
    { id: 'a2', propertyId: 'p1', title: 'Mop floors', isActive: true, deletedAt: null, sortOrder: 1 },
    { id: 'b1', propertyId: 'p2', title: 'Clean bathroom', isActive: true, deletedAt: null, sortOrder: 0 },
    { id: 'b2', propertyId: 'p2', title: 'Change linen', isActive: true, deletedAt: null, sortOrder: 1 },
    { id: 'c1', propertyId: 'p3', title: 'Wipe kitchen', isActive: true, deletedAt: null, sortOrder: 0 },
  ]
  completions: Row[] = []
  assignments: Row[] = []
  entries: Row[] = []
  settlements: Row[] = []

  private seq = 0

  private id(prefix: string): string {
    this.seq += 1
    return `${prefix}_${this.seq}`
  }

  $transaction = async <T>(fn: (tx: FakeWageDb) => Promise<T>): Promise<T> => fn(this)

  worker = {
    findMany: async ({ orderBy }: Row = {}) => {
      void orderBy
      return [...this.workers].sort((a, b) => a.name.localeCompare(b.name))
    },
    findFirst: async ({ where }: Row) =>
      this.workers.find(
        (worker) =>
          worker.id === where.id &&
          (where.isActive === undefined || worker.isActive === where.isActive)
      ) ?? null,
    findUnique: async ({ where }: Row) =>
      this.workers.find((worker) => worker.id === where.id) ?? null,
    create: async ({ data }: Row) => {
      const row = {
        id: this.id('worker'),
        phone: null,
        isActive: true,
        createdAt: NOW,
        updatedAt: NOW,
        ...data,
      }
      this.workers.push(row)
      return row
    },
    update: async ({ where, data }: Row) => {
      const row = this.workers.find((worker) => worker.id === where.id)
      if (!row) throw new Error('worker not found')
      Object.assign(row, data, { updatedAt: NOW })
      return row
    },
  }

  wageCategory = {
    findMany: async ({ orderBy }: Row = {}) => {
      void orderBy
      return [...this.categories].sort((a, b) => {
        if (a.isActive !== b.isActive) return a.isActive ? -1 : 1
        return a.name.localeCompare(b.name)
      })
    },
    findUnique: async ({ where }: Row) =>
      this.categories.find(
        (category) =>
          (where.id !== undefined && category.id === where.id) ||
          (where.name !== undefined && category.name === where.name)
      ) ?? null,
    findFirst: async ({ where }: Row) =>
      this.categories.find(
        (category) =>
          category.id === where.id &&
          (where.isActive === undefined || category.isActive === where.isActive)
      ) ?? null,
    create: async ({ data }: Row) => {
      const row = {
        id: this.id('category'),
        isActive: true,
        createdAt: NOW,
        updatedAt: NOW,
        ...data,
      }
      this.categories.push(row)
      return row
    },
    update: async ({ where, data }: Row) => {
      const row = this.categories.find((category) => category.id === where.id)
      if (!row) throw new Error('category not found')
      Object.assign(row, data, { updatedAt: NOW })
      return row
    },
    delete: async ({ where }: Row) => {
      const index = this.categories.findIndex((category) => category.id === where.id)
      const [row] = this.categories.splice(index, 1)
      return row
    },
  }

  propertyWageSetting = {
    findMany: async ({ where, select }: Row = {}) => {
      let rows = this.settings
      if (where?.wageCategoryId) {
        rows = rows.filter((setting) => setting.wageCategoryId === where.wageCategoryId)
      }
      return rows.map((setting) => {
        const withCategory = {
          ...setting,
          wageCategory:
            this.categories.find((category) => category.id === setting.wageCategoryId) ?? null,
        }
        return select ? pick(withCategory, Object.keys(select)) : withCategory
      })
    },
    findUnique: async ({ where }: Row) => {
      const setting = this.settings.find((row) => row.scopeKey === where.scopeKey)
      if (!setting) return null
      return {
        ...setting,
        wageCategory:
          this.categories.find((category) => category.id === setting.wageCategoryId) ?? null,
      }
    },
    count: async ({ where }: Row) =>
      this.settings.filter((setting) => setting.wageCategoryId === where.wageCategoryId).length,
    upsert: async ({ where, create, update }: Row) => {
      const existing = this.settings.find((row) => row.scopeKey === where.scopeKey)
      if (existing) {
        Object.assign(existing, update, { updatedAt: NOW })
        return existing
      }
      const row = { id: this.id('setting'), createdAt: NOW, updatedAt: NOW, ...create }
      this.settings.push(row)
      return row
    },
  }

  property = {
    findMany: async () => this.properties,
    findUnique: async ({ where }: Row) =>
      this.properties.find((property) => property.id === where.id) ?? null,
  }

  managerChecklistItem = {
    findMany: async ({ where }: Row) => {
      const ids: string[] = where.propertyId?.in ?? []
      return this.checklistItems.filter(
        (item) =>
          ids.includes(item.propertyId) &&
          item.isActive === where.isActive &&
          item.deletedAt === where.deletedAt
      )
    },
  }

  managerChecklistCompletion = {
    findMany: async ({ where }: Row) => {
      const propertyIds: string[] = where.propertyId?.in ?? []
      const itemIds: string[] = where.itemId?.in ?? []
      return this.completions.filter(
        (row) =>
          row.managerId === where.managerId &&
          row.dateKey === where.dateKey &&
          propertyIds.includes(row.propertyId) &&
          itemIds.includes(row.itemId)
      )
    },
  }

  workAssignment = {
    findUnique: async ({ where }: Row) =>
      this.assignments.find(
        (row) =>
          row.workDate === where.workDate_scopeKey.workDate &&
          row.scopeKey === where.workDate_scopeKey.scopeKey
      ) ?? null,
    upsert: async ({ where, create, update }: Row) => {
      const existing = this.assignments.find(
        (row) =>
          row.workDate === where.workDate_scopeKey.workDate &&
          row.scopeKey === where.workDate_scopeKey.scopeKey
      )
      if (existing) {
        Object.assign(existing, update, { updatedAt: NOW })
        return existing
      }
      const row = {
        id: this.id('assignment'),
        status: 'INCOMPLETE',
        completedAt: null,
        createdAt: NOW,
        updatedAt: NOW,
        ...create,
      }
      this.assignments.push(row)
      return row
    },
    findMany: async ({ where }: Row) => {
      let rows = this.assignments
      if (where.status) rows = rows.filter((row) => row.status === where.status)
      if (where.propertyId) rows = rows.filter((row) => row.propertyId === where.propertyId)
      return rows.map((row) => withRelations(row, this.workers, this.properties, this.categories))
    },
  }

  workWageEntry = {
    findUnique: async ({ where }: Row) => {
      const row = this.entries.find(
        (entry) =>
          entry.workDate === where.workDate_scopeKey.workDate &&
          entry.scopeKey === where.workDate_scopeKey.scopeKey
      )
      return row ? withRelations(row, this.workers, this.properties, this.categories) : null
    },
    findMany: async ({ where }: Row = {}) => {
      let rows = this.entries
      if (where.workDate?.gte) rows = rows.filter((row) => row.workDate >= where.workDate.gte)
      if (where.workDate?.lte) rows = rows.filter((row) => row.workDate <= where.workDate.lte)
      if (where.workerId) rows = rows.filter((row) => row.workerId === where.workerId)
      if (where.propertyId) rows = rows.filter((row) => row.propertyId === where.propertyId)
      if (where.scopeType) rows = rows.filter((row) => row.scopeType === where.scopeType)
      if (where.id?.in) rows = rows.filter((row) => where.id.in.includes(row.id))
      if (where.settlementStatus) {
        rows = rows.filter((row) => row.settlementStatus === where.settlementStatus)
      }
      return rows.map((row) => withRelations(row, this.workers, this.properties, this.categories))
    },
    create: async ({ data }: Row) => {
      if (
        this.entries.some(
          (entry) => entry.workDate === data.workDate && entry.scopeKey === data.scopeKey
        )
      ) {
        throw Object.assign(new Error('unique constraint'), { code: 'P2002' })
      }
      const row = {
        id: this.id('entry'),
        settlementStatus: 'UNSETTLED',
        settlementId: null,
        settledAt: null,
        createdAt: NOW,
        updatedAt: NOW,
        ...data,
      }
      this.entries.push(row)
      return withRelations(row, this.workers, this.properties, this.categories)
    },
    count: async ({ where }: Row = {}) =>
      this.entries.filter(
        (entry) =>
          where.wageCategoryId === undefined || entry.wageCategoryId === where.wageCategoryId
      ).length,
    updateMany: async ({ where, data }: Row) => {
      const ids: string[] = where.id.in
      let count = 0
      for (const entry of this.entries) {
        if (
          ids.includes(entry.id) &&
          (!where.settlementStatus || entry.settlementStatus === where.settlementStatus)
        ) {
          Object.assign(entry, data, { updatedAt: NOW })
          count += 1
        }
      }
      return { count }
    },
  }

  wageSettlement = {
    create: async ({ data }: Row) => {
      const row = { id: this.id('settlement'), createdAt: NOW, ...data }
      this.settlements.push(row)
      return row
    },
    findMany: async () =>
      this.settlements.map((settlement) => ({
        ...settlement,
        entries: this.entries.filter((entry) => entry.settlementId === settlement.id),
      })),
  }
}

function pick(row: Row, keys: string[]): Row {
  const result: Row = {}
  for (const key of keys) result[key] = row[key]
  return result
}

let db!: FakeWageDb

function setup(): FakeWageDb {
  db = new FakeWageDb()
  db.workers.push(
    { id: 'w1', name: 'Lakshmi', phone: null, isActive: true, createdAt: NOW, updatedAt: NOW },
    { id: 'w2', name: 'Meena', phone: null, isActive: true, createdAt: NOW, updatedAt: NOW },
    { id: 'w3', name: 'Retired', phone: null, isActive: false, createdAt: NOW, updatedAt: NOW }
  )
  db.categories.push(
    { id: 'c1', name: 'Standard cleaning', amountPaise: 50000, isActive: true, createdAt: NOW, updatedAt: NOW },
    { id: 'c2', name: 'Deep cleaning', amountPaise: 80000, isActive: true, createdAt: NOW, updatedAt: NOW },
    { id: 'c3', name: 'Old rate', amountPaise: 30000, isActive: false, createdAt: NOW, updatedAt: NOW }
  )
  return db
}

const client = () => db as unknown as PrismaClient

function completeItems(managerId: string, propertyId: string, dateKey: string, only?: string[]) {
  for (const item of db.checklistItems) {
    if (item.propertyId !== propertyId) continue
    if (only && !only.includes(item.id)) continue
    if (db.completions.some((row) => row.itemId === item.id && row.dateKey === dateKey)) continue
    db.completions.push({
      managerId,
      propertyId,
      itemId: item.id,
      dateKey,
      isCompleted: true,
    })
  }
}

const ALL_THREE = 'ALL_THREE'
const MANAGER = 'manager-1'

// ── workers + wage categories ──────────────────────────────────────────────

test('worker CRUD keeps history-safe active flags', async () => {
  setup()
  const created = await createWorker(client(), { name: 'Anita', phone: '999', isActive: true })
  assert.equal(created.name, 'Anita')

  const updated = await updateWorker(client(), created.id, { isActive: false })
  assert.equal(updated.isActive, false)

  const workers = await listWorkers(client())
  assert.equal(workers.find((worker) => worker.id === created.id)?.isActive, false)
})

test('wage category CRUD, duplicate names and history protection', async () => {
  setup()
  const created = await createWageCategory(client(), {
    name: 'Festive rate',
    amountPaise: 65000,
    isActive: true,
  })
  assert.equal(created.amountPaise, 65000)

  await assert.rejects(
    createWageCategory(client(), { name: 'Festive rate', amountPaise: 1, isActive: true }),
    ConflictError
  )

  const updated = await updateWageCategory(client(), created.id, { amountPaise: 70000 })
  assert.equal(updated.amountPaise, 70000)

  // Unused category can be deleted.
  await deleteWageCategory(client(), created.id)
  assert.equal((await listWageCategories(client())).some((category) => category.id === created.id), false)

  // A category referenced by history cannot be deleted.
  completeItems(MANAGER, 'p1', '2026-12-01')
  const entry = await confirmWorkCompletion(client(), MANAGER, {
    scopeKey: 'p1',
    dateKey: '2026-12-01',
    workerId: 'w1',
    wageCategoryId: 'c1',
  })
  assert.ok(entry.entry)
  await assert.rejects(deleteWageCategory(client(), 'c1'), ConflictError)
})

test('a configured scope category cannot be deleted', async () => {
  setup()
  await setScopeWageCategory(client(), { scopeKey: 'p2', wageCategoryId: 'c2' })
  await assert.rejects(deleteWageCategory(client(), 'c2'), ConflictError)
})

// ── per-scope settings ─────────────────────────────────────────────────────

test('individual and all-three default wages can be configured', async () => {
  setup()
  await setScopeWageCategory(client(), { scopeKey: 'p1', wageCategoryId: 'c1' })
  await setScopeWageCategory(client(), { scopeKey: ALL_THREE, wageCategoryId: 'c2' })

  const settings = await getWageSettings(client())
  const p1 = settings.scopes.find((scope) => scope.scopeKey === 'p1')
  const allThree = settings.scopes.find((scope) => scope.scopeKey === ALL_THREE)
  assert.equal(p1?.amountPaise, 50000)
  assert.equal(allThree?.amountPaise, 80000)
  assert.equal(allThree?.scopeType, 'ALL_THREE')

  await assert.rejects(
    setScopeWageCategory(client(), { scopeKey: 'p1', wageCategoryId: 'c3' }),
    BadRequestError
  )
})

// ── completion rules ───────────────────────────────────────────────────────

test('incomplete work creates an assignment but NO wage entry', async () => {
  setup()
  completeItems(MANAGER, 'p1', '2026-12-01', ['a1'])

  const result = await confirmWorkCompletion(client(), MANAGER, {
    scopeKey: 'p1',
    dateKey: '2026-12-01',
    workerId: 'w1',
    wageCategoryId: 'c1',
  })

  assert.equal(result.status, 'INCOMPLETE')
  assert.equal(result.entry, null)
  assert.deepEqual(result.pendingTasks.map((task) => task.title), ['Mop floors'])
  assert.equal(db.entries.length, 0)
  assert.equal(db.assignments.length, 1)

  const incomplete = await listIncompleteWork(client())
  assert.equal(incomplete.length, 1)
  assert.equal(incomplete[0].workerName, 'Lakshmi')
  assert.equal(incomplete[0].workDate, '2026-12-01')
  assert.equal(incomplete[0].pendingTasks[0].title, 'Mop floors')
})

test('a scope with no configured tasks never creates a wage', async () => {
  setup()
  db.checklistItems = []

  await assert.rejects(
    confirmWorkCompletion(client(), MANAGER, {
      scopeKey: 'p1',
      dateKey: '2026-12-01',
      workerId: 'w1',
      wageCategoryId: 'c1',
    }),
    BadRequestError
  )
  assert.equal(db.entries.length, 0)
  assert.equal(db.assignments.length, 0)
})

test('one completed scope creates exactly one wage entry, never one per task', async () => {
  setup()
  completeItems(MANAGER, 'p1', '2026-12-01')

  const result = await confirmWorkCompletion(client(), MANAGER, {
    scopeKey: 'p1',
    dateKey: '2026-12-01',
    workerId: 'w1',
    wageCategoryId: 'c1',
  })

  assert.equal(result.status, 'COMPLETE')
  assert.ok(result.entry)
  assert.equal(result.entry.amountPaise, 50000)
  assert.equal(result.entry.wageCategoryName, 'Standard cleaning')
  assert.equal(result.entry.scopeType, 'INDIVIDUAL')
  assert.equal(result.entry.taskCount, 2)
  assert.equal(result.entry.completedTaskCount, 2)
  assert.equal(db.entries.length, 1)
})

test('duplicate confirmation reuses the existing entry', async () => {
  setup()
  completeItems(MANAGER, 'p1', '2026-12-01')

  const first = await confirmWorkCompletion(client(), MANAGER, {
    scopeKey: 'p1',
    dateKey: '2026-12-01',
    workerId: 'w1',
    wageCategoryId: 'c1',
  })
  const second = await confirmWorkCompletion(client(), MANAGER, {
    scopeKey: 'p1',
    dateKey: '2026-12-01',
    workerId: 'w2',
    wageCategoryId: 'c2',
  })

  assert.equal(first.duplicate, false)
  assert.equal(second.duplicate, true)
  assert.equal(second.entry?.id, first.entry?.id)
  assert.equal(second.entry?.amountPaise, 50000)
  assert.equal(db.entries.length, 1)
})

test('historical wage keeps its category snapshot after a rate change', async () => {
  setup()
  completeItems(MANAGER, 'p1', '2026-12-01')
  await confirmWorkCompletion(client(), MANAGER, {
    scopeKey: 'p1',
    dateKey: '2026-12-01',
    workerId: 'w1',
    wageCategoryId: 'c1',
  })

  await updateWageCategory(client(), 'c1', { amountPaise: 99000, name: 'Standard cleaning (new)' })

  const ledger = await listWageEntries(client(), {
    from: '2026-12-01',
    to: '2026-12-01',
    preset: 'custom',
    month: null,
    week: null,
    workerId: null,
    propertyId: null,
  })
  assert.equal(ledger.entries[0].amountPaise, 50000)
  assert.equal(ledger.entries[0].wageCategoryName, 'Standard cleaning')
})

test('completing pending work later allows confirmation and wage creation', async () => {
  setup()
  completeItems(MANAGER, 'p1', '2026-12-01', ['a1'])

  const pending = await confirmWorkCompletion(client(), MANAGER, {
    scopeKey: 'p1',
    dateKey: '2026-12-01',
    workerId: 'w1',
    wageCategoryId: 'c1',
  })
  assert.equal(pending.entry, null)

  completeItems(MANAGER, 'p1', '2026-12-01')
  const done = await confirmWorkCompletion(client(), MANAGER, {
    scopeKey: 'p1',
    dateKey: '2026-12-01',
    workerId: 'w1',
    wageCategoryId: 'c1',
  })
  assert.equal(done.status, 'COMPLETE')
  assert.equal(done.entry?.amountPaise, 50000)
  assert.equal(db.entries.length, 1)

  const incomplete = await listIncompleteWork(client())
  assert.equal(incomplete.length, 0)
})

test('all-three scope requires every property checklist to be complete', async () => {
  setup()
  completeItems(MANAGER, 'p1', '2026-12-01')

  const partial = await confirmWorkCompletion(client(), MANAGER, {
    scopeKey: ALL_THREE,
    dateKey: '2026-12-01',
    workerId: 'w1',
    wageCategoryId: 'c2',
  })
  assert.equal(partial.status, 'INCOMPLETE')
  assert.equal(partial.entry, null)
  assert.deepEqual(
    partial.pendingTasks.map((task) => `${task.propertyName}:${task.title}`),
    ['Aura Cozy Penthouse 2:Clean bathroom', 'Aura Cozy Penthouse 2:Change linen', 'Aura Cozy Penthouse 3:Wipe kitchen']
  )

  completeItems(MANAGER, 'p2', '2026-12-01')
  completeItems(MANAGER, 'p3', '2026-12-01')

  const done = await confirmWorkCompletion(client(), MANAGER, {
    scopeKey: ALL_THREE,
    dateKey: '2026-12-01',
    workerId: 'w1',
    wageCategoryId: 'c2',
  })
  assert.equal(done.status, 'COMPLETE')
  assert.equal(done.entry?.scopeType, 'ALL_THREE')
  assert.equal(done.entry?.propertyId, null)
  assert.equal(done.entry?.amountPaise, 80000)
  assert.equal(done.entry?.taskCount, 5)
})

test('work status previews pending tasks without writing a wage', async () => {
  setup()
  completeItems(MANAGER, 'p1', '2026-12-01', ['a1'])
  const status = await getWorkStatus(client(), MANAGER, 'p1', '2026-12-01')
  assert.equal(status.canComplete, false)
  assert.deepEqual(status.pendingTasks.map((task) => task.title), ['Mop floors'])
  assert.equal(status.existingEntry, null)
  assert.equal(db.entries.length, 0)
})

// ── filters + totals ───────────────────────────────────────────────────────

test('month, week and custom filters total completed wages correctly', async () => {
  setup()
  completeItems(MANAGER, 'p1', '2026-12-01')
  completeItems(MANAGER, 'p2', '2026-12-02')
  await confirmWorkCompletion(client(), MANAGER, {
    scopeKey: 'p1',
    dateKey: '2026-12-01',
    workerId: 'w1',
    wageCategoryId: 'c1',
  })
  await confirmWorkCompletion(client(), MANAGER, {
    scopeKey: 'p2',
    dateKey: '2026-12-02',
    workerId: 'w2',
    wageCategoryId: 'c2',
  })

  const monthParsed = parseWageFilter({ month: '2026-12' }, '2026-12-02')
  assert.ok(monthParsed.ok)
  const month = await listWageEntries(client(), monthParsed.value)
  assert.equal(month.summary.entryCount, 2)
  assert.equal(month.summary.totalEarnedPaise, 130000)
  assert.equal(month.summary.unsettledPaise, 130000)

  const weekParsed = parseWageFilter({ week: '2026-12-02' }, '2026-12-02')
  assert.ok(weekParsed.ok)
  assert.equal(weekParsed.value.from, '2026-11-30')
  assert.equal(weekParsed.value.to, '2026-12-06')
  const week = await listWageEntries(client(), weekParsed.value)
  assert.equal(week.summary.totalEarnedPaise, 130000)

  const customParsed = parseWageFilter(
    { from: '2026-12-02', to: '2026-12-02' },
    '2026-12-02'
  )
  assert.ok(customParsed.ok)
  const custom = await listWageEntries(client(), customParsed.value)
  assert.equal(custom.summary.entryCount, 1)
  assert.equal(custom.summary.totalEarnedPaise, 80000)

  const workerParsed = parseWageFilter({ month: '2026-12', workerId: 'w1' }, '2026-12-02')
  assert.ok(workerParsed.ok)
  const worker = await listWageEntries(client(), workerParsed.value)
  assert.equal(worker.summary.entryCount, 1)
  assert.equal(worker.entries[0].workerName, 'Lakshmi')

  const propertyParsed = parseWageFilter({ month: '2026-12', propertyId: 'p2' }, '2026-12-02')
  assert.ok(propertyParsed.ok)
  const property = await listWageEntries(client(), propertyParsed.value)
  assert.equal(property.summary.entryCount, 1)
  assert.equal(property.summary.totalEarnedPaise, 80000)
})

test('invalid period filters are rejected', () => {
  assert.equal(parseWageFilter({ month: '2026-13' }).ok, false)
  assert.equal(parseWageFilter({ from: '2026-12-05', to: '2026-12-01' }).ok, false)
  assert.equal(parseWageFilter({ week: 'not-a-date' }).ok, false)
})

// ── settlement ─────────────────────────────────────────────────────────────

test('full settlement recomputes the total, marks every entry and keeps history', async () => {
  setup()
  completeItems(MANAGER, 'p1', '2026-12-01')
  completeItems(MANAGER, 'p2', '2026-12-02')
  const first = await confirmWorkCompletion(client(), MANAGER, {
    scopeKey: 'p1',
    dateKey: '2026-12-01',
    workerId: 'w1',
    wageCategoryId: 'c1',
  })
  const second = await confirmWorkCompletion(client(), MANAGER, {
    scopeKey: 'p2',
    dateKey: '2026-12-02',
    workerId: 'w1',
    wageCategoryId: 'c2',
  })
  const entryIds = [first.entry!.id, second.entry!.id]

  const parsed = parseSettlement({
    entryIds,
    paymentDate: '2026-12-03',
    paymentMethod: 'UPI',
    referenceNote: 'Week 1',
    // A client-supplied amount must be ignored entirely.
    amountPaise: 1,
  })
  assert.ok(parsed.ok)

  const settlement = await createSettlement(client(), parsed.value)
  assert.equal(settlement.amountPaise, 130000)
  assert.equal(settlement.entryCount, 2)
  assert.equal(db.entries.every((entry) => entry.settlementStatus === 'SETTLED'), true)
  assert.equal(db.entries.every((entry) => entry.settlementId === settlement.id), true)

  const ledger = await listWageEntries(client(), {
    from: '2026-12-01',
    to: '2026-12-31',
    preset: 'month',
    month: '2026-12',
    week: null,
    workerId: null,
    propertyId: null,
  })
  assert.equal(ledger.summary.settledPaise, 130000)
  assert.equal(ledger.summary.unsettledPaise, 0)

  const history = await listSettlements(client())
  assert.equal(history.length, 1)
  assert.deepEqual(history[0].entryIds.sort(), [...entryIds].sort())
})

test('an already-settled entry cannot be settled again', async () => {
  setup()
  completeItems(MANAGER, 'p1', '2026-12-01')
  const result = await confirmWorkCompletion(client(), MANAGER, {
    scopeKey: 'p1',
    dateKey: '2026-12-01',
    workerId: 'w1',
    wageCategoryId: 'c1',
  })
  const entryId = result.entry!.id

  await createSettlement(client(), {
    entryIds: [entryId],
    paymentDate: '2026-12-02',
    paymentMethod: 'Cash',
    referenceNote: null,
  })

  await assert.rejects(
    createSettlement(client(), {
      entryIds: [entryId],
      paymentDate: '2026-12-03',
      paymentMethod: 'Cash',
      referenceNote: null,
    }),
    ConflictError
  )
  assert.equal(db.settlements.length, 1)
})

test('settlement validation rejects empty, duplicate and missing entries', async () => {
  setup()
  assert.equal(parseSettlement({ entryIds: [], paymentDate: '2026-12-02', paymentMethod: 'Cash' }).ok, false)
  assert.equal(
    parseSettlement({
      entryIds: ['a', 'a'],
      paymentDate: '2026-12-02',
      paymentMethod: 'Cash',
    }).ok,
    false
  )

  await assert.rejects(
    createSettlement(client(), {
      entryIds: ['missing-entry'],
      paymentDate: '2026-12-02',
      paymentMethod: 'Cash',
      referenceNote: null,
    }),
    /no longer exist|not found/i
  )
})
