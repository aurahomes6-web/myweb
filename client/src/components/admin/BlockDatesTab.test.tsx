import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BlockDatesTab } from '@/components/admin/BlockDatesTab'
import type {
  AdminBookingDateBlock,
  AdminCalendarAvailability,
  AdminCalendarDay,
  AdminProperty,
} from '@/types/admin'
import { addMonths, formatMonthYear, formatSelectionLabel, monthStart } from '@/lib/calendar'
import { toISODate, today as todayDate } from '@/lib/date'

/**
 * The interactive Block Dates calendar is the admin surface for manual
 * `BookingDateBlock` rows. These tests pin the behaviour that matters:
 *  - every day reflects the server's per-day status (never guessed locally),
 *  - manual blocks never touch booked or past dates,
 *  - the existing create/delete Block Dates APIs are the only mutations used.
 */

const api = vi.hoisted(() => ({
  fetchAdminProperties: vi.fn(),
  fetchAdminCalendarAvailability: vi.fn(),
  fetchAdminBookingDateBlocks: vi.fn(),
  createAdminBookingDateBlock: vi.fn(),
  deleteAdminBookingDateBlock: vi.fn(),
  AdminApiError: class AdminApiError extends Error {
    status: number
    code: string
    details?: Array<{ field: string; message: string }>

    constructor(shape: {
      status: number
      error?: string
      message: string
      details?: Array<{ field: string; message: string }>
    }) {
      super(shape.message)
      this.name = 'AdminApiError'
      this.status = shape.status
      this.code = shape.error ?? 'INTERNAL_ERROR'
      this.details = shape.details
    }
  },
}))

vi.mock('@/services/admin', () => api)

const PROPERTY = {
  id: 'p1',
  name: 'Aura Cozy Penthouse 1',
  slug: 'aura-cozy-penthouse-1',
} as AdminProperty

const PROPERTY_TWO = {
  id: 'p2',
  name: 'Aura Cozy Penthouse 2',
  slug: 'aura-cozy-penthouse-2',
} as AdminProperty

/** Dates in the next month, so they are always in the future at any run time. */
function futureDates() {
  const now = new Date()
  const base = new Date(now.getFullYear(), now.getMonth() + 1, 1)
  const at = (day: number) => toISODate(new Date(base.getFullYear(), base.getMonth(), day))
  return { base, d1: at(5), d2: at(6), d3: at(7), d4: at(8) }
}

function day(date: string, overrides: Partial<AdminCalendarDay> = {}): AdminCalendarDay {
  return { date, status: 'available', booking: null, airbnb: null, block: null, ...overrides }
}

function availability(days: AdminCalendarDay[]): AdminCalendarAvailability {
  return { propertyId: 'p1', from: '2000-01-01', to: '2100-01-01', days }
}

function cell(date: string): HTMLElement {
  const el = document.querySelector<HTMLElement>(`[data-date="${date}"]`)
  if (!el) throw new Error(`No calendar cell for ${date}`)
  return el
}

