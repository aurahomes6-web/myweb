import { isIndianPhone } from './bookingValidation.js'
import { isUtrReference, normalizeUtr } from './paymentValidation.js'
import { asTrimmed } from './validation.js'

/**
 * Validation for the dynamic Add-ons system.
 *
 * A client never supplies an add-on price, a line total or a payment status.
 * Only item ids, quantities and free-text requirements are parsed here; the
 * service re-reads every price from PostgreSQL and recalculates all totals.
 */

export interface ValidationIssue {
  field: string
  message: string
}

export type ValidationResult<T> =
  | { ok: true; value: T; issues: [] }
  | { ok: false; issues: ValidationIssue[] }

export const MAX_ADDON_NAME_LENGTH = 120
export const MAX_ADDON_DESCRIPTION_LENGTH = 1000
export const MAX_ADDON_CATEGORY_LENGTH = 60
export const MAX_CUSTOMER_NAME_LENGTH = 120
export const MAX_CATEGORY_SORT_ORDER = 10_000
export const MAX_ADDON_PRICE_PAISE = 100_000_000
export const MAX_ADDON_QUANTITY = 20
export const MAX_ADDON_ITEM_QUANTITY = 99
export const MAX_CUSTOM_REQUIREMENTS_LENGTH = 1000
export const MAX_SERVICE_NOTE_LENGTH = 1000
export const MAX_QUOTE_MESSAGE_LENGTH = 1000
export const MAX_REJECTION_MESSAGE_LENGTH = 500

export const ADD_ON_SERVICE_STATUSES = [
  'PENDING_REVIEW',
  'APPROVED',
  'REJECTED',
  'IN_PROGRESS',
  'COMPLETED',
] as const
export type AddOnServiceStatusValue = (typeof ADD_ON_SERVICE_STATUSES)[number]

export interface AddOnCategoryCreateInput {
  name: string
  sortOrder?: number
}

export interface AddOnCategoryUpdateInput {
  name?: string
  sortOrder?: number
}

export interface AddOnCreateInput {
  name: string
  description: string
  /** Admin-managed category id; takes precedence over legacy `category` text. */
  categoryId?: string | null
  /** Legacy free-text category, kept for backwards compatibility. */
  category?: string | null
  pricePaise: number
  isActive: boolean
  maxQuantity: number | null
}

export interface AddOnUpdateInput {
  name?: string
  description?: string
  categoryId?: string | null
  category?: string | null
  pricePaise?: number
  isActive?: boolean
  maxQuantity?: number | null
}

export interface AddOnReorderInput {
  ids: string[]
}

export interface AddOnOrderItemInput {
  addOnId: string
  quantity: number
}

export interface AddOnOrderInput {
  customerName: string
  phone: string
  items: AddOnOrderItemInput[]
  earlyCheckInOptionId: string | null
  lateCheckoutOptionId: string | null
  customRequirements: string | null
  /** Required by the service when the server-calculated total is above zero. */
  utr: string | null
}

export interface AddOnQuoteAcceptInput {
  phone: string
}

export interface AddOnQuotePaymentInput {
  phone: string
  utr: string
}

export interface AdminAddOnDecisionInput {
  rejectionMessage: string | null
}

export interface AdminAddOnServiceInput {
  status: AddOnServiceStatusValue
  note: string | null
}

