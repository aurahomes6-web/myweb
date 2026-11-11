import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import {
  AvailabilityCalendar,
  CalendarLegend,
  describeDay,
} from '@/components/admin/AvailabilityCalendar'
import type { AdminCalendarDay } from '@/types/admin'

const TODAY = '2026-11-11'

function day(overrides: Partial<AdminCalendarDay> & { date: string }): AdminCalendarDay {
  return { status: 'available', booking: null, airbnb: null, block: null, ...overrides }
}

afterEach(cleanup)

describe('describeDay', () => {
  it('falls back to past/available when the server sends no entry for a date', () => {
    expect(describeDay(undefined, '2026-11-05', TODAY)).toMatchObject({
      status: 'past',
      label: 'Past date',
    })
    expect(describeDay(undefined, '2026-11-20', TODAY)).toMatchObject({
      status: 'available',
      label: 'Available',
    })
  })

  it('names the normal booking behind a booked date', () => {
    const descriptor = describeDay(
      day({
        date: '2026-11-20',
        status: 'booked',
        booking: {
          id: 'b1',
          code: 'AH-1234',
          status: 'CONFIRMED',
          checkIn: '2026-11-20',
          checkOut: '2026-11-22',
        },
      }),
      '2026-11-20',
      TODAY
    )
    expect(descriptor.status).toBe('booked')
    expect(descriptor.label).toBe('Booked — AH-1234 (CONFIRMED)')
  })

  it('names the Airbnb reservation, with a safe fallback when none is given', () => {
    const withNumber = describeDay(
      day({
        date: '2026-11-20',
        status: 'booked',
        airbnb: {
          id: 'a1',
          reservationNumber: 'AIRBNB-XYZ',
          status: 'ACTIVE',
          checkIn: '2026-11-20',
          checkOut: '2026-11-22',
        },
      }),
      '2026-11-20',
      TODAY
    )
    expect(withNumber.label).toBe('Booked — Airbnb AIRBNB-XYZ')

    const withoutNumber = describeDay(
      day({ date: '2026-11-20', status: 'booked' }),
      '2026-11-20',
      TODAY
    )
    expect(withoutNumber.label).toBe('Booked — Airbnb reservation')
  })

  it('labels manual blocks and past dates', () => {
    expect(describeDay(day({ date: '2026-11-20', status: 'blocked' }), '2026-11-20', TODAY)).toMatchObject({
      status: 'blocked',
      label: 'Manually blocked',
    })
    expect(describeDay(day({ date: '2026-11-20', status: 'past' }), '2026-11-20', TODAY)).toMatchObject({
      status: 'past',
      label: 'Past date',
    })
  })
})

describe('AvailabilityCalendar', () => {
  it('renders one pressable cell per day and marks the selection', () => {
    const days = new Map<string, AdminCalendarDay>([
      ['2026-11-20', day({ date: '2026-11-20', status: 'blocked' })],
    ])
    render(
      <AvailabilityCalendar
        month={new Date(2026, 10, 1)}
        days={days}
        today={TODAY}
        selectionStart="2026-11-19"
        selectionEnd="2026-11-21"
        hoverDate={null}
        activeDate={null}
        onSelect={vi.fn()}
        onHover={vi.fn()}
      />
    )

    const selected = document.querySelector<HTMLElement>('[data-date="2026-11-20"]')!
    expect(selected.getAttribute('aria-pressed')).toBe('true')
    expect(selected.getAttribute('data-status')).toBe('blocked')
    expect(selected.getAttribute('aria-label')).toContain('selected')
  })

  it('reports a clicked day back to the caller', () => {
    const onSelect = vi.fn()
    render(
      <AvailabilityCalendar
        month={new Date(2026, 10, 1)}
        days={new Map()}
        today={TODAY}
        selectionStart={null}
        selectionEnd={null}
        hoverDate={null}
        activeDate={null}
        onSelect={onSelect}
        onHover={vi.fn()}
      />
    )

    fireEvent.click(document.querySelector<HTMLElement>('[data-date="2026-11-20"]')!)
    expect(onSelect).toHaveBeenCalledWith('2026-11-20')
  })
})

describe('CalendarLegend', () => {
  it('lists every status the calendar can show', () => {
    render(<CalendarLegend />)
    expect(screen.getByText('Available')).toBeTruthy()
    expect(screen.getByText('Booked (AURA HOMES booking or Airbnb)')).toBeTruthy()
    expect(screen.getByText('Manually blocked')).toBeTruthy()
    expect(screen.getByText('Past / not selectable')).toBeTruthy()
  })
})
