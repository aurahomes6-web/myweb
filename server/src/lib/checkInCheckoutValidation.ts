import { isIndianPhone } from './bookingValidation.js'
import { asTrimmed } from './validation.js'

/**
 * Validation for the post-booking early check-in / late checkout feature.
 *
 * Durations are normalised to whole minutes so fractional hours are exact
 * (1.5 h → 90). Prices are integer paise and are ALWAYS read from the database
 * when a customer submits a request — a client-supplied price is never parsed.
 */

export type CheckInCheckoutOptionType = 'EARLY_CHECK_IN' | 'LATE_CHECKOUT'

export interface CheckInCheckoutSettingsUpdateInput {
  standardCheckInTime: string
  standardCheckOutTime: string
  earlyCheckInEnabled: boolean
  lateCheckoutEnabled: boolean
}

export interface CheckInCheckoutOptionCreateInput {
  type: CheckInCheckoutOptionType
  durationMinutes: number
  label: string
  pricePaise: number
  isActive: boolean
}

export interface CheckInCheckoutOptionUpdateInput {
  durationMinutes?: number
  label?: string
  pricePaise?: number
  isActive?: boolean
}

export interface CheckInCheckoutOptionReorderInput {
  type: CheckInCheckoutOptionType
  ids: string[]
}

export interface CheckInCheckoutRequestInput {
  primaryPhone: string
  earlyCheckInOptionId: string | null
  lateCheckoutOptionId: string | null
  note: string | null
}

export interface ValidationIssue {
  field: string
  message: string
}

export type ValidationResult<T> =
  | { ok: true; value: T; issues: [] }
  | { ok: false; issues: ValidationIssue[] }

export const MAX_NOTE_LENGTH = 500
export const MAX_OPTION_LABEL_LENGTH = 80
export const MAX_OPTION_DURATION_MINUTES = 24 * 60
export const MIN_OPTION_DURATION_MINUTES = 15
export const MAX_OPTION_PRICE_PAISE = 100_000_000

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function fail<T>(issues: ValidationIssue[]): ValidationResult<T> {
  return { ok: false, issues }
}

function ok<T>(value: T): ValidationResult<T> {
  return { ok: true, value, issues: [] }
}

export function isValidTimeHHmm(value: unknown): value is string {
  return typeof value === 'string' && TIME_RE.test(value)
}

function asBoolean(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null
}

/** Parse a positive price in integer paise (0 is allowed for a free extra). */
function parsePricePaise(value: unknown): number | null {
  const candidate =
    typeof value === 'string' && value.trim().length > 0 ? Number(value.trim()) : value
  if (typeof candidate !== 'number' || !Number.isInteger(candidate)) return null
  if (candidate < 0 || candidate > MAX_OPTION_PRICE_PAISE) return null
  return candidate
}

/**
 * Accept a duration in hours (number or numeric string) and convert it to
 * whole minutes. Fractions like 1.5 and 2.25 are exact; anything that cannot be
 * represented as a whole minute is rejected.
 */
export function parseDurationHoursToMinutes(value: unknown): number | null {
  const candidate =
    typeof value === 'string' && value.trim().length > 0 ? Number(value.trim()) : value
  if (typeof candidate !== 'number' || !Number.isFinite(candidate) || candidate <= 0) {
    return null
  }
  const minutes = Math.round(candidate * 60)
  if (Math.abs(candidate * 60 - minutes) > 1e-6) return null
  if (minutes < MIN_OPTION_DURATION_MINUTES || minutes > MAX_OPTION_DURATION_MINUTES) {
    return null
  }
  return minutes
}

function parseOptionType(value: unknown): CheckInCheckoutOptionType | null {
  return value === 'EARLY_CHECK_IN' || value === 'LATE_CHECKOUT' ? value : null
}

