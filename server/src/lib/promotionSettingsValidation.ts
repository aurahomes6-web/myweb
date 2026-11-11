import { asTrimmed } from './validation.js'

/**
 * Admin payload for the promotional banner (heading, description, destination
 * URL, optional image alt text and the independent show/placement switches).
 * The optional image binary is managed through a separate upload endpoint.
 *
 * Validation is deliberately strict on the destination URL: only an absolute
 * http(s) URL is accepted so a saved banner can never point at `javascript:`,
 * `data:` or a relative path.
 */

export interface PromotionSettingsUpdateInput {
  enabled: boolean
  heading: string
  description: string
  websiteUrl: string
  imageAlt: string
  showVisit: boolean
  showCopy: boolean
  showBookmark: boolean
  showOnPayment: boolean
  showOnConfirmation: boolean
  showOnTracking: boolean
}

export interface ValidationIssue {
  field: string
  message: string
}

export type PromotionSettingsUpdateResult =
  | { ok: true; value: PromotionSettingsUpdateInput }
  | { ok: false; issues: ValidationIssue[] }

export const PROMOTION_HEADING_MAX_LENGTH = 120
export const PROMOTION_DESCRIPTION_MAX_LENGTH = 400
export const PROMOTION_IMAGE_ALT_MAX_LENGTH = 160
export const PROMOTION_WEBSITE_URL_MAX_LENGTH = 500

const BOOLEAN_FIELDS = [
  'enabled',
  'showVisit',
  'showCopy',
  'showBookmark',
  'showOnPayment',
  'showOnConfirmation',
  'showOnTracking',
] as const

type BooleanField = (typeof BOOLEAN_FIELDS)[number]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Absolute http(s) URL only; returns the normalized form or null when invalid. */
export function normalizeWebsiteUrl(value: string): string | null {
  try {
    const parsed = new URL(value)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    if (parsed.hostname.length === 0) return null
    return parsed.toString()
  } catch {
    return null
  }
}

export function parsePromotionSettingsUpdate(body: unknown): PromotionSettingsUpdateResult {
  if (!isRecord(body)) {
    return { ok: false, issues: [{ field: 'body', message: 'A JSON request body is required.' }] }
  }

  const issues: ValidationIssue[] = []

  const booleans = {} as Record<BooleanField, boolean>
  for (const field of BOOLEAN_FIELDS) {
    const value = body[field]
    if (typeof value !== 'boolean') {
      issues.push({ field, message: 'This setting must be true or false.' })
    } else {
      booleans[field] = value
    }
  }

  const heading = asTrimmed(body.heading, PROMOTION_HEADING_MAX_LENGTH)
  if (!heading) {
    issues.push({
      field: 'heading',
      message:
        typeof body.heading === 'string' && body.heading.trim().length > PROMOTION_HEADING_MAX_LENGTH
          ? `Heading must be ${PROMOTION_HEADING_MAX_LENGTH} characters or fewer.`
          : 'Heading is required.',
    })
  }

  const description = asTrimmed(body.description, PROMOTION_DESCRIPTION_MAX_LENGTH)
  if (!description) {
    issues.push({
      field: 'description',
      message:
        typeof body.description === 'string' &&
        body.description.trim().length > PROMOTION_DESCRIPTION_MAX_LENGTH
          ? `Description must be ${PROMOTION_DESCRIPTION_MAX_LENGTH} characters or fewer.`
          : 'Description is required.',
    })
  }

  const rawAlt = body.imageAlt ?? ''
  let imageAlt = ''
  if (typeof rawAlt !== 'string') {
    issues.push({ field: 'imageAlt', message: 'Image alt text must be text.' })
  } else if (rawAlt.trim().length > PROMOTION_IMAGE_ALT_MAX_LENGTH) {
    issues.push({
      field: 'imageAlt',
      message: `Alt text must be ${PROMOTION_IMAGE_ALT_MAX_LENGTH} characters or fewer.`,
    })
  } else {
    imageAlt = rawAlt.trim()
  }

  const rawUrl = asTrimmed(body.websiteUrl, PROMOTION_WEBSITE_URL_MAX_LENGTH)
  let websiteUrl = ''
  if (!rawUrl) {
    issues.push({
      field: 'websiteUrl',
      message:
        typeof body.websiteUrl === 'string' &&
        body.websiteUrl.trim().length > PROMOTION_WEBSITE_URL_MAX_LENGTH
          ? `Website URL must be ${PROMOTION_WEBSITE_URL_MAX_LENGTH} characters or fewer.`
          : 'Website URL is required.',
    })
  } else {
    const normalized = normalizeWebsiteUrl(rawUrl)
    if (!normalized) {
      issues.push({ field: 'websiteUrl', message: 'Enter a valid http(s) website URL.' })
    } else {
      websiteUrl = normalized
    }
  }

  if (issues.length > 0) return { ok: false, issues }

  return {
    ok: true,
    value: {
      enabled: booleans.enabled,
      heading: heading as string,
      description: description as string,
      websiteUrl,
      imageAlt,
      showVisit: booleans.showVisit,
      showCopy: booleans.showCopy,
      showBookmark: booleans.showBookmark,
      showOnPayment: booleans.showOnPayment,
      showOnConfirmation: booleans.showOnConfirmation,
      showOnTracking: booleans.showOnTracking,
    },
  }
}
