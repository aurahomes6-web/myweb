import { addDays, isDateString, todayKey } from './dateUtils.js'

/**
 * Validation for worker management, wage categories, completed-work wages and
 * payroll settlement.
 *
 * Money is integer paise everywhere. The client never supplies a wage amount or
 * a settlement total: the category amount and the settled sum are always
 * derived from the database on the server.
 */

export const ALL_THREE_SCOPE_KEY = 'ALL_THREE'

export const MAX_WORKER_NAME_LENGTH = 120
export const MAX_WORKER_PHONE_LENGTH = 24
export const MAX_WAGE_CATEGORY_NAME_LENGTH = 120
/** ₹10,00,000 per completed scope. Generous, but bounded. */
export const MAX_WAGE_PAISE = 100_000_000
export const MAX_PAYMENT_METHOD_LENGTH = 60
export const MAX_SETTLEMENT_NOTE_LENGTH = 500
export const MAX_SETTLEMENT_ENTRIES = 5000

export interface ValidationIssue {
  field: string
  message: string
}

export type ParseResult<T> =
  | { ok: true; value: T }
  | { ok: false; issues: ValidationIssue[] }

function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function optionalString(value: unknown): string | null {
  if (value === undefined || value === null) return null
  return str(value).trim()
}

function bool(value: unknown): boolean | null {
  if (value === undefined) return null
  return typeof value === 'boolean' ? value : null
}

function paise(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value)) return null
  return value
}

// ── workers ─────────────────────────────────────────────────────────────────

export interface WorkerInput {
  name: string
  phone: string | null
  isActive: boolean
}

export function parseWorkerCreate(body: unknown): ParseResult<WorkerInput> {
  const source = (body ?? {}) as Record<string, unknown>
  const issues: ValidationIssue[] = []

  const name = str(source.name).trim()
  if (name.length === 0) {
    issues.push({ field: 'name', message: 'Enter the worker name.' })
  } else if (name.length > MAX_WORKER_NAME_LENGTH) {
    issues.push({
      field: 'name',
      message: `Worker name must be ${MAX_WORKER_NAME_LENGTH} characters or fewer.`,
    })
  }

  const phone = optionalString(source.phone)
  if (phone !== null && phone.length > MAX_WORKER_PHONE_LENGTH) {
    issues.push({
      field: 'phone',
      message: `Phone must be ${MAX_WORKER_PHONE_LENGTH} characters or fewer.`,
    })
  }

  const rawActive = bool(source.isActive)
  if (rawActive === null && source.isActive !== undefined) {
    issues.push({ field: 'isActive', message: 'isActive must be true or false.' })
  }

  if (issues.length > 0) return { ok: false, issues }
  return { ok: true, value: { name, phone: phone === '' ? null : phone, isActive: rawActive ?? true } }
}

export interface WorkerUpdate {
  name?: string
  phone?: string | null
  isActive?: boolean
}

export function parseWorkerUpdate(body: unknown): ParseResult<WorkerUpdate> {
  const source = (body ?? {}) as Record<string, unknown>
  const issues: ValidationIssue[] = []
  const value: WorkerUpdate = {}

  if (source.name !== undefined) {
    const name = str(source.name).trim()
    if (name.length === 0) {
      issues.push({ field: 'name', message: 'Enter the worker name.' })
    } else if (name.length > MAX_WORKER_NAME_LENGTH) {
      issues.push({
        field: 'name',
        message: `Worker name must be ${MAX_WORKER_NAME_LENGTH} characters or fewer.`,
      })
    } else {
      value.name = name
    }
  }

  if (source.phone !== undefined) {
    const phone = str(source.phone).trim()
    if (phone.length > MAX_WORKER_PHONE_LENGTH) {
      issues.push({
        field: 'phone',
        message: `Phone must be ${MAX_WORKER_PHONE_LENGTH} characters or fewer.`,
      })
    } else {
      value.phone = phone === '' ? null : phone
    }
  }

  if (source.isActive !== undefined) {
    const isActive = bool(source.isActive)
    if (isActive === null) {
      issues.push({ field: 'isActive', message: 'isActive must be true or false.' })
    } else {
      value.isActive = isActive
    }
  }

  if (Object.keys(value).length === 0 && issues.length === 0) {
    issues.push({ field: 'body', message: 'Provide at least one field to update.' })
  }
  if (issues.length > 0) return { ok: false, issues }
  return { ok: true, value }
}

