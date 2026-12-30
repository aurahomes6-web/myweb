import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MotionGlobalConfig } from 'framer-motion'
import type { ReactElement } from 'react'
import { MemoryRouter } from 'react-router-dom'
import AddOnsSection from '@/components/sections/AddOnsSection'

MotionGlobalConfig.skipAnimations = true

function renderSection(ui: ReactElement) {
  return render(ui, { wrapper: MemoryRouter })
}

const addOnsService = vi.hoisted(() => ({
  fetchAddOns: vi.fn(),
  fetchCheckInCheckoutSettings: vi.fn(),
}))

vi.mock('@/services/addOns', () => ({
  fetchAddOns: addOnsService.fetchAddOns,
}))

vi.mock('@/services/checkInCheckout', () => ({
  fetchCheckInCheckoutSettings: addOnsService.fetchCheckInCheckoutSettings,
}))

vi.mock('@/hooks/useReducedMotion', () => ({
  useReducedMotion: () => true,
}))

const CATEGORIES = [
  { id: 'cat-1', name: 'Travel', sortOrder: 0 },
  { id: 'cat-2', name: 'Comfort', sortOrder: 1 },
]

const ADD_ONS = [
  {
    id: 'a1',
    name: 'Airport pickup',
    description: 'One-way pickup from the airport.',
    categoryId: 'cat-1',
    category: 'Travel',
    pricePaise: 150000,
    imageUrl: null,
    maxQuantity: 2,
  },
  {
    id: 'a2',
    name: 'Extra bedding',
    description: 'One extra mattress with fresh linen.',
    categoryId: 'cat-2',
    category: 'Comfort',
    pricePaise: 75000,
    imageUrl: null,
    maxQuantity: 4,
  },
]

const CATALOGUE = { addOns: ADD_ONS, categories: CATEGORIES }

const SETTINGS = {
  standardCheckInTime: '14:00',
  standardCheckOutTime: '11:00',
  earlyCheckInEnabled: true,
  lateCheckoutEnabled: true,
  earlyCheckInOptions: [
    { id: 'e1', type: 'EARLY_CHECK_IN', durationMinutes: 120, durationHours: 2, label: '2 hours early', pricePaise: 50000 },
  ],
  lateCheckoutOptions: [
    { id: 'l1', type: 'LATE_CHECKOUT', durationMinutes: 180, durationHours: 3, label: '3 hours late', pricePaise: 75000 },
  ],
} as const

beforeEach(() => {
  vi.clearAllMocks()
})

afterEach(() => {
  cleanup()
})

describe('AddOnsSection', () => {
  it('renders the live catalogue with dynamic category filters and an Explore Add-ons link', async () => {
    addOnsService.fetchAddOns.mockResolvedValue(CATALOGUE)
    addOnsService.fetchCheckInCheckoutSettings.mockResolvedValue(SETTINGS)

    renderSection(<AddOnsSection />)

    await screen.findByText('Airport pickup')
    expect(screen.getByText('Extra bedding')).not.toBeNull()
    expect(screen.getAllByText('₹1,500')).not.toHaveLength(0)
    expect(screen.getAllByText('₹750')).not.toHaveLength(0)
    expect(screen.getAllByText('Travel')).toHaveLength(2)
    expect(screen.getAllByText('Comfort')).toHaveLength(2)

    const group = screen.getByRole('group', { name: 'Filter add-ons by category' })
    expect(group.querySelectorAll('button')).toHaveLength(3)
    expect(screen.getByRole('button', { name: 'All' }).getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: 'Comfort' }))
    expect(screen.queryByText('Airport pickup')).toBeNull()
    expect(screen.getByText('Extra bedding')).not.toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'All' }))
    expect(screen.getByText('Airport pickup')).not.toBeNull()

    const link = screen.getByRole('link', { name: /Explore Add-ons/i })
    expect(link.getAttribute('href')).toBe('/add-ons')
  })

  it('hides the category filter when no categories exist and shows all active add-ons', async () => {
    addOnsService.fetchAddOns.mockResolvedValue({ addOns: ADD_ONS, categories: [] })
    addOnsService.fetchCheckInCheckoutSettings.mockResolvedValue(SETTINGS)

    renderSection(<AddOnsSection />)

    await screen.findByText('Airport pickup')
    expect(screen.getByText('Extra bedding')).not.toBeNull()
    expect(screen.queryByRole('group', { name: 'Filter add-ons by category' })).toBeNull()
  })

  it('renders early check-in and late checkout options from settings', async () => {
    addOnsService.fetchAddOns.mockResolvedValue(CATALOGUE)
    addOnsService.fetchCheckInCheckoutSettings.mockResolvedValue(SETTINGS)

    renderSection(<AddOnsSection />)

    expect(await screen.findByText('Early check-in')).not.toBeNull()
    expect(await screen.findByText('Late checkout')).not.toBeNull()
    expect(screen.getByText('2 hours early')).not.toBeNull()
    expect(screen.getByText('3 hours late')).not.toBeNull()
  })

  it('shows an empty state when no add-ons are configured', async () => {
    addOnsService.fetchAddOns.mockResolvedValue({ addOns: [], categories: [] })
    addOnsService.fetchCheckInCheckoutSettings.mockResolvedValue(SETTINGS)

    renderSection(<AddOnsSection />)

    expect(await screen.findByText('No add-ons available right now.')).not.toBeNull()
    expect(screen.queryByRole('link', { name: /Explore Add-ons/i })).not.toBeNull()
  })

  it('shows an error when the catalogue fails to load', async () => {
    addOnsService.fetchAddOns.mockRejectedValue(new Error('down'))
    addOnsService.fetchCheckInCheckoutSettings.mockResolvedValue(SETTINGS)

    renderSection(<AddOnsSection />)

    expect(
      await screen.findByText(/We could not load the add-ons right now/)
    ).not.toBeNull()
  })

  it('renders add-on cards even when settings are unavailable', async () => {
    addOnsService.fetchAddOns.mockResolvedValue(CATALOGUE)
    addOnsService.fetchCheckInCheckoutSettings.mockRejectedValue(new Error('down'))

    renderSection(<AddOnsSection />)

    await screen.findByText('Airport pickup')
    const link = screen.getByRole('link', { name: /Explore Add-ons/i })
    expect(link.getAttribute('href')).toBe('/add-ons')
  })
})
