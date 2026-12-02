import type { PrismaClient } from '../generated/prisma/client.js'
import { SettlementStatus, WageScopeType, WorkStatus } from '../generated/prisma/enums.js'
import { propertyDisplayOrderBy } from '../lib/propertyOrder.js'
import {
  ALL_THREE_SCOPE_KEY,
  type ScopeWageSettingInput,
  type SettlementInput,
  type WageCategoryInput,
  type WageCategoryUpdate,
  type WageFilter,
  type WorkCompletionInput,
  type WorkerInput,
  type WorkerUpdate,
} from '../lib/wageValidation.js'
import { BadRequestError, ConflictError, NotFoundError } from './adminService.js'

/**
 * Worker wages and payroll.
 *
 * Core rule: ONE wage entry per completed (work date, scope). Checklist items
 * are never priced individually. The wage amount and category label are copied
 * onto the entry at completion time so a later rate change cannot rewrite
 * history. Incomplete work produces a WorkAssignment (visible to admin) but
 * never a wage entry.
 */

export const ALL_THREE_LABEL = 'All three penthouses together'

type ScopeType = 'INDIVIDUAL' | 'ALL_THREE'

export interface WorkerDto {
  id: string
  name: string
  phone: string | null
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface WageCategoryDto {
  id: string
  name: string
  amountPaise: number
  isActive: boolean
  createdAt: string
  updatedAt: string
  /** Historical wage entries referencing this category (never rewritten). */
  usageCount: number
  /** Scope keys whose configured default is this category. */
  configuredScopeKeys: string[]
}

export interface WageScopeSettingDto {
  scopeKey: string
  scopeType: ScopeType
  propertyId: string | null
  propertyName: string
  wageCategoryId: string | null
  wageCategoryName: string | null
  amountPaise: number | null
}

export interface WageSettingsView {
  scopes: WageScopeSettingDto[]
  categories: WageCategoryDto[]
}

export interface WorkPendingTask {
  propertyId: string
  propertyName: string
  itemId: string
  title: string
}

export interface ChecklistState {
  total: number
  completed: number
  pending: WorkPendingTask[]
  completedItemIds: string[]
  progress: { total: number; completed: number; remaining: number; percent: number }
}

export interface WorkStatusView {
  scopeKey: string
  scopeType: ScopeType
  propertyId: string | null
  propertyName: string
  dateKey: string
  progress: ChecklistState['progress']
  pendingTasks: WorkPendingTask[]
  canComplete: boolean
  assignedWorkerId: string | null
  existingEntry: WageEntryDto | null
  wageCategories: Array<{ id: string; name: string; amountPaise: number; isDefault: boolean }>
}

export interface WageEntryDto {
  id: string
  workerId: string
  workerName: string
  workDate: string
  scopeKey: string
  scopeType: ScopeType
  propertyId: string | null
  propertyName: string
  wageCategoryId: string
  wageCategoryName: string
  amountPaise: number
  checklistRef: string
  completedItemIds: string[]
  taskCount: number
  completedTaskCount: number
  completedAt: string
  settlementStatus: 'UNSETTLED' | 'SETTLED'
  settlementId: string | null
  settledAt: string | null
  createdAt: string
  updatedAt: string
}

export interface IncompleteWorkDto {
  id: string
  managerId: string
  workerId: string
  workerName: string
  workDate: string
  scopeKey: string
  scopeType: ScopeType
  propertyId: string | null
  propertyName: string
  pendingTasks: WorkPendingTask[]
  progress: ChecklistState['progress']
  lastUpdatedAt: string
}

export interface WageSummary {
  from: string
  to: string
  entryCount: number
  settledCount: number
  unsettledCount: number
  totalEarnedPaise: number
  settledPaise: number
  unsettledPaise: number
}

export interface WageLedgerView {
  filter: WageFilter
  entries: WageEntryDto[]
  summary: WageSummary
}

export interface WageSettlementDto {
  id: string
  amountPaise: number
  paymentDate: string
  paymentMethod: string
  referenceNote: string | null
  entryCount: number
  createdAt: string
  entryIds: string[]
}

export interface WorkConfirmResult {
  status: 'INCOMPLETE' | 'COMPLETE'
  assignment: {
    id: string
    workerId: string
    workDate: string
    scopeKey: string
    status: 'INCOMPLETE' | 'COMPLETE'
    updatedAt: string
  }
  pendingTasks: WorkPendingTask[]
  progress: ChecklistState['progress']
  entry: WageEntryDto | null
  duplicate: boolean
}

function serializeWorker(row: {
  id: string
  name: string
  phone: string | null
  isActive: boolean
  createdAt: Date
  updatedAt: Date
}): WorkerDto {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

function serializeCategory(
  row: {
    id: string
    name: string
    amountPaise: number
    isActive: boolean
    createdAt: Date
    updatedAt: Date
  },
  usageCount: number,
  configuredScopeKeys: string[]
): WageCategoryDto {
  return {
    id: row.id,
    name: row.name,
    amountPaise: row.amountPaise,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    usageCount,
    configuredScopeKeys,
  }
}

interface WageEntryRow {
  id: string
  workerId: string
  workDate: string
  scopeKey: string
  scopeType: string
  propertyId: string | null
  wageCategoryId: string
  wageCategoryName: string
  amountPaise: number
  checklistRef: string
  completedItemIds: string[]
  taskCount: number
  completedTaskCount: number
  completedAt: Date
  settlementStatus: string
  settlementId: string | null
  settledAt: Date | null
  createdAt: Date
  updatedAt: Date
  worker?: { id: string; name: string } | null
  property?: { id: string; name: string } | null
}

function serializeEntry(row: WageEntryRow, workerName?: string, propertyName?: string): WageEntryDto {
  const scopeType: ScopeType = row.scopeType === WageScopeType.ALL_THREE ? 'ALL_THREE' : 'INDIVIDUAL'
  return {
    id: row.id,
    workerId: row.workerId,
    workerName: workerName ?? row.worker?.name ?? '',
    workDate: row.workDate,
    scopeKey: row.scopeKey,
    scopeType,
    propertyId: row.propertyId,
    propertyName:
      scopeType === 'ALL_THREE' ? ALL_THREE_LABEL : propertyName ?? row.property?.name ?? '',
    wageCategoryId: row.wageCategoryId,
    wageCategoryName: row.wageCategoryName,
    amountPaise: row.amountPaise,
    checklistRef: row.checklistRef,
    completedItemIds: row.completedItemIds,
    taskCount: row.taskCount,
    completedTaskCount: row.completedTaskCount,
    completedAt: row.completedAt.toISOString(),
    settlementStatus: row.settlementStatus === SettlementStatus.SETTLED ? 'SETTLED' : 'UNSETTLED',
    settlementId: row.settlementId,
    settledAt: row.settledAt ? row.settledAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

function isUniqueError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: string }).code === 'P2002'
}

const workerOrderBy = [{ name: 'asc' as const }, { createdAt: 'asc' as const }]

// ── workers ─────────────────────────────────────────────────────────────────

export async function listWorkers(client: PrismaClient): Promise<WorkerDto[]> {
  const rows = await client.worker.findMany({ orderBy: workerOrderBy })
  return rows.map((row) => serializeWorker(row))
}

export async function createWorker(client: PrismaClient, input: WorkerInput): Promise<WorkerDto> {
  const row = await client.worker.create({
    data: { name: input.name, phone: input.phone, isActive: input.isActive },
  })
  return serializeWorker(row)
}

export async function updateWorker(
  client: PrismaClient,
  workerId: string,
  input: WorkerUpdate
): Promise<WorkerDto> {
  const existing = await client.worker.findUnique({ where: { id: workerId }, select: { id: true } })
  if (!existing) throw new NotFoundError('Worker not found.')
  const row = await client.worker.update({ where: { id: workerId }, data: input })
  return serializeWorker(row)
}

// ── wage categories ────────────────────────────────────────────────────────

export async function listWageCategories(client: PrismaClient): Promise<WageCategoryDto[]> {
  const [rows, settings] = await Promise.all([
    client.wageCategory.findMany({ orderBy: [{ isActive: 'desc' }, { name: 'asc' }] }),
    client.propertyWageSetting.findMany({ select: { wageCategoryId: true, scopeKey: true } }),
  ])
  const scopesByCategory = new Map<string, string[]>()
  for (const setting of settings) {
    const list = scopesByCategory.get(setting.wageCategoryId) ?? []
    list.push(setting.scopeKey)
    scopesByCategory.set(setting.wageCategoryId, list)
  }
  const usage = await Promise.all(
    rows.map((row) => client.workWageEntry.count({ where: { wageCategoryId: row.id } }))
  )
  return rows.map((row, index) =>
    serializeCategory(row, usage[index] ?? 0, scopesByCategory.get(row.id) ?? [])
  )
}

export async function createWageCategory(
  client: PrismaClient,
  input: WageCategoryInput
): Promise<WageCategoryDto> {
  const duplicate = await client.wageCategory.findUnique({ where: { name: input.name } })
  if (duplicate) throw new ConflictError('A wage category with that name already exists.')

  try {
    const row = await client.wageCategory.create({
      data: {
        name: input.name,
        amountPaise: input.amountPaise,
        isActive: input.isActive,
      },
    })
    return serializeCategory(row, 0, [])
  } catch (error) {
    if (isUniqueError(error)) throw new ConflictError('A wage category with that name already exists.')
    throw error
  }
}

export async function updateWageCategory(
  client: PrismaClient,
  categoryId: string,
  input: WageCategoryUpdate
): Promise<WageCategoryDto> {
  const existing = await client.wageCategory.findUnique({ where: { id: categoryId } })
  if (!existing) throw new NotFoundError('Wage category not found.')

  if (input.name !== undefined && input.name !== existing.name) {
    const duplicate = await client.wageCategory.findUnique({ where: { name: input.name } })
    if (duplicate) throw new ConflictError('A wage category with that name already exists.')
  }

  let row
  try {
    row = await client.wageCategory.update({ where: { id: categoryId }, data: input })
  } catch (error) {
    if (isUniqueError(error)) throw new ConflictError('A wage category with that name already exists.')
    throw error
  }

  const [usage, settings] = await Promise.all([
    client.workWageEntry.count({ where: { wageCategoryId: categoryId } }),
    client.propertyWageSetting.findMany({
      where: { wageCategoryId: categoryId },
      select: { scopeKey: true },
    }),
  ])
  return serializeCategory(row, usage, settings.map((setting) => setting.scopeKey))
}

/**
 * Historical wage entries and configured defaults must survive, so a category
 * that is still referenced can only be deactivated. Unused categories can be
 * deleted.
 */
export async function deleteWageCategory(
  client: PrismaClient,
  categoryId: string
): Promise<{ deleted: true }> {
  const existing = await client.wageCategory.findUnique({ where: { id: categoryId } })
  if (!existing) throw new NotFoundError('Wage category not found.')

  const [usage, configured] = await Promise.all([
    client.workWageEntry.count({ where: { wageCategoryId: categoryId } }),
    client.propertyWageSetting.count({ where: { wageCategoryId: categoryId } }),
  ])
  if (usage > 0) {
    throw new ConflictError(
      `This category is used by ${usage} historical wage ${usage === 1 ? 'entry' : 'entries'}. Deactivate it instead — history is never deleted.`
    )
  }
  if (configured > 0) {
    throw new ConflictError(
      'This category is still configured for a property or the all-three scope. Choose another category there, or deactivate this one instead.'
    )
  }

  await client.wageCategory.delete({ where: { id: categoryId } })
  return { deleted: true }
}

// ── per-scope wage configuration ───────────────────────────────────────────

export async function getWageSettings(client: PrismaClient): Promise<WageSettingsView> {
  const [properties, settings, categories] = await Promise.all([
    client.property.findMany({
      orderBy: propertyDisplayOrderBy,
      select: { id: true, name: true },
    }),
    client.propertyWageSetting.findMany({
      include: { wageCategory: { select: { id: true, name: true, amountPaise: true, isActive: true } } },
    }),
    listWageCategories(client),
  ])

  const byScope = new Map(settings.map((setting) => [setting.scopeKey, setting]))
  const scopes: WageScopeSettingDto[] = properties.map((property) => {
    const setting = byScope.get(property.id)
    return {
      scopeKey: property.id,
      scopeType: 'INDIVIDUAL',
      propertyId: property.id,
      propertyName: property.name,
      wageCategoryId: setting?.wageCategory.id ?? null,
      wageCategoryName: setting?.wageCategory.name ?? null,
      amountPaise: setting?.wageCategory.amountPaise ?? null,
    }
  })

  const allThree = byScope.get(ALL_THREE_SCOPE_KEY)
  scopes.push({
    scopeKey: ALL_THREE_SCOPE_KEY,
    scopeType: 'ALL_THREE',
    propertyId: null,
    propertyName: ALL_THREE_LABEL,
    wageCategoryId: allThree?.wageCategory.id ?? null,
    wageCategoryName: allThree?.wageCategory.name ?? null,
    amountPaise: allThree?.wageCategory.amountPaise ?? null,
  })

  return { scopes, categories }
}

export async function setScopeWageCategory(
  client: PrismaClient,
  input: ScopeWageSettingInput
): Promise<WageScopeSettingDto> {
  let propertyId: string | null = null
  let propertyName = ALL_THREE_LABEL
  let scopeType: ScopeType = 'ALL_THREE'

  if (input.scopeKey !== ALL_THREE_SCOPE_KEY) {
    const property = await client.property.findUnique({
      where: { id: input.scopeKey },
      select: { id: true, name: true },
    })
    if (!property) throw new NotFoundError('Property not found.')
    propertyId = property.id
    propertyName = property.name
    scopeType = 'INDIVIDUAL'
  }

  const category = await client.wageCategory.findUnique({ where: { id: input.wageCategoryId } })
  if (!category) throw new NotFoundError('Wage category not found.')
  if (!category.isActive) {
    throw new BadRequestError('Choose an active wage category for this scope.')
  }

  await client.propertyWageSetting.upsert({
    where: { scopeKey: input.scopeKey },
    create: {
      scopeKey: input.scopeKey,
      scopeType: scopeType === 'ALL_THREE' ? WageScopeType.ALL_THREE : WageScopeType.INDIVIDUAL,
      propertyId,
      wageCategoryId: category.id,
    },
    update: {
      scopeType: scopeType === 'ALL_THREE' ? WageScopeType.ALL_THREE : WageScopeType.INDIVIDUAL,
      propertyId,
      wageCategoryId: category.id,
    },
  })

  return {
    scopeKey: input.scopeKey,
    scopeType,
    propertyId,
    propertyName,
    wageCategoryId: category.id,
    wageCategoryName: category.name,
    amountPaise: category.amountPaise,
  }
}

// ── manager: checklist + completion ────────────────────────────────────────

interface ScopeContext {
  scopeKey: string
  scopeType: ScopeType
  propertyId: string | null
  propertyName: string
  properties: Array<{ id: string; name: string }>
}

async function resolveScope(client: PrismaClient, scopeKey: string): Promise<ScopeContext> {
  if (scopeKey === ALL_THREE_SCOPE_KEY) {
    const properties = await client.property.findMany({
      orderBy: propertyDisplayOrderBy,
      select: { id: true, name: true },
    })
    if (properties.length === 0) {
      throw new BadRequestError('No penthouses are configured yet.')
    }
    return {
      scopeKey,
      scopeType: 'ALL_THREE',
      propertyId: null,
      propertyName: ALL_THREE_LABEL,
      properties,
    }
  }

  const property = await client.property.findUnique({
    where: { id: scopeKey },
    select: { id: true, name: true },
  })
  if (!property) throw new NotFoundError('Property not found.')
  return {
    scopeKey,
    scopeType: 'INDIVIDUAL',
    propertyId: property.id,
    propertyName: property.name,
    properties: [property],
  }
}

const checklistItemOrderBy = [
  { propertyId: 'asc' as const },
  { sortOrder: 'asc' as const },
  { createdAt: 'asc' as const },
  { id: 'asc' as const },
]

export async function loadChecklistState(
  client: PrismaClient,
  managerId: string,
  scope: ScopeContext,
  dateKey: string
): Promise<ChecklistState> {
  const propertyIds = scope.properties.map((property) => property.id)
  const propertyNames = new Map(scope.properties.map((property) => [property.id, property.name]))

  const items =
    propertyIds.length === 0
      ? []
      : await client.managerChecklistItem.findMany({
          where: { propertyId: { in: propertyIds }, isActive: true, deletedAt: null },
          orderBy: checklistItemOrderBy,
          select: { id: true, propertyId: true, title: true },
        })

  const completions =
    items.length === 0
      ? []
      : await client.managerChecklistCompletion.findMany({
          where: {
            managerId,
            dateKey,
            propertyId: { in: propertyIds },
            itemId: { in: items.map((item) => item.id) },
          },
          select: { itemId: true, isCompleted: true },
        })

  const completedIds = new Set(
    completions.filter((row) => row.isCompleted).map((row) => row.itemId)
  )
  const pending: WorkPendingTask[] = items
    .filter((item) => !completedIds.has(item.id))
    .map((item) => ({
      propertyId: item.propertyId,
      propertyName: propertyNames.get(item.propertyId) ?? '',
      itemId: item.id,
      title: item.title,
    }))

  const total = items.length
  const completed = total - pending.length
  return {
    total,
    completed,
    pending,
    completedItemIds: items.filter((item) => completedIds.has(item.id)).map((item) => item.id),
    progress: {
      total,
      completed,
      remaining: pending.length,
      percent: total === 0 ? 0 : Math.round((completed / total) * 100),
    },
  }
}

async function defaultCategoryForScope(client: PrismaClient, scopeKey: string) {
  const setting = await client.propertyWageSetting.findUnique({
    where: { scopeKey },
    include: { wageCategory: true },
  })
  if (!setting || !setting.wageCategory.isActive) return null
  return setting.wageCategory
}

export async function listActiveWorkers(client: PrismaClient): Promise<WorkerDto[]> {
  const rows = await client.worker.findMany({
    where: { isActive: true },
    orderBy: workerOrderBy,
  })
  return rows.map((row) => serializeWorker(row))
}

/** GET-side preview: pending tasks, default category, existing entry. No writes. */
export async function getWorkStatus(
  client: PrismaClient,
  managerId: string,
  scopeKey: string,
  dateKey: string
): Promise<WorkStatusView> {
  const scope = await resolveScope(client, scopeKey)
  const [state, assignment, entry, categories, defaultCategory] = await Promise.all([
    loadChecklistState(client, managerId, scope, dateKey),
    client.workAssignment.findUnique({
      where: { workDate_scopeKey: { workDate: dateKey, scopeKey: scope.scopeKey } },
      select: { workerId: true },
    }),
    client.workWageEntry.findUnique({
      where: { workDate_scopeKey: { workDate: dateKey, scopeKey: scope.scopeKey } },
      include: { worker: { select: { id: true, name: true } }, property: { select: { id: true, name: true } } },
    }),
    client.wageCategory.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } }),
    defaultCategoryForScope(client, scope.scopeKey),
  ])

  return {
    scopeKey: scope.scopeKey,
    scopeType: scope.scopeType,
    propertyId: scope.propertyId,
    propertyName: scope.propertyName,
    dateKey,
    progress: state.progress,
    pendingTasks: state.pending,
    canComplete: state.pending.length === 0 && state.total > 0,
    assignedWorkerId: assignment?.workerId ?? null,
    existingEntry: entry ? serializeEntry(entry) : null,
    wageCategories: categories.map((category) => ({
      id: category.id,
      name: category.name,
      amountPaise: category.amountPaise,
      isDefault: defaultCategory?.id === category.id,
    })),
  }
}