// ── wage categories ─────────────────────────────────────────────────────────

export interface WageCategoryInput {
  name: string
  amountPaise: number
  isActive: boolean
}

export function parseWageCategoryCreate(body: unknown): ParseResult<WageCategoryInput> {
  const source = (body ?? {}) as Record<string, unknown>
  const issues: ValidationIssue[] = []

  const name = str(source.name).trim()
  if (name.length === 0) {
    issues.push({ field: 'name', message: 'Enter the wage category name.' })
  } else if (name.length > MAX_WAGE_CATEGORY_NAME_LENGTH) {
    issues.push({
      field: 'name',
      message: `Wage category name must be ${MAX_WAGE_CATEGORY_NAME_LENGTH} characters or fewer.`,
    })
  }

  const amountPaise = paise(source.amountPaise)
  if (amountPaise === null) {
    issues.push({ field: 'amountPaise', message: 'Enter the wage amount in whole paise.' })
  } else if (amountPaise < 0) {
    issues.push({ field: 'amountPaise', message: 'Wage amount cannot be negative.' })
  } else if (amountPaise > MAX_WAGE_PAISE) {
    issues.push({ field: 'amountPaise', message: 'Wage amount is too large.' })
  }

  const rawActive = bool(source.isActive)
  if (rawActive === null && source.isActive !== undefined) {
    issues.push({ field: 'isActive', message: 'isActive must be true or false.' })
  }

  if (issues.length > 0) return { ok: false, issues }
  return { ok: true, value: { name, amountPaise: amountPaise as number, isActive: rawActive ?? true } }
}

export interface WageCategoryUpdate {
  name?: string
  amountPaise?: number
  isActive?: boolean
}

export function parseWageCategoryUpdate(body: unknown): ParseResult<WageCategoryUpdate> {
  const source = (body ?? {}) as Record<string, unknown>
  const issues: ValidationIssue[] = []
  const value: WageCategoryUpdate = {}

  if (source.name !== undefined) {
    const name = str(source.name).trim()
    if (name.length === 0) {
      issues.push({ field: 'name', message: 'Enter the wage category name.' })
    } else if (name.length > MAX_WAGE_CATEGORY_NAME_LENGTH) {
      issues.push({
        field: 'name',
        message: `Wage category name must be ${MAX_WAGE_CATEGORY_NAME_LENGTH} characters or fewer.`,
      })
    } else {
      value.name = name
    }
  }

  if (source.amountPaise !== undefined) {
    const amountPaise = paise(source.amountPaise)
    if (amountPaise === null || amountPaise < 0) {
      issues.push({ field: 'amountPaise', message: 'Enter a valid wage amount in whole paise.' })
    } else if (amountPaise > MAX_WAGE_PAISE) {
      issues.push({ field: 'amountPaise', message: 'Wage amount is too large.' })
    } else {
      value.amountPaise = amountPaise
    }
  }

  if (source.isActive !== undefined) {
    const isActive = bool(source.isActive)
    if (isActive === null) {
      issues.push({ field: 'isActive', message: 'isActive must be true or false.' })
    } else {
      value.isActive = isActive
    }
  }

  if (Object.keys(value).length === 0 && issues.length === 0) {
    issues.push({ field: 'body', message: 'Provide at least one field to update.' })
  }
  if (issues.length > 0) return { ok: false, issues }
  return { ok: true, value }
}