export function parseCheckInCheckoutSettingsUpdate(
  body: unknown
): ValidationResult<CheckInCheckoutSettingsUpdateInput> {
  if (!isRecord(body)) {
    return fail([{ field: 'body', message: 'A JSON request body is required.' }])
  }

  const issues: ValidationIssue[] = []
  const checkIn = body.standardCheckInTime
  const checkOut = body.standardCheckOutTime
  const earlyEnabled = asBoolean(body.earlyCheckInEnabled)
  const lateEnabled = asBoolean(body.lateCheckoutEnabled)

  if (!isValidTimeHHmm(checkIn)) {
    issues.push({
      field: 'standardCheckInTime',
      message: 'Use a 24-hour time such as 14:00.',
    })
  }
  if (!isValidTimeHHmm(checkOut)) {
    issues.push({
      field: 'standardCheckOutTime',
      message: 'Use a 24-hour time such as 11:00.',
    })
  }
  if (earlyEnabled === null) {
    issues.push({
      field: 'earlyCheckInEnabled',
      message: 'Choose whether early check-in requests are enabled.',
    })
  }
  if (lateEnabled === null) {
    issues.push({
      field: 'lateCheckoutEnabled',
      message: 'Choose whether late checkout requests are enabled.',
    })
  }

  if (issues.length > 0) return fail(issues)
  return ok({
    standardCheckInTime: checkIn as string,
    standardCheckOutTime: checkOut as string,
    earlyCheckInEnabled: earlyEnabled as boolean,
    lateCheckoutEnabled: lateEnabled as boolean,
  })
}

export function parseCheckInCheckoutOptionCreate(
  body: unknown
): ValidationResult<CheckInCheckoutOptionCreateInput> {
  if (!isRecord(body)) {
    return fail([{ field: 'body', message: 'A JSON request body is required.' }])
  }

  const issues: ValidationIssue[] = []
  const type = parseOptionType(body.type)
  const durationMinutes = parseDurationHoursToMinutes(body.durationHours)
  const label = asTrimmed(body.label, MAX_OPTION_LABEL_LENGTH)
  const pricePaise = parsePricePaise(body.pricePaise)
  const isActive = body.isActive === undefined ? true : asBoolean(body.isActive)

  if (!type) issues.push({ field: 'type', message: 'Choose early check-in or late checkout.' })
  if (durationMinutes === null) {
    issues.push({
      field: 'durationHours',
      message: `Enter a duration between ${MIN_OPTION_DURATION_MINUTES / 60} and ${MAX_OPTION_DURATION_MINUTES / 60} hours (for example 1.5).`,
    })
  }
  if (!label) {
    issues.push({
      field: 'label',
      message: `Enter a customer-facing label of ${MAX_OPTION_LABEL_LENGTH} characters or fewer.`,
    })
  }
  if (pricePaise === null) {
    issues.push({ field: 'pricePaise', message: 'Enter a valid extra charge in INR.' })
  }
  if (isActive === null) {
    issues.push({ field: 'isActive', message: 'Choose whether this option is active.' })
  }

  if (issues.length > 0) return fail(issues)
  return ok({
    type: type as CheckInCheckoutOptionType,
    durationMinutes: durationMinutes as number,
    label: label as string,
    pricePaise: pricePaise as number,
    isActive: isActive as boolean,
  })
}