/**
 * Confirm one completed work scope.
 *
 * - Incomplete checklist → records/updates the assignment and returns the exact
 *   pending task names. No wage entry is created.
 * - Complete checklist → creates exactly ONE wage entry for (date, scope) and
 *   snapshots the selected category name + amount.
 * - Repeated confirmation returns the existing entry instead of duplicating it.
 */
export async function confirmWorkCompletion(
  client: PrismaClient,
  managerId: string,
  input: WorkCompletionInput
): Promise<WorkConfirmResult> {
  const scope = await resolveScope(client, input.scopeKey)

  const worker = await client.worker.findFirst({
    where: { id: input.workerId, isActive: true },
    select: { id: true },
  })
  if (!worker) throw new BadRequestError('Choose an active worker.')

  const category = await client.wageCategory.findFirst({
    where: { id: input.wageCategoryId, isActive: true },
  })
  if (!category) throw new BadRequestError('Choose an active wage category.')

  const state = await loadChecklistState(client, managerId, scope, input.dateKey)
  const existing = await client.workWageEntry.findUnique({
    where: { workDate_scopeKey: { workDate: input.dateKey, scopeKey: scope.scopeKey } },
    include: { worker: { select: { id: true, name: true } }, property: { select: { id: true, name: true } } },
  })

  // No configured tasks means there is no completed work scope to price. Never
  // create a wage for an empty checklist, even if the client asks.
  if (!existing && state.total === 0) {
    throw new BadRequestError(
      'No checklist tasks are configured for this scope. Ask the admin to add tasks before confirming work.'
    )
  }

  const now = new Date()
  const complete = state.total > 0 && state.pending.length === 0
  const assignment = await client.workAssignment.upsert({
    where: { workDate_scopeKey: { workDate: input.dateKey, scopeKey: scope.scopeKey } },
    create: {
      managerId,
      workerId: worker.id,
      workDate: input.dateKey,
      scopeKey: scope.scopeKey,
      scopeType: scope.scopeType === 'ALL_THREE' ? WageScopeType.ALL_THREE : WageScopeType.INDIVIDUAL,
      propertyId: scope.propertyId,
      status: complete ? WorkStatus.COMPLETE : WorkStatus.INCOMPLETE,
      completedAt: complete ? now : null,
    },
    update: {
      managerId,
      workerId: worker.id,
      scopeType: scope.scopeType === 'ALL_THREE' ? WageScopeType.ALL_THREE : WageScopeType.INDIVIDUAL,
      propertyId: scope.propertyId,
      status: complete ? WorkStatus.COMPLETE : WorkStatus.INCOMPLETE,
      completedAt: complete ? now : null,
    },
  })

  const assignmentView = {
    id: assignment.id,
    workerId: assignment.workerId,
    workDate: assignment.workDate,
    scopeKey: assignment.scopeKey,
    status: assignment.status === WorkStatus.COMPLETE ? ('COMPLETE' as const) : ('INCOMPLETE' as const),
    updatedAt: assignment.updatedAt.toISOString(),
  }

  if (existing) {
    return {
      status: 'COMPLETE',
      assignment: { ...assignmentView, status: 'COMPLETE' },
      pendingTasks: state.pending,
      progress: state.progress,
      entry: serializeEntry(existing),
      duplicate: true,
    }
  }

  if (state.pending.length > 0) {
    return {
      status: 'INCOMPLETE',
      assignment: { ...assignmentView, status: 'INCOMPLETE' },
      pendingTasks: state.pending,
      progress: state.progress,
      entry: null,
      duplicate: false,
    }
  }

  try {
    const entry = await client.workWageEntry.create({
      data: {
        workerId: worker.id,
        workDate: input.dateKey,
        scopeKey: scope.scopeKey,
        scopeType: scope.scopeType === 'ALL_THREE' ? WageScopeType.ALL_THREE : WageScopeType.INDIVIDUAL,
        propertyId: scope.propertyId,
        wageCategoryId: category.id,
        wageCategoryName: category.name,
        amountPaise: category.amountPaise,
        checklistRef: `${scope.scopeKey}:${input.dateKey}:${managerId}`,
        completedItemIds: state.completedItemIds,
        taskCount: state.total,
        completedTaskCount: state.completed,
        completedAt: now,
      },
      include: { worker: { select: { id: true, name: true } }, property: { select: { id: true, name: true } } },
    })
    return {
      status: 'COMPLETE',
      assignment: assignmentView,
      pendingTasks: [],
      progress: state.progress,
      entry: serializeEntry(entry),
      duplicate: false,
    }
  } catch (error) {
    if (!isUniqueError(error)) throw error
    // A concurrent confirmation won the unique (workDate, scopeKey) race.
    const winner = await client.workWageEntry.findUnique({
      where: { workDate_scopeKey: { workDate: input.dateKey, scopeKey: scope.scopeKey } },
      include: { worker: { select: { id: true, name: true } }, property: { select: { id: true, name: true } } },
    })
    if (!winner) throw error
    return {
      status: 'COMPLETE',
      assignment: assignmentView,
      pendingTasks: [],
      progress: state.progress,
      entry: serializeEntry(winner),
      duplicate: true,
    }
  }
}