// ── scope wage setting ──────────────────────────────────────────────────────

export interface ScopeWageSettingInput {
  scopeKey: string
  wageCategoryId: string
}

export function parseScopeWageSetting(scopeKeyRaw: unknown, body: unknown): ParseResult<ScopeWageSettingInput> {
  const source = (body ?? {}) as Record<string, unknown>
  const scopeKey = str(scopeKeyRaw).trim()
  const wageCategoryId = str(source.wageCategoryId).trim()
  const issues: ValidationIssue[] = []

  if (scopeKey.length === 0) {
    issues.push({ field: 'scopeKey', message: 'Choose a penthouse or the all-three scope.' })
  }
  if (wageCategoryId.length === 0) {
    issues.push({ field: 'wageCategoryId', message: 'Choose a wage category.' })
  }

  if (issues.length > 0) return { ok: false, issues }
  return { ok: true, value: { scopeKey, wageCategoryId } }
}

// ── manager work completion ────────────────────────────────────────────────

export interface WorkCompletionInput {
  scopeKey: string
  dateKey: string
  workerId: string
  wageCategoryId: string
}

export function parseWorkCompletion(body: unknown): ParseResult<WorkCompletionInput> {
  const source = (body ?? {}) as Record<string, unknown>
  const scopeKey = str(source.scope).trim()
  const dateKey = str(source.date).trim()
  const workerId = str(source.workerId).trim()
  const wageCategoryId = str(source.wageCategoryId).trim()
  const issues: ValidationIssue[] = []

  if (scopeKey.length === 0) {
    issues.push({ field: 'scope', message: 'Choose a work scope.' })
  }
  if (dateKey.length === 0 || !isDateString(dateKey)) {
    issues.push({ field: 'date', message: 'Choose a valid work date (YYYY-MM-DD).' })
  }
  if (workerId.length === 0) {
    issues.push({ field: 'workerId', message: 'Choose the worker responsible.' })
  }
  if (wageCategoryId.length === 0) {
    issues.push({ field: 'wageCategoryId', message: 'Choose the applicable wage category.' })
  }

  if (issues.length > 0) return { ok: false, issues }
  return { ok: true, value: { scopeKey, dateKey, workerId, wageCategoryId } }
}

// ── payroll filters ────────────────────────────────────────────────────────

export interface WageRange {
  from: string
  to: string
  /** Echo of the requested preset, for the UI. */
  preset: 'month' | 'week' | 'custom'
  month: string | null
  week: string | null
}

export interface WageFilter extends WageRange {
  workerId: string | null
  propertyId: string | null
}

export function monthRange(month: string): { from: string; to: string } | null {
  const match = /^(\d{4})-(\d{2})$/.exec(month)
  if (!match) return null
  const year = Number(match[1])
  const monthIndex = Number(match[2])
  if (monthIndex < 1 || monthIndex > 12) return null
  const lastDay = new Date(Date.UTC(year, monthIndex, 0)).getUTCDate()
  const mm = String(monthIndex).padStart(2, '0')
  return { from: `${year}-${mm}-01`, to: `${year}-${mm}-${String(lastDay).padStart(2, '0')}` }
}

/** Monday → Sunday week containing `dateKey`. */
export function weekRange(dateKey: string): { from: string; to: string } {
  const date = new Date(`${dateKey}T00:00:00.000Z`)
  const offset = (date.getUTCDay() + 6) % 7
  const from = addDays(dateKey, -offset)
  return { from, to: addDays(from, 6) }
}

