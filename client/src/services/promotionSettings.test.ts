import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_PROMOTION_SETTINGS,
  fetchPromotionSettings,
  isPromotionVisibleOn,
  normalizePromotionSettings,
} from '@/services/promotionSettings'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('promotion settings service', () => {
  it('loads the public banner and returns only the display fields', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          enabled: true,
          heading: 'Discover more with AURA HOMES',
          description: 'Explore our full collection.',
          imageUrl: 'https://blob.example/promotion/image-custom.jpg',
          imageAlt: 'Website preview',
          websiteUrl: 'https://aura-homes-bay.vercel.app/',
          showVisit: true,
          showCopy: true,
          showBookmark: false,
          showOnPayment: true,
          showOnConfirmation: false,
          showOnTracking: true,
          id: 'single',
          createdAt: 'private',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    )
    vi.stubGlobal('fetch', fetchMock)

    const settings = await fetchPromotionSettings()

    expect(fetchMock).toHaveBeenCalledWith('/api/promotion-settings')
    expect(settings).toEqual({
      enabled: true,
      heading: 'Discover more with AURA HOMES',
      description: 'Explore our full collection.',
      imageUrl: 'https://blob.example/promotion/image-custom.jpg',
      imageAlt: 'Website preview',
      websiteUrl: 'https://aura-homes-bay.vercel.app/',
      showVisit: true,
      showCopy: true,
      showBookmark: false,
      showOnPayment: true,
      showOnConfirmation: false,
      showOnTracking: true,
    })
  })

  it('falls back to the safe defaults when the public endpoint fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network unavailable')))

    await expect(fetchPromotionSettings()).resolves.toEqual(DEFAULT_PROMOTION_SETTINGS)
  })

  it('normalizes missing or malformed fields to the defaults', () => {
    const settings = normalizePromotionSettings({
      enabled: 'yes',
      heading: '   ',
      imageUrl: null,
      showCopy: 'nope',
    })

    expect(settings.enabled).toBe(DEFAULT_PROMOTION_SETTINGS.enabled)
    expect(settings.heading).toBe(DEFAULT_PROMOTION_SETTINGS.heading)
    expect(settings.imageUrl).toBeNull()
    expect(settings.showCopy).toBe(DEFAULT_PROMOTION_SETTINGS.showCopy)
    expect(settings.websiteUrl).toBe(DEFAULT_PROMOTION_SETTINGS.websiteUrl)
  })

  it('rejects a non-object response', () => {
    expect(() => normalizePromotionSettings(null)).toThrow()
    expect(() => normalizePromotionSettings([])).toThrow()
  })

  it('honours the master switch and each per-page placement flag', () => {
    const base = DEFAULT_PROMOTION_SETTINGS
    expect(isPromotionVisibleOn(base, 'payment')).toBe(true)
    expect(isPromotionVisibleOn(base, 'confirmation')).toBe(true)
    expect(isPromotionVisibleOn(base, 'tracking')).toBe(true)

    expect(isPromotionVisibleOn({ ...base, enabled: false }, 'payment')).toBe(false)
    expect(isPromotionVisibleOn({ ...base, showOnPayment: false }, 'payment')).toBe(false)
    expect(isPromotionVisibleOn({ ...base, showOnConfirmation: false }, 'confirmation')).toBe(false)
    expect(isPromotionVisibleOn({ ...base, showOnTracking: false }, 'tracking')).toBe(false)
    // One page's flag never affects another.
    expect(isPromotionVisibleOn({ ...base, showOnPayment: false }, 'tracking')).toBe(true)
  })
})