// ── admin: incomplete work ─────────────────────────────────────────────────

export async function listIncompleteWork(
  client: PrismaClient,
  filter: { propertyId?: string | null } = {}
): Promise<IncompleteWorkDto[]> {
  const assignments = await client.workAssignment.findMany({
    where: {
      status: WorkStatus.INCOMPLETE,
      ...(filter.propertyId ? { propertyId: filter.propertyId } : {}),
    },
    orderBy: [{ workDate: 'desc' }, { updatedAt: 'desc' }],
    include: {
      worker: { select: { id: true, name: true } },
      property: { select: { id: true, name: true } },
    },
  })

  const result: IncompleteWorkDto[] = []
  for (const assignment of assignments) {
    const scope = await resolveScope(client, assignment.scopeKey)
    const state = await loadChecklistState(
      client,
      assignment.managerId,
      scope,
      assignment.workDate
    )
    result.push({
      id: assignment.id,
      managerId: assignment.managerId,
      workerId: assignment.workerId,
      workerName: assignment.worker.name,
      workDate: assignment.workDate,
      scopeKey: assignment.scopeKey,
      scopeType: assignment.scopeType === WageScopeType.ALL_THREE ? 'ALL_THREE' : 'INDIVIDUAL',
      propertyId: assignment.propertyId,
      propertyName:
        assignment.scopeType === WageScopeType.ALL_THREE
          ? ALL_THREE_LABEL
          : assignment.property?.name ?? scope.propertyName,
      pendingTasks: state.pending,
      progress: state.progress,
      lastUpdatedAt: assignment.updatedAt.toISOString(),
    })
  }
  return result
}