export function parseWageFilter(query: unknown, today: string = todayKey()): ParseResult<WageFilter> {
  const source = (query ?? {}) as Record<string, unknown>
  const issues: ValidationIssue[] = []

  const monthRaw = str(source.month).trim()
  const weekRaw = str(source.week).trim()
  const fromRaw = str(source.from).trim()
  const toRaw = str(source.to).trim()
  const workerId = str(source.workerId).trim() || null
  const propertyId = str(source.propertyId).trim() || null

  let range: WageRange | null = null

  if (monthRaw !== '') {
    const computed = monthRange(monthRaw)
    if (!computed) {
      issues.push({ field: 'month', message: 'Choose a valid month (YYYY-MM).' })
    } else {
      range = { ...computed, preset: 'month', month: monthRaw, week: null }
    }
  } else if (weekRaw !== '') {
    if (!isDateString(weekRaw)) {
      issues.push({ field: 'week', message: 'Choose a valid date inside the week.' })
    } else {
      range = { ...weekRange(weekRaw), preset: 'week', month: null, week: weekRaw }
    }
  } else if (fromRaw !== '' || toRaw !== '') {
    if (!isDateString(fromRaw) || !isDateString(toRaw)) {
      issues.push({ field: 'from', message: 'Provide both a valid start and end date.' })
    } else if (fromRaw > toRaw) {
      issues.push({ field: 'from', message: 'The start date must be on or before the end date.' })
    } else {
      range = { from: fromRaw, to: toRaw, preset: 'custom', month: null, week: null }
    }
  } else {
    const computed = monthRange(today.slice(0, 7)) as { from: string; to: string }
    range = { ...computed, preset: 'month', month: today.slice(0, 7), week: null }
  }

  if (issues.length > 0 || !range) return { ok: false, issues }
  return { ok: true, value: { ...range, workerId, propertyId } }
}

// ── settlement ─────────────────────────────────────────────────────────────

export interface SettlementInput {
  entryIds: string[]
  paymentDate: string
  paymentMethod: string
  referenceNote: string | null
}

export function parseSettlement(body: unknown): ParseResult<SettlementInput> {
  const source = (body ?? {}) as Record<string, unknown>
  const issues: ValidationIssue[] = []

  const rawIds = Array.isArray(source.entryIds) ? source.entryIds : []
  const entryIds = rawIds.filter((id): id is string => typeof id === 'string' && id.trim() !== '').map((id) => id.trim())
  if (entryIds.length === 0) {
    issues.push({ field: 'entryIds', message: 'Select at least one unsettled wage entry.' })
  } else if (entryIds.length > MAX_SETTLEMENT_ENTRIES) {
    issues.push({
      field: 'entryIds',
      message: `A settlement can include ${MAX_SETTLEMENT_ENTRIES} entries or fewer.`,
    })
  } else if (new Set(entryIds).size !== entryIds.length) {
    issues.push({ field: 'entryIds', message: 'Each wage entry may appear only once.' })
  }

  const paymentDate = str(source.paymentDate).trim()
  if (paymentDate === '' || !isDateString(paymentDate)) {
    issues.push({ field: 'paymentDate', message: 'Choose a valid payment date (YYYY-MM-DD).' })
  }

  const paymentMethod = str(source.paymentMethod).trim()
  if (paymentMethod.length === 0) {
    issues.push({ field: 'paymentMethod', message: 'Enter the payment method.' })
  } else if (paymentMethod.length > MAX_PAYMENT_METHOD_LENGTH) {
    issues.push({
      field: 'paymentMethod',
      message: `Payment method must be ${MAX_PAYMENT_METHOD_LENGTH} characters or fewer.`,
    })
  }

  const note = optionalString(source.referenceNote)
  if (note !== null && note.length > MAX_SETTLEMENT_NOTE_LENGTH) {
    issues.push({
      field: 'referenceNote',
      message: `Reference / note must be ${MAX_SETTLEMENT_NOTE_LENGTH} characters or fewer.`,
    })
  }

  if (issues.length > 0) return { ok: false, issues }
  return {
    ok: true,
    value: {
      entryIds,
      paymentDate,
      paymentMethod,
      referenceNote: note === '' ? null : note,
    },
  }
}