export function parseCheckInCheckoutOptionUpdate(
  body: unknown
): ValidationResult<CheckInCheckoutOptionUpdateInput> {
  if (!isRecord(body)) {
    return fail([{ field: 'body', message: 'A JSON request body is required.' }])
  }

  const issues: ValidationIssue[] = []
  const value: CheckInCheckoutOptionUpdateInput = {}

  if (body.durationHours !== undefined) {
    const durationMinutes = parseDurationHoursToMinutes(body.durationHours)
    if (durationMinutes === null) {
      issues.push({
        field: 'durationHours',
        message: `Enter a duration between ${MIN_OPTION_DURATION_MINUTES / 60} and ${MAX_OPTION_DURATION_MINUTES / 60} hours (for example 1.5).`,
      })
    } else {
      value.durationMinutes = durationMinutes
    }
  }

  if (body.label !== undefined) {
    const label = asTrimmed(body.label, MAX_OPTION_LABEL_LENGTH)
    if (!label) {
      issues.push({
        field: 'label',
        message: `Enter a customer-facing label of ${MAX_OPTION_LABEL_LENGTH} characters or fewer.`,
      })
    } else {
      value.label = label
    }
  }

  if (body.pricePaise !== undefined) {
    const pricePaise = parsePricePaise(body.pricePaise)
    if (pricePaise === null) {
      issues.push({ field: 'pricePaise', message: 'Enter a valid extra charge in INR.' })
    } else {
      value.pricePaise = pricePaise
    }
  }

  if (body.isActive !== undefined) {
    const isActive = asBoolean(body.isActive)
    if (isActive === null) {
      issues.push({ field: 'isActive', message: 'Choose whether this option is active.' })
    } else {
      value.isActive = isActive
    }
  }

  if (issues.length > 0) return fail(issues)
  if (Object.keys(value).length === 0) {
    return fail([{ field: 'body', message: 'Provide at least one field to update.' }])
  }
  return ok(value)
}

export function parseCheckInCheckoutOptionReorder(
  body: unknown
): ValidationResult<CheckInCheckoutOptionReorderInput> {
  if (!isRecord(body)) {
    return fail([{ field: 'body', message: 'A JSON request body is required.' }])
  }

  const type = parseOptionType(body.type)
  const rawIds = body.ids
  const ids = Array.isArray(rawIds) && rawIds.every((id) => typeof id === 'string' && id.length > 0)
    ? (rawIds as string[])
    : null

  const issues: ValidationIssue[] = []
  if (!type) issues.push({ field: 'type', message: 'Choose early check-in or late checkout.' })
  if (!ids) {
    issues.push({ field: 'ids', message: 'Provide the option ids in display order.' })
  } else if (new Set(ids).size !== ids.length) {
    issues.push({ field: 'ids', message: 'Each option id may appear only once.' })
  }

  if (issues.length > 0) return fail(issues)
  return ok({ type: type as CheckInCheckoutOptionType, ids: ids as string[] })
}

export function parseCheckInCheckoutRequest(
  body: unknown
): ValidationResult<CheckInCheckoutRequestInput> {
  if (!isRecord(body)) {
    return fail([{ field: 'body', message: 'A JSON request body is required.' }])
  }

  const issues: ValidationIssue[] = []
  const primaryPhone = asTrimmed(body.primaryPhone, 40)
  const earlyId = body.earlyCheckInOptionId
  const lateId = body.lateCheckoutOptionId
  const note = body.note === undefined || body.note === null || body.note === ''
    ? null
    : asTrimmed(body.note, MAX_NOTE_LENGTH)

  if (!primaryPhone || !isIndianPhone(primaryPhone)) {
    issues.push({
      field: 'primaryPhone',
      message: 'Enter the primary contact phone used for this booking.',
    })
  }

  const early = earlyId === undefined || earlyId === null || earlyId === '' ? null : earlyId
  const late = lateId === undefined || lateId === null || lateId === '' ? null : lateId
  if (early !== null && typeof early !== 'string') {
    issues.push({ field: 'earlyCheckInOptionId', message: 'Choose a valid early check-in option.' })
  }
  if (late !== null && typeof late !== 'string') {
    issues.push({ field: 'lateCheckoutOptionId', message: 'Choose a valid late checkout option.' })
  }
  if (early === null && late === null) {
    issues.push({
      field: 'options',
      message: 'Choose early check-in, late checkout, or both.',
    })
  }
  if (note === null && typeof body.note === 'string' && body.note.trim().length > MAX_NOTE_LENGTH) {
    issues.push({
      field: 'note',
      message: `Keep your note to ${MAX_NOTE_LENGTH} characters or fewer.`,
    })
  }

  if (issues.length > 0) return fail(issues)
  return ok({
    primaryPhone: primaryPhone as string,
    earlyCheckInOptionId: typeof early === 'string' ? early : null,
    lateCheckoutOptionId: typeof late === 'string' ? late : null,
    note,
  })
}