// ── admin: wage ledger + settlement ────────────────────────────────────────

export async function listWageEntries(
  client: PrismaClient,
  filter: WageFilter
): Promise<WageLedgerView> {
  const where = {
    workDate: { gte: filter.from, lte: filter.to },
    ...(filter.workerId ? { workerId: filter.workerId } : {}),
    ...(filter.propertyId
      ? { propertyId: filter.propertyId, scopeType: WageScopeType.INDIVIDUAL }
      : {}),
  }

  const rows = await client.workWageEntry.findMany({
    where,
    orderBy: [{ workDate: 'desc' }, { createdAt: 'desc' }],
    include: {
      worker: { select: { id: true, name: true } },
      property: { select: { id: true, name: true } },
    },
  })

  const entries = rows.map((row) => serializeEntry(row))
  const summary = entries.reduce<WageSummary>(
    (acc, entry) => {
      acc.entryCount += 1
      acc.totalEarnedPaise += entry.amountPaise
      if (entry.settlementStatus === 'SETTLED') {
        acc.settledCount += 1
        acc.settledPaise += entry.amountPaise
      } else {
        acc.unsettledCount += 1
        acc.unsettledPaise += entry.amountPaise
      }
      return acc
    },
    {
      from: filter.from,
      to: filter.to,
      entryCount: 0,
      settledCount: 0,
      unsettledCount: 0,
      totalEarnedPaise: 0,
      settledPaise: 0,
      unsettledPaise: 0,
    }
  )

  return { filter, entries, summary }
}