export interface AdminAddOnQuoteInput {
  amountPaise: number
  message: string | null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function fail<T>(issues: ValidationIssue[]): ValidationResult<T> {
  return { ok: false, issues }
}

function ok<T>(value: T): ValidationResult<T> {
  return { ok: true, value, issues: [] }
}

function parseInteger(value: unknown, min: number, max: number): number | null {
  const candidate =
    typeof value === 'string' && value.trim().length > 0 ? Number(value.trim()) : value
  if (typeof candidate !== 'number' || !Number.isInteger(candidate)) return null
  if (candidate < min || candidate > max) return null
  return candidate
}

function parseOptionalText(value: unknown, maxLength: number): string | null {
  if (value === undefined || value === null || value === '') return null
  return asTrimmed(value, maxLength)
}

function parseOptionalId(value: unknown): string | null | undefined {
  if (value === undefined) return undefined
  if (value === null || value === '') return null
  return asTrimmed(value, 60)
}

export function parseAddOnCategoryCreate(body: unknown): ValidationResult<AddOnCategoryCreateInput> {
  if (!isRecord(body)) {
    return fail([{ field: 'body', message: 'A JSON request body is required.' }])
  }
  const issues: ValidationIssue[] = []
  const name = asTrimmed(body.name, MAX_ADDON_CATEGORY_LENGTH)
  if (!name) {
    issues.push({
      field: 'name',
      message: `Enter a category name of ${MAX_ADDON_CATEGORY_LENGTH} characters or fewer.`,
    })
  }
  const sortOrder =
    body.sortOrder === undefined || body.sortOrder === null || body.sortOrder === ''
      ? 0
      : parseInteger(body.sortOrder, 0, MAX_CATEGORY_SORT_ORDER)
  if (sortOrder === null) {
    issues.push({
      field: 'sortOrder',
      message: `Enter a display order between 0 and ${MAX_CATEGORY_SORT_ORDER}.`,
    })
  }
  if (issues.length > 0) return fail(issues)
  return ok({ name: name as string, sortOrder: sortOrder as number })
}

export function parseAddOnCategoryUpdate(body: unknown): ValidationResult<AddOnCategoryUpdateInput> {
  if (!isRecord(body)) {
    return fail([{ field: 'body', message: 'A JSON request body is required.' }])
  }
  const issues: ValidationIssue[] = []
  const value: AddOnCategoryUpdateInput = {}
  if (body.name !== undefined) {
    const name = asTrimmed(body.name, MAX_ADDON_CATEGORY_LENGTH)
    if (!name) {
      issues.push({
        field: 'name',
        message: `Enter a category name of ${MAX_ADDON_CATEGORY_LENGTH} characters or fewer.`,
      })
    } else {
      value.name = name
    }
  }
  if (body.sortOrder !== undefined) {
    const sortOrder =
      body.sortOrder === null || body.sortOrder === ''
        ? 0
        : parseInteger(body.sortOrder, 0, MAX_CATEGORY_SORT_ORDER)
    if (sortOrder === null) {
      issues.push({
        field: 'sortOrder',
        message: `Enter a display order between 0 and ${MAX_CATEGORY_SORT_ORDER}.`,
      })
    } else {
      value.sortOrder = sortOrder
    }
  }
  if (issues.length > 0) return fail(issues)
  if (Object.keys(value).length === 0) {
    return fail([{ field: 'body', message: 'Provide at least one field to update.' }])
  }
  return ok(value)
}

export function parseAddOnCreate(body: unknown): ValidationResult<AddOnCreateInput> {
  if (!isRecord(body)) {
    return fail([{ field: 'body', message: 'A JSON request body is required.' }])
  }

  const issues: ValidationIssue[] = []
  const name = asTrimmed(body.name, MAX_ADDON_NAME_LENGTH)
  const description = body.description === undefined ? '' : asTrimmed(body.description, MAX_ADDON_DESCRIPTION_LENGTH)
  const category = parseOptionalText(body.category, MAX_ADDON_CATEGORY_LENGTH)
  const categoryId = parseOptionalId(body.categoryId)
  const pricePaise = parseInteger(body.pricePaise, 0, MAX_ADDON_PRICE_PAISE)
  const isActive = body.isActive === undefined ? true : typeof body.isActive === 'boolean' ? body.isActive : null
  const maxQuantity =
    body.maxQuantity === undefined || body.maxQuantity === null || body.maxQuantity === ''
      ? null
      : parseInteger(body.maxQuantity, 1, MAX_ADDON_ITEM_QUANTITY)

  if (!name) {
    issues.push({
      field: 'name',
      message: `Enter an add-on name of ${MAX_ADDON_NAME_LENGTH} characters or fewer.`,
    })
  }
  if (description === null) {
    issues.push({
      field: 'description',
      message: `Keep the description to ${MAX_ADDON_DESCRIPTION_LENGTH} characters or fewer.`,
    })
  }
  if (body.category !== undefined && body.category !== null && body.category !== '' && !category) {
    issues.push({
      field: 'category',
      message: `Keep the category to ${MAX_ADDON_CATEGORY_LENGTH} characters or fewer.`,
    })
  }
  if (categoryId === undefined || (categoryId !== null && categoryId.length === 0)) {
    issues.push({ field: 'categoryId', message: 'Choose a valid category.' })
  }
  if (pricePaise === null) {
    issues.push({ field: 'pricePaise', message: 'Enter a valid fixed price in INR.' })
  }
  if (isActive === null) {
    issues.push({ field: 'isActive', message: 'Choose whether this add-on is active.' })
  }
  if (
    body.maxQuantity !== undefined &&
    body.maxQuantity !== null &&
    body.maxQuantity !== '' &&
    maxQuantity === null
  ) {
    issues.push({
      field: 'maxQuantity',
      message: `Enter a quantity limit between 1 and ${MAX_ADDON_ITEM_QUANTITY}, or leave it blank.`,
    })
  }

  if (issues.length > 0) return fail(issues)
  return ok({
    name: name as string,
    description: (description ?? '') as string,
    category,
    categoryId: categoryId ?? null,
    pricePaise: pricePaise as number,
    isActive: isActive as boolean,
    maxQuantity,
  })
}

export function parseAddOnUpdate(body: unknown): ValidationResult<AddOnUpdateInput> {
  if (!isRecord(body)) {
    return fail([{ field: 'body', message: 'A JSON request body is required.' }])
  }

  const issues: ValidationIssue[] = []
  const value: AddOnUpdateInput = {}

  if (body.name !== undefined) {
    const name = asTrimmed(body.name, MAX_ADDON_NAME_LENGTH)
    if (!name) {
      issues.push({
        field: 'name',
        message: `Enter an add-on name of ${MAX_ADDON_NAME_LENGTH} characters or fewer.`,
      })
    } else {
      value.name = name
    }
  }

  if (body.description !== undefined) {
    const description = asTrimmed(body.description, MAX_ADDON_DESCRIPTION_LENGTH)
    if (description === null && typeof body.description === 'string' && body.description.trim().length > 0) {
      issues.push({
        field: 'description',
        message: `Keep the description to ${MAX_ADDON_DESCRIPTION_LENGTH} characters or fewer.`,
      })
    } else {
      value.description = description ?? ''
    }
  }

  if (body.category !== undefined) {
    const category = parseOptionalText(body.category, MAX_ADDON_CATEGORY_LENGTH)
    if (
      body.category !== null &&
      body.category !== '' &&
      category === null
    ) {
      issues.push({
        field: 'category',
        message: `Keep the category to ${MAX_ADDON_CATEGORY_LENGTH} characters or fewer.`,
      })
    } else {
      value.category = category
    }
  }

  if (body.categoryId !== undefined) {
    const categoryId = parseOptionalId(body.categoryId)
    if (categoryId === undefined || (categoryId !== null && categoryId.length === 0)) {
      issues.push({ field: 'categoryId', message: 'Choose a valid category.' })
    } else {
      value.categoryId = categoryId
    }
  }

  if (body.pricePaise !== undefined) {
    const pricePaise = parseInteger(body.pricePaise, 0, MAX_ADDON_PRICE_PAISE)
    if (pricePaise === null) {
      issues.push({ field: 'pricePaise', message: 'Enter a valid fixed price in INR.' })
    } else {
      value.pricePaise = pricePaise
    }
  }

  if (body.isActive !== undefined) {
    if (typeof body.isActive !== 'boolean') {
      issues.push({ field: 'isActive', message: 'Choose whether this add-on is active.' })
    } else {
      value.isActive = body.isActive
    }
  }

  if (body.maxQuantity !== undefined) {
    if (body.maxQuantity === null || body.maxQuantity === '') {
      value.maxQuantity = null
    } else {
      const maxQuantity = parseInteger(body.maxQuantity, 1, MAX_ADDON_ITEM_QUANTITY)
      if (maxQuantity === null) {
        issues.push({
          field: 'maxQuantity',
          message: `Enter a quantity limit between 1 and ${MAX_ADDON_ITEM_QUANTITY}, or leave it blank.`,
        })
      } else {
        value.maxQuantity = maxQuantity
      }
    }
  }

  if (issues.length > 0) return fail(issues)
  if (Object.keys(value).length === 0) {
    return fail([{ field: 'body', message: 'Provide at least one field to update.' }])
  }
  return ok(value)
}

export function parseAddOnReorder(body: unknown): ValidationResult<AddOnReorderInput> {
  if (!isRecord(body)) {
    return fail([{ field: 'body', message: 'A JSON request body is required.' }])
  }
  const rawIds = body.ids
  const ids =
    Array.isArray(rawIds) && rawIds.every((id) => typeof id === 'string' && id.length > 0)
      ? (rawIds as string[])
      : null

  const issues: ValidationIssue[] = []
  if (!ids) {
    issues.push({ field: 'ids', message: 'Provide the add-on ids in display order.' })
  } else if (ids.length === 0) {
    issues.push({ field: 'ids', message: 'There are no add-ons to reorder.' })
  } else if (new Set(ids).size !== ids.length) {
    issues.push({ field: 'ids', message: 'Each add-on id may appear only once.' })
  }
  if (issues.length > 0) return fail(issues)
  return ok({ ids: ids as string[] })
}

function parseCustomerName(body: Record<string, unknown>): {
  customerName: string | null
  issues: ValidationIssue[]
} {
  const raw = body.customerName ?? body.name
  const customerName = asTrimmed(raw, MAX_CUSTOMER_NAME_LENGTH)
  if (!customerName) {
    return {
      customerName: null,
      issues: [
        {
          field: 'customerName',
          message: `Enter your name (${MAX_CUSTOMER_NAME_LENGTH} characters or fewer).`,
        },
      ],
    }
  }
  return { customerName, issues: [] }
}

function parseCustomerPhone(body: Record<string, unknown>): {
  phone: string | null
  issues: ValidationIssue[]
} {
  const raw = body.phone ?? body.primaryPhone
  const phone = asTrimmed(raw, 40)
  if (!phone || !isIndianPhone(phone)) {
    return {
      phone: null,
      issues: [{ field: 'phone', message: 'Enter a valid 10-digit Indian phone number.' }],
    }
  }
  return { phone, issues: [] }
}

export function parseAddOnOrder(body: unknown): ValidationResult<AddOnOrderInput> {
  if (!isRecord(body)) {
    return fail([{ field: 'body', message: 'A JSON request body is required.' }])
  }

  const name = parseCustomerName(body)
  const contact = parseCustomerPhone(body)
  const issues = [...name.issues, ...contact.issues]

  const rawItems = body.items
  const items: AddOnOrderItemInput[] = []
  if (rawItems !== undefined) {
    if (!Array.isArray(rawItems)) {
      issues.push({ field: 'items', message: 'Choose add-ons from the catalogue.' })
    } else {
      for (const rawItem of rawItems) {
        if (!isRecord(rawItem)) {
          issues.push({ field: 'items', message: 'Choose valid add-ons from the catalogue.' })
          continue
        }
        const addOnId = asTrimmed(rawItem.addOnId, 60)
        const quantity =
          rawItem.quantity === undefined ? 1 : parseInteger(rawItem.quantity, 1, MAX_ADDON_ITEM_QUANTITY)
        if (!addOnId) {
          issues.push({ field: 'items', message: 'Each selected add-on needs a valid id.' })
          continue
        }
        if (quantity === null) {
          issues.push({
            field: 'items',
            message: `Each add-on quantity must be between 1 and ${MAX_ADDON_ITEM_QUANTITY}.`,
          })
          continue
        }
        items.push({ addOnId, quantity })
      }
    }
  }
  if (new Set(items.map((item) => item.addOnId)).size !== items.length) {
    issues.push({ field: 'items', message: 'Each add-on may be selected only once.' })
  }

  const earlyId = parseOptionalText(body.earlyCheckInOptionId, 60)
  const lateId = parseOptionalText(body.lateCheckoutOptionId, 60)
  if (
    body.earlyCheckInOptionId !== undefined &&
    body.earlyCheckInOptionId !== null &&
    body.earlyCheckInOptionId !== '' &&
    !earlyId
  ) {
    issues.push({ field: 'earlyCheckInOptionId', message: 'Choose a valid early check-in option.' })
  }
  if (
    body.lateCheckoutOptionId !== undefined &&
    body.lateCheckoutOptionId !== null &&
    body.lateCheckoutOptionId !== '' &&
    !lateId
  ) {
    issues.push({ field: 'lateCheckoutOptionId', message: 'Choose a valid late checkout option.' })
  }

  let customRequirements: string | null = null
  if (body.customRequirements !== undefined && body.customRequirements !== null && body.customRequirements !== '') {
    customRequirements = asTrimmed(body.customRequirements, MAX_CUSTOM_REQUIREMENTS_LENGTH)
    if (customRequirements === null) {
      issues.push({
        field: 'customRequirements',
        message: `Keep your requirements to ${MAX_CUSTOM_REQUIREMENTS_LENGTH} characters or fewer.`,
      })
    }
  }

  let utr: string | null = null
  if (body.utr !== undefined && body.utr !== null && body.utr !== '') {
    if (!isUtrReference(body.utr)) {
      issues.push({
        field: 'utr',
        message: 'Enter the 12–22 character UTR (transaction reference) from your UPI payment.',
      })
    } else {
      utr = normalizeUtr(body.utr)
    }
  }

  if (items.length === 0 && !earlyId && !lateId && !customRequirements) {
    issues.push({
      field: 'items',
      message: 'Choose at least one add-on, an extra-time option, or describe your requirements.',
    })
  }

  if (issues.length > 0) return fail(issues)
  return ok({
    customerName: name.customerName as string,
    phone: contact.phone as string,
    items,
    earlyCheckInOptionId: earlyId,
    lateCheckoutOptionId: lateId,
    customRequirements,
    utr,
  })
}

export function parseAddOnQuoteAccept(body: unknown): ValidationResult<AddOnQuoteAcceptInput> {
  if (!isRecord(body)) {
    return fail([{ field: 'body', message: 'A JSON request body is required.' }])
  }
  const contact = parseCustomerPhone(body)
  if (!contact.phone) return fail(contact.issues)
  return ok({ phone: contact.phone })
}

export function parseAddOnQuotePayment(body: unknown): ValidationResult<AddOnQuotePaymentInput> {
  if (!isRecord(body)) {
    return fail([{ field: 'body', message: 'A JSON request body is required.' }])
  }
  const contact = parseCustomerPhone(body)
  const issues = [...contact.issues]
  if (!isUtrReference(body.utr)) {
    issues.push({
      field: 'utr',
      message: 'Enter the 12–22 character UTR (transaction reference) from your UPI payment.',
    })
  }
  if (issues.length > 0) return fail(issues)
  return ok({ phone: contact.phone as string, utr: normalizeUtr(body.utr) as string })
}

export function parseAdminAddOnDecision(body: unknown): ValidationResult<AdminAddOnDecisionInput> {
  if (body === undefined || body === null) return ok({ rejectionMessage: null })
  if (!isRecord(body)) {
    return fail([{ field: 'body', message: 'A JSON request body is required.' }])
  }
  if (body.rejectionMessage === undefined || body.rejectionMessage === null || body.rejectionMessage === '') {
    return ok({ rejectionMessage: null })
  }
  const rejectionMessage = asTrimmed(body.rejectionMessage, MAX_REJECTION_MESSAGE_LENGTH)
  if (!rejectionMessage) {
    return fail([
      {
        field: 'rejectionMessage',
        message: `Keep the rejection reason to ${MAX_REJECTION_MESSAGE_LENGTH} characters or fewer.`,
      },
    ])
  }
  return ok({ rejectionMessage })
}

export function parseAdminAddOnService(body: unknown): ValidationResult<AdminAddOnServiceInput> {
  if (!isRecord(body)) {
    return fail([{ field: 'body', message: 'A JSON request body is required.' }])
  }
  const status = body.status
  if (!ADD_ON_SERVICE_STATUSES.includes(status as AddOnServiceStatusValue)) {
    return fail([{ field: 'status', message: 'Choose a valid service status.' }])
  }
  let note: string | null = null
  if (body.note !== undefined && body.note !== null && body.note !== '') {
    note = asTrimmed(body.note, MAX_SERVICE_NOTE_LENGTH)
    if (note === null) {
      return fail([
        {
          field: 'note',
          message: `Keep the service note to ${MAX_SERVICE_NOTE_LENGTH} characters or fewer.`,
        },
      ])
    }
  }
  return ok({ status: status as AddOnServiceStatusValue, note })
}

export function parseAdminAddOnQuote(body: unknown): ValidationResult<AdminAddOnQuoteInput> {
  if (!isRecord(body)) {
    return fail([{ field: 'body', message: 'A JSON request body is required.' }])
  }
  const amountPaise = parseInteger(body.amountPaise, 1, MAX_ADDON_PRICE_PAISE)
  const issues: ValidationIssue[] = []
  if (amountPaise === null) {
    issues.push({ field: 'amountPaise', message: 'Enter a quotation amount in INR.' })
  }
  let message: string | null = null
  if (body.message !== undefined && body.message !== null && body.message !== '') {
    message = asTrimmed(body.message, MAX_QUOTE_MESSAGE_LENGTH)
    if (message === null) {
      issues.push({
        field: 'message',
        message: `Keep the quotation note to ${MAX_QUOTE_MESSAGE_LENGTH} characters or fewer.`,
      })
    }
  }
  if (issues.length > 0) return fail(issues)
  return ok({ amountPaise: amountPaise as number, message })
}
