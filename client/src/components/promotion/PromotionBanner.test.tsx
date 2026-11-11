import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PromotionBanner, PromotionBannerForPage } from '@/components/promotion/PromotionBanner'
import { DEFAULT_PROMOTION_SETTINGS } from '@/services/promotionSettings'
import type { PromotionSettingsInfo } from '@/types'

const promotion = vi.hoisted(() => ({
  state: {
    settings: {} as PromotionSettingsInfo,
    status: 'ready' as 'loading' | 'ready',
  },
}))

vi.mock('@/services/promotionSettings', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/promotionSettings')>()
  return {
    ...actual,
    usePromotionSettings: () => promotion.state,
  }
})

function settings(overrides: Partial<PromotionSettingsInfo> = {}): PromotionSettingsInfo {
  return {
    ...DEFAULT_PROMOTION_SETTINGS,
    heading: 'Discover more with AURA HOMES',
    description: 'Explore our full collection of curated homes.',
    websiteUrl: 'https://aura-homes-bay.vercel.app/',
    ...overrides,
  }
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('PromotionBanner', () => {
  it('renders the admin copy, a clickable link, and all three actions', () => {
    render(<PromotionBanner settings={settings()} />)

    expect(screen.getByText('Discover more with AURA HOMES')).toBeTruthy()
    expect(screen.getByText('Explore our full collection of curated homes.')).toBeTruthy()

    // The website URL appears as a clickable link (twice: text link + visit CTA).
    const links = screen.getAllByRole('link', { name: /AURA HOMES Website/i })
    expect(links.length).toBeGreaterThan(0)
    for (const link of links) {
      expect(link.getAttribute('href')).toBe('https://aura-homes-bay.vercel.app/')
      expect(link.getAttribute('target')).toBe('_blank')
      expect(link.getAttribute('rel')).toBe('noopener noreferrer')
    }

    expect(screen.getByRole('button', { name: /Copy Website Link/i })).toBeTruthy()
    expect(screen.getByText(/Ctrl \+ D/)).toBeTruthy()
  })

  it('copies the website link and confirms success', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true })

    render(<PromotionBanner settings={settings()} />)
    fireEvent.click(screen.getByRole('button', { name: /Copy Website Link/i }))

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('https://aura-homes-bay.vercel.app/')
    })
    expect(await screen.findByText('Link copied')).toBeTruthy()
  })

  it('shows a manual-copy hint when the clipboard is unavailable', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
    Object.defineProperty(window, 'isSecureContext', { value: false, configurable: true })
    document.execCommand = vi.fn(() => false)

    render(<PromotionBanner settings={settings()} />)
    fireEvent.click(screen.getByRole('button', { name: /Copy Website Link/i }))

    expect(await screen.findByText(/Couldn't copy automatically/i)).toBeTruthy()
  })

  it('hides each action independently', () => {
    render(
      <PromotionBanner
        settings={settings({ showVisit: false, showCopy: false, showBookmark: false })}
      />
    )

    expect(screen.queryByRole('button', { name: /Copy Website Link/i })).toBeNull()
    expect(screen.queryByText(/Visit AURA HOMES Website/i)).toBeNull()
    expect(screen.queryByText(/Ctrl \+ D/)).toBeNull()
    // The plain website link is still shown.
    expect(screen.getByText('Discover more with AURA HOMES')).toBeTruthy()
  })

  it('renders the optional image only when one is configured', () => {
    const { rerender } = render(<PromotionBanner settings={settings()} />)
    expect(screen.queryByRole('img')).toBeNull()

    rerender(
      <PromotionBanner
        settings={settings({
          imageUrl: 'https://blob.example/promotion/image-custom.jpg',
          imageAlt: 'Website preview',
        })}
      />
    )
    expect(screen.getByRole('img', { name: 'Website preview' })).toBeTruthy()
  })

  it('marks the admin preview', () => {
    render(<PromotionBanner settings={settings()} preview />)
    expect(screen.getByText('Preview')).toBeTruthy()
  })
})

describe('PromotionBannerForPage', () => {
  it('renders nothing until the settings resolve', () => {
    promotion.state = { settings: settings(), status: 'loading' }
    render(<PromotionBannerForPage placement="payment" />)
    expect(screen.queryByTestId('promotion-banner')).toBeNull()
  })

  it('renders when enabled and the placement is on', () => {
    promotion.state = { settings: settings(), status: 'ready' }
    render(<PromotionBannerForPage placement="confirmation" />)
    expect(screen.getByTestId('promotion-banner')).toBeTruthy()
  })

  it('renders nothing when the master switch is off', () => {
    promotion.state = { settings: settings({ enabled: false }), status: 'ready' }
    render(<PromotionBannerForPage placement="payment" />)
    expect(screen.queryByTestId('promotion-banner')).toBeNull()
  })

  it('respects each page flag without affecting the others', () => {
    promotion.state = {
      settings: settings({ showOnPayment: false, showOnTracking: true }),
      status: 'ready',
    }

    const { unmount } = render(<PromotionBannerForPage placement="payment" />)
    expect(screen.queryByTestId('promotion-banner')).toBeNull()
    unmount()

    render(<PromotionBannerForPage placement="tracking" />)
    expect(screen.getByTestId('promotion-banner')).toBeTruthy()
  })
})