async function renderTab(
  options: {
    days?: AdminCalendarDay[]
    blocks?: AdminBookingDateBlock[]
    properties?: AdminProperty[]
  } = {}
) {
  api.fetchAdminProperties.mockResolvedValue(options.properties ?? [PROPERTY])
  api.fetchAdminCalendarAvailability.mockResolvedValue(availability(options.days ?? []))
  api.fetchAdminBookingDateBlocks.mockResolvedValue(options.blocks ?? [])
  const utils = render(<BlockDatesTab />)
  await waitFor(() => expect(document.querySelector('[data-date]')).toBeTruthy())
  return utils
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('confirm', vi.fn(() => true))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('BlockDatesTab', () => {
  it('renders the legend and both month grids with the current two months', async () => {
    await renderTab()

    expect(screen.getByText('Booked (AURA HOMES booking or Airbnb)')).toBeTruthy()
    expect(screen.getByText('Manually blocked')).toBeTruthy()
    expect(screen.getByText('Past / not selectable')).toBeTruthy()

    const first = monthStart(todayDate())
    const second = addMonths(first, 1)
    expect(screen.getByText(formatMonthYear(first))).toBeTruthy()
    expect(screen.getByText(formatMonthYear(second))).toBeTruthy()
  })

  it('reflects the server status on each day and exposes it in the aria-label', async () => {
    const { d1, d2, d3 } = futureDates()
    await renderTab({
      days: [
        day(d1, {
          status: 'booked',
          booking: {
            id: 'b1',
            code: 'AH-1234',
            status: 'CONFIRMED',
            checkIn: d1,
            checkOut: d2,
          },
        }),
        day(d2, { status: 'blocked', block: { id: 'blk1', startDate: d2, endDate: d2 } }),
        day(d3, { status: 'past' }),
      ],
    })

    expect(cell(d1).getAttribute('data-status')).toBe('booked')
    expect(cell(d1).getAttribute('aria-label')).toContain('Booked — AH-1234 (CONFIRMED)')

    expect(cell(d2).getAttribute('data-status')).toBe('blocked')
    expect(cell(d2).getAttribute('aria-label')).toContain('Manually blocked')

    expect(cell(d3).getAttribute('data-status')).toBe('past')
    expect(cell(d3).getAttribute('aria-label')).toContain('Past date')
  })

  it('blocks a single available date with the existing create API', async () => {
    const { d1 } = futureDates()
    await renderTab()

    fireEvent.click(cell(d1))
    expect(await screen.findByText(/1 day/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Block selected dates' }))

    await waitFor(() => {
      expect(api.createAdminBookingDateBlock).toHaveBeenCalledWith('p1', {
        startDate: d1,
        endDate: d1,
      })
    })
    expect((await screen.findByRole('status')).textContent).toContain('Blocked')
  })

  it('blocks a range regardless of the click order, sending the earliest date first', async () => {
    const { d1, d3 } = futureDates()
    await renderTab()

    // Click the later date first, then the earlier one.
    fireEvent.click(cell(d3))
    fireEvent.click(cell(d1))
    expect(await screen.findByText(/3 days/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Block selected dates' }))

    await waitFor(() => {
      expect(api.createAdminBookingDateBlock).toHaveBeenCalledWith('p1', {
        startDate: d1,
        endDate: d3,
      })
    })
    expect((await screen.findByRole('status')).textContent).toContain(
      formatSelectionLabel(d1, d3)
    )
  })

  it('clears the selection without calling the API', async () => {
    const { d1, d3 } = futureDates()
    await renderTab()

    fireEvent.click(cell(d1))
    fireEvent.click(cell(d3))
    await screen.findByText(/3 days/)

    fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }))

    expect(await screen.findByText(/Click an available \(green\) date/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Block selected dates' })).toBeNull()
    expect(api.createAdminBookingDateBlock).not.toHaveBeenCalled()
  })

  it('shows normal-booking details on a booked date and never starts a selection', async () => {
    const { d1, d2 } = futureDates()
    await renderTab({
      days: [
        day(d1, {
          status: 'booked',
          booking: {
            id: 'b1',
            code: 'AH-7777',
            status: 'CONFIRMED',
            checkIn: d1,
            checkOut: d2,
          },
        }),
      ],
    })

    fireEvent.click(cell(d1))

    const panel = await screen.findByText('AURA HOMES booking')
    expect(panel).toBeTruthy()
    expect(screen.getByText('AH-7777')).toBeTruthy()
    expect(screen.getByText('CONFIRMED')).toBeTruthy()
    expect(screen.getByText(new RegExp(`${d1} → ${d2}`))).toBeTruthy()

    // A booked date is not selectable, so no block action appears.
    expect(screen.queryByRole('button', { name: 'Block selected dates' })).toBeNull()
    expect(api.createAdminBookingDateBlock).not.toHaveBeenCalled()
    // No personal identifiers leak into the calendar panel.
    expect(document.body.textContent).not.toMatch(/aadhaar/i)
  })

  it('shows the Airbnb reservation on an Airbnb-occupied date', async () => {
    const { d1, d2 } = futureDates()
    await renderTab({
      days: [
        day(d1, {
          status: 'booked',
          airbnb: {
            id: 'a1',
            reservationNumber: 'AIRBNB-XYZ',
            status: 'ACTIVE',
            checkIn: d1,
            checkOut: d2,
          },
        }),
      ],
    })

    fireEvent.click(cell(d1))

    expect(await screen.findByText('Airbnb reservation')).toBeTruthy()
    expect(screen.getByText('AIRBNB-XYZ')).toBeTruthy()
    expect(screen.getByText('ACTIVE')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Block selected dates' })).toBeNull()
  })

  it('removes a manual block after confirmation, using the existing delete API', async () => {
    const { d1, d2 } = futureDates()
    await renderTab({
      days: [day(d1, { status: 'blocked', block: { id: 'blk1', startDate: d1, endDate: d2 } })],
      blocks: [{ id: 'blk1', propertyId: 'p1', startDate: d1, endDate: d2 }],
    })

    fireEvent.click(cell(d1))
    fireEvent.click(await screen.findByRole('button', { name: 'Unblock these dates' }))

    await waitFor(() => {
      expect(api.deleteAdminBookingDateBlock).toHaveBeenCalledWith('p1', 'blk1')
    })
    expect((await screen.findByRole('status')).textContent).toContain('Removed the manual block')
  })

  it('does not remove a manual block when the confirmation is declined', async () => {
    const { d1, d2 } = futureDates()
    vi.stubGlobal('confirm', vi.fn(() => false))
    await renderTab({
      blocks: [{ id: 'blk1', propertyId: 'p1', startDate: d1, endDate: d2 }],
    })

    fireEvent.click(
      screen.getByRole('button', { name: `Remove block ${d1} to ${d2}` })
    )

    expect(api.deleteAdminBookingDateBlock).not.toHaveBeenCalled()
    expect(screen.getByText(`${d1} → ${d2}`)).toBeTruthy()
  })

  it('refetches availability and blocks when the property changes', async () => {
    await renderTab({ properties: [PROPERTY, PROPERTY_TWO] })

    fireEvent.change(screen.getByLabelText('Property'), { target: { value: 'p2' } })

    await waitFor(() => {
      expect(api.fetchAdminCalendarAvailability).toHaveBeenLastCalledWith(
        'p2',
        expect.any(String),
        expect.any(String)
      )
    })
    expect(api.fetchAdminBookingDateBlocks).toHaveBeenLastCalledWith('p2')
  })

  it('disables blocking and warns when the selected range is not fully available', async () => {
    const { d1, d2, d3 } = futureDates()
    await renderTab({
      days: [day(d2, { status: 'blocked', block: { id: 'blk1', startDate: d2, endDate: d2 } })],
    })

    fireEvent.click(cell(d1))
    fireEvent.click(cell(d3))

    expect(
      await screen.findByText(
        'This range includes dates that are already booked or blocked. Choose a fully available range.'
      )
    ).toBeTruthy()
    const button = screen.getByRole('button', { name: 'Block selected dates' }) as HTMLButtonElement
    expect(button.disabled).toBe(true)

    fireEvent.click(button)
    expect(api.createAdminBookingDateBlock).not.toHaveBeenCalled()
  })

  it('surfaces a server error without exposing internal details', async () => {
    api.fetchAdminProperties.mockResolvedValue([PROPERTY])
    api.fetchAdminBookingDateBlocks.mockResolvedValue([])
    api.fetchAdminCalendarAvailability.mockRejectedValue(
      new api.AdminApiError({ status: 500, message: 'Could not load the calendar.' })
    )

    render(<BlockDatesTab />)

    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Could not load the calendar.')
  })
})