/**
 * Settle the FULL selected unpaid amount. The total is recomputed from the
 * database — a client-submitted amount is never trusted. Already-settled
 * entries fail the whole settlement.
 */
export async function createSettlement(
  client: PrismaClient,
  input: SettlementInput
): Promise<WageSettlementDto> {
  const entries = await client.workWageEntry.findMany({
    where: { id: { in: input.entryIds } },
    select: { id: true, amountPaise: true, settlementStatus: true },
  })
  if (entries.length !== input.entryIds.length) {
    throw new NotFoundError('One or more selected wage entries no longer exist. Reload and try again.')
  }
  if (entries.some((entry) => entry.settlementStatus === SettlementStatus.SETTLED)) {
    throw new ConflictError(
      'One or more selected wage entries are already settled. Reload the ledger and try again.'
    )
  }

  const amountPaise = entries.reduce((sum, entry) => sum + entry.amountPaise, 0)
  const now = new Date()

  const settlement = await client.$transaction(async (tx) => {
    const created = await tx.wageSettlement.create({
      data: {
        amountPaise,
        paymentDate: input.paymentDate,
        paymentMethod: input.paymentMethod,
        referenceNote: input.referenceNote,
        entryCount: entries.length,
      },
    })

    const updated = await tx.workWageEntry.updateMany({
      where: {
        id: { in: input.entryIds },
        settlementStatus: SettlementStatus.UNSETTLED,
      },
      data: {
        settlementStatus: SettlementStatus.SETTLED,
        settlementId: created.id,
        settledAt: now,
      },
    })
    if (updated.count !== entries.length) {
      throw new ConflictError(
        'Some selected wage entries were settled by another action. Reload the ledger and try again.'
      )
    }
    return created
  })

  return {
    id: settlement.id,
    amountPaise: settlement.amountPaise,
    paymentDate: settlement.paymentDate,
    paymentMethod: settlement.paymentMethod,
    referenceNote: settlement.referenceNote,
    entryCount: settlement.entryCount,
    createdAt: settlement.createdAt.toISOString(),
    entryIds: input.entryIds,
  }
}

export async function listSettlements(client: PrismaClient): Promise<WageSettlementDto[]> {
  const rows = await client.wageSettlement.findMany({
    orderBy: [{ paymentDate: 'desc' }, { createdAt: 'desc' }],
    take: 200,
    include: { entries: { select: { id: true } } },
  })
  return rows.map((row) => ({
    id: row.id,
    amountPaise: row.amountPaise,
    paymentDate: row.paymentDate,
    paymentMethod: row.paymentMethod,
    referenceNote: row.referenceNote,
    entryCount: row.entryCount,
    createdAt: row.createdAt.toISOString(),
    entryIds: row.entries.map((entry) => entry.id),
  }))
}
