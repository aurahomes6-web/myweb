import { useEffect, useState } from 'react'
import { API_BASE_URL, resolveImageUrl } from '@/config/api'
import type { PromotionSettingsInfo } from '@/types'

/**
 * Public promotion-banner service (payment, confirmation and booking-tracking
 * pages).
 *
 *   GET /api/promotion-settings → display fields only
 *
 * Follows the established public-data pattern (see `services/homepageSettings`):
 * the site defaults render instantly and remain the offline fallback if the API
 * is unreachable, so a fetch failure never leaves a half-configured banner. No
 * module-level cache: each mounted page re-fetches so an admin's edit is
 * reflected on the next visit.
 */

/** The three pages that can host the banner. */
export type PromotionPlacement = 'payment' | 'confirmation' | 'tracking'

export const DEFAULT_PROMOTION_SETTINGS: PromotionSettingsInfo = Object.freeze({
  enabled: true,
  heading: 'Discover more with AURA HOMES',
  description:
    'Explore our full collection of curated homes, destinations and offers on the official AURA HOMES website.',
  imageUrl: null,
  imageAlt: 'AURA HOMES website preview',
  websiteUrl: 'https://aura-homes-bay.vercel.app/',
  showVisit: true,
  showCopy: true,
  showBookmark: true,
  showOnPayment: true,
  showOnConfirmation: true,
  showOnTracking: true,
})

function asBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

function asText(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : fallback
}

export function normalizePromotionSettings(value: unknown): PromotionSettingsInfo {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Invalid promotion settings response')
  }

  const body = value as Record<string, unknown>
  const imageUrl = typeof body.imageUrl === 'string' ? resolveImageUrl(body.imageUrl) : null

  return {
    enabled: asBoolean(body.enabled, DEFAULT_PROMOTION_SETTINGS.enabled),
    heading: asText(body.heading, DEFAULT_PROMOTION_SETTINGS.heading),
    description: asText(body.description, DEFAULT_PROMOTION_SETTINGS.description),
    imageUrl,
    imageAlt: asText(body.imageAlt, DEFAULT_PROMOTION_SETTINGS.imageAlt),
    websiteUrl: asText(body.websiteUrl, DEFAULT_PROMOTION_SETTINGS.websiteUrl),
    showVisit: asBoolean(body.showVisit, DEFAULT_PROMOTION_SETTINGS.showVisit),
    showCopy: asBoolean(body.showCopy, DEFAULT_PROMOTION_SETTINGS.showCopy),
    showBookmark: asBoolean(body.showBookmark, DEFAULT_PROMOTION_SETTINGS.showBookmark),
    showOnPayment: asBoolean(body.showOnPayment, DEFAULT_PROMOTION_SETTINGS.showOnPayment),
    showOnConfirmation: asBoolean(
      body.showOnConfirmation,
      DEFAULT_PROMOTION_SETTINGS.showOnConfirmation
    ),
    showOnTracking: asBoolean(body.showOnTracking, DEFAULT_PROMOTION_SETTINGS.showOnTracking),
  }
}

export async function fetchPromotionSettings(): Promise<PromotionSettingsInfo> {
  try {
    const response = await fetch(`${API_BASE_URL}/api/promotion-settings`)
    if (!response.ok) throw new Error(`Promotion settings API returned ${response.status}`)
    return normalizePromotionSettings(await response.json())
  } catch {
    return DEFAULT_PROMOTION_SETTINGS
  }
}

export interface PromotionSettingsState {
  settings: PromotionSettingsInfo
  status: 'loading' | 'ready'
}

export function usePromotionSettings(): PromotionSettingsState {
  const [state, setState] = useState<PromotionSettingsState>({
    settings: DEFAULT_PROMOTION_SETTINGS,
    status: 'loading',
  })

  useEffect(() => {
    let active = true
    fetchPromotionSettings().then((settings) => {
      if (active) setState({ settings, status: 'ready' })
    })
    return () => {
      active = false
    }
  }, [])

  return state
}

/**
 * Whether the banner should render on a given page. The master `enabled` switch
 * wins; then the per-placement flag decides. Used both by the connected banner
 * and (indirectly) by the admin preview.
 */
export function isPromotionVisibleOn(
  settings: PromotionSettingsInfo,
  placement: PromotionPlacement
): boolean {
  if (!settings.enabled) return false
  if (placement === 'payment') return settings.showOnPayment
  if (placement === 'confirmation') return settings.showOnConfirmation
  return settings.showOnTracking
}
